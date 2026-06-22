"""
Build team-level match sequences for LSTM training.

Reads the raw football-data.co.uk CSVs from ai/historical_data/ and produces:
  sequence_X.npy     — shape (N_matches, 2, 10, 14)
  sequence_y.npy     — shape (N_matches,)  0=Home Win, 1=Draw, 2=Away Win
  sequence_meta.json — metadata dict
  sequence_indices.npy — row indices into historical_features.csv order

Axis layout for sequence_X:
  axis-0 : match index
  axis-1 : 0 = home-team history, 1 = away-team history
  axis-2 : sequence position (0 = oldest, 9 = most recent prior match)
  axis-3 : 14 features per step (see FEATURE_NAMES)

Per-step features (14):
  0  result              (+1=win, 0=draw, -1=loss from this team's perspective)
  1  goals_scored
  2  goals_conceded
  3  goal_diff           (goals_scored - goals_conceded)
  4  shots_on_target     (0 if unavailable)
  5  corners             (0 if unavailable)
  6  was_home            (1 if this step was a home match)
  7  days_since          (days between this step and the upcoming match, /30)
  8  elo_normalized      ((elo - 1200) / 600, running K=32 ELO at match time)
  9  odds_home_implied   (bookmaker implied home-win prob; default 0.45)
  10 league_draw_rate    (historical draw rate for this division)
  11 season_progress     (matches played by team in this (div,season) / 38)
  12 goals_scored_rolling5   (rolling 5-match avg goals scored)
  13 goals_conceded_rolling5 (rolling 5-match avg goals conceded)

Teams with fewer than N_SEQ prior matches are pre-padded with zeros.

Run:
    python ai/training/build_sequence_data.py
"""

import os
import glob
import json
import warnings
import numpy as np
import pandas as pd
from collections import defaultdict, deque
from datetime import datetime

warnings.filterwarnings("ignore")

# ── Paths ─────────────────────────────────────────────────────────────────────
HIST_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "historical_data"
)
OUT_X       = os.path.join(HIST_DIR, "sequence_X.npy")
OUT_Y       = os.path.join(HIST_DIR, "sequence_y.npy")
OUT_META    = os.path.join(HIST_DIR, "sequence_meta.json")
OUT_INDICES = os.path.join(HIST_DIR, "sequence_indices.npy")

# ── Hyper-parameters ──────────────────────────────────────────────────────────
N_SEQ      = 10   # number of prior matches per team in each sequence
N_FEATURES = 14   # features per step

FEATURE_NAMES = [
    "result",                   # +1 win / 0 draw / -1 loss
    "goals_scored",
    "goals_conceded",
    "goal_diff",
    "shots_on_target",          # 0 if unavailable
    "corners",                  # 0 if unavailable
    "was_home",                 # 1 if this step was a home match
    "days_since",               # (days to upcoming match) / 30
    "elo_normalized",           # (elo - 1200) / 600
    "odds_home_implied",        # bookmaker implied home-win prob (default 0.45)
    "league_draw_rate",         # historical draw rate for this division
    "season_progress",          # matches played / 38
    "goals_scored_rolling5",    # rolling 5-match avg goals scored
    "goals_conceded_rolling5",  # rolling 5-match avg goals conceded
]

# Division map (mirrors build_historical_features.py)
DIV_TO_LEAGUE_ID = {
    "E0": 39, "E1": 40, "E2": 41, "E3": 42,
    "D1": 78, "D2": 79,
    "SP1": 140, "SP2": 141,
    "I1": 135, "I2": 136,
    "F1": 61, "F2": 62,
    "B1": 144, "N1": 88, "P1": 94,
    "SC0": 179, "SC1": 180,
    "T1": 203, "G1": 197,
}

# Historical draw rates per league_id (from build_historical_features.py)
DIV_DRAW_RATE = {
    39: 0.24, 40: 0.27, 78: 0.25, 135: 0.28,
    140: 0.25, 61: 0.26, 144: 0.29, 88: 0.26,
}

