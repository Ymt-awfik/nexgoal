# AI-Driven Football Analytics Platform
## Defense III Presentation — April 09, 2026
### SOIT Senior Projects 2025/2026

---

# SLIDE 1 — TITLE SLIDE

**Project Title:** AI-Driven Football Analytics Platform

**Defense:** Defense III — April 09, 2026

**Team Members:** [Your Names Here]

**Supervisor:** [Supervisor Name]

**University:** NGU — School of IT

---

# SLIDE 2 — PROJECT SUMMARY (Brief Overview)

## What Is This Project?

An end-to-end AI-powered web platform that:
- Predicts football match outcomes before games using machine learning
- Tracks live matches in real-time with goal notifications
- Rates individual players using AI performance models
- Displays standings, statistics, and comparisons across 7 top leagues

## Supported Leagues
Premier League · La Liga · Bundesliga · Serie A · Ligue 1 · Champions League · Europa League

## Core Objectives
1. Build a full-stack sports analytics platform with real-time data
2. Train an ensemble ML model to predict match outcomes (Win/Draw/Loss)
3. Build an AI player rating engine from season statistics
4. Build a live in-match win probability model
5. Track prediction accuracy against real match results
6. Deliver a professional user-facing dashboard with authentication

---

# SLIDE 3 — SYSTEM ARCHITECTURE

## Three-Layer Architecture

**Layer 1 — Frontend (React, Port 3000)**
- Multi-page dashboard: Predictions Board, Live Matches, Player Detail, Comparison, Standings, Accuracy Tracker
- Real-time updates via Socket.io WebSocket connection
- JWT-based authentication stored in localStorage

**Layer 2 — Backend (Node.js + Express, Port 5000)**
- REST API: 30+ endpoints across auth, matches, players, AI, standings, favorites
- PostgreSQL connection via pg.Pool with parameterized queries
- In-memory cache with TTL (5–60 min per data type)
- node-cron jobs: live sync every 5 min, prediction resolution every 30 min
- Proxies AI requests to FastAPI microservice

**Layer 3 — AI Microservice (Python FastAPI, Port 8001)**
- Loads 3 trained .pkl models on startup (never reloads per request)
- Endpoints: /predict/match/with-features, /predict/player, /predict/live, /health
- Returns JSON probabilities consumed by the backend

**External Data Source**
- API-Football (v3.football.api-sports.io): fixtures, standings, player stats, live scores

## Data Flow Example
```
User requests predictions →
  Backend checks cache →
  Fetches fixtures + standings from API-Football →
  Builds 70-feature vector per match →
  POST to FastAPI →
  Ensemble model returns probabilities →
  Backend logs prediction to PostgreSQL →
  React renders confidence bars
```

---

# SLIDE 4 — PHASE-BY-PHASE BLOCK DIAGRAM

## Defense I — Foundation Phase (October–November 2025)
✅ System design and architecture planning
✅ PostgreSQL database schema design (12 tables)
✅ Node.js + Express server setup
✅ JWT authentication system (register/login/profile)
✅ API-Football integration (initial connection + caching layer)
✅ React project scaffolding with routing
✅ Basic Navbar and Home page

**Blocks Completed in Defense I:**
[Database] [Auth System] [External API Connection] [Basic Frontend Shell]

---

## Defense II — Core Data & Frontend Phase (January–February 2026)
✅ Full match data pipeline (live, upcoming, by date)
✅ Standings sync and display
✅ Player search and team squad pages
✅ Top scorers and assists pages
✅ Match calendar with filtering
✅ Favorites system (league, team, player)
✅ Team detail page with injury simulator
✅ Player comparison page
✅ Admin dashboard (users, cache management)
✅ Real-time Socket.io live match updates + goal notifications
✅ node-cron scheduled data sync jobs

**Blocks Completed in Defense II:**
[Match Pipeline] [Standings] [Player/Team Pages] [Real-Time System] [Admin Panel] [Favorites]

---

## Defense III — AI & Intelligence Phase (March–April 2026)
✅ Ensemble Match Predictor trained (LR + RF + XGBoost, 40,677 matches)
✅ Player Rating Model trained (Random Forest Regressor, 1,439 players)
✅ Live In-Match Predictor trained (XGBoost, 39,867 matches × 6 snapshots)
✅ FastAPI AI microservice deployed and integrated
✅ Predictions Board with confidence bars and probability visualization
✅ AI player fitness and injury risk analysis
✅ Power Rankings per league (AI team strength)
✅ Title Race predictions
✅ AI prediction accuracy tracker (logs all predictions vs real results)
✅ Prediction accuracy pill in navbar (live % display)
✅ Season statistics with correct league selection (top-7 filtering)
✅ Full dark theme UI polish across all pages

