# NexGoal — Testing & Quality Assurance Results

_Last run: 22 June 2026. Reproduce with the commands shown in each section._

This document records the testing performed for the NexGoal AI Football Prediction
platform: **model validation**, **end-to-end functional/security testing**, and the
**automated test suites + CI** that run on every change.

---

## 1. AI Model Validation (Results Validation & Performance Analysis)

All figures are from a held-out back-test on matches the models never trained on.
Reproduce with: `cd ai && python training/build_showcase.py` (writes
`ai/saved_models/performance_metrics.json`).

### 1.1 Pre-match outcome model (Win / Draw / Loss)
Stacking ensemble — Logistic Regression + Random Forest + XGBoost + LightGBM + CatBoost,
blended with a Dixon-Coles Poisson goal model and per-league calibration.

| Metric | Value | Baseline |
|--------|-------|----------|
| Test matches (held-out) | 8,880 | — |
| Overall accuracy | **55.3%** | 33.3% (random, 3-class) |
| High-confidence accuracy | **72.8%** | — |
| ROI vs bookmaker closing odds | **+5.1%** | beats the house margin |
| Macro-F1 | 0.48 | — |
| RPS (ranked probability score) | **0.183** | 0.236 (no-skill) |
| Brier score | **0.550** | 0.667 |
| Log-loss | **0.930** | 1.099 |
| Expected Calibration Error (ECE) | **3.0%** | — |

### 1.2 Live / in-play model
XGBoost over 6 time-point snapshots per match (minutes 0, 20, 45, 65, 80, 90),
28 features incl. a 10-minute momentum window.

| Metric | Value |
|--------|-------|
| Matches used | 39,867 |
| Training snapshots | 191,361 |
| Test snapshots | 47,841 |
| Accuracy | **75.6%** |
| Macro-F1 | 0.744 |

### 1.3 Player rating model
Random Forest regressor over 11 season statistics → 0–10 rating. RMSE ≤ 0.5.

**Interpretation.** Pre-match accuracy (55.3%) sits at the honest practical ceiling
for 3-class football prediction (literature/bookmakers: ~52–55%); anything far higher
implies data leakage. The in-play model is much higher (75.6%) because by mid-match it
observes the actual score/momentum — it updates beliefs rather than forecasting from
priors. Probabilities are well-calibrated (ECE 3.0%).

---

## 2. End-to-End Functional & Security Audit

Live black-box audit against the running stack (registers a throwaway user, exercises
public + authenticated endpoints, then runs negative security/gating tests).
Reproduce with: `python _audit_test.py` (backend must be running on :5000).

**Result: 20 / 20 passed.**

Coverage:
- **Public data:** leagues, news, AI picks, live matches, standings, league predictions, recent AI form — all 200 OK.
- **Auth journey:** register (201) → login (token) → profile → subscription downgrade → profile — all pass.
- **User features:** favorites, notifications, recent-form (authenticated) — all pass.
- **Security / gating (negative tests, all behave as designed):**
  - Profile without token → **401**
  - Login with wrong password → **401**
  - Unsupported league id → **403** (league guard)
  - Protected analytics route without token → **401**
  - Upgrade to a paid tier without checkout → **402** (payment gate)

This demonstrates integration (frontend↔backend↔DB↔AI service all wired) plus working
authentication, authorization, feature-gating, and payment-gating.

---

## 3. Automated Test Suites + CI

### 3.1 Backend unit/integration tests (Jest + Supertest)
Location: `backend/tests/` — `auth.test.js`, `ai.test.js`, `matches.test.js`,
`favorites.test.js`, `notifications.test.js`. Run with: `cd backend && npm test`
(produces a coverage report).

### 3.2 AI service checks
`ai/` ships `run_tests.py`, `test_runner.py`, `deep_test.py` for live model scenario
testing, plus the back-test/validation pipeline in `training/`.

### 3.3 Continuous Integration (GitHub Actions)
`.github/workflows/ci.yml` runs on every push / pull request:
- **Backend job:** spins up Postgres + Redis service containers, `npm ci`, `npm test`.
- **AI job:** installs `requirements.txt`, compile-checks all Python modules.

---

## 4. Operational Health Probes

Standard liveness endpoints for monitoring/deployment:
- Backend: `GET /healthz` and `GET /api/health` → 200 OK (status, cache backend, API quota).
- AI service: `GET /healthz` and `GET /health` → 200 OK (which models are loaded).

Verified live (22 June 2026): both return 200.
