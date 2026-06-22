"""
Build per-league calibration data from raw football-data.co.uk CSVs.

Run:  python ai/training/build_league_calibration.py
Output: ai/saved_models/league_calibration_data.json
"""

import os
import glob
import json
import warnings
import numpy as np
import pandas as pd
from collections import defaultdict

warnings.filterwarnings("ignore")

HIST_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "historical_data")
OUT_DIR  = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved_models")
OUTPUT   = os.path.join(OUT_DIR, "league_calibration_data.json")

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

os.makedirs(OUT_DIR, exist_ok=True)


def load_results():
    paths = sorted(glob.glob(os.path.join(HIST_DIR, "*.csv")))
    print(f"Found {len(paths)} CSV files")
    rows = []
    for path in paths:
        fname = os.path.basename(path)
        parts = fname.replace(".csv", "").split("_")
        if len(parts) != 2:
            continue
        div = parts[0]
        lid = DIV_TO_LEAGUE_ID.get(div, 0)
        if not lid:
            continue
        try:
            df = pd.read_csv(path, encoding="latin-1", low_memory=False)
        except Exception:
            continue
        df.columns = [c.strip().upper() for c in df.columns]
        ftr_col = "FTR" if "FTR" in df.columns else ("RES" if "RES" in df.columns else None)
        if not ftr_col:
            continue
        for _, r in df.iterrows():
            ftr = str(r.get(ftr_col, "")).strip().upper()
            if ftr not in ("H", "D", "A"):
                continue
            rows.append({"league_id": lid, "ftr": ftr})
    return pd.DataFrame(rows)


def main():
    df = load_results()
    if df.empty:
        print("No data found — using hard-coded defaults.")
        return

    cal = {}
    for lid, grp in df.groupby("league_id"):
        total = len(grp)
        if total < 100:
            continue  # too few matches for reliable estimate
        h = (grp["ftr"] == "H").sum() / total
        d = (grp["ftr"] == "D").sum() / total
        a = (grp["ftr"] == "A").sum() / total
        cal[str(lid)] = {"home": round(h, 4), "draw": round(d, 4), "away": round(a, 4)}
        print(f"  League {lid:4d}: H={h:.3f}  D={d:.3f}  A={a:.3f}  (n={total})")

    with open(OUTPUT, "w") as f:
        json.dump(cal, f, indent=2)
    print(f"\nSaved {len(cal)} league calibration records → {OUTPUT}")


if __name__ == "__main__":
    main()
