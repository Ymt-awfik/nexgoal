"""
In-Match (Live) Prediction Model — Training Script v2
======================================================
Key upgrades vs v1:
  1. Multi-point snapshots: 6 time slices per match (t=0,20,45,65,80,90)
     → tripled training data, model now learns time-aware behaviour
  2. New derived features (20 total, was 12):
       minutes_remaining  — how much time is left
       score_urgency      — goal deficit / time remaining (how decisive the score is)
       home_winning/away_winning/is_level — explicit score-state flags
       home_goals_rate/away_goals_rate    — goals per unit time
       attack_pressure    — sot_diff × time remaining (dominance + urgency)
  3. Season weights: exponential decay (0.85^years_ago, min 0.30)
     → recent seasons weighted more during training
  4. Combined sample weight: class_balance × season_decay

Training data source: football-data.co.uk raw CSVs (same 132 files as match predictor)
Stats available: full-game HS/AS/HST/AST/HC/AC/HY/AY/HR/AR + half-time goals HTHG/HTAG
"""

import os, sys, json, glob, joblib, math

# Ensure UTF-8 stdout on Windows to avoid cp1252 encoding errors
if sys.platform == "win32" and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import numpy as np
import pandas as pd

from sklearn.model_selection     import train_test_split
from sklearn.ensemble            import GradientBoostingClassifier
from sklearn.linear_model        import LogisticRegression
from sklearn.pipeline            import Pipeline
from sklearn.preprocessing       import StandardScaler
from sklearn.metrics             import accuracy_score, f1_score, classification_report
from sklearn.utils.class_weight  import compute_sample_weight

try:
    import xgboost as xgb
    XGBOOST_AVAILABLE = True
except ImportError:
    XGBOOST_AVAILABLE = False

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import MODEL_DIR

RAW_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "historical_data"
)

LATEST_YEAR = 2024   # 2024/25 season gets weight 1.0

# ── Feature list ──────────────────────────────────────────────────────────────
LIVE_FEATURES = [
    # Score state
    "home_goals",
    "away_goals",
    "goal_diff",
    "home_winning",       # 1 if home leads, else 0
    "away_winning",       # 1 if away leads, else 0
    "is_level",           # 1 if score is level, else 0
    # Time
    "elapsed_pct",        # fraction of 90 min played (0-1)
    "minutes_remaining",  # (1 - elapsed_pct) * 90
    "score_urgency",      # abs(goal_diff) / max(0.1, 1-elapsed_pct)
    # Shot dominance
    "shots_diff",         # home_shots - away_shots
    "sot_diff",           # home_sot - away_sot
    "attack_pressure",    # sot_diff * (1 - elapsed_pct)  — urgency-weighted dominance
    # Territory
    "corners_diff",
    # Discipline
    "cards_diff",
    "red_diff",
    # Goal rates (goals per unit of elapsed time)
    "home_goals_rate",
    "away_goals_rate",
    # Pre-match bookmaker probabilities (context)
    "pre_home_prob",
    "pre_draw_prob",
    "pre_away_prob",
    # 10-minute momentum window — shots/corners in the last 10 min bucket
    # Approximated in training as (10/90) × full_game_stats; filled from Redis snapshots live
    "home_momentum_shots",
    "away_momentum_shots",
    "home_momentum_sot",
    "away_momentum_sot",
    "home_momentum_corners",
    "away_momentum_corners",
    "momentum_pressure",  # home_momentum_sot - away_momentum_sot
    "has_momentum_data",
]

OUTCOME_MAP    = {"H": 0, "D": 1, "A": 2}
OUTCOME_LABELS = ["Home Win", "Draw", "Away Win"]


def _safe_float(val, default=0.0):
    try:
        v = float(val)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default


def _odds_to_prob(odds):
    o = _safe_float(odds, 0.0)
    return 1.0 / o if o > 1.0 else 0.0


