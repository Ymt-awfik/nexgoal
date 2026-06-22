"""
Improve the deployed match predictor WITHOUT retraining the base models.

The deployed model is a stacking ensemble (LR + RF + XGBoost + CatBoost -> meta).
The backtest showed the meta-learner over-predicts draws and drags overall
accuracy (49%) BELOW its own base models (CatBoost 56%, XGB 56%).

This script keeps the trained base models and only re-tunes how they're combined:
  1. Load the deployed ensemble + the same held-out test set.
  2. Split the held-out set into VAL / TEST halves (honest: tune on VAL only).
  3. Grid-search soft-vote weights on VAL to maximise accuracy (with a draw-recall
     floor so it stays balanced, not a home/away-only model).
  4. Report CURRENT vs NEW accuracy on the untouched TEST half.
  5. If better, switch the ensemble to the tuned soft-vote (meta_learner=None) and
     save it (old model backed up first).

Usage:
    cd seniorproject/ai
    python training/improve_and_backtest.py
"""

import os, sys, json, shutil, warnings, itertools
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR     = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, AI_DIR)

from sklearn.model_selection import train_test_split
from sklearn.metrics        import accuracy_score, f1_score, recall_score
import joblib
from models import match_predictor as mp   # registers EnsembleMatchPredictor for unpickle

SAVED     = os.path.join(AI_DIR, "saved_models")
MODEL_PKL = os.path.join(SAVED, "match_predictor.pkl")
META_JSON = os.path.join(SAVED, "match_predictor_meta.json")
FEAT_CSV  = os.path.join(AI_DIR, "historical_data", "historical_features.csv")


def load_xy():
    df = pd.read_csv(FEAT_CSV)
    with open(META_JSON) as f:
        feats = json.load(f).get("features", [])
    for c in feats:
        if c not in df.columns:
            df[c] = 0
    fg_h = (df["home_form_wins"] + df["home_form_draws"] + df["home_form_losses"]).clip(lower=1)
    fg_a = (df["away_form_wins"] + df["away_form_draws"] + df["away_form_losses"]).clip(lower=1)
    df["home_pts_per_game"]    = df["home_form_points"] / fg_h
    df["away_pts_per_game"]    = df["away_form_points"] / fg_a
    df["pts_per_game_diff"]    = df["home_pts_per_game"] - df["away_pts_per_game"]
    df["home_attack_pressure"] = df["home_goals_scored_avg"] / df["home_goals_conceded_avg"].clip(lower=0.5)
    df["away_attack_pressure"] = df["away_goals_scored_avg"] / df["away_goals_conceded_avg"].clip(lower=0.5)
    df["attack_pressure_diff"] = df["home_attack_pressure"] - df["away_attack_pressure"]
    df["draw_likelihood"]      = 1.0 / (1.0 + df["elo_diff"].abs() / 100.0)
    df["elo_gap"]              = df["elo_diff"].abs()
    X = df[feats].fillna(0).values
    y = df["outcome"].astype(int).values
    return X, y


def report(tag, y, p):
    return (f"{tag:<26} acc={accuracy_score(y,p)*100:5.1f}%  "
            f"macroF1={f1_score(y,p,average='macro'):.3f}  "
            f"draw_recall={recall_score(y,p,labels=[1],average='macro',zero_division=0)*100:4.1f}%")