# ELO parameters (same as build_historical_features.py)
ELO_DEFAULT = 1500.0
ELO_K       = 32.0


# ── ELO helpers ───────────────────────────────────────────────────────────────
def _elo_expected(ra, rb):
    return 1.0 / (1.0 + 10 ** ((rb - ra) / 400.0))


def _elo_normalize(elo_val):
    return (elo_val - 1200.0) / 600.0


# ── CSV helpers (same logic as build_historical_features.py) ──────────────────
def _parse_date(s):
    for fmt in ("%d/%m/%Y", "%d/%m/%y"):
        try:
            return pd.to_datetime(s, format=fmt)
        except Exception:
            pass
    return pd.NaT


def _get_col(row, *names, default=np.nan):
    for n in names:
        v = row.get(n, np.nan)
        if v is not None and not (isinstance(v, float) and np.isnan(v)) and v != "":
            try:
                return float(v)
            except Exception:
                pass
    return default


def _implied_prob(b365h, b365d, b365a, default=0.45):
    """Convert raw odds to margin-free implied home-win probability."""
    try:
        if np.isnan(b365h) or np.isnan(b365d) or np.isnan(b365a):
            return default
        ph  = 1.0 / b365h
        pd_ = 1.0 / b365d
        pa  = 1.0 / b365a
        total = ph + pd_ + pa
        if total <= 0:
            return default
        return float(ph / total)
    except Exception:
        return default


def load_all_csvs():
    """Load and parse all raw CSVs, returning a time-sorted DataFrame."""
    paths = sorted(glob.glob(os.path.join(HIST_DIR, "*.csv")))
    print(f"Found {len(paths)} CSV files in {HIST_DIR}")
    rows = []
    for path in paths:
        fname = os.path.basename(path)
        parts = fname.replace(".csv", "").split("_")
        if len(parts) != 2:
            continue
        div        = parts[0]
        season_tag = parts[1]
        try:
            season_start = int("20" + season_tag[:2])
        except Exception:
            continue

        try:
            df = pd.read_csv(path, encoding="latin-1", low_memory=False)
        except Exception as e:
            print(f"  SKIP {fname}: {e}")
            continue

        df.columns = [c.strip() for c in df.columns]
        # Normalise column names to uppercase for consistent access
        col_map = {c.upper(): c for c in df.columns}
        df.rename(columns={v: k for k, v in col_map.items()}, inplace=True)

        for _, r in df.iterrows():
            ht = str(r.get("HOMETEAM", r.get("HOME", ""))).strip()
            at = str(r.get("AWAYTEAM", r.get("AWAY", ""))).strip()
            if not ht or not at or ht == "nan" or at == "nan":
                continue

            raw_date = r.get("DATE", "")
            dt = _parse_date(str(raw_date))
            if pd.isna(dt):
                continue

            fthg = _get_col(r, "FTHG", "HG")
            ftag = _get_col(r, "FTAG", "AG")
            ftr  = str(r.get("FTR", r.get("RES", ""))).strip().upper()
            if pd.isna(fthg) or pd.isna(ftag) or ftr not in ("H", "D", "A"):
                continue

            rows.append({
                "date":    dt,
                "div":     div,
                "season":  season_start,
                "home":    ht,
                "away":    at,
                "fthg":    int(fthg),
                "ftag":    int(ftag),
                "ftr":     ftr,
                # Optional stats — stored as float, NaN when absent
                "hst":     _get_col(r, "HST"),
                "ast":     _get_col(r, "AST"),
                "hc":      _get_col(r, "HC"),
                "ac":      _get_col(r, "AC"),
                # Odds columns
                "b365h":   _get_col(r, "B365H", "WHH", "PSH"),
                "b365d":   _get_col(r, "B365D", "WHD", "PSD"),
                "b365a":   _get_col(r, "B365A", "WHA", "PSA"),
            })

    df_all = (
        pd.DataFrame(rows)
        .sort_values("date")
        .reset_index(drop=True)
    )
    print(f"Loaded {len(df_all):,} valid match rows across "
          f"{df_all['div'].nunique()} divisions")
    return df_all