def _season_weight(season_code: str) -> float:
    """'2425' → 2024 → 0.85^0 = 1.0;  '1415' → 2014 → 0.85^10 ≈ 0.197 → capped 0.30"""
    try:
        start_year = int("20" + season_code[:2])
    except (ValueError, IndexError):
        return 1.0
    years_ago = max(0, LATEST_YEAR - start_year)
    return round(max(0.30, 0.85 ** years_ago), 4)


def _snapshot_features(
    home_g: float, away_g: float, elapsed_pct: float,
    shots_d: float, sot_d: float, corners_d: float,
    cards_d: float, red_d: float,
    p_h: float, p_d: float, p_a: float,
    home_shots_full: float = 0, away_shots_full: float = 0,
    home_sot_full:   float = 0, away_sot_full:   float = 0,
    home_corners_full: float = 0, away_corners_full: float = 0,
) -> dict:
    """Build the full feature vector from raw match-state values.

    Momentum features are approximated as (10/90) × full_game_stat, which
    represents the average contribution of any given 10-minute window.
    At t=0 (pre-match) momentum is 0 and has_momentum_data=0.
    """
    ep   = max(elapsed_pct, 0.001)
    mr   = (1.0 - elapsed_pct) * 90.0
    gd   = home_g - away_g
    urg  = abs(gd) / max(0.10, 1.0 - elapsed_pct)

    # 10-min momentum approximation from full-game stats
    win_frac = 10.0 / 90.0
    has_mom  = 1 if elapsed_pct > 0 else 0
    h_mom_shots   = round(home_shots_full   * win_frac, 2) if has_mom else 0
    a_mom_shots   = round(away_shots_full   * win_frac, 2) if has_mom else 0
    h_mom_sot     = round(home_sot_full     * win_frac, 2) if has_mom else 0
    a_mom_sot     = round(away_sot_full     * win_frac, 2) if has_mom else 0
    h_mom_corners = round(home_corners_full * win_frac, 2) if has_mom else 0
    a_mom_corners = round(away_corners_full * win_frac, 2) if has_mom else 0

    return {
        "home_goals":       home_g,
        "away_goals":       away_g,
        "goal_diff":        gd,
        "home_winning":     1 if gd > 0 else 0,
        "away_winning":     1 if gd < 0 else 0,
        "is_level":         1 if gd == 0 else 0,
        "elapsed_pct":      elapsed_pct,
        "minutes_remaining": mr,
        "score_urgency":    round(urg, 3),
        "shots_diff":       shots_d,
        "sot_diff":         sot_d,
        "attack_pressure":  round(sot_d * (1.0 - elapsed_pct), 3),
        "corners_diff":     corners_d,
        "cards_diff":       cards_d,
        "red_diff":         red_d,
        "home_goals_rate":  round(home_g / ep, 3),
        "away_goals_rate":  round(away_g / ep, 3),
        "pre_home_prob":    round(p_h, 4),
        "pre_draw_prob":    round(p_d, 4),
        "pre_away_prob":    round(p_a, 4),
        "home_momentum_shots":   h_mom_shots,
        "away_momentum_shots":   a_mom_shots,
        "home_momentum_sot":     h_mom_sot,
        "away_momentum_sot":     a_mom_sot,
        "home_momentum_corners": h_mom_corners,
        "away_momentum_corners": a_mom_corners,
        "momentum_pressure":     round(h_mom_sot - a_mom_sot, 2),
        "has_momentum_data":     has_mom,
    }


