"""
Fetch real xG data from Understat and merge into historical_features.csv.

Uses the `understat` Python package (pip install understat aiohttp).
Covers EPL, La Liga, Bundesliga, Serie A, Ligue 1 — 2014/15 onwards.

Usage:
    python ai/training/fetch_understat_xg.py           # fetch + merge + retrain
    python ai/training/fetch_understat_xg.py --fetch-only
    python ai/training/fetch_understat_xg.py --merge-only

Output:
    ai/historical_data/understat_xg.csv     raw xG per match
    ai/historical_data/historical_features.csv  updated with real xG columns
"""

import os, sys, asyncio, argparse
import numpy as np
import pandas as pd
from difflib import SequenceMatcher

try:
    import aiohttp
    import understat as understat_pkg
except ImportError:
    print("Missing dependencies — run: pip install understat aiohttp")
    sys.exit(1)

# ──────────────────────────────────────────────────────────────────────────────
HIST_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "historical_data")
XG_CSV   = os.path.join(HIST_DIR, "understat_xg.csv")
FEAT_CSV = os.path.join(HIST_DIR, "historical_features.csv")

UNDERSTAT_LEAGUES = {
    "EPL":        39,
    "La liga":    140,
    "Bundesliga": 78,
    "Serie A":    135,
    "Ligue 1":    61,
}

SEASONS = list(range(2014, 2025))

# Understat name → football-data.co.uk name
NAME_MAP = {
    "Manchester City":         "Man City",
    "Manchester United":       "Man United",
    "Wolverhampton Wanderers": "Wolves",
    "Newcastle United":        "Newcastle",
    "Leicester City":          "Leicester",
    "West Bromwich Albion":    "West Brom",
    "Stoke City":              "Stoke",
    "Swansea City":            "Swansea",
    "Huddersfield":            "Huddersfield",
    "Cardiff City":            "Cardiff",
    "Luton":                   "Luton Town",
    "Borussia Dortmund":       "Dortmund",
    "Bayer Leverkusen":        "Leverkusen",
    "Eintracht Frankfurt":     "Ein Frankfurt",
    "Borussia M.Gladbach":     "M'gladbach",
    "Schalke 04":              "Schalke 04",
    "TSG Hoffenheim":          "Hoffenheim",
    "VfB Stuttgart":           "Stuttgart",
    "1. FC Koeln":             "FC Koln",
    "1. FC Köln":              "FC Koln",
    "FC Augsburg":             "Augsburg",
    "Hamburger SV":            "Hamburg",
    "SV Darmstadt 98":         "Darmstadt",
    "1. FC Heidenheim 1846":   "Heidenheim",
    "Atletico Madrid":         "Ath Madrid",
    "Athletic Club":           "Ath Bilbao",
    "Real Sociedad":           "Sociedad",
    "Real Betis":              "Betis",
    "Real Valladolid":         "Valladolid",
    "UD Almeria":              "Almeria",
    "Inter Milan":             "Inter",
    "AC Milan":                "Milan",
    "SS Lazio":                "Lazio",
    "AS Roma":                 "Roma",
    "Hellas Verona":           "Verona",
    "Paris Saint-Germain":     "Paris SG",
    "Olympique Lyonnais":      "Lyon",
    "Olympique Marseille":     "Marseille",
    "Stade Rennais":           "Rennes",
    "AS Monaco":               "Monaco",
    "RC Strasbourg":           "Strasbourg",
    "OGC Nice":                "Nice",
    "Stade Brestois 29":       "Brest",
    "Stade de Reims":          "Reims",
    "SC Angers":               "Angers",
    "Girondins Bordeaux":      "Bordeaux",
    "Dijon FCO":               "Dijon",
    "Amiens SC":               "Amiens",
}


# ──────────────────────────────────────────────────────────────────────────────
# Async fetch
# ──────────────────────────────────────────────────────────────────────────────
async def fetch_league_season(session, league: str, season: int) -> list:
    try:
        u = understat_pkg.Understat(session)
        matches = await u.get_league_results(league, season)
        rows = []
        for m in matches:
            xg = m.get("xG", {})
            rows.append({
                "date":      str(m.get("datetime", ""))[:10],
                "home_team": m.get("h", {}).get("title", ""),
                "away_team": m.get("a", {}).get("title", ""),
                "league_id": UNDERSTAT_LEAGUES[league],
                "xg_home":   round(float(xg.get("h", 0) or 0), 3),
                "xg_away":   round(float(xg.get("a", 0) or 0), 3),
                "season":    season,
            })
        return rows
    except Exception as e:
        print(f"    WARN {league}/{season}: {e}")
        return []


async def fetch_all() -> pd.DataFrame:
    all_rows = []
    async with aiohttp.ClientSession() as session:
        for league in UNDERSTAT_LEAGUES:
            for season in SEASONS:
                print(f"  {league} {season}...", end=" ", flush=True)
                rows = await fetch_league_season(session, league, season)
                print(f"{len(rows)} matches")
                all_rows.extend(rows)
                await asyncio.sleep(0.5)   # polite delay
    df = pd.DataFrame(all_rows)
    df.to_csv(XG_CSV, index=False)
    print(f"\nSaved {len(df)} xG rows -> {XG_CSV}")
    return df


# ──────────────────────────────────────────────────────────────────────────────
# Fuzzy name matching
# ──────────────────────────────────────────────────────────────────────────────
def _norm(name: str) -> str:
    return NAME_MAP.get(name, name).lower().strip()


def _sim(a: str, b: str) -> float:
    return SequenceMatcher(None, a, b).ratio()