# ── Sequence builder ──────────────────────────────────────────────────────────
def _make_step(match_dict, upcoming_date):
    """
    Convert a stored match dict to a 14-element feature vector.

    Parameters
    ----------
    match_dict   : dict  — one entry from a team's history deque
    upcoming_date: pd.Timestamp — date of the match being predicted
    """
    days_gap = (upcoming_date - match_dict["date"]).days
    return np.array([
        match_dict["result"],                           # +1 / 0 / -1
        match_dict["goals_scored"],
        match_dict["goals_conceded"],
        match_dict["goals_scored"] - match_dict["goals_conceded"],  # goal_diff
        match_dict["shots_on_target"],                  # already 0 if unavailable
        match_dict["corners"],                          # already 0 if unavailable
        match_dict["was_home"],
        days_gap / 30.0,                                # normalise to ~monthly units
        match_dict["elo_normalized"],                   # (elo - 1200) / 600
        match_dict["odds_home_implied"],                # bookmaker implied home-win prob
        match_dict["league_draw_rate"],                 # historical draw rate for division
        match_dict["season_progress"],                  # matches played / 38
        match_dict["goals_scored_rolling5"],            # rolling 5-match avg goals scored
        match_dict["goals_conceded_rolling5"],          # rolling 5-match avg goals conceded
    ], dtype=np.float32)