def load_raw_csvs():
    """
    Read all raw CSVs and return a list of match dicts with stats + season weight.
    """
    csv_files = sorted(glob.glob(os.path.join(RAW_DIR, "*.csv")))
    csv_files = [f for f in csv_files if "historical_features" not in f]
    print(f"  Found {len(csv_files)} raw CSV files")

    required = ["FTHG", "FTAG", "FTR", "HTHG", "HTAG",
                "HS", "AS", "HST", "AST", "HC", "AC",
                "HY", "AY", "HR", "AR"]
    odds_cols = ["B365H", "B365D", "B365A", "PSH", "PSD", "PSA",
                 "PSCH", "PSCD", "PSCA"]

    matches = []
    skipped = 0
    for fpath in csv_files:
        fname    = os.path.basename(fpath)
        parts    = fname.replace(".csv", "").split("_")
        sea_code = parts[1] if len(parts) >= 2 else "2425"
        sw       = _season_weight(sea_code)

        try:
            cols_to_use = lambda c: c in required or c in odds_cols
            df = pd.read_csv(fpath, usecols=cols_to_use, low_memory=False)

            missing = [c for c in required if c not in df.columns]
            if missing:
                skipped += 1
                continue

            df = df.dropna(subset=["FTR", "FTHG", "FTAG", "HTHG", "HTAG"])
            df = df[df["FTR"].isin(["H", "D", "A"])]

            for _, r in df.iterrows():
                # Pre-match odds → normalised probabilities
                p_h = _odds_to_prob(r.get("PSCH") or r.get("PSH") or r.get("B365H"))
                p_d = _odds_to_prob(r.get("PSCD") or r.get("PSD") or r.get("B365D"))
                p_a = _odds_to_prob(r.get("PSCA") or r.get("PSA") or r.get("B365A"))
                total_p = p_h + p_d + p_a
                if total_p < 0.3:
                    p_h, p_d, p_a = 0.45, 0.27, 0.28
                else:
                    p_h /= total_p; p_d /= total_p; p_a /= total_p

                matches.append({
                    "ftr":  str(r["FTR"]).strip(),
                    "fthg": int(_safe_float(r["FTHG"])),
                    "ftag": int(_safe_float(r["FTAG"])),
                    "hthg": int(_safe_float(r["HTHG"])),
                    "htag": int(_safe_float(r["HTAG"])),
                    "hs":   _safe_float(r.get("HS",  0)),
                    "as_":  _safe_float(r.get("AS",  0)),
                    "hst":  _safe_float(r.get("HST", 0)),
                    "ast":  _safe_float(r.get("AST", 0)),
                    "hc":   _safe_float(r.get("HC",  0)),
                    "ac":   _safe_float(r.get("AC",  0)),
                    "hy":   _safe_float(r.get("HY",  0)),
                    "ay":   _safe_float(r.get("AY",  0)),
                    "hr":   _safe_float(r.get("HR",  0)),
                    "ar":   _safe_float(r.get("AR",  0)),
                    "p_h":  p_h,  "p_d": p_d,  "p_a": p_a,
                    "season_weight": sw,
                })
        except Exception as e:
            print(f"    Skipping {fname}: {e}")
            skipped += 1

    print(f"  Parsed {len(matches)} matches ({skipped} files skipped)")
    return matches