**Blocks Completed in Defense III:**
[Ensemble Model] [Player Rater] [Live Model] [FastAPI Service] [Predictions Board] [Accuracy Tracker] [Power Rankings]

---

# SLIDE 5 — GANTT CHART

## Project Timeline

| Task | Oct 2025 | Nov 2025 | Dec 2025 | Jan 2026 | Feb 2026 | Mar 2026 | Apr 2026 |
|------|----------|----------|----------|----------|----------|----------|----------|
| System Design & DB Schema | ████ | ████ | | | | | |
| Auth + Backend Setup | | ████ | ████ | | | | |
| API-Football Integration | | ████ | ████ | | | | |
| **→ DEFENSE I** | | | ████ | | | | |
| Match Data Pipeline | | | | ████ | | | |
| Frontend Pages (Matches/Standings) | | | | ████ | ████ | | |
| Player/Team Pages | | | | | ████ | | |
| Real-Time Socket.io | | | | | ████ | | |
| Admin Panel + Favorites | | | | | ████ | | |
| **→ DEFENSE II** | | | | | | ████ | |
| Historical Data Collection | | | | | | ████ | |
| Feature Engineering (70 features) | | | | | | ████ | |
| Model Training (Ensemble + Player + Live) | | | | | | ████ | |
| FastAPI Microservice | | | | | | ████ | |
| Predictions Board UI | | | | | | ████ | ████ |
| Accuracy Tracking System | | | | | | | ████ |
| UI Polish + Bug Fixes | | | | | | | ████ |
| **→ DEFENSE III** | | | | | | | ████ |
| Probability Calibration (Platt Scaling) | | | | | | | |
| xG Data Integration | | | | | | | |
| Bookmaker Odds Integration | | | | | | | |
| Final Report + Deployment | | | | | | | |
| **→ DEFENSE IV** | | | | | | | |

---

# SLIDE 6 — ML MODELS: WHAT WE BUILT

## Model 1: Ensemble Match Outcome Predictor

**Problem:** Predict Home Win / Draw / Away Win before a match

**Architecture:** Soft-voting ensemble of 3 models
- Logistic Regression (weight: 34.8%)
- Random Forest — 500 trees (weight: 31.1%)
- XGBoost — 600 boosting rounds, lr=0.02 (weight: 34.1%)

**Weights determined by exponential scaling of F1 scores:**
```
weight_i = exp(F1_i × 8.0) / sum(exp(F1_j × 8.0))
```

**Input:** 70 features per match
**Output:** P(Home Win), P(Draw), P(Away Win) + predicted class + confidence

---

## Model 2: Player Performance Rater

**Problem:** Predict a player's rating (0–10) from season statistics

**Architecture:** Random Forest Regressor (300 trees)

**Input features (11):**
goals/game, assists/game, shots on target/game, key passes/game,
pass accuracy, tackles/game, dribbles/game, yellow/red cards,
minutes/game, position code

**Output:** Predicted rating 0–10, rating band (Elite/Good/Average/Poor), percentile rank

---

## Model 3: Live In-Match Win Probability

**Problem:** Update win probability every 20 minutes during a live match

**Architecture:** XGBoost Classifier (trained on 6 time-point snapshots per match)

**Input features (20):**
current score, goal difference, elapsed %, minutes remaining,
shots/corners/cards difference, goal rates, score urgency,
+ pre-match model probabilities as prior

**Why much more accurate:** At minute 80 with a 2-goal lead, the outcome is near-certain — the model learns this from 39,867 real matches.

---

# SLIDE 7 — PERFORMANCE EVALUATION METRICS

## Match Outcome Predictor — Classification Metrics

| Metric | Value | Explanation |
|--------|-------|-------------|
| **Test Accuracy** | **53.1%** | Of all predicted matches, 53.1% were correct |
| **Macro F1-Score** | **0.4574** | Average F1 across all 3 classes (equal weight) |
| **Weighted F1** | **0.4983** | F1 weighted by class frequency |
| **CV F1 (5-fold)** | **0.4838 ± 0.0031** | Cross-validation — low std shows stability |
| **Academic Baseline** | 52.0% | Dixon-Coles 1997 (founding paper of football analytics) |
| **Our Improvement** | **+1.1%** | Above the established academic benchmark |
| **Random Baseline** | 33.3% | Guessing randomly (3 classes) |

### Why 53.1% Is a Strong Result
Football has inherent randomness. Even the best academic models achieve 55–60% on top leagues. Our model is:
- 20% above random guessing
- 1.1% above the Dixon-Coles benchmark (1997)
- Trained on 40,677 matches across 10+ seasons

### F1-Score per Class (Mathematical Definition)
```
Precision = TP / (TP + FP)   — "when we predict X, how often are we right?"
Recall    = TP / (TP + FN)   — "of all actual X outcomes, how many did we catch?"
F1        = 2 × (Precision × Recall) / (Precision + Recall)
Macro F1  = average(F1_HomeWin, F1_Draw, F1_AwayWin)
```

