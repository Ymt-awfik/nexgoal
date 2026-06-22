"""
Build DL Features Pipeline
Trains all three DL models (GNN, Transformer, Shot CNN) and adds their
output features to historical_features.csv, then triggers a full retrain.

Run:
    python ai/training/build_dl_features.py
    python ai/training/build_dl_features.py --skip-shots   # skip shot data fetch
    python ai/training/build_dl_features.py --shots-only   # only fetch shots
"""

import os, sys, argparse, asyncio
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

HIST_CSV = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "historical_data", "historical_features.csv")

CLASS_WEIGHTS = {0: 1.0, 1: 1.8, 2: 1.1}


# ── GNN features ─────────────────────────────────────────────────────────────

def add_gnn_features(df: pd.DataFrame) -> pd.DataFrame:
    print("\n=== Building GNN Features ===")
    from models.gnn_team_strength import build_gnn_features

    if "home" not in df.columns or "league_id" not in df.columns:
        print("  SKIP — missing home/league_id columns")
        df["home_gnn_str"] = 0.0
        df["away_gnn_str"] = 0.0
        df["gnn_diff"]     = 0.0
        return df

    results = build_gnn_features(df)
    df = df.copy().sort_values("date").reset_index(drop=True)
    df["home_gnn_str"] = [results.get(i, {}).get("home_gnn_str", 0.0) for i in df.index]
    df["away_gnn_str"] = [results.get(i, {}).get("away_gnn_str", 0.0) for i in df.index]
    df["gnn_diff"]     = [results.get(i, {}).get("gnn_diff", 0.0)     for i in df.index]
    print(f"  GNN features added — non-zero: {(df['gnn_diff'] != 0).sum()}/{len(df)}")
    return df


# ── Transformer features ──────────────────────────────────────────────────────

def add_transformer_features(df: pd.DataFrame) -> pd.DataFrame:
    print("\n=== Training Match Transformer ===")
    from models.match_transformer import train_match_transformer, build_transformer_features

    if "home" not in df.columns:
        print("  SKIP — missing home column")
        df["home_transformer_form"] = 0.0
        df["away_transformer_form"] = 0.0
        df["transformer_diff"]      = 0.0
        return df

    model = train_match_transformer(df, CLASS_WEIGHTS, epochs=80, batch_size=512,
                                     lr=5e-4, patience=12)
    print("  Transformer trained. Computing features...")
    results = build_transformer_features(df, model)
    df = df.copy().sort_values("date").reset_index(drop=True)
    df["home_transformer_form"] = [results.get(i, {}).get("home_transformer_form", 0.0) for i in df.index]
    df["away_transformer_form"] = [results.get(i, {}).get("away_transformer_form", 0.0) for i in df.index]
    df["transformer_diff"]      = [results.get(i, {}).get("transformer_diff", 0.0)      for i in df.index]
    print(f"  Transformer features added — non-zero: {(df['transformer_diff'] != 0).sum()}/{len(df)}")
    return df


# ── Shot CNN features ─────────────────────────────────────────────────────────

def fetch_shots():
    print("\n=== Fetching Understat Shot Data ===")
    from models.shot_map_cnn import fetch_all_shot_data, save_shot_maps
    shots_for, shots_against = asyncio.run(fetch_all_shot_data())
    maps, teams = save_shot_maps(shots_for, shots_against)
    print(f"  Fetched shots for {len(teams)} teams")
    return maps, teams


def add_shot_cnn_features(df: pd.DataFrame) -> pd.DataFrame:
    print("\n=== Training Shot Map CNN ===")
    from models.shot_map_cnn import load_shot_maps, train_shot_cnn, load_shot_cnn, ShotMapCNN
    from difflib import SequenceMatcher

    maps, teams = load_shot_maps()
    if maps is None:
        print("  No shot maps found — run with --shots-only first. Skipping.")
        df["home_shot_str"]  = 0.0
        df["away_shot_str"]  = 0.0
        df["shot_style_diff"] = 0.0
        return df

    model = train_shot_cnn(maps, teams, df, CLASS_WEIGHTS, epochs=80, patience=15)

    # Compute per-row scalar features
    team_list = list(teams)
    team_idx  = {t: i for i, t in enumerate(team_list)}

    def best_match(name):
        best_i, best_s = 0, 0.0
        nl = name.lower()
        for i, t in enumerate(team_list):
            s = SequenceMatcher(None, nl, t.lower()).ratio()
            if s > best_s:
                best_s, best_i = s, i
        return best_i if best_s > 0.55 else 0

    import torch
    model.eval()
    h_strs, a_strs = [], []
    for _, row in df.iterrows():
        hi = team_idx.get(str(row.get("home", "")), best_match(str(row.get("home", ""))))
        ai = team_idx.get(str(row.get("away", "")), best_match(str(row.get("away", ""))))
        with torch.no_grad():
            h_emb = model.encode_raw(torch.FloatTensor(maps[[hi]])).numpy()[0]
            a_emb = model.encode_raw(torch.FloatTensor(maps[[ai]])).numpy()[0]
        h_strs.append(round(float(np.linalg.norm(h_emb)), 4))
        a_strs.append(round(float(np.linalg.norm(a_emb)), 4))

    df = df.copy()
    df["home_shot_str"]  = h_strs
    df["away_shot_str"]  = a_strs
    df["shot_style_diff"] = np.round(np.array(h_strs) - np.array(a_strs), 4)
    print(f"  Shot CNN features added — non-zero: {(df['shot_style_diff'] != 0).sum()}/{len(df)}")
    return df


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-shots",  action="store_true", help="Skip shot data fetch+CNN")
    parser.add_argument("--shots-only",  action="store_true", help="Only fetch shot data")
    args = parser.parse_args()

    if args.shots_only:
        fetch_shots()
        print("\nShot data fetched. Run without --shots-only to train CNN and other models.")
        return

    # Load CSV
    print(f"Loading {HIST_CSV}...")
    df = pd.read_csv(HIST_CSV)
    print(f"  {len(df)} rows, {len(df.columns)} columns")

    # 1. GNN
    df = add_gnn_features(df)

    # 2. Transformer
    df = add_transformer_features(df)

    # 3. Shot CNN (optional)
    if not args.skip_shots:
        from models.shot_map_cnn import SHOT_DATA_PATH
        if not os.path.exists(SHOT_DATA_PATH):
            print("\n  Shot data not found. Fetching now (this takes ~10 minutes)...")
            fetch_shots()
        df = add_shot_cnn_features(df)
    else:
        print("\n  Skipping shot CNN (--skip-shots)")
        df["home_shot_str"]   = 0.0
        df["away_shot_str"]   = 0.0
        df["shot_style_diff"] = 0.0

    # Save updated CSV
    df.to_csv(HIST_CSV, index=False)
    print(f"\nSaved updated CSV ({len(df.columns)} columns) -> {HIST_CSV}")
    print("\nNew features added:")
    new_cols = ["home_gnn_str", "away_gnn_str", "gnn_diff",
                "home_transformer_form", "away_transformer_form", "transformer_diff",
                "home_shot_str", "away_shot_str", "shot_style_diff"]
    for col in new_cols:
        if col in df.columns:
            nz = (df[col] != 0).sum()
            print(f"  {col}: {nz}/{len(df)} non-zero, "
                  f"mean={df[col].mean():.4f}, std={df[col].std():.4f}")

    print("\nNow run: python ai/training/train_models.py")


if __name__ == "__main__":
    main()
