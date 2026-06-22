# 🎯 NexGoal — Demo Day Cheat Sheet (June 22 & June 30, 2026)

## 1 · Start everything (do this ~20 min before the demo)
Double-click **`START_NEXGOAL.bat`** in the project root.
It starts: Docker DB+Redis → AI service (:8000) → backend (:5000) → web (:3000) → mobile (:5555) and opens both apps.

| App | URL |
|---|---|
| Website | http://localhost:3000 |
| Mobile app | http://localhost:5555 |

> Web takes ~30–60 s to compile on first load. Mobile is a release build — instant.

## 2 · Demo accounts (password for all: `Demo@12345`)
| Account | Tier | Use it to show |
|---|---|---|
| demo.free@nexgoal.app | Free | 3-picks/day cap + locked features + upgrade prompts |
| demo.scout@nexgoal.app | Scout | All picks unlocked + Power Rankings |
| demo.analyst@nexgoal.app | Analyst | AI Performance dashboard (the 81% stat) |
| demo.club@nexgoal.app | Club | Coach Dashboard (squad health, scouting) |
| admin@footballanalytics.com / (your ADMIN_PASSWORD) | Admin | Admin dashboard |

## 3 · The 5-minute demo flow
1. **Login** as demo.free → Home shows today's **World Cup matches**
2. Open a match → **AI Pick tab** → confidence gauge; **Lineups tab** → 3D pitch
3. Open a **finished** WC match → "AI called it ✓ / missed" verdict badge
4. AI Picks tab → toggle **🔥 High** filter ("when the AI is sure, it's right ~80%")
5. Tap a locked feature → upgrade screen → **switch to demo.analyst** → AI Performance page (real backtest: 8,880 matches, 75–81% high-confidence)
6. Profile → **How the AI Works** (for examiner questions)
7. demo.club → **Coach Dashboard**
8. Website: same data, desktop experience

## 4 · Key numbers (if asked)
- Club model: **44,397 matches** trained, tested on **8,880 held-out → 55.3% overall**
  (random 33% · always-home 44% · bookmaker favourite 53.1% — we beat it)
- **≥60% confident → 72.8% right · ≥70% → 80.2% right** (2,148 matches)
- High-confidence picks: **+5.1% ROI** vs real bookmaker odds (beats the margin)
- **International model**: trained on 26,500 real national-team matches with a replayed
  World Football Elo → **60.3%** on 2,543 unseen 2024–26 matches (Euro 2024, Copa, WC quals)
- Draw probabilities calibrated to ±0.4pp of reality

## 5 · If something breaks mid-demo
| Symptom | Fix |
|---|---|
| Page shows zeros / "no matches" | Backend died → rerun START_NEXGOAL.bat (safe to rerun; it reuses running parts) |
| Predictions look stale | `docker exec football_redis redis-cli FLUSHALL` then refresh |
| Mobile white screen | Just refresh the tab (release build — it recovers) |
| Live API down / rate-limited | App falls back to the seeded DB fixtures automatically — keep going |
| A port is stuck | Close its terminal window, rerun the bat |

## 6 · ⚠️ Before the June 30 demo (do on June 28)
June 30 is **Round of 32** — pairings only exist after the group stage ends (June 27).
Run this once on June 28 to pull the decided bracket into the DB:
```
cd backend && node scripts/seedWorldCup.js
```
Then `docker exec football_redis redis-cli FLUSHALL` and refresh. (Home auto-jumps to the nearest matchday either way, so nothing crashes even if you forget.)
