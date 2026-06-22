"""
Per-model backtest — trains every ML algorithm on the SAME training split used
by the production model, then scores them all on the SAME held-out test set so
they're directly comparable. Also evaluates the deployed ensemble and a few
baselines (always-home, majority class, bookmaker odds, pure Poisson).

Answers: "for old matches, how often did each model actually predict the result?"
Across ALL leagues in historical_features.csv — not just the World Cup.

Usage:
    cd seniorproject/ai
    python training/backtest_all_models.py
"""

import os
import sys
import json
import warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR     = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, AI_DIR)

from sklearn.model_selection import train_test_split
from sklearn.preprocessing  import StandardScaler
from sklearn.linear_model   import LogisticRegression
from sklearn.ensemble       import RandomForestClassifier, ExtraTreesClassifier
from sklearn.metrics        import accuracy_score, f1_score, recall_score
import joblib

HIST_DIR     = os.path.join(AI_DIR, "historical_data")
FEATURES_CSV = os.path.join(HIST_DIR, "historical_features.csv")
SAVED        = os.path.join(AI_DIR, "saved_models")
MODEL_PKL    = os.path.join(SAVED, "match_predictor.pkl")
META_JSON    = os.path.join(SAVED, "match_predictor_meta.json")
OUT_JSON     = os.path.join(SAVED, "backtest_all_models.json")

LABELS = ["Home Win", "Draw", "Away Win"]


def load_xy():
    print(f"Loading {FEATURES_CSV} ...")
    df = pd.read_csv(FEATURES_CSV)
    print(f"  {len(df):,} matches x {len(df.columns)} columns")

    # Feature list straight from the trained model's meta (guarantees same order)
    with open(META_JSON) as f:
        features = json.load(f).get("features", [])
    for c in features:
        if c not in df.columns:
            df[c] = 0

    # Recompute derived features exactly as train_models.py / evaluate_predictions.py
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

    X = df[features].fillna(0).values
    y = df["outcome"].astype(int).values
    sw = df["season_weight"].fillna(1.0).values if "season_weight" in df.columns else np.ones(len(df))
    return df, X, y, sw, features


def scores(name, y_true, y_pred):
    return {
        "model":       name,
        "accuracy":    round(float(accuracy_score(y_true, y_pred)) * 100, 1),
        "macro_f1":    round(float(f1_score(y_true, y_pred, average="macro")), 4),
        "home_recall": round(float(recall_score(y_true, y_pred, labels=[0], average="macro", zero_division=0)) * 100, 1),
        "draw_recall": round(float(recall_score(y_true, y_pred, labels=[1], average="macro", zero_division=0)) * 100, 1),
        "away_recall": round(float(recall_score(y_true, y_pred, labels=[2], average="macro", zero_division=0)) * 100, 1),
    }