def build_sequences(df_all):
    """
    Walk through every match in chronological order, building a (2, N_SEQ, 14)
    tensor for each match from prior history, then appending the tensor and
    outcome label to the output lists.

    Returns
    -------
    X       : np.ndarray  shape (M, 2, N_SEQ, 14)
    y       : np.ndarray  shape (M,)
    indices : np.ndarray  shape (M,)  — original df_all row index
    seasons : list[int]
    """
    # Per-team history: stores the last N_SEQ match dicts (most-recent last)
    team_history = defaultdict(lambda: deque(maxlen=N_SEQ))

    # Rolling 5-match goal buffer for rolling avg calculation
    FORM_N = 5
    goals_scored_buf   = defaultdict(lambda: deque(maxlen=FORM_N))
    goals_conceded_buf = defaultdict(lambda: deque(maxlen=FORM_N))

    # Running ELO per team (same K=32 logic as build_historical_features.py)
    elo = defaultdict(lambda: ELO_DEFAULT)

    # Season match counts: (team, div, season) → count
    season_match_count = defaultdict(int)

    X_list       = []
    y_list       = []
    index_list   = []
    seasons_seen = set()

    total = len(df_all)
    print(f"\nBuilding sequences for {total:,} matches with {N_FEATURES} features/step …")

    for idx, row in df_all.iterrows():
        if idx % 10_000 == 0 and idx > 0:
            print(f"  … {idx:,}/{total:,}")

        ht      = row["home"]
        at      = row["away"]
        dt      = row["date"]
        fthg    = row["fthg"]
        ftag    = row["ftag"]
        ftr     = row["ftr"]
        div     = row["div"]
        season  = row["season"]
        seasons_seen.add(int(season))

        lid = DIV_TO_LEAGUE_ID.get(div, 0)
        league_draw_rate = DIV_DRAW_RATE.get(lid, 0.27)

        # Snapshot ELO before this match
        elo_h = elo[ht]
        elo_a = elo[at]

        # Implied home-win probability from odds
        odds_home_implied = _implied_prob(
            row.get("b365h", np.nan),
            row.get("b365d", np.nan),
            row.get("b365a", np.nan),
        )

        # Season progress snapshot (matches played / 38)
        h_season_key = (ht, div, season)
        a_season_key = (at, div, season)
        h_season_progress = season_match_count[h_season_key] / 38.0
        a_season_progress = season_match_count[a_season_key] / 38.0

        # Rolling 5-match avg goals (snapshot before match)
        def _rolling_avg(buf):
            if len(buf) == 0:
                return 0.0
            return float(np.mean(list(buf)))

        h_gs_rolling5 = _rolling_avg(goals_scored_buf[ht])
        h_gc_rolling5 = _rolling_avg(goals_conceded_buf[ht])
        a_gs_rolling5 = _rolling_avg(goals_scored_buf[at])
        a_gc_rolling5 = _rolling_avg(goals_conceded_buf[at])

        # ── Snapshot: build sequence BEFORE this match ────────────────────────
        def _team_seq(team, team_elo, team_odds_home_implied,
                      team_season_progress, team_gs_rolling5, team_gc_rolling5):
            hist = list(team_history[team])  # oldest → newest
            # Pre-pad with zeros if fewer than N_SEQ matches available
            n_pad = N_SEQ - len(hist)
            steps = [np.zeros(N_FEATURES, dtype=np.float32)] * n_pad
            for m in hist:
                steps.append(_make_step(m, dt))
            return np.stack(steps, axis=0)  # (N_SEQ, 14)

        home_seq = _team_seq(
            ht, elo_h, odds_home_implied,
            h_season_progress, h_gs_rolling5, h_gc_rolling5
        )  # (N_SEQ, 14)
        away_seq = _team_seq(
            at, elo_a, odds_home_implied,
            a_season_progress, a_gs_rolling5, a_gc_rolling5
        )  # (N_SEQ, 14)

        X_list.append(np.stack([home_seq, away_seq], axis=0))  # (2, N_SEQ, 14)

        # Outcome: 0=Home Win, 1=Draw, 2=Away Win
        outcome = 0 if ftr == "H" else (1 if ftr == "D" else 2)
        y_list.append(outcome)
        index_list.append(idx)

        # ── Update history AFTER recording snapshot ───────────────────────────
        # Shots on target and corners default to 0 when missing
        hst_val = row["hst"] if not np.isnan(row["hst"]) else 0.0
        ast_val = row["ast"] if not np.isnan(row["ast"]) else 0.0
        hc_val  = row["hc"]  if not np.isnan(row["hc"])  else 0.0
        ac_val  = row["ac"]  if not np.isnan(row["ac"])  else 0.0

        ht_result = 1 if ftr == "H" else (0 if ftr == "D" else -1)
        at_result = 1 if ftr == "A" else (0 if ftr == "D" else -1)

        # ELO update (K=32)
        exp_h    = _elo_expected(elo_h, elo_a)
        actual_h = 1.0 if ftr == "H" else (0.5 if ftr == "D" else 0.0)
        delta    = ELO_K * (actual_h - exp_h)
        elo[ht] += delta
        elo[at] -= delta

        # Update season match counts
        season_match_count[h_season_key] += 1
        season_match_count[a_season_key] += 1

        # Compute season progress for NEXT match (to store in history step)
        h_sp_next = season_match_count[h_season_key] / 38.0
        a_sp_next = season_match_count[a_season_key] / 38.0

        # Update rolling goal buffers
        goals_scored_buf[ht].append(float(fthg))
        goals_conceded_buf[ht].append(float(ftag))
        goals_scored_buf[at].append(float(ftag))
        goals_conceded_buf[at].append(float(fthg))

        # Rolling 5-match avg goals AFTER update (used for next steps)
        h_gs5 = _rolling_avg(goals_scored_buf[ht])
        h_gc5 = _rolling_avg(goals_conceded_buf[ht])
        a_gs5 = _rolling_avg(goals_scored_buf[at])
        a_gc5 = _rolling_avg(goals_conceded_buf[at])

        team_history[ht].append({
            "date":                   dt,
            "result":                 float(ht_result),
            "goals_scored":           float(fthg),
            "goals_conceded":         float(ftag),
            "shots_on_target":        float(hst_val),
            "corners":                float(hc_val),
            "was_home":               1.0,
            "elo_normalized":         _elo_normalize(elo[ht]),   # post-update ELO
            "odds_home_implied":      float(odds_home_implied),
            "league_draw_rate":       float(league_draw_rate),
            "season_progress":        float(h_sp_next),
            "goals_scored_rolling5":  float(h_gs5),
            "goals_conceded_rolling5": float(h_gc5),
        })
        team_history[at].append({
            "date":                   dt,
            "result":                 float(at_result),
            "goals_scored":           float(ftag),
            "goals_conceded":         float(fthg),
            "shots_on_target":        float(ast_val),
            "corners":                float(ac_val),
            "was_home":               0.0,
            "elo_normalized":         _elo_normalize(elo[at]),   # post-update ELO
            "odds_home_implied":      float(odds_home_implied),
            "league_draw_rate":       float(league_draw_rate),
            "season_progress":        float(a_sp_next),
            "goals_scored_rolling5":  float(a_gs5),
            "goals_conceded_rolling5": float(a_gc5),
        })

    X       = np.stack(X_list,     axis=0).astype(np.float32)  # (M, 2, N_SEQ, 14)
    y       = np.array(y_list,     dtype=np.int64)              # (M,)
    indices = np.array(index_list, dtype=np.int64)              # (M,)

    print(f"Done.  X shape: {X.shape}  y shape: {y.shape}")
    return X, y, indices, sorted(seasons_seen)


