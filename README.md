# ⚽ AI-Driven Football Analytics Platform

A full-stack AI-powered football analytics web platform that predicts match outcomes, rates player performance, and delivers real-time live match updates across the top 7 European leagues.

---

## 📋 Table of Contents

- [demo video link](#demo-video-link)
- [Project Overview](#project-overview)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Project Structure](#project-structure)
- [Environment Setup](#environment-setup)
- [Database Setup](#database-setup)
- [Running the Project](#running-the-project)
- [AI Service Setup](#ai-service-setup)
- [Default Credentials](#default-credentials)
- [API Overview](#api-overview)
- [ML Models](#ml-models)
- [Supported Leagues](#supported-leagues)

---
## 📌 demo video link
https://drive.google.com/file/d/19-t00n7WHjOeGYI8xuyINpOIonZyVM41/view?usp=drive_link

## 📌 Project Overview

| Feature | Description |
|---------|-------------|
| Match Predictions | AI predicts Home Win / Draw / Away Win with confidence % |
| Live Matches | Real-time score updates via Socket.io |
| Player Stats | Detailed season statistics with correct league selection |
| Player Comparison | Side-by-side AI-powered player comparison |
| Player Rating | AI rates players 0–10 from season stats |
| Fatigue & Injury | Rule-based fatigue index and injury risk per player |
| Standings | Live league tables for all 7 leagues |
| Accuracy Tracker | Tracks all AI predictions vs real results |
| Power Rankings | AI-computed team strength per league |
| Admin Panel | User management, cache control, AI metrics |

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React (Create React App) |
| Backend | Node.js + Express |
| Database | PostgreSQL |
| AI Service | Python FastAPI |
| ML Models | scikit-learn, XGBoost, joblib |
| Real-time | Socket.io |
| Auth | JWT + bcrypt |
| External API | API-Football (v3.football.api-sports.io) |

---

## ✅ Prerequisites

Make sure the following are installed before running:

| Tool | Version | Download |
|------|---------|----------|
| Node.js | v18+ | https://nodejs.org |
| Python | 3.9+ | https://python.org |
| PostgreSQL | 14+ | https://postgresql.org |
| npm | v9+ | Comes with Node.js |
| pip | latest | Comes with Python |

---

## 📁 Project Structure

```
seniorproject/
├── frontend/               # React app (port 3000)
│   ├── src/
│   │   ├── components/
│   │   │   ├── pages/      # All page components
│   │   │   └── layout/     # Navbar, Footer
│   │   ├── context/        # AuthContext (JWT state)
│   │   ├── services/       # api.js, socket.js
│   │   └── styles/         # CSS files
│   └── package.json
│
├── backend/                # Node.js + Express (port 5000)
│   ├── src/
│   │   ├── app.js          # Express app setup
│   │   ├── server.js       # Entry point
│   │   ├── controllers/    # Business logic
│   │   ├── routes/         # API route definitions
│   │   ├── middleware/      # Auth middleware
│   │   ├── services/       # footballApi.js, predictionLogger.js
│   │   ├── jobs/           # Cron jobs (sync, resolve)
│   │   └── config/         # database.js, cache.js
│   └── .env                # Environment variables
│
├── ai/                     # Python FastAPI AI service (port 8001)
│   ├── main.py             # FastAPI entry point
│   ├── models/             # match_predictor.py, etc.
│   ├── training/           # train_models.py, train_live_model.py
│   ├── saved_models/       # .pkl model files (generated after training)
│   └── historical_data/    # historical_features.csv (training dataset)
│
└── README.md
```

---

## 🔧 Environment Setup

### 1. Clone / Open the project
```bash
cd "C:\Users\admin\OneDrive\Desktop\seniorproject"
```

### 2. Backend `.env` file
The file already exists at `backend/.env`. Verify it contains:

```env
# Server
PORT=5000
NODE_ENV=development

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=football_analytics
DB_USER=postgres
DB_PASSWORD=your_db_password

# JWT
JWT_SECRET=your_super_secret_jwt_key_change_in_production
JWT_EXPIRES_IN=7d

# Football API
APIFOOTBALL_KEY=your_api_football_key_here
APIFOOTBALL_BASE_URL=https://v3.football.api-sports.io

# Socket
SOCKET_CORS_ORIGIN=http://localhost:3000

# Admin
ADMIN_EMAIL=admin@footballanalytics.com
ADMIN_PASSWORD=choose_a_strong_password

# AI Microservice
AI_SERVICE_URL=http://localhost:8001
```

---

## 🗄 Database Setup

### 1. Start PostgreSQL
Make sure PostgreSQL is running on port 5432.

### 2. Create the database
Open pgAdmin or psql and run:
```sql
CREATE DATABASE football_analytics;
```

### 3. Run migrations
```bash
cd backend
npm run migrate
```

### 4. Seed admin user (if needed)
The admin account is created automatically via migration.
- Email: `admin@footballanalytics.com`
- Password: set via `ADMIN_PASSWORD` in your `.env` (never commit it)

---

## 🚀 Running the Project

You need **3 terminals** running simultaneously.

---

### Terminal 1 — Backend (Node.js)

```bash
cd "C:\Users\admin\OneDrive\Desktop\seniorproject\backend"
npm install          # first time only
npm start
```

Expected output:
```
info: Server running on port 5000 in development mode
info: Connected to PostgreSQL database
info: Cron jobs started
info: Socket.io initialized
```

Health check: http://localhost:5000/api/health

---

### Terminal 2 — Frontend (React)

```bash
cd "C:\Users\admin\OneDrive\Desktop\seniorproject\frontend"
npm install          # first time only
npm start
```

Expected output:
```
Compiled successfully!
Local: http://localhost:3000
```

App opens automatically at: http://localhost:3000

---

### Terminal 3 — AI Service (Python FastAPI)

```bash
cd "C:\Users\admin\OneDrive\Desktop\seniorproject\ai"

# Install dependencies (first time only)
pip install fastapi uvicorn scikit-learn xgboost joblib numpy pandas

# Start the AI service
uvicorn main:app --host 0.0.0.0 --port 8001
```

Expected output:
```
INFO: Uvicorn running on http://0.0.0.0:8001
INFO: Models loaded successfully
```

Health check: http://localhost:8001/health

AI docs (Swagger): http://localhost:8001/docs

---

### ⚠️ IMPORTANT: Train Models First (If .pkl files missing)

If `ai/saved_models/` is empty or missing, train the models before starting the AI service:

```bash
cd "C:\Users\admin\OneDrive\Desktop\seniorproject\ai"

# Train match outcome model (takes ~5-10 minutes)
py -m training.train_models

# Train live match model (takes ~5-10 minutes)
py -m training.train_live_model
```

This generates:
- `saved_models/match_predictor.pkl`
- `saved_models/player_rater.pkl`
- `saved_models/live_predictor.pkl`
- `saved_models/match_predictor_meta.json`

---

## 🤖 AI Service Setup

### Model Files Location
```
ai/saved_models/
├── match_predictor.pkl         # Ensemble: LR + RF + XGBoost
├── player_rater.pkl            # Random Forest Regressor
├── live_predictor.pkl          # XGBoost live model
└── match_predictor_meta.json   # Accuracy metadata (53.1%)
```

### Key Endpoints
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Check if models are loaded |
| `/predict/match/with-features` | POST | Predict match outcome from features |
| `/predict/player` | POST | Rate a player 0–10 |
| `/predict/live` | POST | Live in-match win probability |
| `/predict/team-strength/:id` | GET | AI team strength score |
| `/docs` | GET | Auto-generated Swagger UI |

### Model Performance
| Model | Metric | Value |
|-------|--------|-------|
| Match Predictor | Accuracy | 53.1% |
| Match Predictor | Macro F1 | 0.4574 |
| Player Rater | RMSE | 0.387 |
| Player Rater | R² | 0.418 |
| Live Predictor | Accuracy | 75.1% |
| Live Predictor | Macro F1 | 0.739 |

---

## 🔑 Default Credentials

### Admin Account
```
Email:    admin@footballanalytics.com
Password: (set via ADMIN_PASSWORD in your .env — not committed)
```

### Regular User (test account)
```
Email:    ym33neymar@gmail.com
Password: (your password)
```

### Admin Panel Access
After logging in as admin: http://localhost:3000/admin

---

## 🌐 API Overview

Base URL: `http://localhost:5000/api`

### Authentication
| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| `/auth/register` | POST | No | Register new user |
| `/auth/login` | POST | No | Login, returns JWT |
| `/auth/profile` | GET | JWT | Get current user |

### Matches
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/matches/live` | GET | All live matches (top-7 leagues) |
| `/matches/date/:date` | GET | Matches by date (YYYY-MM-DD) |
| `/matches/:id` | GET | Single match detail |

### AI Predictions
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/ai/predict/league/:id/upcoming` | GET | Predictions for all upcoming matches |
| `/ai/predict/match` | POST | Single match prediction |
| `/ai/predict/player/:id/fitness` | GET | Fatigue & injury analysis |
| `/ai/predictions/accuracy` | GET | Live accuracy stats |
| `/ai/status` | GET | AI service health |

### Players & Teams
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/players/search?q=` | GET | Search players |
| `/players/:id` | GET | Player by API ID |
| `/players/team/:teamId` | GET | Squad for a team |
| `/players/top-scorers/:leagueId` | GET | Top scorers |
| `/teams/search?q=` | GET | Search teams |
| `/teams/:id` | GET | Team detail |

### Standings & Leagues
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/standings/:leagueId` | GET | League table |
| `/leagues` | GET | All supported leagues |

---

## ⚽ Supported Leagues

| League | Country | API ID |
|--------|---------|--------|
| Premier League | England | 39 |
| La Liga | Spain | 140 |
| Bundesliga | Germany | 78 |
| Serie A | Italy | 135 |
| Ligue 1 | France | 61 |
| UEFA Champions League | Europe | 2 |
| UEFA Europa League | Europe | 3 |

---

## 🔄 Cron Jobs (Auto-running)

| Job | Interval | Description |
|-----|----------|-------------|
| Live match sync | Every 5 min | Fetches live scores, emits Socket.io events |
| Prediction resolution | Every 30 min | Resolves finished match predictions |

---

## ❗ Common Issues

### "AI service unavailable" on Predictions Board
```bash
# Make sure FastAPI is running on port 8001
cd ai
uvicorn main:app --host 0.0.0.0 --port 8001

# Verify .env has correct URL
AI_SERVICE_URL=http://localhost:8001
```

### "Missing required environment variables: DATABASE_URL"
This is handled automatically — the server builds `DATABASE_URL` from individual `DB_*` vars. Just make sure `backend/.env` has all DB fields filled.

### Port already in use
```bash
# Kill process on port 5000 (Windows PowerShell)
Stop-Process -Id (Get-NetTCPConnection -LocalPort 5000).OwningProcess -Force

# Kill process on port 3000
Stop-Process -Id (Get-NetTCPConnection -LocalPort 3000).OwningProcess -Force

# Kill process on port 8001
Stop-Process -Id (Get-NetTCPConnection -LocalPort 8001).OwningProcess -Force
```

### Models not trained yet
```bash
cd ai
py -m training.train_models
py -m training.train_live_model
```

### Wrong player stats showing
This is fixed — the system automatically selects the top-7 league entry with the most appearances.

---

## 📊 ML Models — Quick Reference

### Match Predictor (Ensemble)
- **Algorithm:** Soft-voting ensemble (LR 34.8% + RF 31.1% + XGBoost 34.1%)
- **Input:** 70 pre-match features (form, standings, ELO, H2H, shots, rest days)
- **Output:** P(Home Win), P(Draw), P(Away Win), confidence
- **Training data:** 40,677 matches, 10+ seasons

### Player Rater (Random Forest Regressor)
- **Algorithm:** Random Forest (300 trees)
- **Input:** 11 per-game stats (goals, assists, tackles, passes, etc.)
- **Output:** Rating 0–10, band, percentile

### Live Predictor (XGBoost)
- **Algorithm:** XGBoost Classifier
- **Input:** 20 features (score, elapsed time, shots, pre-match priors)
- **Output:** Updated win probability at 6 time points during match
- **Training data:** 39,867 matches × 6 snapshots = ~240,000 rows

---

## 👨‍💻 Development Notes

- All SQL queries use `$1, $2` parameterized syntax — **SQL injection safe**
- JWT tokens expire after 7 days
- In-memory cache (no Redis required) — cache clears on server restart
- API-Football free plan: **300 requests/day** — cache aggressively
- Only top-7 leagues (IDs: 39, 140, 78, 135, 61, 2, 3) are shown throughout the app

---

*NGU — SOIT Senior Projects 2025/2026*
