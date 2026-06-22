import sys, urllib.request, json, datetime
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://localhost:8000"

def post(path, data):
    body = json.dumps(data).encode()
    req = urllib.request.Request(f"{BASE}{path}", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

def get(path):
    with urllib.request.urlopen(f"{BASE}{path}", timeout=30) as r:
        return json.loads(r.read())

def pm(feats):
    return post("/predict/match/with-features", {"features": feats})

def mf(eh=1500, ea=1500,
       hw=2, hd=1, hl=2, hp=7, hgsa=1.4, hgca=1.4, hgda=0, hr=10, hpts=38, hgd=0, hwr=0.42,
       aw=2, ad=1, al=2, ap=7, agsa=1.4, agca=1.4, agda=0, ar=10, apts=38, agd=0, awr=0.42,
       h2hh=0.33, h2hd=0.33, h2ha=0.33, h2hn=6, hs=1):
    return {
        "elo_home": eh, "elo_away": ea, "elo_diff": eh - ea,
        "home_form_wins": hw, "home_form_draws": hd, "home_form_losses": hl, "home_form_points": hp,
        "home_goals_scored_avg": hgsa, "home_goals_conceded_avg": hgca, "home_goal_diff_avg": hgda,
        "home_rank": hr, "home_points": hpts, "home_goal_diff": hgd, "home_win_rate": hwr, "home_form_score": hp,
        "away_form_wins": aw, "away_form_draws": ad, "away_form_losses": al, "away_form_points": ap,
        "away_goals_scored_avg": agsa, "away_goals_conceded_avg": agca, "away_goal_diff_avg": agda,
        "away_rank": ar, "away_points": apts, "away_goal_diff": agd, "away_win_rate": awr, "away_form_score": ap,
        "rank_diff": hr - ar, "points_diff": hpts - apts, "form_points_diff": hp - ap, "goal_diff_diff": hgd - agd,
        "h2h_home_rate": h2hh, "h2h_draw_rate": h2hd, "h2h_away_rate": h2ha, "h2h_total": h2hn,
        "has_standings_data": hs,
    }

# ---- MATCH TESTS ----
scenarios = [
    ("Dominant home vs relegation side (ELO+400)",
     mf(eh=1750, ea=1350, hw=4, hd=1, hl=0, hp=13, hgsa=2.8, hgca=0.6, hgda=2.2, hr=1, hpts=72, hgd=45, hwr=0.80,
        aw=0, ad=1, al=4, ap=1, agsa=0.4, agca=2.5, agda=-2.1, ar=20, apts=12, agd=-38, awr=0.10,
        h2hh=0.70, h2hd=0.20, h2ha=0.10, h2hn=10), "Home Win"),
    ("Balanced equal teams derby (ELO=0)",
     mf(), "Draw"),
    ("Weak home vs dominant away (ELO-400)",
     mf(eh=1350, ea=1750, hw=0, hd=1, hl=4, hp=1, hgsa=0.5, hgca=2.4, hgda=-1.9, hr=19, hpts=14, hgd=-35, hwr=0.12,
        aw=4, ad=1, al=0, ap=13, agsa=2.9, agca=0.5, agda=2.4, ar=2, apts=68, agd=42, awr=0.78,
        h2hh=0.10, h2hd=0.20, h2ha=0.70, h2hn=10), "Away Win"),
    ("Strong home form vs losing-streak away",
     mf(eh=1600, ea=1450, hw=4, hd=0, hl=1, hp=12, hgsa=2.2, hgca=0.8, hgda=1.4, hr=3, hpts=55, hgd=28, hwr=0.72,
        aw=1, ad=0, al=4, ap=3, agsa=0.7, agca=2.0, agda=-1.3, ar=15, apts=28, agd=-18, awr=0.25,
        h2hh=0.60, h2hd=0.25, h2ha=0.15, h2hn=8), "Home Win"),
    ("Title contender away vs mid-table home",
     mf(eh=1480, ea=1680, hw=2, hd=2, hl=1, hp=8, hgsa=1.5, hgca=1.2, hgda=0.3, hr=8, hpts=42, hgd=5, hwr=0.45,
        aw=5, ad=0, al=0, ap=15, agsa=3.1, agca=0.4, agda=2.7, ar=1, apts=80, agd=52, awr=0.88,
        h2hh=0.20, h2hd=0.25, h2ha=0.55, h2hn=8), "Away Win"),
    ("No data / sparse teams",
     mf(eh=1500, ea=1500, hw=0, hd=0, hl=0, hp=0, hgsa=0, hgca=0, hgda=0, hr=0, hpts=0, hgd=0, hwr=0,
        aw=0, ad=0, al=0, ap=0, agsa=0, agca=0, agda=0, ar=0, apts=0, agd=0, awr=0,
        h2hh=0, h2hd=0, h2ha=0, h2hn=0, hs=0), "Home Win"),
]

match_pass = 0
match_rows = []
print("MATCH_TESTS")
for name, feats, exp in scenarios:
    r = pm(feats)
    pred = r["predicted_outcome"]
    p = r["probabilities"]
    ok = (pred == exp)
    if ok:
        match_pass += 1
    tag = "PASS" if ok else "FAIL"
    match_rows.append({"name": name, "pred": pred, "exp": exp, "ok": ok,
                       "hw": p["Home Win"], "d": p["Draw"], "aw": p["Away Win"], "conf": r["confidence"]})
    print(f"  {tag} | {name} | pred={pred} | H={p['Home Win']:.3f} D={p['Draw']:.3f} A={p['Away Win']:.3f}")

print(f"MATCH_SCORE {match_pass}/{len(scenarios)}")

# ---- ELO SWEEP ----
print()
print("ELO_SWEEP")
elo_rows = []
for diff in [-400, -200, -100, 0, 100, 200, 400]:
    fe = mf(eh=1500 + diff // 2, ea=1500 - diff // 2)
    fe["elo_diff"] = diff
    r = pm(fe)
    p = r["probabilities"]
    elo_rows.append((diff, r["predicted_outcome"], p["Home Win"], p["Draw"], p["Away Win"]))
    print(f"  ELO {diff:+4d} | {r['predicted_outcome']:10s} | H={p['Home Win']:.3f} D={p['Draw']:.3f} A={p['Away Win']:.3f}")

home_probs = [x[2] for x in elo_rows]
monotone = all(home_probs[i] <= home_probs[i + 1] for i in range(len(home_probs) - 1))
print(f"ELO_MONOTONE {monotone}")

# ---- PLAYER TESTS ----
print()
print("PLAYER_TESTS")
pp_scenarios = [
    ("Elite Striker (Haaland)",
     {"position": "F", "goals": 34, "assists": 10, "appearances": 40,
      "shots_on": 128, "key_passes": 44, "pass_accuracy": 72.0,
      "tackles": 12, "dribbles_success": 72, "yellow_cards": 4, "red_cards": 0, "minutes": 3280},
     8.0, 9.5, "elite"),
    ("World Class Defender (VVD)",
     {"position": "D", "goals": 3, "assists": 2, "appearances": 38,
      "shots_on": 11, "key_passes": 23, "pass_accuracy": 91.0,
      "tackles": 144, "dribbles_success": 15, "yellow_cards": 5, "red_cards": 1, "minutes": 3420},
     7.5, 9.5, "elite"),
    ("Elite Goalkeeper (Alisson)",
     {"position": "G", "goals": 0, "assists": 1, "appearances": 38,
      "shots_on": 0, "key_passes": 15, "pass_accuracy": 88.0,
      "tackles": 4, "dribbles_success": 0, "yellow_cards": 2, "red_cards": 0, "minutes": 3420},
     7.0, 9.5, "elite goalkeeper"),
    ("Average Midfielder",
     {"position": "M", "goals": 5, "assists": 7, "appearances": 32,
      "shots_on": 32, "key_passes": 48, "pass_accuracy": 82.0,
      "tackles": 60, "dribbles_success": 36, "yellow_cards": 6, "red_cards": 0, "minutes": 2560},
     6.0, 7.5, "average"),
    ("Poor Performing Forward",
     {"position": "F", "goals": 2, "assists": 1, "appearances": 25,
      "shots_on": 16, "key_passes": 8, "pass_accuracy": 58.0,
      "tackles": 5, "dribbles_success": 12, "yellow_cards": 5, "red_cards": 2, "minutes": 1125},
     5.0, 6.5, "below average"),
    ("Elite Creator (De Bruyne)",
     {"position": "M", "goals": 8, "assists": 18, "appearances": 35,
      "shots_on": 56, "key_passes": 112, "pass_accuracy": 87.0,
      "tackles": 45, "dribbles_success": 85, "yellow_cards": 4, "red_cards": 0, "minutes": 2940},
     8.0, 9.5, "elite"),
]

player_pass = 0
player_rows = []
for name, payload, lo, hi, label in pp_scenarios:
    r = post("/predict/player", payload)
    rat = r.get("predicted_rating") or r.get("rating", 0)
    inr = (lo <= rat <= hi)
    if inr:
        player_pass += 1
    tag = "PASS" if inr else "FAIL"
    player_rows.append({"name": name, "rating": rat, "lo": lo, "hi": hi, "inr": inr, "band": r.get("rating_band", "?")})
    print(f"  {tag} | {name} | rating={rat:.2f} | expected {lo}-{hi} ({label})")

print(f"PLAYER_SCORE {player_pass}/{len(pp_scenarios)}")

# ---- POSITION INDEPENDENCE ----
print()
print("POS_INDEPENDENCE")
base = {"goals": 10, "assists": 8, "appearances": 30, "shots_on": 40, "key_passes": 50,
        "pass_accuracy": 80.0, "tackles": 40, "dribbles_success": 30,
        "yellow_cards": 3, "red_cards": 0, "minutes": 2400}
pos_rats = {}
for lbl, pos in [("Goalkeeper", "G"), ("Defender", "D"), ("Midfielder", "M"), ("Forward", "F")]:
    r = post("/predict/player", {**base, "position": pos})
    rat = r.get("predicted_rating") or r.get("rating", 0)
    pos_rats[lbl] = rat
    print(f"  {lbl}: {rat:.2f}")

spread = max(pos_rats.values()) - min(pos_rats.values())
print(f"POS_SPREAD {spread:.4f}")

# ---- META ----
print()
print("STATUS_JSON")
status = get("/models/status")
print(json.dumps(status, indent=2))

# ---- WRITE RESULTS ----
results = {
    "ts": datetime.datetime.now().isoformat(),
    "match_rows": match_rows, "match_pass": match_pass, "match_total": len(scenarios),
    "elo_rows": elo_rows, "elo_monotone": monotone,
    "player_rows": player_rows, "player_pass": player_pass, "player_total": len(pp_scenarios),
    "pos_rats": pos_rats, "spread": spread,
    "status": status,
}
with open("test_results.json", "w") as f:
    json.dump(results, f, indent=2)
print()
print("DONE")
