"""
Build historical_features.csv from raw football-data.co.uk CSV files.
Processes ~100+ CSV files spanning 2014/15 – 2024/25.

Run:  python ai/training/build_historical_features.py
Output: ai/historical_data/historical_features.csv
"""

import os
import glob
import warnings
import numpy as np
import pandas as pd
from collections import defaultdict, deque

warnings.filterwarnings("ignore")

HIST_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "historical_data")
OUTPUT   = os.path.join(HIST_DIR, "historical_features.csv")

# Division → numeric league_id (API-Football IDs where known)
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

# Expected draw / home-win rate per division (used when fewer than 20 season matches recorded)
DIV_DRAW_RATE = {
    39: 0.24, 40: 0.27, 78: 0.25, 135: 0.28,
    140: 0.25, 61: 0.26, 144: 0.29, 88: 0.26,
}
DIV_HOME_WIN_RATE = {
    39: 0.45, 40: 0.44, 78: 0.46, 135: 0.44,
    140: 0.46, 61: 0.45, 144: 0.45, 88: 0.47,
}

ELO_DEFAULT = 1500.0
ELO_K       = 32.0
FORM_N      = 5
CURRENT_YEAR = 2024   # most-recent complete season (2024/25 → weight 1.0)

# Pi-rating constants (Constantinou-style attack/defence EMA split)
PI_DEFAULT = 1.35     # global average goals per game
PI_ALPHA   = 0.20     # EMA smoothing factor


# ──────────────────────────────────────────────────────────────────────────────
# CSV LOADING
# ──────────────────────────────────────────────────────────────────────────────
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


def load_all_csvs():
    paths = sorted(glob.glob(os.path.join(HIST_DIR, "*.csv")))
    print(f"Found {len(paths)} CSV files in {HIST_DIR}")
    rows = []
    for path in paths:
        fname = os.path.basename(path)
        # derive div and season from filename, e.g. E0_1415.csv
        parts = fname.replace(".csv", "").split("_")
        if len(parts) != 2:
            continue
        div = parts[0]
        season_tag = parts[1]  # e.g. "1415"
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
                "date":         dt,
                "div":          div,
                "league_id":    DIV_TO_LEAGUE_ID.get(div, 0),
                "season":       season_start,
                "home":         ht,
                "away":         at,
                "fthg":         int(fthg),
                "ftag":         int(ftag),
                "ftr":          ftr,
                "hs":           _get_col(r, "HS"),
                "as_":          _get_col(r, "AS"),
                "hst":          _get_col(r, "HST"),
                "ast":          _get_col(r, "AST"),
                "hc":           _get_col(r, "HC"),
                "ac":           _get_col(r, "AC"),
                "b365h":        _get_col(r, "B365H", "WHH", "PSH"),
                "b365d":        _get_col(r, "B365D", "WHD", "PSD"),
                "b365a":        _get_col(r, "B365A", "WHA", "PSA"),
                "ref":          str(r.get("REFEREE", r.get("REF", ""))).strip(),
            })

    df_all = pd.DataFrame(rows).sort_values("date").reset_index(drop=True)
    print(f"Loaded {len(df_all)} valid match rows across {df_all['div'].nunique()} divisions")
    return df_all


# ──────────────────────────────────────────────────────────────────────────────
# ELO
# ──────────────────────────────────────────────────────────────────────────────
def _elo_expected(ra, rb):
    return 1.0 / (1.0 + 10 ** ((rb - ra) / 400.0))


# ──────────────────────────────────────────────────────────────────────────────
# ODDS → IMPLIED PROBABILITIES
# ──────────────────────────────────────────────────────────────────────────────
def _odds_features(b365h, b365d, b365a):
    try:
        ph = 1.0 / b365h
        pd_ = 1.0 / b365d
        pa = 1.0 / b365a
        total = ph + pd_ + pa
        if total <= 0:
            raise ValueError
        ph /= total; pd_ /= total; pa /= total
        log_ratio      = float(np.log(ph / max(pa, 1e-6)))
        is_fav         = 1 if ph > pa else 0
        fav_strength   = abs(ph - pa)
        draw_signal    = pd_ - 0.27
        home_edge      = ph - 1/3
        return ph, pd_, pa, log_ratio, is_fav, fav_strength, draw_signal, home_edge, 1
    except Exception:
        return 0.45, 0.27, 0.28, 0.0, 1, 0.17, 0.0, 0.12, 0