**Hardest class:** Draw (lowest F1) — draws are the least predictable outcome in football

---

## Player Rating Model — Regression Metrics

| Metric | Value | Explanation |
|--------|-------|-------------|
| **RMSE** | **0.387** | Average prediction error of 0.387 rating points (scale 0–10) |
| **MAE** | **0.278** | Mean absolute error — less sensitive to outliers |
| **R²** | **0.418** | Model explains 41.8% of variance in player ratings |
| **Training samples** | 1,151 | Players across top leagues |
| **Test samples** | 288 | Held-out unseen players |

```
RMSE = √(Σ(predicted - actual)² / N)
R²   = 1 - SS_residual / SS_total
```

---

## Live Match Predictor — Classification Metrics

| Metric | Value |
|--------|-------|
| **Test Accuracy** | **75.1%** |
| **Macro F1** | **0.739** |
| **Training matches** | 39,867 |
| **Snapshots per match** | 6 (t=0,20,45,65,80,90 min) |
| **Total training rows** | ~240,000 |

**Why 75.1%?** When a match is at 80 minutes with a 2-0 score, the outcome is near-certain. The live model correctly learns this time-pressure relationship.

---

## Qualitative Metrics (System Performance)

| Metric | Value |
|--------|-------|
| Live update latency | < 5 minutes (cron job interval) |
| API cache hit rate | ~85% (reduces external API calls) |
| Prediction response time | < 3 seconds per league (15 matches) |
| Supported leagues | 7 (top European leagues + UCL + UEL) |
| Authentication security | JWT with 7-day expiry, bcrypt password hashing |
| SQL injection protection | 100% parameterized queries ($1, $2 syntax) |

---

# SLIDE 8 — TRAINING DATA & FEATURE ENGINEERING

## Dataset
- **Source:** Historical match data (10+ European seasons)
- **Total samples:** 40,677 matches
- **Train/Test split:** 80% / 20% (stratified by outcome class)
- **Season weighting:** Recent seasons weighted higher (0.85^years_ago, floor 0.30)

## 70 Features Built Per Match

| Category | Features | Count |
|----------|----------|-------|
| Team Form | Wins/Draws/Losses/Points/Score (last 5 games) | 10 |
| Standings | Rank, Points, Goal Diff, Win Rate | 8 |
| ELO Ratings | ELO home, away, diff, gap | 4 |
| Head-to-Head | H2H win/draw/loss rates, total games | 4 |
| Venue Stats | Home/Away record, goals scored/conceded at venue | 12 |
| Shot Stats | Shots total, on target, corners, diffs | 6 |
| Rest Days | Days since last match, difference | 3 |
| Derived Features | pts_per_game, attack_pressure, draw_likelihood, log_odds_ratio | 8 |
| League Context | League draw rate, home win rate | 2 |
| Odds Proxy | odds_home_prob, odds_draw_prob, odds_away_prob | 3 |

## Key Derived Feature Examples
```
pts_per_game      = total_points / matches_played
attack_pressure   = (shots_on_target + corners) / matches
draw_likelihood   = 1 - |home_win_rate - away_win_rate|
elo_gap           = |elo_home - elo_away|
log_odds_ratio    = log(home_win_prob / away_win_prob)
```

---

# SLIDE 9 — SYSTEM DEMONSTRATION

## Live Features Demonstrated Today

### 1. Predictions Board
- Select any of 7 leagues → AI predictions load instantly
- Each match card shows: predicted outcome chip, probability bars (Home/Draw/Away %), confidence score
- Results cached 30 minutes to preserve API quota

### 2. AI Accuracy Tracker
- Navbar pill shows live accuracy percentage (currently 53.1% from model training data)
- Full accuracy page: overall resolved predictions, last 7 days, prediction history table
- All predictions are logged to PostgreSQL and resolved automatically when match finishes

### 3. Player Detail Page
- Correct league statistics (picks highest-appearance top-7 league, not Community Shield)
- AI performance rating (0–10 scale with percentile rank)
- Fatigue and injury risk analysis
- Performance radar chart (6 dimensions)

### 4. Player Comparison
- Search any two players
- Side-by-side stat comparison with visual ratio bars
- Radar chart overlay
- AI rating for both players

### 5. Live Match Updates
- Socket.io WebSocket pushes goal notifications in real time
- Match cards update scores without page refresh

### 6. Power Rankings
- AI-computed team strength per league
- Based on ELO + form + attacking/defensive ratings

---

# SLIDE 10 — RESULTS SUMMARY TABLE

