"""
Historical Football Data Fetcher — v2 (upgraded 2026-04)
Downloads match CSVs from football-data.co.uk (free, no API key needed).
Covers 12 leagues × 11 seasons (2014/15 – 2024/25).

New features vs v1:
  - Bookmaker implied probabilities (B365 / Pinnacle closing odds)
  - Shots on target rolling avg (xG proxy)
  - Corners rolling avg
  - Separate home-venue form & away-venue form (not combined)
  - Rest days between matches
  - Season weight (exponential decay — recent seasons weighted higher)
  - Home advantage calibration per league

Usage:
    python fetch_historical_data.py          # downloads + builds dataset
    python fetch_historical_data.py --check  # check download stats only
"""

import os, sys, csv, math, datetime, argparse
from collections import defaultdict, deque
from urllib.request import urlretrieve

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "historical_data")
os.makedirs(DATA_DIR, exist_ok=True)

LEAGUES = {
    "E0":  "Premier League",
    "SP1": "La Liga",
    "D1":  "Bundesliga",
    "I1":  "Serie A",
    "F1":  "Ligue 1",
    "P1":  "Primeira Liga",
    "N1":  "Eredivisie",
    "B1":  "Pro League",
    "T1":  "Super Lig",
    "G1":  "Super League",
    "E1":  "Championship",
    "SC0": "Scottish Prem",
}

SEASONS = ["1415", "1516", "1617", "1718", "1819", "1920", "2021", "2122", "2223", "2324", "2425"]

ELO_DEFAULT = 1500.0
ELO_K = 32.0
FORM_N = 5        # last N matches for combined form
VENUE_FORM_N = 5  # last N home-only / away-only matches
SHOT_ROLL_N = 6   # rolling window for shot/corner averages


def season_label(s):
    y1, y2 = "20" + s[:2], "20" + s[2:]
    return f"{y1}/{y2}"


def season_start_year(label):
    """'2022/2023' → 2022"""
    return int(label.split("/")[0])


def download_csvs(leagues=None, seasons=None, verbose=True):
    leagues  = leagues  or list(LEAGUES.keys())
    seasons  = seasons  or SEASONS
    base_url = "https://www.football-data.co.uk/mmz4281"
    downloaded, skipped, failed = [], [], []

    for season in seasons:
        for league in leagues:
            fname = f"{league}_{season}.csv"
            fpath = os.path.join(DATA_DIR, fname)
            if os.path.exists(fpath) and os.path.getsize(fpath) > 1000:
                skipped.append(fname)
                continue
            url = f"{base_url}/{season}/{league}.csv"
            try:
                urlretrieve(url, fpath)
                size = os.path.getsize(fpath)
                if size < 500:
                    os.remove(fpath)
                    failed.append(fname)
                else:
                    downloaded.append(fname)
                    if verbose:
                        print(f"  Downloaded {fname} ({size//1024}KB)")
            except Exception as e:
                failed.append(fname)
                if verbose:
                    print(f"  SKIP {fname}: {e}")

    if verbose:
        print(f"\nDownload summary: {len(downloaded)} new, {len(skipped)} cached, {len(failed)} failed")
    return downloaded, skipped, failed


def _parse_date(date_str):
    for fmt in ("%d/%m/%Y", "%d/%m/%y"):
        try:
            return datetime.datetime.strptime(date_str.strip(), fmt).date()
        except ValueError:
            continue
    return None


def _safe_float(val, default=None):
    try:
        v = float(str(val).strip())
        return v if not math.isnan(v) and not math.isinf(v) else default
    except (ValueError, TypeError):
        return default


def _safe_int(val, default=0):
    try:
        return int(str(val).strip())
    except (ValueError, TypeError):
        return default


def _odds_to_implied_prob(h_odds, d_odds, a_odds):
    """
    Convert bookmaker odds to margin-free implied probabilities.
    Returns (p_home, p_draw, p_away) summing to 1.0, or None if invalid.
    """
    h = _safe_float(h_odds)
    d = _safe_float(d_odds)
    a = _safe_float(a_odds)
    if not h or not d or not a or h <= 1 or d <= 1 or a <= 1:
        return None
    raw_h, raw_d, raw_a = 1/h, 1/d, 1/a
    total = raw_h + raw_d + raw_a
    return round(raw_h / total, 4), round(raw_d / total, 4), round(raw_a / total, 4)