def build_live_dataset(matches: list) -> pd.DataFrame:
    """
    Generate 6 time-point snapshots per match:
      t=0  (pre-match)   — no score, no stats → only pre-match odds signal
      t=20 (early)       — interpolated between kick-off and half-time
      t=45 (half-time)   — actual HTHG/HTAG goals, half of full-game stats
      t=65 (early 2H)    — interpolated between half-time and full-time
      t=80 (late)        — interpolated between half-time and full-time
      t=90 (full-time)   — actual FTHG/FTAG, full-game stats

    Goals for interpolated snapshots are floored fractions of actual half/full totals.
    Stats are scaled by elapsed fraction of 90 min.
    """
    rows = []

    for m in matches:
        if m["ftr"] not in OUTCOME_MAP:
            continue
        outcome = OUTCOME_MAP[m["ftr"]]
        sw      = m["season_weight"]

        fthg, ftag = m["fthg"], m["ftag"]
        hthg, htag = m["hthg"], m["htag"]
        # Second-half goals
        sh_hg = max(fthg - hthg, 0)
        sh_ag = max(ftag - htag, 0)

        # Full-game stats
        hs,  as_  = m["hs"],  m["as_"]
        hst, ast  = m["hst"], m["ast"]
        hc,  ac   = m["hc"],  m["ac"]
        cards_d_full = (m["hy"] + m["hr"]) - (m["ay"] + m["ar"])
        red_d_full   = m["hr"] - m["ar"]

        # Helper: stats scaled to elapsed fraction of 90 min
        def _scaled_stats(frac):
            f = min(max(frac, 0.0), 1.0)
            return (
                (hs - as_) * f,
                (hst - ast) * f,
                (hc - ac)  * f,
                cards_d_full * f,
                red_d_full * f,
            )

        # ── Define snapshots ─────────────────────────────────────────────────
        # (elapsed_minutes, home_goals, away_goals)
        snapshots = []

        # t=0: pre-match
        snapshots.append((0, 0.0, 0.0))

        # t=20: first-half interpolation  (0 → HT, fraction=20/45 of first half)
        frac_ht = 20.0 / 45.0
        h20 = math.floor(hthg * frac_ht + 0.5)
        a20 = math.floor(htag * frac_ht + 0.5)
        snapshots.append((20, float(h20), float(a20)))

        # t=45: actual half-time score
        snapshots.append((45, float(hthg), float(htag)))

        # t=65: second-half interpolation (HT → FT, 20/45 into second half)
        frac_sh = 20.0 / 45.0
        h65 = hthg + math.floor(sh_hg * frac_sh + 0.5)
        a65 = htag + math.floor(sh_ag * frac_sh + 0.5)
        snapshots.append((65, float(h65), float(a65)))

        # t=80: late-game (35/45 into second half)
        frac_sh80 = 35.0 / 45.0
        h80 = hthg + math.floor(sh_hg * frac_sh80 + 0.5)
        a80 = htag + math.floor(sh_ag * frac_sh80 + 0.5)
        snapshots.append((80, float(h80), float(a80)))

        # t=90: full-time
        snapshots.append((90, float(fthg), float(ftag)))

        for (elapsed_min, hg, ag) in snapshots:
            ep = elapsed_min / 90.0
            shots_d, sot_d, corners_d, cards_d, red_d = _scaled_stats(ep)
            feats = _snapshot_features(
                hg, ag, ep,
                shots_d, sot_d, corners_d, cards_d, red_d,
                m["p_h"], m["p_d"], m["p_a"],
                home_shots_full=hs, away_shots_full=as_,
                home_sot_full=hst, away_sot_full=ast,
                home_corners_full=hc, away_corners_full=ac,
            )
            feats["outcome"]        = outcome
            feats["season_weight"]  = sw
            rows.append(feats)

    return pd.DataFrame(rows)