# ──────────────────────────────────────────────────────────────────────────────
# Merge
# ──────────────────────────────────────────────────────────────────────────────
def merge_xg(xg_df: pd.DataFrame, feat_df: pd.DataFrame) -> pd.DataFrame:
    print("\nMerging real xG into historical features...")

    # Build lookup: {(date_str, league_id): [row, ...]}
    lookup: dict = {}
    for _, r in xg_df.iterrows():
        key = (str(r["date"])[:10], int(r["league_id"]))
        lookup.setdefault(key, []).append(r)

    h_xg_real, a_xg_real = [], []
    matched = 0

    for _, frow in feat_df.iterrows():
        date_s = str(frow.get("date", ""))[:10]
        lid    = int(frow.get("league_id", 0))
        hn     = str(frow.get("home", "")).lower()
        an     = str(frow.get("away", "")).lower()

        best_h, best_a, best_sc = np.nan, np.nan, 0.0
        for cand in lookup.get((date_s, lid), []):
            sc = (_sim(_norm(str(cand["home_team"])), hn) +
                  _sim(_norm(str(cand["away_team"])), an)) / 2
            if sc > best_sc and sc >= 0.70:
                best_sc = sc
                best_h  = float(cand["xg_home"])
                best_a  = float(cand["xg_away"])

        if not np.isnan(best_h):
            matched += 1
        h_xg_real.append(round(best_h, 3) if not np.isnan(best_h) else np.nan)
        a_xg_real.append(round(best_a, 3) if not np.isnan(best_a) else np.nan)

    out = feat_df.copy()
    out["home_xg_real"] = h_xg_real
    out["away_xg_real"] = a_xg_real

    proxy_h = out.get("home_xg_approx", pd.Series(0.0, index=out.index))
    proxy_a = out.get("away_xg_approx", pd.Series(0.0, index=out.index))
    out["home_xg_real"] = out["home_xg_real"].fillna(proxy_h).round(3)
    out["away_xg_real"] = out["away_xg_real"].fillna(proxy_a).round(3)
    out["xg_diff_real"] = (out["home_xg_real"] - out["away_xg_real"]).round(3)

    # Replace primary xG columns
    out["home_xg_approx"] = out["home_xg_real"]
    out["away_xg_approx"] = out["away_xg_real"]
    out["xg_diff"]        = out["xg_diff_real"]

    pct = 100 * matched // len(out)
    print(f"  Matched {matched}/{len(out)} rows ({pct}%) to real xG")
    print(f"  {len(out)-matched} rows keep SOT proxy xG (non-covered leagues/seasons)")

    # Recompute rolling window columns from real per-match xG
    out = _recompute_xg_windows(out)
    return out


def _recompute_xg_windows(df: pd.DataFrame) -> pd.DataFrame:
    """
    Recompute home_xg_r3 / home_xg_r10 (and away equivalents) from the
    per-match real xG values now stored in home_xg_real / away_xg_real.
    Must be called on date-sorted data so rolling order is correct.
    """
    from collections import deque

    if "home" not in df.columns or "away" not in df.columns:
        print("  SKIP window recompute — no home/away columns in CSV")
        return df

    print("  Recomputing xG rolling windows from real per-match values...")
    df = df.sort_values("date").reset_index(drop=True)
    xg_buf: dict = {}

    h_r3, h_r10, a_r3, a_r10 = [], [], [], []

    for _, row in df.iterrows():
        ht = str(row["home"]); at = str(row["away"])
        if ht not in xg_buf: xg_buf[ht] = deque(maxlen=10)
        if at not in xg_buf: xg_buf[at] = deque(maxlen=10)

        def _w(buf, n):
            d = list(buf)[-n:]
            return round(float(np.mean(d)), 3) if d else 0.0

        h_r3.append(_w(xg_buf[ht], 3));  h_r10.append(_w(xg_buf[ht], 10))
        a_r3.append(_w(xg_buf[at], 3));  a_r10.append(_w(xg_buf[at], 10))

        xg_buf[ht].append(float(row["home_xg_real"]))
        xg_buf[at].append(float(row["away_xg_real"]))

    df["home_xg_r3"]  = h_r3;  df["away_xg_r3"]  = a_r3
    df["xg_diff_r3"]  = (df["home_xg_r3"]  - df["away_xg_r3"]).round(3)
    df["home_xg_r10"] = h_r10; df["away_xg_r10"] = a_r10
    df["xg_diff_r10"] = (df["home_xg_r10"] - df["away_xg_r10"]).round(3)
    print("  xG rolling windows updated from real values")
    return df


# ──────────────────────────────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--fetch-only",  action="store_true")
    parser.add_argument("--merge-only",  action="store_true")
    args = parser.parse_args()

    if not args.merge_only:
        print("=== Fetching xG from Understat ===")
        xg_df = asyncio.run(fetch_all())
    else:
        if not os.path.exists(XG_CSV):
            print(f"ERROR: {XG_CSV} not found — run without --merge-only first.")
            sys.exit(1)
        xg_df = pd.read_csv(XG_CSV)
        print(f"Loaded {len(xg_df)} xG rows from cache")

    if args.fetch_only:
        return

    if not os.path.exists(FEAT_CSV):
        print(f"ERROR: {FEAT_CSV} not found — run build_historical_features.py first.")
        sys.exit(1)

    feat_df = pd.read_csv(FEAT_CSV)
    print(f"Loaded {len(feat_df)} rows from historical_features.csv")

    merged = merge_xg(xg_df, feat_df)
    merged.to_csv(FEAT_CSV, index=False)
    print(f"Updated {FEAT_CSV} with real xG values")
    print("\nNext: python ai/training/train_models.py")


if __name__ == "__main__":
    main()