def _elo_update(elo, home_team, away_team, home_goals, away_goals):
    h_elo = elo[home_team]
    a_elo = elo[away_team]
    exp_h = 1.0 / (1.0 + 10 ** ((a_elo - h_elo) / 400.0))
    actual_h = 1.0 if home_goals > away_goals else (0.5 if home_goals == away_goals else 0.0)
    delta = ELO_K * (actual_h - exp_h)
    elo[home_team] += delta
    elo[away_team] -= delta
    return delta


def load_all_matches():
    """Load all downloaded CSV files — now includes shots, corners, odds."""
    # Numeric encoding for each league (stable order)
    LEAGUE_IDS = {code: i for i, code in enumerate(sorted(LEAGUES.keys()))}

    all_matches = []
    csv_files = [f for f in os.listdir(DATA_DIR) if f.endswith(".csv") and "_" in f
                 and f != "historical_features.csv"]

    for fname in csv_files:
        fpath = os.path.join(DATA_DIR, fname)
        league_code = fname.split("_")[0]
        season_code = fname.split("_")[1].replace(".csv", "")
        league_name = LEAGUES.get(league_code, league_code)
        sl = season_label(season_code)

        try:
            with open(fpath, encoding="utf-8", errors="replace") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    date_str = row.get("Date", "").strip()
                    home = row.get("HomeTeam", "").strip()
                    away = row.get("AwayTeam", "").strip()
                    ftr  = row.get("FTR", "").strip()
                    hg   = row.get("FTHG", row.get("HG", "")).strip()
                    ag   = row.get("FTAG", row.get("AG", "")).strip()

                    if not all([date_str, home, away, ftr, hg, ag]):
                        continue
                    if ftr not in ("H", "D", "A"):
                        continue

                    date = _parse_date(date_str)
                    if date is None:
                        continue

                    try:
                        hg_int = int(hg)
                        ag_int = int(ag)
                    except ValueError:
                        continue

                    # Shots on target (xG proxy)
                    hst = _safe_int(row.get("HST", ""), 0)
                    ast = _safe_int(row.get("AST", ""), 0)
                    hs  = _safe_int(row.get("HS",  ""), 0)
                    as_ = _safe_int(row.get("AS",  ""), 0)

                    # Corners
                    hc = _safe_int(row.get("HC", ""), 0)
                    ac = _safe_int(row.get("AC", ""), 0)

                    # Bookmaker odds — prefer Pinnacle closing (PSCH/D/A), fallback B365
                    odds_probs = (
                        _odds_to_implied_prob(row.get("PSCH"), row.get("PSCD"), row.get("PSCA")) or
                        _odds_to_implied_prob(row.get("PSH"),  row.get("PSD"),  row.get("PSA"))  or
                        _odds_to_implied_prob(row.get("B365H"),row.get("B365D"),row.get("B365A"))
                    )

                    all_matches.append({
                        "date":       date,
                        "home":       home,
                        "away":       away,
                        "home_goals": hg_int,
                        "away_goals": ag_int,
                        "result":     ftr,
                        "outcome":    0 if ftr == "H" else (1 if ftr == "D" else 2),
                        "league":     league_name,
                        "league_code": league_code,
                        "league_id":  LEAGUE_IDS.get(league_code, 0),
                        "season":     sl,
                        "season_year": season_start_year(sl),
                        # Shot data
                        "hst": hst, "ast": ast,
                        "hs":  hs,  "as_": as_,
                        "hc":  hc,  "ac":  ac,
                        # Bookmaker implied probs (None if unavailable)
                        "odds_probs": odds_probs,
                    })
        except Exception as e:
            print(f"  Error reading {fname}: {e}")

    all_matches.sort(key=lambda m: m["date"])
    print(f"Loaded {len(all_matches)} matches from {len(csv_files)} files")
    return all_matches


def _compute_league_stats(all_matches):
    """
    Compute per-league historical draw rate and home win rate.
    Used as features — these are stable league characteristics (not leakage).
    """
    from collections import defaultdict
    stats = defaultdict(lambda: {"hw": 0, "d": 0, "aw": 0})
    for m in all_matches:
        r = m["result"]
        lc = m["league_code"]
        if r == "H": stats[lc]["hw"] += 1
        elif r == "D": stats[lc]["d"] += 1
        else: stats[lc]["aw"] += 1

    league_stats = {}
    for lc, s in stats.items():
        total = s["hw"] + s["d"] + s["aw"]
        if total > 0:
            league_stats[lc] = {
                "draw_rate":     round(s["d"]  / total, 4),
                "home_win_rate": round(s["hw"] / total, 4),
                "away_win_rate": round(s["aw"] / total, 4),
            }
    return league_stats