def main():
    print("=" * 78)
    print("  PER-MODEL BACKTEST — every model on the same held-out matches (all leagues)")
    print("=" * 78)

    df, X, y, sw, features = load_xy()

    idx = np.arange(len(X))
    idx_tr, idx_te = train_test_split(idx, test_size=0.20, random_state=42, stratify=y)
    Xtr, Xte = X[idx_tr], X[idx_te]
    ytr, yte = y[idx_tr], y[idx_te]
    swtr     = sw[idx_tr]
    print(f"\nTrain: {len(idx_tr):,}   Test (held-out): {len(idx_te):,}\n")

    # Scaled copies for the linear model
    scaler = StandardScaler().fit(Xtr)
    Xtr_s, Xte_s = scaler.transform(Xtr), scaler.transform(Xte)

    results = []

    # ── Baselines ─────────────────────────────────────────────────────────────
    results.append(scores("Baseline: always Home", yte, np.zeros_like(yte)))
    maj = np.bincount(ytr).argmax()
    results.append(scores(f"Baseline: majority class ({LABELS[maj]})", yte, np.full_like(yte, maj)))

    # Bookmaker odds (where available) — argmax of implied probabilities
    if {"odds_home_prob", "odds_draw_prob", "odds_away_prob"}.issubset(df.columns):
        odds = df[["odds_home_prob", "odds_draw_prob", "odds_away_prob"]].fillna(0).values[idx_te]
        has = odds.sum(axis=1) > 0.1
        if has.sum() > 0:
            op = np.argmax(odds[has], axis=1)
            results.append(scores(f"Baseline: bookmaker odds ({has.sum()} w/ odds)", yte[has], op))

    # Pure Poisson (Dixon-Coles) — part of the production blend, evaluated alone
    try:
        from models.match_predictor import compute_poisson_goals
        cols = ["home_goals_scored_avg", "away_goals_conceded_avg",
                "away_goals_scored_avg", "home_goals_conceded_avg"]
        sub = df.iloc[idx_te][cols].fillna(1.2).reset_index(drop=True)
        ppred = []
        for _, r in sub.iterrows():
            pr = compute_poisson_goals(r.to_dict())
            ppred.append(int(np.argmax([pr["p_home"], pr["p_draw"], pr["p_away"]])))
        results.append(scores("Pure Poisson (Dixon-Coles)", yte, np.array(ppred)))
    except Exception as e:
        print(f"  (Poisson baseline skipped: {e})")

    # ── Individual ML models (trained on the same split) ────────────────────────
    print("Training base models ...")

    print("  - LogisticRegression")
    lr = LogisticRegression(max_iter=1000, class_weight="balanced", C=0.5)
    lr.fit(Xtr_s, ytr, sample_weight=swtr)
    results.append(scores("LogisticRegression", yte, lr.predict(Xte_s)))

    print("  - RandomForest")
    rf = RandomForestClassifier(n_estimators=300, max_depth=14, min_samples_leaf=5,
                                class_weight="balanced", n_jobs=-1, random_state=42)
    rf.fit(Xtr, ytr, sample_weight=swtr)
    results.append(scores("RandomForest", yte, rf.predict(Xte)))

    print("  - ExtraTrees")
    et = ExtraTreesClassifier(n_estimators=300, max_depth=16, min_samples_leaf=5,
                              class_weight="balanced", n_jobs=-1, random_state=42)
    et.fit(Xtr, ytr, sample_weight=swtr)
    results.append(scores("ExtraTrees", yte, et.predict(Xte)))

    try:
        import xgboost as xgb
        print("  - XGBoost")
        xc = xgb.XGBClassifier(n_estimators=400, max_depth=5, learning_rate=0.05,
                               subsample=0.85, colsample_bytree=0.85, eval_metric="mlogloss",
                               objective="multi:softprob", num_class=3, n_jobs=-1, random_state=42)
        xc.fit(Xtr, ytr, sample_weight=swtr)
        results.append(scores("XGBoost", yte, xc.predict(Xte)))
    except Exception as e:
        print(f"    (XGBoost skipped: {e})")

    try:
        from lightgbm import LGBMClassifier
        print("  - LightGBM")
        lg = LGBMClassifier(n_estimators=500, max_depth=-1, num_leaves=48, learning_rate=0.04,
                            subsample=0.85, colsample_bytree=0.85, class_weight="balanced",
                            n_jobs=-1, random_state=42, verbose=-1)
        lg.fit(Xtr, ytr, sample_weight=swtr)
        results.append(scores("LightGBM", yte, lg.predict(Xte)))
    except Exception as e:
        print(f"    (LightGBM skipped: {e})")

    try:
        from catboost import CatBoostClassifier
        print("  - CatBoost")
        cb = CatBoostClassifier(iterations=600, depth=6, learning_rate=0.04, loss_function="MultiClass",
                                verbose=False, random_seed=42)
        cb.fit(Xtr, ytr, sample_weight=swtr)
        results.append(scores("CatBoost", yte, cb.predict(Xte).ravel().astype(int)))
    except Exception as e:
        print(f"    (CatBoost skipped: {e})")

    # ── Deployed production ensemble (loaded as-is) ─────────────────────────────
    try:
        print("  - Production ensemble (saved model)")
        model = joblib.load(MODEL_PKL)
        yp = np.argmax(model.predict_proba(Xte), axis=1)
        results.append(scores(">> Production ensemble (DEPLOYED)", yte, yp))
    except Exception as e:
        print(f"    (Production ensemble skipped: {e})")

    # ── Report ──────────────────────────────────────────────────────────────────
    results.sort(key=lambda r: r["accuracy"], reverse=True)
    print("\n" + "=" * 78)
    print(f"  RESULTS — {len(idx_te):,} held-out matches, all leagues, same test set")
    print("=" * 78)
    hdr = f"  {'Model':<38}{'Acc%':>7}{'MacroF1':>9}{'Home':>7}{'Draw':>7}{'Away':>7}"
    print(hdr)
    print("  " + "-" * (len(hdr) - 2))
    for r in results:
        print(f"  {r['model']:<38}{r['accuracy']:>7}{r['macro_f1']:>9}"
              f"{r['home_recall']:>7}{r['draw_recall']:>7}{r['away_recall']:>7}")
    print("=" * 78)
    print("  Acc% = how often the predicted result matched reality.")
    print("  Home/Draw/Away = recall: of actual H/D/A games, how many it caught.")

    with open(OUT_JSON, "w") as f:
        json.dump({"test_matches": int(len(idx_te)), "results": results}, f, indent=2)
    print(f"\n  Saved -> {OUT_JSON}")


if __name__ == "__main__":
    main()
