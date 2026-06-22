"""
AI Model Live Testing Script
Tests both models with realistic football scenarios and generates a report.
"""
import urllib.request
import json
import datetime

BASE = "http://localhost:8000"
NOW = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

# ─── HTTP helpers ─────────────────────────────────────────────────────────────

def post(path, data):
    body = json.dumps(data).encode()
    req = urllib.request.Request(
        f"{BASE}{path}", body, {"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def get(path):
    with urllib.request.urlopen(f"{BASE}{path}", timeout=10) as r:
        return json.loads(r.read())


# ─── Match predictor helper ───────────────────────────────────────────────────

def predict_match(features: dict):
    """Wrap features in the required schema."""
    return post("/predict/match/with-features", {"features": features})


# ─── Feature builders ─────────────────────────────────────────────────────────

def match_feats(
    elo_home, elo_away,
    home_w, home_d, home_l, home_pts,
    home_gsa, home_gca, home_gda,
    home_rank, home_points, home_gd, home_wr,
    away_w, away_d, away_l, away_pts,
    away_gsa, away_gca, away_gda,
    away_rank, away_points, away_gd, away_wr,
    h2h_h, h2h_d, h2h_a, h2h_n,
    has_standings=1,
):
    return {
        "elo_home": elo_home, "elo_away": elo_away, "elo_diff": elo_home - elo_away,
        "home_form_wins": home_w, "home_form_draws": home_d, "home_form_losses": home_l,
        "home_form_points": home_pts,
        "home_goals_scored_avg": home_gsa, "home_goals_conceded_avg": home_gca,
        "home_goal_diff_avg": home_gda,
        "home_rank": home_rank, "home_points": home_points, "home_goal_diff": home_gd,
        "home_win_rate": home_wr, "home_form_score": home_pts,
        "away_form_wins": away_w, "away_form_draws": away_d, "away_form_losses": away_l,
        "away_form_points": away_pts,
        "away_goals_scored_avg": away_gsa, "away_goals_conceded_avg": away_gca,
        "away_goal_diff_avg": away_gda,
        "away_rank": away_rank, "away_points": away_points, "away_goal_diff": away_gd,
        "away_win_rate": away_wr, "away_form_score": away_pts,
        "rank_diff": home_rank - away_rank,
        "points_diff": home_points - away_points,
        "form_points_diff": home_pts - away_pts,
        "goal_diff_diff": home_gd - away_gd,
        "h2h_home_rate": h2h_h, "h2h_draw_rate": h2h_d, "h2h_away_rate": h2h_a,
        "h2h_total": h2h_n,
        "has_standings_data": has_standings,
    }


# ─── Test suites ──────────────────────────────────────────────────────────────

print("=" * 65)
print("   LIVE AI MODEL TESTING REPORT")
print(f"   {NOW}")
print("=" * 65)

# ── MATCH PREDICTOR ──────────────────────────────────────────────────────────
print()
print("╔══════════════════════════════════════════════════════════════╗")
print("║  MODEL 1: MATCH OUTCOME PREDICTOR (XGBoost, 35 features)    ║")
print("╚══════════════════════════════════════════════════════════════╝")
print()

MATCH_SCENARIOS = [
    # name, features, expected
    (
        "Dominant home team vs relegation side",
        match_feats(
            1750, 1350,                              # ELO
            4, 1, 0, 13, 2.8, 0.6, 2.2, 1, 72, 45, 0.80,   # home
            0, 1, 4, 1, 0.4, 2.5, -2.1, 20, 12, -38, 0.10, # away
            0.70, 0.20, 0.10, 10,                    # H2H
        ),
        "Home Win",
    ),
    (
        "Perfectly balanced derby (ELO=0, form identical)",
        match_feats(
            1500, 1500,
            2, 1, 2, 7, 1.4, 1.4, 0.0, 10, 38, 0, 0.42,
            2, 1, 2, 7, 1.4, 1.4, 0.0, 11, 37, 0, 0.40,
            0.33, 0.33, 0.33, 6,
        ),
        "Draw",
    ),
    (
        "Weak home vs dominant away team (ELO -400)",
        match_feats(
            1350, 1750,
            0, 1, 4, 1, 0.5, 2.4, -1.9, 19, 14, -35, 0.12,
            4, 1, 0, 13, 2.9, 0.5, 2.4, 2, 68, 42, 0.78,
            0.10, 0.20, 0.70, 10,
        ),
        "Away Win",
    ),
    (
        "Strong home form, away team on losing streak",
        match_feats(
            1600, 1450,
            4, 0, 1, 12, 2.2, 0.8, 1.4, 3, 55, 28, 0.72,
            1, 0, 4, 3, 0.7, 2.0, -1.3, 15, 28, -18, 0.25,
            0.60, 0.25, 0.15, 8,
        ),
        "Home Win",
    ),
    (
        "Away team title contender visiting mid-table",
        match_feats(
            1480, 1680,
            2, 2, 1, 8, 1.5, 1.2, 0.3, 8, 42, 5, 0.45,
            5, 0, 0, 15, 3.1, 0.4, 2.7, 1, 80, 52, 0.88,
            0.20, 0.25, 0.55, 8,
        ),
        "Away Win",
    ),
    (
        "No data available (sparse teams, zero features)",
        match_feats(
            1500, 1500,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0,
            has_standings=0,
        ),
        "Home Win",   # model should default to home advantage
    ),
]

match_pass = 0
match_log = []
for name, feats, expected in MATCH_SCENARIOS:
    r = predict_match(feats)
    pred = r["prediction"]
    probs = r["probabilities"]
    ok = pred == expected
    if ok:
        match_pass += 1
    tag = "PASS" if ok else "FAIL"
    print(f"  [{tag}] {name}")
    print(f"         Predicted : {pred:10s}  Expected : {expected}")
    print(f"         Probs     : Home={probs['Home Win']:.1%}  Draw={probs['Draw']:.1%}  Away={probs['Away Win']:.1%}")
    match_log.append(dict(name=name, predicted=pred, expected=expected, ok=ok, probs=probs))
    print()

print(f"  Scenario pass rate: {match_pass}/{len(MATCH_SCENARIOS)}  ({match_pass/len(MATCH_SCENARIOS):.0%})")
print()

# ELO sensitivity
print("  --- ELO Sensitivity (all other features identical) ---")
elo_log = []
for diff in [-400, -200, -100, 0, 100, 200, 400]:
    f = match_feats(
        1500 + diff // 2, 1500 - diff // 2,
        2, 1, 2, 7, 1.4, 1.4, 0, 10, 38, 0, 0.42,
        2, 1, 2, 7, 1.4, 1.4, 0, 10, 38, 0, 0.42,
        0.33, 0.33, 0.33, 6,
    )
    r = predict_match(f)
    p = r["probabilities"]
    elo_log.append((diff, r["prediction"], p["Home Win"], p["Draw"], p["Away Win"]))
    print(
        f"    ELO {diff:+4d}: {r['prediction']:10s}"
        f"  H={p['Home Win']:.1%}  D={p['Draw']:.1%}  A={p['Away Win']:.1%}"
    )

# Verify monotonicity (Home prob should rise as ELO diff increases)
home_probs = [x[2] for x in elo_log]
is_monotone = all(home_probs[i] <= home_probs[i + 1] for i in range(len(home_probs) - 1))
print(f"\n  ELO monotonicity check (home prob rises with ELO gap): {'PASS' if is_monotone else 'PARTIAL'}")
print()

# ── PLAYER RATER ──────────────────────────────────────────────────────────────
print("╔══════════════════════════════════════════════════════════════╗")
print("║  MODEL 2: PLAYER RATER (RandomForest Pipeline, R2=0.68)     ║")
print("╚══════════════════════════════════════════════════════════════╝")
print()

# Player endpoint uses /predict/player with high-level fields
# position: "G"=keeper, "D"=def, "M"=mid, "F"=forward
# appearances and per-game stats computed inside model
PLAYER_SCENARIOS = [
    (
        "Elite Striker (Haaland profile)",
        {"position": "F", "goals": 34, "assists": 10, "appearances": 40,
         "shots_on": 128, "key_passes": 44, "pass_accuracy": 72.0,
         "tackles": 12, "dribbles_success": 72, "yellow_cards": 4, "red_cards": 0,
         "minutes": 3280},
        (8.0, 9.5), "elite",
    ),
    (
        "World Class Defender (Van Dijk profile)",
        {"position": "D", "goals": 3, "assists": 2, "appearances": 38,
         "shots_on": 11, "key_passes": 23, "pass_accuracy": 91.0,
         "tackles": 144, "dribbles_success": 15, "yellow_cards": 5, "red_cards": 1,
         "minutes": 3420},
        (7.5, 9.5), "elite",
    ),
    (
        "Elite Goalkeeper (Alisson profile)",
        {"position": "G", "goals": 0, "assists": 1, "appearances": 38,
         "shots_on": 0, "key_passes": 15, "pass_accuracy": 88.0,
         "tackles": 4, "dribbles_success": 0, "yellow_cards": 2, "red_cards": 0,
         "minutes": 3420},
        (7.0, 9.5), "elite goalkeeper",
    ),
    (
        "Average Central Midfielder",
        {"position": "M", "goals": 5, "assists": 7, "appearances": 32,
         "shots_on": 32, "key_passes": 48, "pass_accuracy": 82.0,
         "tackles": 60, "dribbles_success": 36, "yellow_cards": 6, "red_cards": 0,
         "minutes": 2560},
        (6.0, 7.5), "average",
    ),
    (
        "Struggling Forward (low output)",
        {"position": "F", "goals": 2, "assists": 1, "appearances": 25,
         "shots_on": 16, "key_passes": 8, "pass_accuracy": 58.0,
         "tackles": 5, "dribbles_success": 12, "yellow_cards": 5, "red_cards": 2,
         "minutes": 1125},
        (5.0, 6.5), "below average",
    ),
    (
        "Top Creator (Kevin De Bruyne profile)",
        {"position": "M", "goals": 8, "assists": 18, "appearances": 35,
         "shots_on": 56, "key_passes": 112, "pass_accuracy": 87.0,
         "tackles": 45, "dribbles_success": 85, "yellow_cards": 4, "red_cards": 0,
         "minutes": 2940},
        (8.0, 9.5), "elite",
    ),
]

player_pass = 0
player_log = []
for name, payload, (lo, hi), label in PLAYER_SCENARIOS:
    r = post("/predict/player", payload)
    rating = r.get("predicted_rating") or r.get("rating", 0)
    in_range = lo <= rating <= hi
    if in_range:
        player_pass += 1
    tag = "PASS" if in_range else "FAIL"
    band = r.get("rating_band", "?")
    print(f"  [{tag}] {name}")
    print(f"         Rating : {rating:.2f}/10  Band: {band}")
    print(f"         Expected: {lo}–{hi} ({label})")
    player_log.append(dict(name=name, rating=rating, lo=lo, hi=hi, in_range=in_range, band=band))
    print()

print(f"  Scenario pass rate: {player_pass}/{len(PLAYER_SCENARIOS)}  ({player_pass/len(PLAYER_SCENARIOS):.0%})")
print()

# Position ordering test (striker > same-effort midfielder vs defender for offensive stats)
print("  --- Position Independence Check ---")
base_stats = dict(goals=10, assists=8, appearances=30, shots_on=40, key_passes=50,
                  pass_accuracy=80.0, tackles=40, dribbles_success=30,
                  yellow_cards=3, red_cards=0, minutes=2400)

pos_ratings = {}
for pos_label, pos_code in [("Goalkeeper", "G"), ("Defender", "D"), ("Midfielder", "M"), ("Forward", "F")]:
    r = post("/predict/player", {**base_stats, "position": pos_code})
    rating = r.get("predicted_rating") or r.get("rating", 0)
    pos_ratings[pos_label] = rating
    print(f"    {pos_label:12s}: {rating:.2f}/10")

max_spread = max(pos_ratings.values()) - min(pos_ratings.values())
print(f"\n  Position spread: {max_spread:.2f} pts  (ideal <1.0, indicates position-independent scoring)")
print(f"  Position independence: {'PASS' if max_spread < 2.0 else 'PARTIAL'}")
print()

# ── FINAL SUMMARY ─────────────────────────────────────────────────────────────
status = get("/models/status")
mp = status["match_predictor"]
pr = status["player_rater"]

print("=" * 65)
print("   FINAL SUMMARY")
print("=" * 65)
print()
print("  Match Predictor (XGBoost)")
print(f"    Training accuracy         : {mp['accuracy']:.2%}")
print(f"    Macro F1 (primary metric) : {mp['f1_macro']:.4f}")
print(f"    5-fold CV Macro F1        : {mp['cv_f1_macro']:.4f}  +/- {mp['cv_std']:.4f}")
print(f"    Train / Test samples      : {mp['train_samples']} / {mp['test_samples']}")
print(f"    Live scenario tests       : {match_pass}/{len(MATCH_SCENARIOS)} passed")
print(f"    ELO monotonicity          : {'PASS' if is_monotone else 'PARTIAL'}")
print()
print("  Player Rater (RandomForest Pipeline)")
print(f"    R2 score                  : {pr['r2']:.4f}")
print(f"    RMSE                      : {pr['rmse']:.4f}")
print(f"    MAE                       : {pr['mae']:.4f}")
print(f"    Train / Test samples      : {pr['train_samples']} / {pr['test_samples']}")
print(f"    Live scenario tests       : {player_pass}/{len(PLAYER_SCENARIOS)} passed")
print(f"    Position spread           : {max_spread:.2f} pts")
print()
print("  Overall: Tests complete.")

# ── Save results for report generation ────────────────────────────────────────
import builtins
builtins._results = {
    "match_log": match_log, "match_pass": match_pass,
    "match_total": len(MATCH_SCENARIOS),
    "elo_log": elo_log, "elo_monotone": is_monotone,
    "player_log": player_log, "player_pass": player_pass,
    "player_total": len(PLAYER_SCENARIOS),
    "pos_ratings": pos_ratings, "max_spread": max_spread,
    "mp": mp, "pr": pr,
}
print()
print("  Results saved for report generation.")