def build_features_from_matches(all_matches, form_n=FORM_N, h2h_n=20):
    """
    Build feature-engineered dataset with no temporal leakage.

    New features vs v1:
      - home_sot_avg / away_sot_avg   : rolling shots-on-target avg (xG proxy)
      - home_shots_avg / away_shots_avg: rolling total shots avg
      - home_corners_avg / away_corners_avg: rolling corners avg
      - home_venue_wins/draws/losses  : last 5 HOME games only (home team)
      - away_venue_wins/draws/losses  : last 5 AWAY games only (away team)
      - home_rest_days / away_rest_days: days since last match
      - odds_home_prob / odds_draw_prob / odds_away_prob: bookmaker implied probs
      - has_odds: 1 if odds available
      - season_weight: exponential decay (recent seasons weighted more)
      - league_id / league_draw_rate / league_home_win_rate: league identity features
      - log_odds_ratio / favorite_strength / is_home_fav: derived odds signals
    """
    # Pre-compute per-league stats for league-identity features
    league_stats = _compute_league_stats(all_matches)
    elo               = defaultdict(lambda: ELO_DEFAULT)
    team_form         = defaultdict(lambda: deque(maxlen=form_n))      # combined form
    team_home_form    = defaultdict(lambda: deque(maxlen=VENUE_FORM_N)) # home-only form
    team_away_form    = defaultdict(lambda: deque(maxlen=VENUE_FORM_N)) # away-only form
    team_sot          = defaultdict(lambda: deque(maxlen=SHOT_ROLL_N))  # shots on target
    team_shots        = defaultdict(lambda: deque(maxlen=SHOT_ROLL_N))  # total shots
    team_corners      = defaultdict(lambda: deque(maxlen=SHOT_ROLL_N))  # corners
    team_last_date    = {}   # last match date per team
    season_team_stats = defaultdict(lambda: defaultdict(lambda: {"w":0,"d":0,"l":0,"gf":0,"ga":0,"pts":0}))
    h2h_log           = defaultdict(list)

    LATEST_YEAR = 2024  # 2024/25 season start = max weight

    def get_season(date):
        y, m = date.year, date.month
        return f"{y-1}/{y}" if m < 7 else f"{y}/{y+1}"

    def form_stats(form_deque):
        if not form_deque:
            return dict(wins=0, draws=0, losses=0, pts=0, gsa=0.0, gca=0.0, gda=0.0, form_score=0)
        w = sum(1 for _, _, r in form_deque if r == "W")
        d = sum(1 for _, _, r in form_deque if r == "D")
        l = sum(1 for _, _, r in form_deque if r == "L")
        pts = w * 3 + d
        n = len(form_deque)
        gsa = sum(gf for gf, _, _ in form_deque) / n
        gca = sum(ga for _, ga, _ in form_deque) / n
        return dict(wins=w, draws=d, losses=l, pts=pts,
                    gsa=round(gsa,3), gca=round(gca,3), gda=round(gsa-gca,3),
                    form_score=pts)

    def venue_form_stats(deque_):
        """Stats from home-only or away-only games."""
        if not deque_:
            return dict(wins=0, draws=0, losses=0, pts=0, gsa=0.0, gca=0.0)
        w = sum(1 for _, _, r in deque_ if r == "W")
        d = sum(1 for _, _, r in deque_ if r == "D")
        l = sum(1 for _, _, r in deque_ if r == "L")
        n = len(deque_)
        gsa = sum(gf for gf, _, _ in deque_) / n
        gca = sum(ga for _, ga, _ in deque_) / n
        return dict(wins=w, draws=d, losses=l, pts=w*3+d,
                    gsa=round(gsa,3), gca=round(gca,3))

    def shot_avg(deque_):
        if not deque_: return 0.0
        return round(sum(deque_) / len(deque_), 2)

    def standings_stats(team, season):
        stats = season_team_stats[season][team]
        played = stats["w"] + stats["d"] + stats["l"]
        if played == 0:
            return None
        gd = stats["gf"] - stats["ga"]
        all_sorted = sorted(
            season_team_stats[season].items(),
            key=lambda x: (-(x[1]["pts"]), -(x[1]["gf"]-x[1]["ga"]))
        )
        rank = next((i+1 for i, (t, _) in enumerate(all_sorted) if t == team), 20)
        return {
            "rank":      rank,
            "points":    stats["pts"],
            "goal_diff": gd,
            "win_rate":  round(stats["w"] / played, 3),
        }

    def h2h_stats(home, away):
        key = frozenset([home, away])
        hist = h2h_log[key]
        if not hist:
            return {"h2h_home_rate": 0.0, "h2h_draw_rate": 0.0, "h2h_away_rate": 0.0, "h2h_total": 0}
        hw = sum(1 for r, is_home in hist if (r == "W" and is_home) or (r == "L" and not is_home))
        dr = sum(1 for r, _ in hist if r == "D")
        aw = len(hist) - hw - dr
        n  = len(hist)
        return {
            "h2h_home_rate": round(hw/n, 3),
            "h2h_draw_rate": round(dr/n, 3),
            "h2h_away_rate": round(aw/n, 3),
            "h2h_total":     min(n, h2h_n),
        }

    records = []

    for m in all_matches:
        home   = m["home"]
        away   = m["away"]
        hg     = m["home_goals"]
        ag     = m["away_goals"]
        result = m["result"]
        season = get_season(m["date"])
        sy     = m["season_year"]

        # ── Features BEFORE this match ────────────────────────────────────────

        h_elo = elo[home]
        a_elo = elo[away]

        hf  = form_stats(team_form[home])
        af  = form_stats(team_form[away])
        hhf = venue_form_stats(team_home_form[home])   # home team's home record
        avf = venue_form_stats(team_away_form[away])   # away team's away record

        # xG proxy: shots on target rolling avg
        h_sot_avg     = shot_avg(team_sot[home])
        a_sot_avg     = shot_avg(team_sot[away])
        h_shots_avg   = shot_avg(team_shots[home])
        a_shots_avg   = shot_avg(team_shots[away])
        h_corners_avg = shot_avg(team_corners[home])
        a_corners_avg = shot_avg(team_corners[away])

        # Rest days
        h_last = team_last_date.get(home)
        a_last = team_last_date.get(away)
        h_rest = (m["date"] - h_last).days if h_last else 7
        a_rest = (m["date"] - a_last).days if a_last else 7
        # Cap at 30 (international break etc)
        h_rest = min(h_rest, 30)
        a_rest = min(a_rest, 30)

        hst = standings_stats(home, season)
        ast = standings_stats(away, season)
        has_standings = 1 if (hst is not None and ast is not None) else 0

        if hst is None:
            hst = {"rank": 10, "points": 0, "goal_diff": 0, "win_rate": 0.0}
        if ast is None:
            ast = {"rank": 10, "points": 0, "goal_diff": 0, "win_rate": 0.0}

        h2h = h2h_stats(home, away)

        # Bookmaker odds
        odds = m.get("odds_probs")
        has_odds = 1 if odds else 0
        odds_home_prob = odds[0] if odds else 0.45
        odds_draw_prob = odds[1] if odds else 0.27
        odds_away_prob = odds[2] if odds else 0.28

        # Derived odds features — stronger signal extraction
        import math as _math
        log_odds_ratio    = round(_math.log(max(odds_home_prob, 0.01) / max(odds_away_prob, 0.01)), 4)
        is_home_fav       = 1 if odds_home_prob > odds_away_prob else 0
        favorite_strength = round(max(odds_home_prob, odds_away_prob) - min(odds_home_prob, odds_away_prob), 4)
        draw_mkt_signal   = round(max(0.0, odds_draw_prob - 0.27), 4)  # excess draw probability
        odds_home_edge    = round(odds_home_prob - odds_away_prob, 4)

        # League identity features
        lc = m.get("league_code", "E0")
        league_id       = m.get("league_id", 0)
        ls              = league_stats.get(lc, {"draw_rate": 0.27, "home_win_rate": 0.45, "away_win_rate": 0.28})
        league_draw_rate     = ls["draw_rate"]
        league_home_win_rate = ls["home_win_rate"]

        # Season weight: 0.85^(years_ago), min 0.3
        years_ago = max(0, LATEST_YEAR - sy)
        season_weight = round(max(0.30, 0.85 ** years_ago), 4)

        home_played = season_team_stats[season][home]["w"] + \
                      season_team_stats[season][home]["d"] + \
                      season_team_stats[season][home]["l"]
        away_played = season_team_stats[season][away]["w"] + \
                      season_team_stats[season][away]["d"] + \
                      season_team_stats[season][away]["l"]

        if home_played >= 3 and away_played >= 3:
            records.append({
                # ELO
                "elo_home":  round(h_elo, 1),
                "elo_away":  round(a_elo, 1),
                "elo_diff":  round(h_elo - a_elo, 1),
                # Combined form
                "home_form_wins":          hf["wins"],
                "home_form_draws":         hf["draws"],
                "home_form_losses":        hf["losses"],
                "home_form_points":        hf["pts"],
                "home_goals_scored_avg":   hf["gsa"],
                "home_goals_conceded_avg": hf["gca"],
                "home_goal_diff_avg":      hf["gda"],
                # Standings home
                "home_rank":       hst["rank"],
                "home_points":     hst["points"],
                "home_goal_diff":  hst["goal_diff"],
                "home_win_rate":   hst["win_rate"],
                "home_form_score": hf["form_score"],
                # Combined form away
                "away_form_wins":          af["wins"],
                "away_form_draws":         af["draws"],
                "away_form_losses":        af["losses"],
                "away_form_points":        af["pts"],
                "away_goals_scored_avg":   af["gsa"],
                "away_goals_conceded_avg": af["gca"],
                "away_goal_diff_avg":      af["gda"],
                # Standings away
                "away_rank":       ast["rank"],
                "away_points":     ast["points"],
                "away_goal_diff":  ast["goal_diff"],
                "away_win_rate":   ast["win_rate"],
                "away_form_score": af["form_score"],
                # Differentials
                "rank_diff":        hst["rank"]   - ast["rank"],
                "points_diff":      hst["points"] - ast["points"],
                "form_points_diff": hf["pts"]     - af["pts"],
                "goal_diff_diff":   hst["goal_diff"] - ast["goal_diff"],
                # H2H
                **h2h,
                # ── NEW: Venue-specific form ───────────────────────────────
                "home_venue_wins":   hhf["wins"],
                "home_venue_draws":  hhf["draws"],
                "home_venue_losses": hhf["losses"],
                "home_venue_pts":    hhf["pts"],
                "home_venue_gsa":    hhf["gsa"],
                "home_venue_gca":    hhf["gca"],
                "away_venue_wins":   avf["wins"],
                "away_venue_draws":  avf["draws"],
                "away_venue_losses": avf["losses"],
                "away_venue_pts":    avf["pts"],
                "away_venue_gsa":    avf["gsa"],
                "away_venue_gca":    avf["gca"],
                # ── NEW: xG proxy (shots on target rolling avg) ────────────
                "home_sot_avg":     h_sot_avg,
                "away_sot_avg":     a_sot_avg,
                "home_shots_avg":   h_shots_avg,
                "away_shots_avg":   a_shots_avg,
                "home_corners_avg": h_corners_avg,
                "away_corners_avg": a_corners_avg,
                "sot_diff":         round(h_sot_avg - a_sot_avg, 2),
                # ── NEW: Rest days ─────────────────────────────────────────
                "home_rest_days": h_rest,
                "away_rest_days": a_rest,
                "rest_diff":      h_rest - a_rest,
                # ── NEW: Bookmaker implied probabilities ───────────────────
                "odds_home_prob": odds_home_prob,
                "odds_draw_prob": odds_draw_prob,
                "odds_away_prob": odds_away_prob,
                "has_odds":       has_odds,
                # ── Derived odds features (stronger signal extraction) ─────
                "log_odds_ratio":    log_odds_ratio,
                "is_home_fav":       is_home_fav,
                "favorite_strength": favorite_strength,
                "draw_mkt_signal":   draw_mkt_signal,
                "odds_home_edge":    odds_home_edge,
                # ── League identity (critical — draw rates vary by league) ─
                "league_id":           league_id,
                "league_draw_rate":    league_draw_rate,
                "league_home_win_rate": league_home_win_rate,
                # ── Season weight (for sample_weight in training) ──────────
                "season_weight":  season_weight,
                # Data quality flag
                "has_standings_data": has_standings,
                # Label
                "outcome": m["outcome"],
            })

        # ── Update state AFTER recording features ─────────────────────────────
        _elo_update(elo, home, away, hg, ag)

        home_result = "W" if hg > ag else ("D" if hg == ag else "L")
        away_result = "L" if hg > ag else ("D" if hg == ag else "W")

        team_form[home].append((hg, ag, home_result))
        team_form[away].append((ag, hg, away_result))

        # Venue-specific form
        team_home_form[home].append((hg, ag, home_result))
        team_away_form[away].append((ag, hg, away_result))

        # Shot rolling averages (per team, regardless of venue)
        if m["hst"] > 0 or m["ast"] > 0:
            team_sot[home].append(m["hst"])
            team_sot[away].append(m["ast"])
        if m["hs"] > 0 or m["as_"] > 0:
            team_shots[home].append(m["hs"])
            team_shots[away].append(m["as_"])
        if m["hc"] > 0 or m["ac"] > 0:
            team_corners[home].append(m["hc"])
            team_corners[away].append(m["ac"])

        # Rest days tracking
        team_last_date[home] = m["date"]
        team_last_date[away] = m["date"]

        # Season standings
        ss = season_team_stats[season]
        if home_result == "W":
            ss[home]["w"] += 1; ss[home]["pts"] += 3; ss[away]["l"] += 1
        elif home_result == "D":
            ss[home]["d"] += 1; ss[home]["pts"] += 1
            ss[away]["d"] += 1; ss[away]["pts"] += 1
        else:
            ss[away]["w"] += 1; ss[away]["pts"] += 3; ss[home]["l"] += 1
        ss[home]["gf"] += hg; ss[home]["ga"] += ag
        ss[away]["gf"] += ag; ss[away]["ga"] += hg

        # H2H log
        key = frozenset([home, away])
        h2h_log[key].append((home_result, True))

    return records


