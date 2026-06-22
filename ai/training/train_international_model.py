"""
Train a dedicated INTERNATIONAL match model on real national-team history.

Data: martj42 international results (49k matches, 1872-present).
Method:
  1. Replay the World Football Elo chronologically over every match
     (eloratings.net formula: K by tournament importance, goal-margin
     multiplier, +100 home advantage unless neutral).
  2. Build pre-match features (Elo, last-5 form, h2h, neutrality, importance)
     for matches from 1995 onward.
  3. HONEST time split: train < 2024-01-01, test >= 2024 (no leakage).
  4. Train CatBoost; save model + the final computed Elo table.

The AI service blends this model into World Cup / Copa America predictions.
"""
import os, sys, json, warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
AI_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV = os.path.join(AI_DIR, "historical_data", "international_results.csv")
OUT_PKL = os.path.join(AI_DIR, "saved_models", "international_predictor.pkl")
OUT_ELO = os.path.join(AI_DIR, "saved_models", "international_elo.json")

df = pd.read_csv(CSV)
df["date"] = pd.to_datetime(df["date"])
df = df.dropna(subset=["home_score", "away_score"]).sort_values("date").reset_index(drop=True)
print(f"{len(df):,} matches  {df.date.min().date()} -> {df.date.max().date()}")

# ── Tournament importance (Elo K-factor) ──────────────────────────────────────
def k_factor(t):
    t = str(t).lower()
    if "fifa world cup" in t and "qualif" not in t: return 60
    if any(x in t for x in ["euro", "copa américa", "copa america", "african cup",
                            "afc asian cup", "gold cup", "confederations"]) and "qualif" not in t:
        return 50
    if "qualif" in t or "nations league" in t: return 40
    if "friendly" in t: return 20
    return 30

def margin_mult(gd):
    gd = abs(gd)
    if gd <= 1: return 1.0
    if gd == 2: return 1.5
    return 1.75 + max(0, gd - 3) / 8.0

# ── Replay Elo + collect per-team rolling state ───────────────────────────────
elo, hist, h2h = {}, {}, {}
E = lambda t: elo.get(t, 1500.0)
rows = []
FEATS = ["elo_home", "elo_away", "elo_diff", "neutral", "importance",
         "home_pts5", "home_gf5", "home_ga5", "away_pts5", "away_gf5", "away_ga5",
         "h2h_home_rate", "h2h_draw_rate"]

for r in df.itertuples(index=False):
    h, a = r.home_team, r.away_team
    hs, as_ = int(r.home_score), int(r.away_score)
    neutral = bool(r.neutral)
    K = k_factor(r.tournament)
    eh, ea = E(h), E(a)

    # Build the training row BEFORE updating state (pre-match info only)
    if r.date.year >= 1995:
        fh, fa = hist.get(h, []), hist.get(a, [])
        if len(fh) >= 3 and len(fa) >= 3:
            f5h, f5a = fh[-5:], fa[-5:]
            key = tuple(sorted([h, a]))
            meetings = h2h.get(key, [])[-10:]
            n_m = len(meetings)
            rows.append({
                "date": r.date,
                "elo_home": eh, "elo_away": ea, "elo_diff": eh - ea,
                "neutral": 1 if neutral else 0, "importance": K,
                "home_pts5": sum(p for p, _, _ in f5h),
                "home_gf5": np.mean([g for _, g, _ in f5h]),
                "home_ga5": np.mean([c for _, _, c in f5h]),
                "away_pts5": sum(p for p, _, _ in f5a),
                "away_gf5": np.mean([g for _, g, _ in f5a]),
                "away_ga5": np.mean([c for _, _, c in f5a]),
                "h2h_home_rate": (sum(1 for w in meetings if w == h) / n_m) if n_m else 0.33,
                "h2h_draw_rate": (sum(1 for w in meetings if w == "D") / n_m) if n_m else 0.27,
                "y": 0 if hs > as_ else (1 if hs == as_ else 2),
            })

    # Elo update (eloratings.net): home adv +100 unless neutral
    d = (eh + (0 if neutral else 100)) - ea
    exp_h = 1.0 / (1.0 + 10 ** (-d / 400.0))
    res_h = 1.0 if hs > as_ else (0.5 if hs == as_ else 0.0)
    delta = K * margin_mult(hs - as_) * (res_h - exp_h)
    elo[h] = eh + delta
    elo[a] = ea - delta

    # Rolling form (points, goals for, goals against)
    ph = 3 if hs > as_ else (1 if hs == as_ else 0)
    pa = 3 if as_ > hs else (1 if hs == as_ else 0)
    hist.setdefault(h, []).append((ph, hs, as_))
    hist.setdefault(a, []).append((pa, as_, hs))
    key = tuple(sorted([h, a]))
    h2h.setdefault(key, []).append(h if hs > as_ else (a if as_ > hs else "D"))

data = pd.DataFrame(rows)
print(f"feature rows: {len(data):,}")

# ── Honest time split ─────────────────────────────────────────────────────────
tr = data[data.date < "2024-01-01"]
te = data[data.date >= "2024-01-01"]
Xtr, ytr = tr[FEATS].values, tr["y"].values
Xte, yte = te[FEATS].values, te["y"].values
print(f"train: {len(tr):,} (<2024)   test: {len(te):,} (2024-2026, unseen)")

from catboost import CatBoostClassifier
from sklearn.metrics import accuracy_score, f1_score, recall_score
m = CatBoostClassifier(iterations=700, depth=6, learning_rate=0.05,
                       loss_function="MultiClass", random_seed=42, verbose=False)
m.fit(Xtr, ytr)
proba = m.predict_proba(Xte)
pred = np.argmax(proba, axis=1)
conf = proba.max(axis=1)

acc = accuracy_score(yte, pred) * 100
print(f"\nTEST accuracy: {acc:.1f}%   macroF1: {f1_score(yte, pred, average='macro'):.3f}"
      f"   draw recall: {recall_score(yte, pred, labels=[1], average='macro', zero_division=0)*100:.0f}%")
# Baselines
elo_fav = np.where(te["elo_diff"].values + np.where(te["neutral"].values == 0, 100, 0) > 0, 0, 2)
print(f"baseline pick-Elo-favourite: {accuracy_score(yte, elo_fav)*100:.1f}%")
print(f"baseline always-home:        {(yte == 0).mean()*100:.1f}%   draw rate: {(yte==1).mean()*100:.1f}%")
for th in (0.5, 0.6):
    msk = conf >= th
    if msk.sum():
        print(f"conf>={int(th*100)}%: {msk.sum()} matches -> {(pred[msk]==yte[msk]).mean()*100:.1f}%")

import joblib
joblib.dump({"model": m, "features": FEATS}, OUT_PKL)
top = sorted(elo.items(), key=lambda kv: -kv[1])[:60]
json.dump({t: round(v) for t, v in top}, open(OUT_ELO, "w"), indent=1)
print(f"\nsaved -> {OUT_PKL}")
print("computed Elo top 10:", [(t, round(v)) for t, v in top[:10]])