def train_live_predictor():
    print("\n=== Training In-Match (Live) Prediction Model v2 ===")

    print("\nStep 1: Loading raw CSVs...")
    matches = load_raw_csvs()

    print("\nStep 2: Building multi-point snapshot dataset...")
    df = build_live_dataset(matches)
    print(f"  Snapshots generated: {len(df)} ({len(matches)} matches x 6 time points)")

    counts = df["outcome"].value_counts().sort_index()
    total  = len(df)
    print(f"  Class distribution: "
          f"HW={counts.get(0,0)}({100*counts.get(0,0)//total}%)  "
          f"D={counts.get(1,0)}({100*counts.get(1,0)//total}%)  "
          f"AW={counts.get(2,0)}({100*counts.get(2,0)//total}%)")

    X  = df[LIVE_FEATURES].fillna(0).values
    y  = df["outcome"].values
    sw = df["season_weight"].fillna(1.0).values

    X_train, X_test, y_train, y_test, sw_train, _ = train_test_split(
        X, y, sw, test_size=0.20, random_state=42, stratify=y
    )

    # Combined weights: class balance × season decay
    class_w  = compute_sample_weight("balanced", y_train)
    final_sw = class_w * sw_train

    print(f"\nStep 3: Training models...")

    best_model = None
    best_f1    = 0.0
    best_name  = "none"
    best_pred  = None

    # ── XGBoost (preferred — captures non-linear time×score interactions) ────
    if XGBOOST_AVAILABLE:
        n = len(X_train)
        xgb_clf = xgb.XGBClassifier(
            n_estimators=500 if n > 50000 else 300,
            max_depth=5,
            learning_rate=0.03 if n > 50000 else 0.05,
            subsample=0.8,
            colsample_bytree=0.75,
            min_child_weight=3,
            gamma=0.05,
            reg_alpha=0.1,
            reg_lambda=1.0,
            eval_metric="mlogloss",
            random_state=42,
            n_jobs=-1,
        )
        xgb_clf.fit(X_train, y_train, sample_weight=final_sw)
        y_pred_xgb = xgb_clf.predict(X_test)
        f1mac_xgb  = f1_score(y_test, y_pred_xgb, average="macro")
        acc_xgb    = accuracy_score(y_test, y_pred_xgb)

        print(f"\n  [XGBoost + season_weight x class_weight]")
        print(f"    Accuracy: {acc_xgb:.4f}   Macro F1: {f1mac_xgb:.4f}")
        print(classification_report(y_test, y_pred_xgb,
                                    target_names=OUTCOME_LABELS, zero_division=0))

        best_model = xgb_clf
        best_f1    = f1mac_xgb
        best_name  = "XGBoost"
        best_pred  = y_pred_xgb

    # ── Logistic Regression (fallback / comparison) ──────────────────────────
    lr_pipe = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(
            C=1.0, class_weight="balanced",
            solver="lbfgs", max_iter=1000, random_state=42,
        )),
    ])
    lr_pipe.fit(X_train, y_train)
    y_pred_lr = lr_pipe.predict(X_test)
    f1mac_lr  = f1_score(y_test, y_pred_lr, average="macro")
    acc_lr    = accuracy_score(y_test, y_pred_lr)

    print(f"\n  [LogisticRegression]")
    print(f"    Accuracy: {acc_lr:.4f}   Macro F1: {f1mac_lr:.4f}")

    if f1mac_lr > best_f1:
        best_model = lr_pipe
        best_f1    = f1mac_lr
        best_name  = "LogisticRegression"
        best_pred  = y_pred_lr

    print(f"\n  >> Best model: {best_name}  (Macro F1 = {best_f1:.4f})")
    print(f"  (Expected range for in-match prediction: 0.55-0.75)")
    print(f"  (Half-time F1 ~0.65, late-game F1 ~0.80+ thanks to score dominance)")

    acc_final = accuracy_score(y_test, best_pred)
    f1_final  = f1_score(y_test, best_pred, average="macro")

    meta = {
        "model_type":    best_name,
        "features":      LIVE_FEATURES,
        "classes":       OUTCOME_LABELS,
        "train_samples": int(len(X_train)),
        "test_samples":  int(len(X_test)),
        "matches_used":  len(matches),
        "snapshots_per_match": 6,
        "accuracy":      round(float(acc_final), 4),
        "f1_macro":      round(float(f1_final), 4),
        "training_note": (
            "v3: 6 time-point snapshots per match (t=0,20,45,65,80,90). "
            "28 features (was 20): added 10-min momentum window "
            "(home/away shots, SOT, corners in last 10 min, momentum_pressure, has_momentum_data). "
            "Season weights applied."
        ),
    }

    os.makedirs(MODEL_DIR, exist_ok=True)
    joblib.dump(best_model, os.path.join(MODEL_DIR, "live_predictor.pkl"))
    with open(os.path.join(MODEL_DIR, "live_predictor_meta.json"), "w") as f:
        json.dump(meta, f, indent=2)

    print(f"  Model saved: {MODEL_DIR}/live_predictor.pkl")
    return best_model, meta


if __name__ == "__main__":
    model, meta = train_live_predictor()
    print(f"\nDone. Accuracy: {meta['accuracy']}  Macro F1: {meta['f1_macro']}")
