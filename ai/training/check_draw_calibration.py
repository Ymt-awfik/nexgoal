"""
Draw-calibration check: run the FULL production pipeline (predict() with all
draw boosts) over a sample of held-out matches and compare the predicted draw
probability against how often draws actually happened, per bucket.

Perfectly calibrated: matches with predicted draw ~35% should BE draws ~35% of
the time. If actual << predicted, the draw boosts over-correct.
"""
import os, sys, json, warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, AI_DIR)

from sklearn.model_selection import train_test_split
from models import match_predictor as mp

FEAT_CSV = os.path.join(AI_DIR, "historical_data", "historical_features.csv")
META = os.path.join(AI_DIR, "saved_models", "match_predictor_meta.json")
N_SAMPLE = 2500

df = pd.read_csv(FEAT_CSV)
feats = json.load(open(META)).get("features", [])
for c in feats:
    if c not in df.columns:
        df[c] = 0

y = df["outcome"].astype(int).values
idx = np.arange(len(df))
_, idx_te = train_test_split(idx, test_size=0.20, random_state=42, stratify=y)
rng = np.random.RandomState(7)
sample = rng.choice(idx_te, size=min(N_SAMPLE, len(idx_te)), replace=False)

rows = df.iloc[sample]
y_s = y[sample]

pred_draw, headline = [], []
for _, r in rows.iterrows():
    f = {k: (0 if pd.isna(r.get(k, 0)) else r.get(k, 0)) for k in feats}
    out = mp.predict(f)
    pred_draw.append(out["probabilities"]["Draw"])
    headline.append(out["predicted_class"])

pred_draw = np.array(pred_draw)
headline = np.array(headline)
actual_draw = (y_s == 1).astype(int)

print(f"sample: {len(sample)} held-out matches (full pipeline incl. boosts)")
print(f"actual draw rate:        {actual_draw.mean()*100:.1f}%")
print(f"mean predicted p(draw):  {pred_draw.mean()*100:.1f}%")
print(f"headline draw picks:     {(headline==1).mean()*100:.1f}% of matches")
print("\ncalibration by predicted-draw bucket:")
print(f"{'bucket':<14}{'n':>6}{'mean pred':>11}{'actual':>9}{'gap':>8}")
for lo, hi in [(0, .25), (.25, .30), (.30, .35), (.35, .40), (.40, 1.0)]:
    m = (pred_draw >= lo) & (pred_draw < hi)
    if m.sum() == 0:
        continue
    print(f"{f'{lo:.2f}-{hi:.2f}':<14}{m.sum():>6}{pred_draw[m].mean()*100:>10.1f}%"
          f"{actual_draw[m].mean()*100:>8.1f}%{(pred_draw[m].mean()-actual_draw[m].mean())*100:>+7.1f}")
# accuracy of headline picks on this sample
print(f"\nheadline accuracy on sample: {(headline==y_s).mean()*100:.1f}%")