def main():
    print("=" * 74)
    print("  IMPROVE DEPLOYED ENSEMBLE — re-tune the base-model combiner")
    print("=" * 74)

    X, y = load_xy()
    idx = np.arange(len(X))
    _, idx_hold = train_test_split(idx, test_size=0.20, random_state=42, stratify=y)
    # Honest split of the held-out set: tune on VAL, judge on TEST
    idx_val, idx_test = train_test_split(idx_hold, test_size=0.5, random_state=7, stratify=y[idx_hold])
    Xv, yv = X[idx_val], y[idx_val]
    Xt, yt = X[idx_test], y[idx_test]
    print(f"  Held-out: {len(idx_hold):,}   ->  tune(VAL)={len(idx_val):,}  judge(TEST)={len(idx_test):,}\n")

    model = joblib.load(MODEL_PKL)

    # ── Base-model probabilities (no retraining) ────────────────────────────────
    def base_probas(Xmat):
        Xs = model.scaler.transform(Xmat)
        out = {"lr": model.lr.predict_proba(Xs), "rf": model.rf.predict_proba(Xs)}
        if model.xgb_clf is not None: out["xgb"] = model.xgb_clf.predict_proba(Xmat)
        if getattr(model, "cat", None) is not None: out["cat"] = model.cat.predict_proba(Xmat)
        if getattr(model, "lgb", None) is not None: out["lgb"] = model.lgb.predict_proba(model.scaler.transform(Xmat))
        if getattr(model, "et",  None) is not None: out["et"]  = model.et.predict_proba(Xs)
        return out

    pv, pt = base_probas(Xv), base_probas(Xt)
    keys = list(pv.keys())
    print(f"  Base models available: {keys}\n")

    # CURRENT deployed behaviour (meta-learner stacking) on TEST
    cur_test = np.argmax(model.predict_proba(Xt), axis=1)
    print("  BEFORE:")
    print("   ", report("deployed (meta-learner)", yt, cur_test))
    for k in keys:
        print("   ", report(f"base: {k}", yt, np.argmax(pt[k], axis=1)))

    # ── Grid-search soft-vote weights on VAL (maximise acc, keep draws >= floor) ─
    grid = [0.0, 0.5, 1.0, 1.5, 2.0]
    DRAW_FLOOR = 20.0   # don't collapse to a home/away-only model
    best = None
    for combo in itertools.product(grid, repeat=len(keys)):
        if sum(combo) == 0:
            continue
        w = np.array(combo) / sum(combo)
        blend = sum(wi * pv[k] for wi, k in zip(w, keys))
        pred = np.argmax(blend, axis=1)
        acc = accuracy_score(yv, pred)
        dr  = recall_score(yv, pred, labels=[1], average="macro", zero_division=0) * 100
        if dr < DRAW_FLOOR:
            continue
        if best is None or acc > best[0]:
            best = (acc, dict(zip(keys, [round(float(x), 2) for x in combo])), w)

    acc_v, wmap, w = best
    print(f"\n  Tuned weights (chosen on VAL): {wmap}")

    # Judge the tuned blend on the untouched TEST half
    blend_t = sum(wi * pt[k] for wi, k in zip(w, keys))
    new_test = np.argmax(blend_t, axis=1)
    print("\n  AFTER:")
    print("   ", report("tuned soft-vote", yt, new_test))

    before = accuracy_score(yt, cur_test) * 100
    after  = accuracy_score(yt, new_test) * 100
    print(f"\n  >>> TEST accuracy: {before:.1f}%  ->  {after:.1f}%   ({after-before:+.1f} pts)")

    if after <= before + 0.2:
        print("\n  No meaningful gain — leaving the deployed model unchanged.")
        return

    # ── Apply: switch ensemble to the tuned soft-vote and save (backup first) ────
    full_w = [wmap.get("lr", 0.0), wmap.get("rf", 0.0), wmap.get("xgb", 0.0),
              wmap.get("et", 0.0), wmap.get("lgb", 0.0), wmap.get("cat", 0.0)]
    model.meta_learner = None      # force the weighted soft-vote path
    model.weights = full_w

    backup = MODEL_PKL.replace(".pkl", "_backup_metalearner.pkl")
    if not os.path.exists(backup):
        shutil.copy2(MODEL_PKL, backup)
        print(f"\n  Backed up original -> {backup}")
    joblib.dump(model, MODEL_PKL)
    print(f"  Saved improved ensemble -> {MODEL_PKL}")

    # Update meta json accuracy fields for transparency
    try:
        with open(META_JSON) as f: meta = json.load(f)
        meta["combiner"] = "tuned_soft_vote"
        meta["weights"]  = {k: v for k, v in wmap.items()}
        meta["holdout_accuracy_after"] = round(after, 1)
        with open(META_JSON, "w") as f: json.dump(meta, f, indent=2)
    except Exception as e:
        print(f"  (meta update skipped: {e})")


if __name__ == "__main__":
    main()
