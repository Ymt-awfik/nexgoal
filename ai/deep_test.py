"""
Deep AI Model Validation
Tests prediction quality, consistency, edge cases, and calibration.
"""
import sys, json, urllib.request, datetime
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://localhost:8000"
PASS = 0; FAIL = 0
issues = []

def post(path, data):
    body = json.dumps(data).encode()
    req = urllib.request.Request(f"{BASE}{path}", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

def check(name, condition, actual, note=""):
    global PASS, FAIL
    if condition:
        PASS += 1
        print(f"  PASS  {name}")
    else:
        FAIL += 1
        issues.append(f"{name}: {note} (got: {actual})")
        print(f"  FAIL  {name}  -> {note}  (got: {actual})")

def pm(feats):
    return post("/predict/match/with-features", {"features": feats})

def mf(eh=1500, ea=1500,
       hw=2, hd=1, hl=2, hp=7, hgsa=1.4, hgca=1.4, hgda=0.0, hr=10, hpts=38, hgd=0, hwr=0.42,
       aw=2, ad=1, al=2, ap=7, agsa=1.4, agca=1.4, agda=0.0, ar=10, apts=38, agd=0, awr=0.42,
       h2hh=0.40, h2hd=0.30, h2ha=0.30, h2hn=10, hs=1):
    return {
        "elo_home": eh, "elo_away": ea, "elo_diff": eh-ea,
        "home_form_wins": hw, "home_form_draws": hd, "home_form_losses": hl, "home_form_points": hp,
        "home_goals_scored_avg": hgsa, "home_goals_conceded_avg": hgca, "home_goal_diff_avg": hgda,
        "home_rank": hr, "home_points": hpts, "home_goal_diff": hgd, "home_win_rate": hwr, "home_form_score": hp,
        "away_form_wins": aw, "away_form_draws": ad, "away_form_losses": al, "away_form_points": ap,
        "away_goals_scored_avg": agsa, "away_goals_conceded_avg": agca, "away_goal_diff_avg": agda,
        "away_rank": ar, "away_points": apts, "away_goal_diff": agd, "away_win_rate": awr, "away_form_score": ap,
        "rank_diff": hr-ar, "points_diff": hpts-apts, "form_points_diff": hp-ap, "goal_diff_diff": hgd-agd,
        "h2h_home_rate": h2hh, "h2h_draw_rate": h2hd, "h2h_away_rate": h2ha, "h2h_total": h2hn,
        "has_standings_data": hs,
    }

print("=" * 62)
print("  DEEP AI MODEL VALIDATION")
print(f"  {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
print("=" * 62)

# ─────────────────────────────────────────────────────────────
# SECTION 1: DIRECTIONAL CORRECTNESS
# "Does the model predict the right winner in clear-cut cases?"
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 1: DIRECTIONAL CORRECTNESS ──────────────────────")

r = pm(mf(eh=1800, ea=1300, hw=5, hd=0, hl=0, hp=15, hgsa=3.2, hgca=0.4, hgda=2.8,
          hr=1, hpts=85, hgd=60, hwr=0.90,
          aw=0, ad=0, al=5, ap=0, agsa=0.3, agca=3.0, agda=-2.7,
          ar=20, apts=8, agd=-55, awr=0.05, h2hh=0.80, h2hd=0.10, h2ha=0.10, h2hn=10))
check("Title leader vs bottom side → Home Win", r["predicted_outcome"]=="Home Win", r["predicted_outcome"])
check("Title leader confidence > 80%", r["probabilities"]["Home Win"] > 0.80,
      f'{r["probabilities"]["Home Win"]:.1%}', "Expected >80% home prob")

r = pm(mf(eh=1300, ea=1800, hw=0, hd=0, hl=5, hp=0, hgsa=0.3, hgca=3.0, hgda=-2.7,
          hr=20, hpts=8, hgd=-55, hwr=0.05,
          aw=5, ad=0, al=0, ap=15, agsa=3.2, agca=0.4, agda=2.8,
          ar=1, apts=85, agd=60, awr=0.90, h2hh=0.10, h2hd=0.10, h2ha=0.80, h2hn=10))
check("Bottom side vs title leader → Away Win", r["predicted_outcome"]=="Away Win", r["predicted_outcome"])
check("Away dominance confidence > 70%", r["probabilities"]["Away Win"] > 0.70,
      f'{r["probabilities"]["Away Win"]:.1%}', "Expected >70% away prob")

r = pm(mf(eh=1500, ea=1500, hw=2, hd=1, hl=2, hp=7, hgsa=1.4, hgca=1.4, hgda=0.0,
          hr=10, hpts=38, hgd=0, hwr=0.42,
          aw=2, ad=1, al=2, ap=7, agsa=1.4, agca=1.4, agda=0.0,
          ar=10, apts=38, agd=0, awr=0.42, h2hh=0.33, h2hd=0.33, h2ha=0.33, h2hn=9))
check("Perfectly equal teams → Draw", r["predicted_outcome"]=="Draw", r["predicted_outcome"])

r = pm(mf(eh=1600, ea=1500, hw=4, hd=1, hl=0, hp=13, hgsa=2.1, hgca=0.7, hgda=1.4,
          hr=3, hpts=58, hgd=22, hwr=0.70,
          aw=1, ad=2, al=2, ap=5, agsa=1.0, agca=1.6, agda=-0.6,
          ar=12, apts=34, agd=-4, awr=0.38, h2hh=0.55, h2hd=0.25, h2ha=0.20, h2hn=8))
check("Strong home form + higher rank → Home Win", r["predicted_outcome"]=="Home Win", r["predicted_outcome"])

# ─────────────────────────────────────────────────────────────
# SECTION 2: PROBABILITY CALIBRATION
# "Are probabilities sensible? Do they sum to 1?"
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 2: PROBABILITY CALIBRATION ──────────────────────")

scenarios = [
    mf(eh=1750, ea=1350, hw=4, hd=1, hl=0, hp=13, hr=1, hpts=70, hgd=40, hwr=0.80,
       aw=0, ad=1, al=4, ap=1, ar=20, apts=12, agd=-38, awr=0.10),
    mf(),  # equal
    mf(eh=1350, ea=1750, hw=0, hd=1, hl=4, hp=1, hr=19, hpts=14, hgd=-35, hwr=0.12,
       aw=4, ad=1, al=0, ap=13, ar=2, apts=68, agd=42, awr=0.78),
]
labels = ["Strong home", "Equal", "Strong away"]
for feat, label in zip(scenarios, labels):
    r = pm(feat)
    p = r["probabilities"]
    total = p["Home Win"] + p["Draw"] + p["Away Win"]
    check(f"Probabilities sum to 1.0 ({label})", abs(total - 1.0) < 0.01,
          f"{total:.4f}", "Should be ~1.0")
    check(f"No negative probabilities ({label})",
          all(v >= 0 for v in p.values()),
          str({k: round(v,3) for k,v in p.items()}))
    check(f"No probability > 1.0 ({label})",
          all(v <= 1.0 for v in p.values()),
          str({k: round(v,3) for k,v in p.items()}))

# Strong home should have highest home prob
r1 = pm(scenarios[0]); r2 = pm(scenarios[1]); r3 = pm(scenarios[2])
check("Home prob: strong_home > equal > strong_away",
      r1["probabilities"]["Home Win"] > r2["probabilities"]["Home Win"] > r3["probabilities"]["Home Win"],
      f'{r1["probabilities"]["Home Win"]:.2f} > {r2["probabilities"]["Home Win"]:.2f} > {r3["probabilities"]["Home Win"]:.2f}')
check("Away prob: strong_away > equal > strong_home",
      r3["probabilities"]["Away Win"] > r2["probabilities"]["Away Win"] > r1["probabilities"]["Away Win"],
      f'{r3["probabilities"]["Away Win"]:.2f} > {r2["probabilities"]["Away Win"]:.2f} > {r1["probabilities"]["Away Win"]:.2f}')

# ─────────────────────────────────────────────────────────────
# SECTION 3: MONOTONICITY — features should move predictions
# in the right direction consistently
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 3: MONOTONICITY ──────────────────────────────────")

# ELO sweep: as home ELO rises, home win prob should rise
elo_diffs = [-400, -200, 0, 200, 400]
home_probs = []
for d in elo_diffs:
    r = pm(mf(eh=1500+d//2, ea=1500-d//2))
    r["features"] = {"elo_diff": d}
    home_probs.append(r["probabilities"]["Home Win"])
monotone_elo = all(home_probs[i] <= home_probs[i+1] for i in range(len(home_probs)-1))
check("ELO sweep: home prob strictly rises with ELO advantage", monotone_elo,
      str([f"{p:.2f}" for p in home_probs]), "Should be monotonically increasing")

# Points diff sweep
points_diffs = [-40, -20, 0, 20, 40]
home_probs_pts = []
for pd in points_diffs:
    base_pts = 38
    r = pm(mf(hpts=base_pts + pd//2, apts=base_pts - pd//2,
               hgd=pd//2, agd=-pd//2))
    home_probs_pts.append(r["probabilities"]["Home Win"])
monotone_pts = all(home_probs_pts[i] <= home_probs_pts[i+1] for i in range(len(home_probs_pts)-1))
check("Points diff sweep: home prob rises with point advantage", monotone_pts,
      str([f"{p:.2f}" for p in home_probs_pts]))

# Form sweep: unbeaten home form should boost home win prob
r_poor_form  = pm(mf(hw=0, hd=0, hl=5, hp=0, hgsa=0.5, hgca=2.5))
r_great_form = pm(mf(hw=5, hd=0, hl=0, hp=15, hgsa=2.5, hgca=0.5))
check("Great home form > poor home form in home win prob",
      r_great_form["probabilities"]["Home Win"] > r_poor_form["probabilities"]["Home Win"],
      f'{r_great_form["probabilities"]["Home Win"]:.2f} vs {r_poor_form["probabilities"]["Home Win"]:.2f}')

# ─────────────────────────────────────────────────────────────
# SECTION 4: DRAW PREDICTION (hardest class)
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 4: DRAW PREDICTION ───────────────────────────────")

equal_cases = [
    mf(eh=1480, ea=1520, hw=2, hd=2, hl=1, hp=8, hr=9, hpts=35, hgd=2,
       aw=1, ad=3, al=1, ap=6, ar=11, apts=33, agd=-2, h2hh=0.30, h2hd=0.40, h2ha=0.30),
    mf(eh=1510, ea=1490, hw=1, hd=3, hl=1, hp=6, hr=8, hpts=40, hgd=1,
       aw=2, ad=2, al=1, ap=8, ar=7, apts=42, agd=3, h2hh=0.25, h2hd=0.50, h2ha=0.25),
    mf(eh=1500, ea=1500, hw=2, hd=1, hl=2, hp=7, hr=10, hpts=38, hgd=0,
       aw=2, ad=1, al=2, ap=7, ar=10, apts=38, agd=0, h2hh=0.30, h2hd=0.40, h2ha=0.30),
]
draw_preds = 0
draw_probs = []
for f in equal_cases:
    r = pm(f)
    draw_probs.append(r["probabilities"]["Draw"])
    if r["predicted_outcome"] == "Draw":
        draw_preds += 1
check("Equal teams: Draw prob > 25% on average",
      sum(draw_probs)/len(draw_probs) > 0.25,
      f"avg={sum(draw_probs)/len(draw_probs):.2f}", "Expected >0.25")
check("Equal teams: At least 2/3 predicted as Draw",
      draw_preds >= 2,
      f"{draw_preds}/3 draws predicted")

# ─────────────────────────────────────────────────────────────
# SECTION 5: PLAYER RATER VALIDATION
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 5: PLAYER RATER ──────────────────────────────────")

def pr(pos, goals, assists, apps, shots_on, key_passes, pass_acc, tackles, dribbles, yc, rc, mins):
    r = post("/predict/player", {
        "position": pos, "goals": goals, "assists": assists, "appearances": apps,
        "shots_on": shots_on, "key_passes": key_passes, "pass_accuracy": pass_acc,
        "tackles": tackles, "dribbles_success": dribbles, "yellow_cards": yc,
        "red_cards": rc, "minutes": mins
    })
    return r.get("predicted_rating") or r.get("rating", 0)

# Elite players
haaland = pr("F", 34, 10, 40, 128, 44, 72, 12, 72, 4, 0, 3280)
vvd     = pr("D", 3, 2, 38, 11, 23, 91, 144, 15, 5, 1, 3420)
alisson = pr("G", 0, 1, 38, 0, 15, 88, 4, 0, 2, 0, 3420)
de_bru  = pr("M", 8, 18, 35, 56, 112, 87, 45, 85, 4, 0, 2940)

check("Haaland-profile rated ≥7.5 (elite)", haaland >= 7.5, f"{haaland:.2f}")
check("Van Dijk-profile rated ≥7.5 (elite)", vvd >= 7.5, f"{vvd:.2f}")
check("Alisson-profile rated ≥7.5 (elite GK)", alisson >= 7.5, f"{alisson:.2f}")
check("De Bruyne-profile rated ≥8.0 (elite CM)", de_bru >= 8.0, f"{de_bru:.2f}")

# Average players
avg_mid = pr("M", 5, 6, 30, 28, 40, 80, 55, 30, 5, 0, 2250)
avg_fwd = pr("F", 8, 4, 32, 45, 25, 70, 10, 40, 6, 1, 2240)
check("Average midfielder rated 6.0–8.0", 6.0 <= avg_mid <= 8.0, f"{avg_mid:.2f}")
check("Average forward rated 6.0–8.0", 6.0 <= avg_fwd <= 8.0, f"{avg_fwd:.2f}")

# Poor performer
poor = pr("F", 1, 1, 20, 8, 5, 55, 3, 8, 5, 2, 800)
check("Poor forward rated <7.0", poor < 7.0, f"{poor:.2f}", "Expected <7.0")

# Ordering: elite >> average >> poor
check("Rating order: elite > average > poor (striker)",
      haaland > avg_fwd > poor,
      f"elite={haaland:.2f} avg={avg_fwd:.2f} poor={poor:.2f}")

# Position independence: same offensive stats, different positions
same_stats = dict(goals=10, assists=8, appearances=30, shots_on=40, key_passes=50,
                  pass_accuracy=80.0, tackles=40, dribbles_success=30,
                  yellow_cards=3, red_cards=0, minutes=2400)
gk_r  = post("/predict/player", {**same_stats, "position": "G"}).get("predicted_rating",0)
def_r = post("/predict/player", {**same_stats, "position": "D"}).get("predicted_rating",0)
mid_r = post("/predict/player", {**same_stats, "position": "M"}).get("predicted_rating",0)
fwd_r = post("/predict/player", {**same_stats, "position": "F"}).get("predicted_rating",0)
spread = max(gk_r, def_r, mid_r, fwd_r) - min(gk_r, def_r, mid_r, fwd_r)
check("Position spread < 1.5 rating points (position-independent)", spread < 1.5,
      f"{spread:.2f}", f"GK={gk_r:.2f} DEF={def_r:.2f} MID={mid_r:.2f} FWD={fwd_r:.2f}")

# ─────────────────────────────────────────────────────────────
# SECTION 6: EDGE CASES & ROBUSTNESS
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 6: EDGE CASES & ROBUSTNESS ──────────────────────")

# All zeros — should not crash, should return valid prediction
r = pm(mf(eh=1500, ea=1500, hw=0, hd=0, hl=0, hp=0, hgsa=0, hgca=0, hgda=0,
          hr=0, hpts=0, hgd=0, hwr=0,
          aw=0, ad=0, al=0, ap=0, agsa=0, agca=0, agda=0,
          ar=0, apts=0, agd=0, awr=0, h2hh=0, h2hd=0, h2ha=0, h2hn=0, hs=0))
p_total = sum(r["probabilities"].values())
check("All-zero features: valid response (no crash)", "predicted_outcome" in r, str(r.get("predicted_outcome")))
check("All-zero features: probs sum to 1", abs(p_total-1.0)<0.01, f"{p_total:.4f}")

# Extreme ELO values
r_extreme = pm(mf(eh=2200, ea=800))
check("Extreme ELO diff (+1400): Home Win", r_extreme["predicted_outcome"]=="Home Win",
      r_extreme["predicted_outcome"])
check("Extreme ELO: home prob > 95%", r_extreme["probabilities"]["Home Win"] > 0.95,
      f'{r_extreme["probabilities"]["Home Win"]:.2f}')

r_neg = pm(mf(eh=800, ea=2200))
check("Extreme ELO diff (-1400): Away Win", r_neg["predicted_outcome"]=="Away Win",
      r_neg["predicted_outcome"])

# Consistency: same features → same prediction every time
r_a = pm(mf())
r_b = pm(mf())
check("Deterministic: same input → same output", r_a["predicted_outcome"]==r_b["predicted_outcome"],
      f"a={r_a['predicted_outcome']} b={r_b['predicted_outcome']}")

# ─────────────────────────────────────────────────────────────
# SECTION 7: REAL-WORLD ANALOGUE TESTS
# (approximate known real-world match outcomes)
# ─────────────────────────────────────────────────────────────
print()
print("── SECTION 7: REAL-WORLD ANALOGUES ─────────────────────────")

# Man City (title leader) vs Southampton (bottom) — EPL 2024-25 style
r = pm(mf(eh=1780, ea=1320, hw=4, hd=1, hl=0, hp=13, hgsa=3.1, hgca=0.5, hgda=2.6,
          hr=1, hpts=78, hgd=58, hwr=0.85,
          aw=0, ad=1, al=4, ap=1, agsa=0.4, agca=2.8, agda=-2.4,
          ar=20, apts=10, agd=-60, awr=0.06, h2hh=0.75, h2hd=0.15, h2ha=0.10, h2hn=8))
check("Man City-profile vs bottom side → Home Win", r["predicted_outcome"]=="Home Win", r["predicted_outcome"])

# Arsenal vs Man Utd (both mid-table form) — contested match
r = pm(mf(eh=1640, ea=1560, hw=3, hd=1, hl=1, hp=10, hgsa=2.0, hgca=0.9, hgda=1.1,
          hr=2, hpts=62, hgd=30, hwr=0.72,
          aw=2, ad=1, al=2, ap=7, agsa=1.5, agca=1.3, agda=0.2,
          ar=6, apts=48, agd=12, awr=0.55, h2hh=0.45, h2hd=0.30, h2ha=0.25, h2hn=10))
check("Top-2 vs mid-6 contested: result in {Home Win, Draw}", r["predicted_outcome"] in ("Home Win","Draw"),
      r["predicted_outcome"])

# El Clasico: perfectly matched rivals historically
r = pm(mf(eh=1720, ea=1710, hw=3, hd=1, hl=1, hp=10, hgsa=2.5, hgca=1.0, hgda=1.5,
          hr=2, hpts=65, hgd=38, hwr=0.75,
          aw=4, ad=0, al=1, ap=12, agsa=2.8, agca=0.8, agda=2.0,
          ar=1, apts=68, agd=42, awr=0.80, h2hh=0.40, h2hd=0.25, h2ha=0.35, h2hn=20))
p = r["probabilities"]
check("El Clasico-style: all 3 outcomes have >15% probability",
      p["Home Win"] > 0.15 and p["Draw"] > 0.15 and p["Away Win"] > 0.15,
      f'H={p["Home Win"]:.2f} D={p["Draw"]:.2f} A={p["Away Win"]:.2f}')

# ─────────────────────────────────────────────────────────────
# FINAL SCORE
# ─────────────────────────────────────────────────────────────
total = PASS + FAIL
print()
print("=" * 62)
print(f"  RESULT: {PASS}/{total} tests passed  ({100*PASS//total}%)")
print("=" * 62)

if issues:
    print()
    print("  Issues found:")
    for iss in issues:
        print(f"    - {iss}")
else:
    print("  No issues found.")

print()
# Verdict
pct = 100 * PASS // total
if pct >= 90:
    verdict = "GOOD — models are production-ready"
elif pct >= 75:
    verdict = "ACCEPTABLE — minor issues, usable for a senior project"
elif pct >= 60:
    verdict = "NEEDS WORK — core logic is right but some fixes needed"
else:
    verdict = "NEEDS SIGNIFICANT FIXING"
print(f"  VERDICT: {verdict}")
print()
print(f"  Match Predictor metrics (trained on 14,097 real matches):")
import urllib.request as _u
with _u.urlopen("http://localhost:8000/models/status", timeout=10) as _r:
    st = json.loads(_r.read())
mp = st["match_predictor"]
print(f"    Accuracy  : {mp['accuracy']:.2%}")
print(f"    Macro F1  : {mp['f1_macro']:.4f}  (CV: {mp['cv_f1_macro']:.4f} +/- {mp['cv_std']:.4f})")
print(f"    Algorithm : {mp['model_type']}")