| Component | Status | Key Metric |
|-----------|--------|------------|
| Match Outcome Predictor | ✅ Deployed | 53.1% accuracy, F1=0.4574 |
| Player Rating Model | ✅ Deployed | RMSE=0.387, R²=0.418 |
| Live Match Predictor | ✅ Deployed | 75.1% accuracy, F1=0.739 |
| Predictions Board | ✅ Live | 7 leagues, 15 matches per page |
| Accuracy Tracker | ✅ Live | Auto-resolves predictions vs results |
| Real-time Updates | ✅ Live | < 5 min latency via Socket.io |
| Player Detail Stats | ✅ Fixed | Correct league (top-7, most appearances) |
| Player Comparison | ✅ Fixed | Correct stats per player |
| Power Rankings | ✅ Live | Per-league AI team strength |
| Authentication | ✅ Live | JWT, bcrypt, role-based access |
| Admin Dashboard | ✅ Live | User management, cache control |
| Favorites System | ✅ Live | Save leagues, teams, players |

---

# SLIDE 11 — TECHNICAL STACK

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Frontend | React (CRA) | Multi-page dashboard |
| Routing | react-router-dom | Client-side navigation |
| Charts | Recharts | Performance visualizations |
| Real-time | Socket.io (client) | Live match updates |
| Backend | Node.js + Express | REST API + data orchestration |
| Database | PostgreSQL + pg.Pool | Persistent data storage |
| Scheduler | node-cron | Automated sync jobs |
| AI Service | Python FastAPI | ML model serving |
| Models | scikit-learn + XGBoost + joblib | Training + serialization |
| External API | API-Football v3 | Live football data |
| Auth | JWT + bcrypt | Secure authentication |

---

# SLIDE 12 — EXPECTED OUTCOMES BY DEFENSE IV

## Planned Improvements

### 1. Probability Calibration (Platt Scaling)
- **What:** Apply isotonic regression or sigmoid calibration to raw model probabilities
- **Why:** Raw ensemble probabilities are not perfectly calibrated (model overconfident on strong favorites)
- **Impact:** More reliable probability estimates — "60% confidence" should mean 60% actual win rate

### 2. Expected Goals (xG) Integration
- **What:** Add xG as features — a better predictor of team quality than actual goals
- **Why:** Actual goals include luck; xG measures shot quality and volume
- **Impact:** Estimated +1–2% accuracy improvement

### 3. Bookmaker Odds Integration
- **What:** Fetch odds from free API (The Odds API) and use as features
- **Why:** Bookmakers aggregate information from thousands of analysts — their probabilities are the strongest known predictor
- **Impact:** Estimated +2–3% accuracy improvement

### 4. Position-Specific Player Rating
- **What:** Separate feature sets per position:
  - GK: saves, clean sheets, save %
  - DEF: clearances, interceptions, tackles won
  - MID: key passes, pass accuracy, dribbles
  - FWD: conversion rate, shots on target, goals per 90
- **Why:** Current model uses same features for all positions — a goalkeeper's rating should not depend on goals scored
- **Impact:** R² expected to improve from 0.418 to ~0.55+

### 5. Final Report, Deployment & Documentation
- Full technical report write-up
- Deployment to cloud (Heroku/Render/Railway)
- User manual and API documentation

---

# SLIDE 13 — CHALLENGES OVERCOME

| Challenge | How We Solved It |
|-----------|-----------------|
| Non-top-7 leagues appearing (Algerian "Ligue 1") | Switched from name-matching to ID-only matching |
| AI service port conflict (port 8000 occupied) | Moved FastAPI to port 8001, updated .env |
| Wrong player stats (Community Shield data) | pickMainStats() — selects highest-appearance top-7 league entry |
| Login broken (undefined stored in localStorage) | Fixed AuthContext to unwrap nested { success, data } response |
| Accuracy showing 30.8% (non-top-7 pollution) | predictionLogger now filters to supported league IDs only |
| Current season hardcoded as 2026 | Use footballApi.getCurrentSeason() returning 2025 |
| Standings showing 0 data | Fixed season parameter passing across all controllers |

---

# SLIDE 14 — CONCLUSION

## What We Built
A production-ready AI football analytics platform with:
- **3 trained ML models** predicting match outcomes, player ratings, and live win probability
- **7 top European leagues** with real-time data integration
- **Full-stack architecture** with microservice AI separation
- **Honest accuracy tracking** — all predictions logged and evaluated against real results

## Academic Contribution
- 53.1% match prediction accuracy — **+1.1% above the Dixon-Coles 1997 academic benchmark**
- Ensemble approach combining 3 model families reduces both bias and variance
- Live model achieves 75.1% accuracy by incorporating match-state temporal features

## By Defense IV
Probability calibration + xG features + position-specific rating model + deployment

---

*Prepared for Defense III — April 09, 2026*
*SOIT Senior Projects 2025/2026*