# ── Main ──────────────────────────────────────────────────────────────────────
def main():
    print("=== Building sequence data for LSTM training ===\n")
    df_all = load_all_csvs()
    if df_all.empty:
        print("ERROR: No match data loaded.  Check historical_data/ directory.")
        return

    X, y, indices, seasons = build_sequences(df_all)

    # ── Save arrays ───────────────────────────────────────────────────────────
    np.save(OUT_X,       X)
    np.save(OUT_Y,       y)
    np.save(OUT_INDICES, indices)
    print(f"\nSaved  sequence_X.npy       -> {OUT_X}  {X.shape}")
    print(f"Saved  sequence_y.npy       -> {OUT_Y}  {y.shape}")
    print(f"Saved  sequence_indices.npy -> {OUT_INDICES}  {indices.shape}")

    # ── Metadata ──────────────────────────────────────────────────────────────
    meta = {
        "n_matches":     int(len(y)),
        "n_seq":         N_SEQ,
        "n_features":    N_FEATURES,
        "feature_names": FEATURE_NAMES,
        "seasons":       seasons,
        "axis_layout":   {
            "0": "match index",
            "1": "team (0=home, 1=away)",
            "2": f"sequence step (0=oldest, {N_SEQ-1}=most recent)",
            "3": "feature",
        },
        "outcome_encoding": {"0": "Home Win", "1": "Draw", "2": "Away Win"},
        "built_at": datetime.utcnow().isoformat() + "Z",
    }
    with open(OUT_META, "w") as fh:
        json.dump(meta, fh, indent=2)
    print(f"Saved  sequence_meta.json   -> {OUT_META}")

    # ── Quick sanity report ───────────────────────────────────────────────────
    total = len(y)
    for label, name in [(0, "Home Win"), (1, "Draw"), (2, "Away Win")]:
        count = int((y == label).sum())
        print(f"  {name:10s}: {count:7,d}  ({100*count/total:.1f}%)")

    print(f"\nFeature ranges (across all sequences, both teams):")
    X_flat = X.reshape(-1, N_FEATURES)
    for i, fname in enumerate(FEATURE_NAMES):
        col = X_flat[:, i]
        nz  = col[col != 0]
        print(f"  {fname:28s}  min={col.min():.3f}  max={col.max():.3f}"
              f"  mean={nz.mean() if len(nz) else 0.0:.3f} (non-zero)")

    print("\nDone.  Now run:  python ai/training/train_lstm.py")


if __name__ == "__main__":
    main()