# ──────────────────────────────────────────────────────────────────────────────
# SEASON WEIGHT
# ──────────────────────────────────────────────────────────────────────────────
def _season_weight(season_year):
    years_ago = CURRENT_YEAR - season_year
    return max(0.30, 0.85 ** years_ago)


# ──────────────────────────────────────────────────────────────────────────────
# MAIN BUILD
# ──────────────────────────────────────────────────────────────────────────────
def build_features(df_all):
    # Rolling-window state (per team, cross-season)
    elo       = defaultdict(lambda: ELO_DEFAULT)
    form_buf  = defaultdict(lambda: deque(maxlen=FORM_N))   # {team: deque of {w,d,l,gf,ga,hs,as_,hst,ast,hc,ac}}
    home_buf  = defaultdict(lambda: deque(maxlen=FORM_N))   # home-only matches
    away_buf  = defaultdict(lambda: deque(maxlen=FORM_N))   # away-only matches
    h2h_buf   = defaultdict(list)                            # {(h,a): list of ftr}
    last_date = {}                                           # team → last match date

    # xG per-match rolling buffer (all venues, maxlen=10 covers 3/5/10 windows)
    xg_buf = defaultdict(lambda: deque(maxlen=10))

    # Pi-ratings: separate attack / defence EMA per team
    pi_attack  = defaultdict(lambda: PI_DEFAULT)
    pi_defence = defaultdict(lambda: PI_DEFAULT)

    # EWM form: exponentially weighted points-per-game (alpha=0.3 — recency weighted)
    EWM_ALPHA = 0.30
    ewm_pts = defaultdict(lambda: 1.0)   # neutral start (between 0 and 3)

    # Referee tendency tracker
    ref_stats = defaultdict(lambda: {"n": 0, "d": 0, "h": 0})   # {ref: {n,d,h}}
    REF_MIN_MATCHES = 10   # minimum matches before trusting rate

    # Season progress: match count per team per (div, season)
    team_season_matches = defaultdict(int)   # {(team, div, season): count}

    # League-level home win running average (for venue advantage delta)
    league_hw = defaultdict(lambda: {"n": 0, "h": 0})   # {league_id: {n, h}}

    # Season standings within each (div, season)
    standings = defaultdict(lambda: defaultdict(lambda: {"p":0,"w":0,"d":0,"l":0,"gf":0,"ga":0}))

    feature_rows = []

    for _, row in df_all.iterrows():
        ht, at = row["home"], row["away"]
        fthg, ftag, ftr = row["fthg"], row["ftag"], row["ftr"]
        div, season      = row["div"], row["season"]
        lid              = row["league_id"]
        dt               = row["date"]

        # ── Snapshot: features BEFORE this match ─────────────────────────────

        # ELO
        elo_h = elo[ht]; elo_a = elo[at]
        elo_diff = elo_h - elo_a

        # Form (last 5 any venue)
        def form_stats(buf):
            if not buf:
                return 0,0,0,0, 0.0,0.0,0.0
            w = sum(1 for m in buf if m["r"]=="W")
            d = sum(1 for m in buf if m["r"]=="D")
            l = sum(1 for m in buf if m["r"]=="L")
            pts = w*3 + d
            gf  = np.mean([m["gf"] for m in buf])
            gc  = np.mean([m["gc"] for m in buf])
            gd  = gf - gc
            return w,d,l,pts, gf,gc,gd

        hw,hd,hl,hpts,hgf,hgc,hgd = form_stats(form_buf[ht])
        aw,ad,al,apts,agf,agc,agd = form_stats(form_buf[at])

        # Shot averages (last 5 matches with shot data)
        def shot_avgs(buf):
            shots=[]; sot=[]; corn=[]
            for m in buf:
                if not np.isnan(m.get("hs",np.nan)): shots.append(m["hs"])
                if not np.isnan(m.get("hst",np.nan)): sot.append(m["hst"])
                if not np.isnan(m.get("hc",np.nan)): corn.append(m["hc"])
            return (np.mean(shots) if shots else 0.0,
                    np.mean(sot)   if sot   else 0.0,
                    np.mean(corn)  if corn  else 0.0)

        # For home team: shots AS home (home_buf), shots AS away (away_buf)
        h_shots_avg, h_sot_avg, h_corn_avg = shot_avgs(
            [{"hs": m["gf_shots"], "hst": m["gf_sot"], "hc": m["corners"]} for m in home_buf[ht]]
        )
        a_shots_avg, a_sot_avg, a_corn_avg = shot_avgs(
            [{"hs": m["gf_shots"], "hst": m["gf_sot"], "hc": m["corners"]} for m in away_buf[at]]
        )

        sot_diff = h_sot_avg - a_sot_avg
        h_xg = h_sot_avg * 0.15 + max(0, h_shots_avg - h_sot_avg) * 0.05
        a_xg = a_sot_avg * 0.15 + max(0, a_shots_avg - a_sot_avg) * 0.05
        xg_diff = h_xg - a_xg

        # Venue form (home team at home)
        def venue_form(buf):
            if not buf: return 0,0,0,0, 0.0,0.0
            w = sum(1 for m in buf if m["r"]=="W")
            d = sum(1 for m in buf if m["r"]=="D")
            l = sum(1 for m in buf if m["r"]=="L")
            pts = w*3+d
            gsa = np.mean([m["gf"] for m in buf])
            gca = np.mean([m["gc"] for m in buf])
            return w,d,l,pts,gsa,gca

        hvw,hvd,hvl,hvpts,hvgsa,hvgca = venue_form(home_buf[ht])
        avw,avd,avl,avpts,avgsa,avgca = venue_form(away_buf[at])

        # H2H (last 10 encounters regardless of venue direction)
        pair_key = tuple(sorted([ht, at]))
        h2h_list = h2h_buf[pair_key][-10:]
        if h2h_list:
            h2h_total = len(h2h_list)
            h2h_hw    = sum(1 for r,h,a in h2h_list if (r=="H" and h==ht) or (r=="A" and a==ht))
            h2h_d     = sum(1 for r,_,_ in h2h_list if r=="D")
            h2h_aw    = h2h_total - h2h_hw - h2h_d
            h2h_home_rate = h2h_hw / h2h_total
            h2h_draw_rate = h2h_d  / h2h_total
            h2h_away_rate = h2h_aw / h2h_total
        else:
            h2h_total = h2h_home_rate = h2h_draw_rate = h2h_away_rate = 0

        # Season standings snapshot
        ss = standings[(div, season)]
        def _standing(team):
            s = ss.get(team)
            if not s or s["p"] == 0:
                return 0,0,0.0, 0.0, 0.0
            pts     = s["w"]*3 + s["d"]
            gd      = s["gf"] - s["ga"]
            win_rt  = s["w"] / s["p"]
            # Form score: pts / (games * 3) capped 0-1
            form_sc = pts / max(s["p"]*3, 1)
            return s["p"], pts, float(gd), float(win_rt), float(form_sc)

        # Rank all teams in this div/season by pts desc, GD desc
        rank_map = {}
        if ss:
            sorted_teams = sorted(
                ss.items(),
                key=lambda kv: (kv[1]["w"]*3 + kv[1]["d"], kv[1]["gf"]-kv[1]["ga"]),
                reverse=True
            )
            rank_map = {t: i+1 for i, (t,_) in enumerate(sorted_teams)}

        h_played, h_pts, h_gd, h_winrt, h_formscore = _standing(ht)
        a_played, a_pts, a_gd, a_winrt, a_formscore = _standing(at)
        h_rank = rank_map.get(ht, 0)
        a_rank = rank_map.get(at, 0)

        has_standings = 1 if (h_played > 0 and a_played > 0) else 0

        # Rest days
        h_rest = (dt - last_date[ht]).days if ht in last_date else 7
        a_rest = (dt - last_date[at]).days if at in last_date else 7
        h_rest = min(h_rest, 30); a_rest = min(a_rest, 30)

        # xG rolling windows (3 and 10 match — 5-match comes from existing home/away_buf)
        def _xg_window(buf, n):
            data = list(buf)[-n:]
            return float(np.mean(data)) if data else 0.0

        h_xg_r3  = _xg_window(xg_buf[ht], 3)
        h_xg_r10 = _xg_window(xg_buf[ht], 10)
        a_xg_r3  = _xg_window(xg_buf[at], 3)
        a_xg_r10 = _xg_window(xg_buf[at], 10)

        # Pi-ratings snapshot: attack strength minus opponent's defence
        pi_h = pi_attack[ht] - pi_defence[at]
        pi_a = pi_attack[at] - pi_defence[ht]

        # EWM form (snapshot before this match)
        h_ewm = ewm_pts[ht]
        a_ewm = ewm_pts[at]

        # Season progress: how far through the season (0=start, 1=end)
        h_matches = team_season_matches[(ht, div, season)]
        a_matches = team_season_matches[(at, div, season)]
        season_progress = min(max(h_matches, a_matches) / 38.0, 1.0)

        # Referee draw tendency
        ref = str(row["ref"]).strip() if "ref" in row.index else ""
        rs = ref_stats[ref]
        if rs["n"] >= REF_MIN_MATCHES:
            ref_draw_rate = rs["d"] / rs["n"]
        else:
            ref_draw_rate = DIV_DRAW_RATE.get(lid, 0.27)

        # Venue advantage delta (team home win rate vs league average)
        total_home_games = hvw + hvd + hvl
        h_home_wr = hvw / max(total_home_games, 1)
        total_away_games = avw + avd + avl
        a_away_wr = avw / max(total_away_games, 1)
        league_avg_hw   = DIV_HOME_WIN_RATE.get(lid, 0.45)
        league_avg_aw   = 1.0 - league_avg_hw - DIV_DRAW_RATE.get(lid, 0.27)
        home_venue_adv  = round(h_home_wr - league_avg_hw, 3)
        away_venue_adv  = round(a_away_wr - league_avg_aw, 3)

        # Odds
        (op_h, op_d, op_a,
         log_ratio, is_fav, fav_str, draw_sig, home_edge, has_odds) = _odds_features(
            row["b365h"], row["b365d"], row["b365a"]
        )

        # League rates (full-season priors as defaults)
        league_draw_rate     = DIV_DRAW_RATE.get(lid, 0.27)
        league_home_win_rate = DIV_HOME_WIN_RATE.get(lid, 0.45)

        # Target
        outcome = 0 if ftr == "H" else (1 if ftr == "D" else 2)

        feature_rows.append({
            # Match identity (used for Understat xG merge and DL feature building)
            "date": dt.strftime("%Y-%m-%d"), "home": ht, "away": at, "season": season,
            # ELO
            "elo_home": round(elo_h, 1), "elo_away": round(elo_a, 1), "elo_diff": round(elo_diff, 1),
            # Home form
            "home_form_wins": hw, "home_form_draws": hd, "home_form_losses": hl,
            "home_form_points": hpts,
            "home_goals_scored_avg": round(float(hgf), 3),
            "home_goals_conceded_avg": round(float(hgc), 3),
            "home_goal_diff_avg": round(float(hgd), 3),
            # Home standings
            "home_rank": h_rank, "home_points": h_pts,
            "home_goal_diff": h_gd, "home_win_rate": round(h_winrt, 3),
            "home_form_score": round(h_formscore, 3),
            # Away form
            "away_form_wins": aw, "away_form_draws": ad, "away_form_losses": al,
            "away_form_points": apts,
            "away_goals_scored_avg": round(float(agf), 3),
            "away_goals_conceded_avg": round(float(agc), 3),
            "away_goal_diff_avg": round(float(agd), 3),
            # Away standings
            "away_rank": a_rank, "away_points": a_pts,
            "away_goal_diff": a_gd, "away_win_rate": round(a_winrt, 3),
            "away_form_score": round(a_formscore, 3),
            # Differentials
            "rank_diff": h_rank - a_rank, "points_diff": h_pts - a_pts,
            "form_points_diff": hpts - apts,
            "goal_diff_diff": h_gd - a_gd,
            # H2H
            "h2h_home_rate": round(h2h_home_rate, 3), "h2h_draw_rate": round(h2h_draw_rate, 3),
            "h2h_away_rate": round(h2h_away_rate, 3), "h2h_total": h2h_total,
            # Venue form home
            "home_venue_wins": hvw, "home_venue_draws": hvd, "home_venue_losses": hvl,
            "home_venue_pts": hvpts,
            "home_venue_gsa": round(float(hvgsa), 3), "home_venue_gca": round(float(hvgca), 3),
            # Venue form away
            "away_venue_wins": avw, "away_venue_draws": avd, "away_venue_losses": avl,
            "away_venue_pts": avpts,
            "away_venue_gsa": round(float(avgsa), 3), "away_venue_gca": round(float(avgca), 3),
            # Shot averages
            "home_sot_avg": round(h_sot_avg, 3), "away_sot_avg": round(a_sot_avg, 3),
            "home_shots_avg": round(h_shots_avg, 3), "away_shots_avg": round(a_shots_avg, 3),
            "home_corners_avg": round(h_corn_avg, 3), "away_corners_avg": round(a_corn_avg, 3),
            "sot_diff": round(sot_diff, 3),
            # xG approximation
            "home_xg_approx": round(h_xg, 3), "away_xg_approx": round(a_xg, 3),
            "xg_diff": round(xg_diff, 3),
            # xG rolling windows (3 and 10 match)
            "home_xg_r3":  round(h_xg_r3, 3),  "away_xg_r3":  round(a_xg_r3, 3),
            "xg_diff_r3":  round(h_xg_r3 - a_xg_r3, 3),
            "home_xg_r10": round(h_xg_r10, 3), "away_xg_r10": round(a_xg_r10, 3),
            "xg_diff_r10": round(h_xg_r10 - a_xg_r10, 3),
            # Pi-ratings (separate attack/defence EMA)
            "pi_home": round(pi_h, 3), "pi_away": round(pi_a, 3),
            "pi_diff": round(pi_h - pi_a, 3),
            # EWM recency-weighted form
            "home_ewm_pts": round(h_ewm, 3), "away_ewm_pts": round(a_ewm, 3),
            "ewm_pts_diff": round(h_ewm - a_ewm, 3),
            # Season progress (0=start, 1=end)
            "season_progress": round(season_progress, 3),
            # Referee draw tendency
            "ref_draw_rate": round(ref_draw_rate, 3),
            # Venue advantage delta vs league average
            "home_venue_adv": home_venue_adv, "away_venue_adv": away_venue_adv,
            # Injury (not available historically)
            "home_injury_impact": 0.0, "away_injury_impact": 0.0, "injury_impact_diff": 0.0,
            # Rest days
            "home_rest_days": h_rest, "away_rest_days": a_rest,
            "rest_diff": h_rest - a_rest,
            # Odds
            "odds_home_prob": round(op_h, 4), "odds_draw_prob": round(op_d, 4),
            "odds_away_prob": round(op_a, 4), "has_odds": has_odds,
            # Derived odds features
            "log_odds_ratio": round(log_ratio, 4),
            "is_home_fav": is_fav, "favorite_strength": round(fav_str, 4),
            "draw_mkt_signal": round(draw_sig, 4), "odds_home_edge": round(home_edge, 4),
            # Derived signal (placeholders; recomputed at train time)
            "home_pts_per_game": 0.0, "away_pts_per_game": 0.0, "pts_per_game_diff": 0.0,
            "home_attack_pressure": 0.0, "away_attack_pressure": 0.0, "attack_pressure_diff": 0.0,
            "draw_likelihood": 0.0, "elo_gap": 0.0,
            # League
            "has_standings_data": has_standings,
            "league_id": lid,
            "league_draw_rate": league_draw_rate,
            "league_home_win_rate": league_home_win_rate,
            # Meta
            "season_weight": round(_season_weight(season), 4),
            # Target
            "outcome": outcome,
        })

        # ── Update state AFTER recording snapshot ─────────────────────────────

        # ELO update
        exp_h    = _elo_expected(elo_h, elo_a)
        actual_h = 1.0 if ftr == "H" else (0.5 if ftr == "D" else 0.0)
        delta    = ELO_K * (actual_h - exp_h)
        elo[ht] += delta; elo[at] -= delta

        # Form buffers
        ht_r = "W" if ftr=="H" else ("D" if ftr=="D" else "L")
        at_r = "W" if ftr=="A" else ("D" if ftr=="D" else "L")

        hs_val  = row["hs"]  if not np.isnan(row["hs"])  else 0.0
        as_val  = row["as_"] if not np.isnan(row["as_"]) else 0.0
        hst_val = row["hst"] if not np.isnan(row["hst"]) else 0.0
        ast_val = row["ast"] if not np.isnan(row["ast"]) else 0.0
        hc_val  = row["hc"]  if not np.isnan(row["hc"])  else 0.0
        ac_val  = row["ac"]  if not np.isnan(row["ac"])  else 0.0

        form_buf[ht].append({"r": ht_r, "gf": fthg, "gc": ftag})
        form_buf[at].append({"r": at_r, "gf": ftag, "gc": fthg})

        # Venue-specific buffers (store shots from scoring team's perspective)
        home_buf[ht].append({"r": ht_r, "gf": fthg, "gc": ftag,
                              "gf_shots": hs_val, "gf_sot": hst_val, "corners": hc_val})
        away_buf[at].append({"r": at_r, "gf": ftag, "gc": fthg,
                              "gf_shots": as_val, "gf_sot": ast_val, "corners": ac_val})

        # H2H
        h2h_buf[pair_key].append((ftr, ht, at))

        # Last match date
        last_date[ht] = dt; last_date[at] = dt

        # xG buffer update: per-match xG for both teams (all venues)
        h_xg_match = hst_val * 0.15 + max(0.0, hs_val - hst_val) * 0.05
        a_xg_match = ast_val * 0.15 + max(0.0, as_val - ast_val) * 0.05
        xg_buf[ht].append(h_xg_match)
        xg_buf[at].append(a_xg_match)

        # Pi-rating EMA update (separate attack and defence)
        pi_attack[ht]  = (1 - PI_ALPHA) * pi_attack[ht]  + PI_ALPHA * fthg
        pi_defence[ht] = (1 - PI_ALPHA) * pi_defence[ht] + PI_ALPHA * ftag
        pi_attack[at]  = (1 - PI_ALPHA) * pi_attack[at]  + PI_ALPHA * ftag
        pi_defence[at] = (1 - PI_ALPHA) * pi_defence[at] + PI_ALPHA * fthg

        # EWM pts update
        ht_pts = 3 if ftr == "H" else (1 if ftr == "D" else 0)
        at_pts = 3 if ftr == "A" else (1 if ftr == "D" else 0)
        ewm_pts[ht] = (1 - EWM_ALPHA) * ewm_pts[ht] + EWM_ALPHA * ht_pts
        ewm_pts[at] = (1 - EWM_ALPHA) * ewm_pts[at] + EWM_ALPHA * at_pts

        # Referee stats update
        ref = str(row["ref"]).strip() if "ref" in row.index else ""
        if ref:
            ref_stats[ref]["n"] += 1
            if ftr == "D": ref_stats[ref]["d"] += 1
            if ftr == "H": ref_stats[ref]["h"] += 1

        # Season progress update
        team_season_matches[(ht, div, season)] += 1
        team_season_matches[(at, div, season)] += 1

        # League home win tracker
        league_hw[lid]["n"] += 1
        if ftr == "H": league_hw[lid]["h"] += 1

        # Season standings
        s_ht = standings[(div, season)][ht]
        s_ht["p"] += 1; s_ht["gf"] += fthg; s_ht["ga"] += ftag
        if ftr == "H": s_ht["w"] += 1
        elif ftr == "D": s_ht["d"] += 1
        else: s_ht["l"] += 1

        s_at = standings[(div, season)][at]
        s_at["p"] += 1; s_at["gf"] += ftag; s_at["ga"] += fthg
        if ftr == "A": s_at["w"] += 1
        elif ftr == "D": s_at["d"] += 1
        else: s_at["l"] += 1

    return pd.DataFrame(feature_rows)


def main():
    print("=== Building historical_features.csv ===")
    df_all = load_all_csvs()
    if df_all.empty:
        print("ERROR: No match data loaded. Check historical_data/ directory.")
        return

    print(f"\nProcessing {len(df_all):,} matches...")
    features_df = build_features(df_all)

    features_df.to_csv(OUTPUT, index=False)
    print(f"\nSaved {len(features_df):,} rows -> {OUTPUT}")

    # Quick sanity check
    oc = features_df["outcome"].value_counts().sort_index()
    total = len(features_df)
    print(f"\nOutcome distribution:")
    print(f"  Home Win (0): {oc.get(0,0):6d}  ({100*oc.get(0,0)/total:.1f}%)")
    print(f"  Draw    (1): {oc.get(1,0):6d}  ({100*oc.get(1,0)/total:.1f}%)")
    print(f"  Away Win(2): {oc.get(2,0):6d}  ({100*oc.get(2,0)/total:.1f}%)")
    print(f"\nFeature columns: {len(features_df.columns)-2} (excl. outcome, season_weight)")
    print(f"  Null %: {features_df.isnull().mean().max()*100:.1f}% max across any column")
    print("\nDone. Now run: python ai/training/train_models.py")


if __name__ == "__main__":
    main()