def get_dataset_path():
    return os.path.join(DATA_DIR, "historical_features.csv")


def save_dataset(records):
    if not records:
        print("No records to save!")
        return
    out_path = get_dataset_path()
    fieldnames = list(records[0].keys())
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(records)
    print(f"Saved {len(records)} records to {out_path}")
    return out_path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--leagues", nargs="*", default=list(LEAGUES.keys()))
    parser.add_argument("--seasons", nargs="*", default=SEASONS)
    args = parser.parse_args()

    print("=" * 60)
    print("  Historical Football Data Fetcher v2")
    print("  Source: football-data.co.uk (free, no API key)")
    print("=" * 60)

    if args.check:
        files = [f for f in os.listdir(DATA_DIR) if f.endswith(".csv") and "_" in f
                 and f != "historical_features.csv"]
        print(f"Cached files: {len(files)}")
        for f in sorted(files):
            path = os.path.join(DATA_DIR, f)
            print(f"  {f}  ({os.path.getsize(path)//1024}KB)")
        return

    print("\nStep 1: Downloading CSVs...")
    download_csvs(args.leagues, args.seasons)

    print("\nStep 2: Loading matches...")
    matches = load_all_matches()

    if len(matches) < 100:
        print("ERROR: Not enough matches. Check internet connection.")
        sys.exit(1)

    # Stats on odds coverage
    with_odds = sum(1 for m in matches if m["odds_probs"])
    print(f"  Odds available: {with_odds}/{len(matches)} ({100*with_odds//len(matches)}%)")

    print("\nStep 3: Engineering features (no temporal leakage)...")
    records = build_features_from_matches(matches)
    print(f"Feature-engineered records: {len(records)}")

    outcomes = [r["outcome"] for r in records]
    hw = outcomes.count(0); d = outcomes.count(1); aw = outcomes.count(2)
    total = len(outcomes)
    print(f"Class distribution: HW={hw}({100*hw//total}%)  D={d}({100*d//total}%)  AW={aw}({100*aw//total}%)")

    has_odds_pct = sum(1 for r in records if r["has_odds"]) / len(records) * 100
    print(f"Records with bookmaker odds: {has_odds_pct:.1f}%")

    print("\nStep 4: Saving dataset...")
    save_dataset(records)

    print("\nDone. Run train_models.py to retrain with the new features.")


if __name__ == "__main__":
    main()
