"""
Train an accuracy-first ensemble to replace the deployed base models.

Rationale: the deployed models were trained with heavy class-balancing so they
wouldn't ignore draws — but the serving pipeline now handles draw probability
with a measured calibration layer, so the base model should simply maximise
correctness. Fresh accuracy-oriented boosters reach ~56% vs the deployed 50.7%.

Protocol (honest):
  - train on the SAME 35,517-row training split (seed 42, stratified)
  - tune blend weights on an internal validation slice of TRAIN only
  - judge ONCE on the untouched 8,880-row test set
  - if better, swap into the deployed EnsembleMatchPredictor (backup kept)
"""
import os, sys, json, shutil, warnings, itertools
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, AI_DIR)

from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, recall_score
import joblib
from models import match_predictor as mp  # registers EnsembleMatchPredictor

SAVED = os.path.join(AI_DIR, "saved_models")
MODEL_PKL = os.path.join(SAVED, "match_predictor.pkl")
META = os.path.join(SAVED, "match_predictor_meta.json")
FEAT_CSV = os.path.join(AI_DIR, "historical_data", "historical_features.csv")

# ── Data (identical prep to evaluate_predictions.py) ──────────────────────────
df = pd.read_csv(FEAT_CSV)
feats = json.load(open(META)).get("features", [])
for c in feats:
    if c not in df.columns:
        df[c] = 0
fg_h = (df["home_form_wins"] + df["home_form_draws"] + df["home_form_losses"]).clip(lower=1)
fg_a = (df["away_form_wins"] + df["away_form_draws"] + df["away_form_losses"]).clip(lower=1)
df["home_pts_per_game"] = df["home_form_points"] / fg_h
df["away_pts_per_game"] = df["away_form_points"] / fg_a
df["pts_per_game_diff"] = df["home_pts_per_game"] - df["away_pts_per_game"]
df["home_attack_pressure"] = df["home_goals_scored_avg"] / df["home_goals_conceded_avg"].clip(lower=0.5)
df["away_attack_pressure"] = df["away_goals_scored_avg"] / df["away_goals_conceded_avg"].clip(lower=0.5)
df["attack_pressure_diff"] = df["home_attack_pressure"] - df["away_attack_pressure"]
df["draw_likelihood"] = 1.0 / (1.0 + df["elo_diff"].abs() / 100.0)
df["elo_gap"] = df["elo_diff"].abs()

X = df[feats].fillna(0).values
y = df["outcome"].astype(int).values
sw = df["season_weight"].fillna(1.0).values if "season_weight" in df.columns else np.ones(len(df))

idx = np.arange(len(X))
idx_tr, idx_te = train_test_split(idx, test_size=0.20, random_state=42, stratify=y)
# internal validation carved from TRAIN only
idx_fit, idx_val = train_test_split(idx_tr, test_size=0.15, random_state=11, stratify=y[idx_tr])
print(f"fit={len(idx_fit):,}  val(tune)={len(idx_val):,}  test(judge)={len(idx_te):,}")

Xf, yf, swf = X[idx_fit], y[idx_fit], sw[idx_fit]
Xv, yv = X[idx_val], y[idx_val]
Xt, yt = X[idx_te], y[idx_te]

# ── Train accuracy-first boosters (mild weighting only via season recency) ────
models = {}
from catboost import CatBoostClassifier
print("training CatBoost...")
cb = CatBoostClassifier(iterations=900, depth=7, learning_rate=0.04,
                        l2_leaf_reg=4, loss_function="MultiClass",
                        random_seed=42, verbose=False)
cb.fit(Xf, yf, sample_weight=swf)
models["cat"] = cb

import xgboost as xgb
print("training XGBoost...")
xc = xgb.XGBClassifier(n_estimators=700, max_depth=6, learning_rate=0.04,
                       subsample=0.85, colsample_bytree=0.8, reg_lambda=2,
                       objective="multi:softprob", num_class=3,
                       eval_metric="mlogloss", n_jobs=-1, random_state=42)
xc.fit(Xf, yf, sample_weight=swf)
models["xgb"] = xc

from lightgbm import LGBMClassifier
print("training LightGBM...")
lg = LGBMClassifier(n_estimators=800, num_leaves=64, learning_rate=0.035,
                    subsample=0.85, colsample_bytree=0.8, reg_lambda=2,
                    n_jobs=-1, random_state=42, verbose=-1)
lg.fit(Xf, yf, sample_weight=swf)
models["lgb"] = lg

# ── Tune blend on VAL ─────────────────────────────────────────────────────────
pv = {k: m.predict_proba(Xv) for k, m in models.items()}
pt = {k: m.predict_proba(Xt) for k, m in models.items()}
keys = list(models)
grid = [0.0, 0.5, 1.0, 1.5, 2.0]
best = None
for combo in itertools.product(grid, repeat=len(keys)):
    if sum(combo) == 0:
        continue
    w = np.array(combo) / sum(combo)
    pred = np.argmax(sum(wi * pv[k] for wi, k in zip(w, keys)), axis=1)
    acc = accuracy_score(yv, pred)
    if best is None or acc > best[0]:
        best = (acc, dict(zip(keys, combo)), w)
acc_v, wmap, w = best
print(f"\nval-tuned weights: {wmap}  (val acc {acc_v*100:.1f}%)")

# ── Judge once on the untouched test set ──────────────────────────────────────
blend_t = sum(wi * pt[k] for wi, k in zip(w, keys))
pred_t = np.argmax(blend_t, axis=1)
conf_t = blend_t.max(axis=1)
acc = accuracy_score(yt, pred_t) * 100
f1m = f1_score(yt, pred_t, average="macro")
dr = recall_score(yt, pred_t, labels=[1], average="macro", zero_division=0) * 100
print(f"\nTEST: accuracy={acc:.1f}%  macroF1={f1m:.3f}  draw_recall={dr:.1f}%")
for th in [0.5, 0.6, 0.7]:
    m = conf_t >= th
    if m.sum():
        print(f"  conf>={int(th*100)}%: {m.sum()} matches -> {(pred_t[m]==yt[m]).mean()*100:.1f}%")
print("  (deployed baseline: 50.7%)")

if acc <= 51.7:
    print("\nGain < 1pp — NOT swapping the deployed model.")
    sys.exit(0)

# ── Swap into the deployed ensemble (keep scaler/lr/rf for compatibility) ─────
old = joblib.load(MODEL_PKL)
backup = MODEL_PKL.replace(".pkl", "_backup_pre_accuracy.pkl")
if not os.path.exists(backup):
    shutil.copy2(MODEL_PKL, backup)
    print(f"backup -> {backup}")

old.cat = models["cat"]
old.xgb_clf = models["xgb"]
old.lgb = models["lgb"]
old.meta_learner = None
# weights order: [lr, rf, xgb, et, lgb, cat]
old.weights = [0.0, 0.0, float(wmap.get("xgb", 0)), 0.0,
               float(wmap.get("lgb", 0)), float(wmap.get("cat", 0))]
joblib.dump(old, MODEL_PKL)
print(f"deployed -> {MODEL_PKL}  weights={old.weights}")

meta = json.load(open(META))
meta["combiner"] = "accuracy_first_soft_vote"
meta["weights"] = wmap
meta["holdout_accuracy"] = round(acc, 1)
meta["holdout_macro_f1"] = round(f1m, 3)
json.dump(meta, open(META, "w"), indent=2)
print("meta updated")
