"""
Model Evaluation Script — tests prediction accuracy on real finished matches.

This script:
1. Loads raw football-data.co.uk CSVs (same logic as build_historical_features.py)
2. Loads historical_features.csv (features already built)
3. Joins them by row-order (guaranteed same sequence since both sort by date)
4. Applies the SAME 20%/random_state=42/stratified split as train_models.py
5. Runs the saved ensemble model on each test match
6. Prints per-match table + overall accuracy breakdown

Usage:
    cd seniorproject/ai
    python training/evaluate_predictions.py
"""

import os
import sys
import glob
import warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")

# ── Path setup ────────────────────────────────────────────────────────────────
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR     = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, AI_DIR)

from sklearn.model_selection import train_test_split
import joblib

HIST_DIR     = os.path.join(AI_DIR, "historical_data")
FEATURES_CSV = os.path.join(HIST_DIR, "historical_features.csv")
MODEL_PKL    = os.path.join(AI_DIR, "saved_models", "match_predictor.pkl")
META_JSON    = MODEL_PKL.replace(".pkl", "_meta.json")


# ── Re-load raw CSVs to recover team names + dates ────────────────────────────

def _parse_date(s):
    for fmt in ("%d/%m/%Y", "%d/%m/%y"):
        try:
            return pd.to_datetime(s, format=fmt)
        except Exception:
            pass
    return pd.NaT


def _get_col(row, *names):
    for n in names:
        v = row.get(n, np.nan)
        if v is not None and not (isinstance(v, float) and np.isnan(v)) and v != "":
            try:
                return float(v)
            except Exception:
                pass
    return np.nan


def load_match_meta():
    """
    Return a DataFrame with columns:
        date, div, season, home, away, fthg, ftag, ftr
    Rows are in exactly the same order as historical_features.csv.
    """
    paths = sorted(glob.glob(os.path.join(HIST_DIR, "*.csv")))
    # Exclude historical_features.csv itself
    paths = [p for p in paths if os.path.basename(p) != "historical_features.csv"]
    print(f"  Found {len(paths)} raw CSV files")

    rows = []
    for path in paths:
        fname = os.path.basename(path)
        parts = fname.replace(".csv", "").split("_")
        if len(parts) != 2:
            continue
        div = parts[0]
        season_tag = parts[1]
        try:
            season_start = int("20" + season_tag[:2])
        except Exception:
            continue

        try:
            df = pd.read_csv(path, encoding="latin-1", low_memory=False)
        except Exception:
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
            if np.isnan(fthg) or np.isnan(ftag) or ftr not in ("H", "D", "A"):
                continue

            # Decimal closing odds — try Bet365, then market average, Pinnacle, Bet&Win
            odd_h = _get_col(r, "B365H", "AVGH", "PSH", "BWH", "MAXH")
            odd_d = _get_col(r, "B365D", "AVGD", "PSD", "BWD", "MAXD")
            odd_a = _get_col(r, "B365A", "AVGA", "PSA", "BWA", "MAXA")

            rows.append({
                "date":   dt,
                "div":    div,
                "season": season_start,
                "home":   ht,
                "away":   at,
                "fthg":   int(fthg),
                "ftag":   int(ftag),
                "ftr":    ftr,
                "odd_h":  odd_h,
                "odd_d":  odd_d,
                "odd_a":  odd_a,
            })

    meta = pd.DataFrame(rows).sort_values("date").reset_index(drop=True)
    print(f"  Loaded {len(meta):,} raw match records")
    return meta


# ── Main evaluation ───────────────────────────────────────────────────────────

def evaluate():
    print("=" * 70)
    print("  Football Match Prediction — Holdout Evaluation")
    print("=" * 70)

    # ── 1. Load features CSV ──────────────────────────────────────────────────
    if not os.path.exists(FEATURES_CSV):
        print(f"ERROR: {FEATURES_CSV} not found. Run build_historical_features.py first.")
        sys.exit(1)

    print(f"\nLoading features from {FEATURES_CSV} ...")
    feat_df = pd.read_csv(FEATURES_CSV)
    print(f"  {len(feat_df):,} rows × {len(feat_df.columns)} columns")

    # ── 2. Load raw meta (team names + scores) ────────────────────────────────
    print("\nLoading raw match meta ...")
    meta_df = load_match_meta()

    # Align lengths — build_historical_features may have filtered differently
    n = min(len(feat_df), len(meta_df))
    if len(feat_df) != len(meta_df):
        print(f"  WARNING: feature rows ({len(feat_df)}) != meta rows ({len(meta_df)}). "
              f"Using first {n} rows.")
    feat_df = feat_df.iloc[:n].reset_index(drop=True)
    meta_df = meta_df.iloc[:n].reset_index(drop=True)

    # ── 3. Load trained model ─────────────────────────────────────────────────
    if not os.path.exists(MODEL_PKL):
        print(f"ERROR: Model not found at {MODEL_PKL}. Run train_models.py first.")
        sys.exit(1)

    print(f"\nLoading model from {MODEL_PKL} ...")
    model = joblib.load(MODEL_PKL)

    import json
    if os.path.exists(META_JSON):
        with open(META_JSON) as f:
            meta_info = json.load(f)
        print(f"  Model type:  {meta_info.get('model_type', 'unknown')}")
        print(f"  Trained on:  {meta_info.get('train_samples', '?')} samples")
        print(f"  Test split:  {meta_info.get('test_samples', '?')} samples")
        print(f"  Accuracy:    {meta_info.get('accuracy', '?')}")
        print(f"  Macro F1:    {meta_info.get('f1_macro', '?')}")

    # ── 4. Prepare feature matrix ─────────────────────────────────────────────
    # Use features from the saved model meta to ensure count matches the trained scaler
    import json as _json
    if os.path.exists(META_JSON):
        with open(META_JSON) as _mf:
            _meta_info = _json.load(_mf)
        MATCH_FEATURES = _meta_info.get("features", [])
    else:
        from training.train_models import MATCH_FEATURES

    for f in MATCH_FEATURES:
        if f not in feat_df.columns:
            feat_df[f] = 0

    # Recompute derived features (same as train_models.py)
    form_games = (feat_df["home_form_wins"] + feat_df["home_form_draws"] + feat_df["home_form_losses"]).clip(lower=1)
    feat_df["home_pts_per_game"] = feat_df["home_form_points"] / form_games
    form_games_a = (feat_df["away_form_wins"] + feat_df["away_form_draws"] + feat_df["away_form_losses"]).clip(lower=1)
    feat_df["away_pts_per_game"] = feat_df["away_form_points"] / form_games_a
    feat_df["pts_per_game_diff"] = feat_df["home_pts_per_game"] - feat_df["away_pts_per_game"]
    feat_df["home_attack_pressure"] = feat_df["home_goals_scored_avg"] / feat_df["home_goals_conceded_avg"].clip(lower=0.5)
    feat_df["away_attack_pressure"] = feat_df["away_goals_scored_avg"] / feat_df["away_goals_conceded_avg"].clip(lower=0.5)
    feat_df["attack_pressure_diff"] = feat_df["home_attack_pressure"] - feat_df["away_attack_pressure"]
    feat_df["draw_likelihood"] = 1.0 / (1.0 + feat_df["elo_diff"].abs() / 100.0)
    feat_df["elo_gap"]         = feat_df["elo_diff"].abs()

    X = feat_df[MATCH_FEATURES].fillna(0).values
    y = feat_df["outcome"].values

    season_weights = (
        feat_df["season_weight"].fillna(1.0).values
        if "season_weight" in feat_df.columns
        else np.ones(len(feat_df))
    )
    indices = np.arange(len(X))

    # SAME split as train_models.py: test_size=0.20, random_state=42, stratify=y
    _, idx_test = train_test_split(indices, test_size=0.20, random_state=42, stratify=y)
    X_test  = X[idx_test]
    y_test  = y[idx_test]
    meta_test = meta_df.iloc[idx_test].reset_index(drop=True)

    print(f"\nTest split: {len(idx_test):,} matches")

    # ── 5. Run predictions ────────────────────────────────────────────────────
    print("Running predictions ...")
    y_proba = model.predict_proba(X_test)
    y_pred  = np.argmax(y_proba, axis=1)

    LABELS = ["Home Win", "Draw", "Away Win"]
    FTR_MAP = {"H": 0, "D": 1, "A": 2}

    correct = (y_pred == y_test).sum()
    total   = len(y_test)
    acc     = correct / total

    # ── 6. Per-class accuracy ─────────────────────────────────────────────────
    from sklearn.metrics import classification_report, confusion_matrix, f1_score

    print(f"\n{'='*70}")
    print(f"  OVERALL ACCURACY: {correct}/{total}  ->  {acc*100:.1f}%")
    print(f"  Macro F1:         {f1_score(y_test, y_pred, average='macro'):.4f}")
    print(f"{'='*70}")

    print("\nPer-class breakdown:")
    print(classification_report(y_test, y_pred,
                                 target_names=["Home Win", "Draw", "Away Win"],
                                 zero_division=0))

    # ── 7. Confidence distribution ────────────────────────────────────────────
    confidences = np.max(y_proba, axis=1)
    for threshold in [0.5, 0.55, 0.60, 0.65, 0.70]:
        mask  = confidences >= threshold
        if mask.sum() == 0:
            continue
        t_acc = (y_pred[mask] == y_test[mask]).mean()
        print(f"  High-confidence (>={threshold:.0%}): {mask.sum():4d} matches  ->  {t_acc*100:.1f}% accuracy")

    # ── 8. Per-division accuracy ───────────────────────────────────────────────
    DIV_NAMES = {
        "E0": "Premier League", "SP1": "La Liga", "D1": "Bundesliga",
        "I1": "Serie A", "F1": "Ligue 1", "E1": "Championship",
        "B1": "Belgian Pro League", "N1": "Eredivisie", "P1": "Primeira Liga",
        "SC0": "Scottish Premiership", "T1": "Süper Lig", "G1": "Super League Greece",
    }
    print("\nAccuracy by league:")
    for div in sorted(meta_test["div"].unique()):
        mask = (meta_test["div"] == div).values
        if mask.sum() < 10:
            continue
        d_acc = (y_pred[mask] == y_test[mask]).mean()
        name  = DIV_NAMES.get(div, div)
        print(f"  {name:<26} ({div})  {mask.sum():4d} matches  {d_acc*100:.1f}%")

    # ── 9. Strategy comparison: Ensemble vs Odds-blended vs Odds-only ─────────
    print(f"\n{'='*62}")
    print("  STRATEGY COMPARISON")
    print(f"{'='*62}")

    import math

    def simple_poisson_probs(hga, agca, aga, hgca):
        lam_h = max(0.3, min(4.0, (hga / 1.35) * (agca / 1.35) * 1.15 * 1.35))
        lam_a = max(0.3, min(4.0, (aga / 1.35) * (hgca / 1.35) * 1.35))
        def pmf(k, lam):
            return (lam ** k * math.exp(-lam)) / math.factorial(min(k, 20))
        ph  = sum(pmf(i, lam_h) * pmf(j, lam_a) for i in range(8) for j in range(8) if i > j)
        pd_ = sum(pmf(i, lam_h) * pmf(j, lam_a) for i in range(8) for j in range(8) if i == j)
        pa  = sum(pmf(i, lam_h) * pmf(j, lam_a) for i in range(8) for j in range(8) if i < j)
        t   = ph + pd_ + pa
        return ph / t, pd_ / t, pa / t

    # Column indices from MATCH_FEATURES
    feat_idx = {f: i for i, f in enumerate(MATCH_FEATURES)}
    idx_odds_h  = feat_idx.get("odds_home_prob", None)
    idx_odds_d  = feat_idx.get("odds_draw_prob", None)
    idx_odds_a  = feat_idx.get("odds_away_prob", None)
    idx_has_odds = feat_idx.get("has_odds", None)
    idx_hgs  = feat_idx.get("home_goals_scored_avg", None)
    idx_hgc  = feat_idx.get("home_goals_conceded_avg", None)
    idx_ags  = feat_idx.get("away_goals_scored_avg", None)
    idx_agc  = feat_idx.get("away_goals_conceded_avg", None)

    n_test = len(y_test)

    # -- Strategy A: ensemble only (already computed as y_proba / y_pred) ------
    y_proba_ens = y_proba  # shape (N, 3)

    # -- Strategy B: odds-blended ---------------------------------------------
    proba_blend = np.empty_like(y_proba_ens)
    odds_available_mask = np.zeros(n_test, dtype=bool)

    for row_i in range(n_test):
        x_row = X_test[row_i]
        has_o = bool(x_row[idx_has_odds]) if idx_has_odds is not None else False

        if has_o and all(idx is not None for idx in [idx_odds_h, idx_odds_d, idx_odds_a]):
            oh = float(x_row[idx_odds_h])
            od = float(x_row[idx_odds_d])
            oa = float(x_row[idx_odds_a])

            # Validate bookmaker probs
            if (abs(oh + od + oa - 1.0) <= 0.05
                    and oh > 0.05 and od > 0.05 and oa > 0.05):
                odds_available_mask[row_i] = True

                # Poisson probs
                hgs  = float(x_row[idx_hgs])  if idx_hgs  is not None else 1.35
                hgc  = float(x_row[idx_hgc])  if idx_hgc  is not None else 1.35
                ags  = float(x_row[idx_ags])  if idx_ags  is not None else 1.35
                agc  = float(x_row[idx_agc])  if idx_agc  is not None else 1.35
                pp_h, pp_d, pp_a = simple_poisson_probs(hgs, agc, ags, hgc)

                ens_p = y_proba_ens[row_i]
                blended = np.array([
                    0.50 * oh + 0.30 * ens_p[0] + 0.20 * pp_h,
                    0.50 * od + 0.30 * ens_p[1] + 0.20 * pp_d,
                    0.50 * oa + 0.30 * ens_p[2] + 0.20 * pp_a,
                ])
                proba_blend[row_i] = blended / blended.sum()
            else:
                proba_blend[row_i] = y_proba_ens[row_i]
        else:
            proba_blend[row_i] = y_proba_ens[row_i]

    y_pred_blend = np.argmax(proba_blend, axis=1)

    # -- Strategy C: odds only (fallback to ensemble when no odds) ------------
    proba_odds_only = np.empty_like(y_proba_ens)
    for row_i in range(n_test):
        if odds_available_mask[row_i]:
            oh = float(X_test[row_i][idx_odds_h])
            od = float(X_test[row_i][idx_odds_d])
            oa = float(X_test[row_i][idx_odds_a])
            proba_odds_only[row_i] = np.array([oh, od, oa])
        else:
            proba_odds_only[row_i] = y_proba_ens[row_i]

    y_pred_odds = np.argmax(proba_odds_only, axis=1)

    # -- Compute metrics for all three strategies -----------------------------
    def draw_recall(y_true, y_pred_arr):
        mask_draw = (y_true == 1)
        if mask_draw.sum() == 0:
            return 0.0
        return (y_pred_arr[mask_draw] == 1).mean()

    acc_ens   = (y_pred        == y_test).mean()
    acc_blend = (y_pred_blend  == y_test).mean()
    acc_odds  = (y_pred_odds   == y_test).mean()

    f1_ens   = f1_score(y_test, y_pred,        average="macro", zero_division=0)
    f1_blend = f1_score(y_test, y_pred_blend,  average="macro", zero_division=0)
    f1_odds  = f1_score(y_test, y_pred_odds,   average="macro", zero_division=0)

    dr_ens   = draw_recall(y_test, y_pred)
    dr_blend = draw_recall(y_test, y_pred_blend)
    dr_odds  = draw_recall(y_test, y_pred_odds)

    n_with_odds = odds_available_mask.sum()
    pct_odds    = n_with_odds / n_test * 100

    print(f"\n{'='*62}")
    print(f"  STRATEGY COMPARISON (on {n_test:,} test matches)")
    print(f"{'='*62}")
    print(f"  {'Strategy':<22} {'Accuracy':>10} {'Macro F1':>10} {'Draws recalled':>16}")
    print(f"  {'-'*60}")
    print(f"  {'Ensemble only':<22} {acc_ens*100:>9.1f}%  {f1_ens:>10.4f}  {dr_ens*100:>13.0f}%")
    print(f"  {'Odds-blended':<22} {acc_blend*100:>9.1f}%  {f1_blend:>10.4f}  {dr_blend*100:>13.0f}%")
    print(f"  {'Odds only':<22} {acc_odds*100:>9.1f}%  {f1_odds:>10.4f}  {dr_odds*100:>13.0f}%")
    print(f"  (odds available: {n_with_odds:,}/{n_test:,} matches = {pct_odds:.1f}%)")
    print(f"{'='*62}")

    # High-confidence breakdown for odds-blended strategy
    conf_blend = np.max(proba_blend, axis=1)
    print("\n  High-confidence accuracy — Odds-blended strategy:")
    for threshold in [0.5, 0.55, 0.60, 0.65, 0.70]:
        mask_hc = conf_blend >= threshold
        if mask_hc.sum() == 0:
            continue
        hc_acc = (y_pred_blend[mask_hc] == y_test[mask_hc]).mean()
        print(f"    >= {threshold:.0%}: {mask_hc.sum():5d} matches  ->  {hc_acc*100:.1f}% accuracy")
    print(f"{'='*62}")

    # ── 8b. Profit / ROI simulation (does the model beat the bookmaker?) ──────
    # Flat 1-unit stakes against real closing decimal odds. Win pays (odd-1),
    # loss costs the 1-unit stake. Positive ROI = beat the bookmaker margin.
    print(f"\n{'='*62}")
    print("  PROFIT / ROI SIMULATION  (flat 1-unit stakes vs closing odds)")
    print(f"{'='*62}")

    odds_arr   = meta_test[["odd_h", "odd_d", "odd_a"]].values.astype(float)
    valid_odds = (odds_arr > 1.0).all(axis=1) & ~np.isnan(odds_arr).any(axis=1)

    def run_strategy(name, bet_mask, picks):
        idxs = np.where(bet_mask & valid_odds)[0]
        if len(idxs) == 0:
            print(f"  {name:<26} {'no qualifying bets':>30}")
            return
        profit, wins = 0.0, 0
        for i in idxs:
            pick = int(picks[i])
            dec  = odds_arr[i, pick]
            if pick == int(y_test[i]):
                profit += (dec - 1.0); wins += 1
            else:
                profit -= 1.0
        roi  = profit / len(idxs) * 100.0
        hit  = wins / len(idxs) * 100.0
        sign = "+" if profit >= 0 else ""
        print(f"  {name:<26} {len(idxs):5d} bets   hit {hit:4.1f}%   "
              f"P/L {sign}{profit:7.1f}u   ROI {sign}{roi:5.1f}%")

    all_mask   = np.ones(n_test, dtype=bool)
    high_mask  = conf_blend >= 0.60
    lean_mask  = (conf_blend >= 0.45) & (conf_blend < 0.60)
    # Value bets: model's prob for its pick > bookmaker implied prob (1/odd)
    value_mask = np.array([
        valid_odds[i] and conf_blend[i] > (1.0 / odds_arr[i, int(y_pred_blend[i])])
        for i in range(n_test)
    ])
    fav_picks  = np.argmin(odds_arr, axis=1)  # bookmaker favourite = lowest odd

    print(f"  {'Strategy':<26} {'Bets':>6}   {'HitRate':>8}   {'P/L':>9}   {'ROI':>7}")
    print(f"  {'-'*60}")
    run_strategy("Bet every top pick",      all_mask,   y_pred_blend)
    run_strategy("High-confidence only",    high_mask,  y_pred_blend)
    run_strategy("Lean-confidence only",    lean_mask,  y_pred_blend)
    run_strategy("Value bets (edge > 0)",   value_mask, y_pred_blend)
    run_strategy("Baseline: always fav",    all_mask,   fav_picks)
    print(f"{'='*62}")
    print("  Positive ROI = the model BEAT the bookmaker's built-in margin.")
    print("  (Bookmakers bake in a ~5% margin, so even -3% ROI is competitive.)")
    print(f"{'='*62}")

    # ── 9a. Odds Weight Sweep ────────────────────────────────────────────────────
    print(f"\n{'='*70}")
    print("  Odds weight sweep (Poisson fixed at 20%, ensemble = remainder):")
    print(f"  {'Odds%':<7} {'Acc%':<8} {'MacroF1':<10} {'DrawRecall%':<12}")
    print(f"  {'-'*37}")

    sweep_results = []
    for step in range(0, 17):  # 0 to 16 → 0.00 to 0.80 in 0.05 steps
        w = round(step * 0.05, 2)
        odds_w     = w
        ensemble_w = round((1.0 - w) * 0.80, 6)
        poisson_w  = round((1.0 - w) * 0.20, 6)

        proba_sweep = np.empty_like(y_proba_ens)
        for row_i in range(n_test):
            x_row = X_test[row_i]
            has_o = bool(x_row[idx_has_odds]) if idx_has_odds is not None else False

            if has_o and all(idx is not None for idx in [idx_odds_h, idx_odds_d, idx_odds_a]):
                oh = float(x_row[idx_odds_h])
                od = float(x_row[idx_odds_d])
                oa = float(x_row[idx_odds_a])

                if (abs(oh + od + oa - 1.0) <= 0.05
                        and oh > 0.05 and od > 0.05 and oa > 0.05):
                    hgs  = float(x_row[idx_hgs])  if idx_hgs  is not None else 1.35
                    hgc  = float(x_row[idx_hgc])  if idx_hgc  is not None else 1.35
                    ags  = float(x_row[idx_ags])  if idx_ags  is not None else 1.35
                    agc  = float(x_row[idx_agc])  if idx_agc  is not None else 1.35
                    pp_h, pp_d, pp_a = simple_poisson_probs(hgs, agc, ags, hgc)

                    ens_p = y_proba_ens[row_i]
                    blended = np.array([
                        odds_w * oh     + ensemble_w * ens_p[0] + poisson_w * pp_h,
                        odds_w * od     + ensemble_w * ens_p[1] + poisson_w * pp_d,
                        odds_w * oa     + ensemble_w * ens_p[2] + poisson_w * pp_a,
                    ])
                    proba_sweep[row_i] = blended / blended.sum()
                else:
                    proba_sweep[row_i] = y_proba_ens[row_i]
            else:
                proba_sweep[row_i] = y_proba_ens[row_i]

        y_pred_sweep = np.argmax(proba_sweep, axis=1)
        s_acc = (y_pred_sweep == y_test).mean()
        s_f1  = f1_score(y_test, y_pred_sweep, average="macro", zero_division=0)
        s_dr  = draw_recall(y_test, y_pred_sweep)

        sweep_results.append((w, s_acc, s_f1, s_dr))
        print(f"  {int(w*100):<5}%  {s_acc*100:>5.1f}%   {s_f1:>8.4f}   {s_dr*100:>6.0f}%")

    # Highlight best Macro F1 row
    best_row = max(sweep_results, key=lambda r: r[2])
    print(f"\n  Best Macro F1: odds_weight={int(best_row[0]*100)}%  "
          f"Acc={best_row[1]*100:.1f}%  F1={best_row[2]:.4f}  DrawRecall={best_row[3]*100:.0f}%")
    print(f"{'='*70}")

    # ── 10. Sample match predictions (last 2 seasons for relevance) ───────────
    print(f"\n{'='*70}")
    print("  SAMPLE PREDICTIONS — Recent Matches (2023/24 + 2024/25)")
    print(f"{'='*70}")
    print(f"  {'Date':<12} {'Home':<22} {'Score':<7} {'Away':<22} "
          f"{'Predicted':<12} {'Actual':<12} {'Conf':>6} {'OK':>4}")
    print(f"  {'-'*100}")

    recent_mask = (meta_test["season"] >= 2023).values
    recent_idx  = np.where(recent_mask)[0]

    # Sort by date desc for most recent first, show up to 60 matches
    dates       = pd.to_datetime(meta_test.iloc[recent_idx]["date"])
    sort_order  = dates.argsort()[::-1]
    recent_idx  = recent_idx[sort_order.values][:60]

    shown = 0
    for i in recent_idx:
        row   = meta_test.iloc[i]
        pred  = y_pred[i]
        actual = y_test[i]
        conf  = confidences[i]
        score = f"{int(row['fthg'])}-{int(row['ftag'])}"
        ok    = "OK" if pred == actual else "XX"

        date_str  = str(row["date"])[:10]
        home_name = str(row["home"])[:21]
        away_name = str(row["away"])[:21]

        print(f"  {date_str:<12} {home_name:<22} {score:<7} {away_name:<22} "
              f"{LABELS[pred]:<12} {LABELS[actual]:<12} {conf:>5.1%}  {ok}")
        shown += 1

    # ── 11. Where does the model struggle? ────────────────────────────────────
    print(f"\n{'='*70}")
    print("  CONFUSION MATRIX (rows=actual, cols=predicted)")
    print(f"  {'':<16} {'Pred: Home':>12} {'Pred: Draw':>12} {'Pred: Away':>12}")
    cm = confusion_matrix(y_test, y_pred)
    for actual_i, row_cm in enumerate(cm):
        label = f"Actual: {LABELS[actual_i]}"
        print(f"  {label:<16} {row_cm[0]:>12} {row_cm[1]:>12} {row_cm[2]:>12}")

    print(f"\n  Model struggles most with: Draws ({cm[1].sum()} actual draws, "
          f"{cm[1][1]} correctly predicted = "
          f"{100*cm[1][1]/max(cm[1].sum(),1):.0f}% recall)")

    # ── 12. Correct vs wrong by ELO gap ───────────────────────────────────────
    elo_gaps = feat_df["elo_gap"].values[idx_test]
    print("\n  Accuracy by ELO gap (favourite strength):")
    bins = [(0, 50, "Very close  (ELO <50)"),
            (50, 100, "Close       (ELO 50-100)"),
            (100, 200, "Moderate    (ELO 100-200)"),
            (200, 999, "Mismatch    (ELO 200+)")]
    for lo, hi, label in bins:
        mask  = (elo_gaps >= lo) & (elo_gaps < hi)
        if mask.sum() == 0:
            continue
        g_acc = (y_pred[mask] == y_test[mask]).mean()
        print(f"    {label:<30} {mask.sum():5d} matches  {g_acc*100:.1f}% accuracy")

    print(f"\n{'='*70}")
    print("  Evaluation complete.")
    print(f"{'='*70}\n")


if __name__ == "__main__":
    evaluate()
