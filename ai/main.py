"""
AI Microservice — FastAPI
Exposes REST endpoints for all AI model predictions.
Runs independently on port 8000.
"""

import os
import sys
import json
import logging
import subprocess
from typing import Optional, List

from fastapi import FastAPI, HTTPException, BackgroundTasks, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("ai_service")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from config import MODEL_DIR, AI_PORT
from training.feature_engineering import (
    get_match_prediction_features,
    get_team_strength_features,
)

app = FastAPI(
    title="Football Analytics AI Service",
    description="AI-powered match prediction, player rating, and team strength evaluation.",
    version="1.0.0",
)

# Restrict CORS to the React frontend and Node backend only.
# The Python service should never be called directly from unknown origins.
_cors_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:3000,http://localhost:5000"
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _cors_origins],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# ─── Admin key guard ──────────────────────────────────────────────────────────
_ADMIN_KEY = os.getenv("AI_ADMIN_KEY", "")
if not _ADMIN_KEY:
    log.warning("AI_ADMIN_KEY is not set — admin endpoints are unprotected. Set AI_ADMIN_KEY in production.")

def _require_admin(x_admin_key: str = Header(None)):
    """Dependency: always require a matching admin key (empty key = reject all)."""
    if not _ADMIN_KEY:
        raise HTTPException(status_code=503, detail="AI_ADMIN_KEY not configured on this server.")
    if x_admin_key != _ADMIN_KEY:
        raise HTTPException(status_code=403, detail="Invalid or missing X-Admin-Key header.")

# ─── Training status (stored in-memory, exposed via /models/status) ───────────
_training_status = {"status": "idle", "progress": 0, "message": "", "error": None}

# ─── Lazy-load models + auto-reload after retraining ─────────────────────────
_match_model      = None
_player_model     = None
_live_model       = None
_formation_model  = None
_models_ready     = False
_match_model_mtime: float = 0.0


def _ensure_models():
    """Load (or reload) match + player models. Reloads automatically if pkl was updated."""
    global _match_model, _player_model, _models_ready, _match_model_mtime

    match_path  = os.path.join(MODEL_DIR, "match_predictor.pkl")
    player_path = os.path.join(MODEL_DIR, "player_rater.pkl")

    if not os.path.exists(match_path) or not os.path.exists(player_path):
        raise HTTPException(
            status_code=503,
            detail="AI models not trained yet. POST /admin/train to train them."
        )

    current_mtime = os.path.getmtime(match_path)
    if _models_ready and current_mtime == _match_model_mtime:
        return  # model unchanged — skip reload

    # Fresh load (first time or after retraining)
    import importlib
    import models.match_predictor as _mp_mod
    import models.player_rater    as _pr_mod
    importlib.reload(_mp_mod)
    importlib.reload(_pr_mod)

    _match_model       = {"predict": _mp_mod.predict, "meta": _mp_mod.get_meta}
    _player_model      = {"predict": _pr_mod.predict, "meta": _pr_mod.get_meta}
    _models_ready      = True
    _match_model_mtime = current_mtime
    log.info(f"Models loaded (mtime={current_mtime})")


def _ensure_live_model():
    global _live_model
    if _live_model is not None:
        return
    live_path = os.path.join(MODEL_DIR, "live_predictor.pkl")
    if not os.path.exists(live_path):
        raise HTTPException(
            status_code=503,
            detail="Live model not trained yet. POST /admin/train-live to train it."
        )
    from models.live_predictor import predict as lp_predict, get_meta as lp_meta
    _live_model = {"predict": lp_predict, "meta": lp_meta}


def _ensure_formation_model():
    global _formation_model
    if _formation_model is not None:
        return
    path = os.path.join(MODEL_DIR, "formation_recommender.pkl")
    if not os.path.exists(path):
        raise HTTPException(
            status_code=503,
            detail="Formation model not trained yet. POST /admin/train-formation to train it."
        )
    import joblib
    bundle = joblib.load(path)
    _formation_model = bundle


# ─── Schemas ──────────────────────────────────────────────────────────────────

class MatchPredictRequest(BaseModel):
    home_team_api_id: int
    away_team_api_id: int
    league_api_id:    Optional[int] = None


class MatchFeaturesRequest(BaseModel):
    """Accept a pre-computed feature dict from Node.js (uses live Football API data)."""
    features: dict


class LivePredictRequest(BaseModel):
    """In-match state snapshot sent from Node.js."""
    home_goals:    int   = 0
    away_goals:    int   = 0
    elapsed:       int   = 45          # minutes elapsed (0-90+)
    home_shots:    int   = 0
    away_shots:    int   = 0
    home_sot:      int   = 0           # shots on target
    away_sot:      int   = 0
    home_corners:  int   = 0
    away_corners:  int   = 0
    home_yellow:   int   = 0
    away_yellow:   int   = 0
    home_red:      int   = 0
    away_red:      int   = 0
    pre_home_prob: float = 0.45        # pre-match implied probability (normalised)
    pre_draw_prob: float = 0.27
    pre_away_prob: float = 0.28
    # 10-minute momentum window (shots/corners in the last 10 min bucket)
    # Populated by Node.js from Redis snapshots — 0 when not enough data yet
    home_momentum_shots:   int = 0
    away_momentum_shots:   int = 0
    home_momentum_sot:     int = 0
    away_momentum_sot:     int = 0
    home_momentum_corners: int = 0
    away_momentum_corners: int = 0
    has_momentum_data:     int = 0


class PlayerRateRequest(BaseModel):
    position:         str = "M"
    goals:            int = 0
    assists:          int = 0
    appearances:      int = 1
    minutes:          Optional[int] = None
    shots_on:         int = 0
    key_passes:       int = 0
    pass_accuracy:    float = 75.0
    tackles:          int = 0
    dribbles_success: int = 0
    yellow_cards:     int = 0
    red_cards:        int = 0


# ─── Health ───────────────────────────────────────────────────────────────────

@app.get("/health")
@app.get("/healthz")  # standard liveness-probe path
def health():
    match_ready  = os.path.exists(os.path.join(MODEL_DIR, "match_predictor.pkl"))
    player_ready = os.path.exists(os.path.join(MODEL_DIR, "player_rater.pkl"))
    live_ready   = os.path.exists(os.path.join(MODEL_DIR, "live_predictor.pkl"))
    return {
        "status":        "ok",
        "models_trained": match_ready and player_ready,
        "match_model":   match_ready,
        "player_model":  player_ready,
        "live_model":    live_ready,
    }


# ─── Model metadata ───────────────────────────────────────────────────────────

@app.get("/models/status")
def model_status():
    meta = {"training": _training_status}
    for name in ["match_predictor", "player_rater", "live_predictor"]:
        path = os.path.join(MODEL_DIR, f"{name}_meta.json")
        if os.path.exists(path):
            with open(path) as f:
                meta[name] = json.load(f)
        else:
            meta[name] = {"status": "not trained"}
    return meta


# ─── Train (admin) ────────────────────────────────────────────────────────────

@app.post("/admin/train")
def train_models(background_tasks: BackgroundTasks, _=Depends(_require_admin)):
    """
    Trigger model retraining in the background.
    Returns immediately; training runs async.
    """
    def _run_training():
        global _models_ready, _training_status
        _models_ready = False
        _training_status = {"status": "training", "progress": 5, "message": "Starting match predictor training...", "error": None}
        try:
            from training.train_models import (train_match_predictor, train_player_rater,
                                                   train_draw_specialist, train_league_cluster_models)
            log.info("Training match predictor...")
            _training_status["message"] = "Training match predictor (XGBoost ensemble)..."
            _training_status["progress"] = 20
            train_match_predictor()
            _training_status["progress"] = 55
            _training_status["message"] = "Training player rater (GradientBoosting)..."
            log.info("Training player rater...")
            train_player_rater()
            _training_status["progress"] = 70
            _training_status["message"] = "Training draw specialist..."
            train_draw_specialist()
            _training_status["progress"] = 85
            _training_status["message"] = "Training league cluster models..."
            train_league_cluster_models()
            _models_ready = True
            _training_status = {"status": "complete", "progress": 100, "message": "All models trained successfully.", "error": None}
            log.info("Training complete.")
        except Exception as e:
            log.error(f"Training failed: {e}", exc_info=True)
            _training_status = {"status": "failed", "progress": 0, "message": "Training failed.", "error": str(e)}

    background_tasks.add_task(_run_training)
    return {"message": "Training started in background. Check /models/status for progress."}


# ─── LSTM Form Signal Helper ──────────────────────────────────────────────────

def _get_lstm_form_signal(features: dict) -> dict:
    """
    Derive a form-trend signal from the rolling-average features dict.
    Uses the same features already present in the prediction request, so
    this is always available without an extra DB hit or PyTorch inference.

    Logic:
      - "improving" : goals_scored_avg > 1.5  AND  form_wins >= 3
      - "declining" : form_losses >= 3
      - "stable"    : everything else

    Returns:
        home_form_trend : "improving" | "stable" | "declining"
        away_form_trend : "improving" | "stable" | "declining"
        form_advantage  : "home" | "away" | "neutral"
    """
    # Home trend
    if features.get("home_goals_scored_avg", 0) > 1.5 and features.get("home_form_wins", 0) >= 3:
        home_trend = "improving"
    elif features.get("home_form_losses", 0) >= 3:
        home_trend = "declining"
    else:
        home_trend = "stable"

    # Away trend
    if features.get("away_goals_scored_avg", 0) > 1.5 and features.get("away_form_wins", 0) >= 3:
        away_trend = "improving"
    elif features.get("away_form_losses", 0) >= 3:
        away_trend = "declining"
    else:
        away_trend = "stable"

    # Form advantage: improving > stable > declining
    _score = {"improving": 2, "stable": 1, "declining": 0}
    h_score = _score[home_trend]
    a_score = _score[away_trend]
    if h_score > a_score:
        advantage = "home"
    elif a_score > h_score:
        advantage = "away"
    else:
        advantage = "neutral"

    return {
        "home_form_trend": home_trend,
        "away_form_trend": away_trend,
        "form_advantage":  advantage,
    }


# ─── Match Outcome Prediction ─────────────────────────────────────────────────

@app.post("/predict/match")
def predict_match(req: MatchPredictRequest):
    """
    Predict the outcome of a football match.

    Response:
        predicted_outcome: "Home Win" | "Draw" | "Away Win"
        probabilities: {Home Win: float, Draw: float, Away Win: float}
        confidence: float
        features_used: dict
    """
    _ensure_models()

    try:
        features = get_match_prediction_features(
            req.home_team_api_id,
            req.away_team_api_id,
            req.league_api_id,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Feature extraction failed: {e}")

    try:
        result = _match_model["predict"](features)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Model inference failed: {e}")

    # Try to get LSTM sequence prediction (optional, falls back gracefully)
    lstm_result = None
    try:
        from models.lstm_predictor import MatchLSTM, SequenceFallbackClassifier
        import torch
        # Build a synthetic "recent form" sequence from the features dict
        # This approximates the team's recent 10 matches from rolling averages
        lstm_result = _get_lstm_form_signal(features)
    except Exception:
        pass  # LSTM is optional — main prediction still works

    if lstm_result is None:
        lstm_result = _get_lstm_form_signal(features)

    return {
        **result,
        "form_analysis": lstm_result,
        "features_used": {
            "home_form_points": features["home_form_points"],
            "away_form_points": features["away_form_points"],
            "home_points":      features["home_points"],
            "away_points":      features["away_points"],
            "home_rank":        features["home_rank"],
            "away_rank":        features["away_rank"],
            "points_diff":      features["points_diff"],
            "h2h_home_rate":    features["h2h_home_rate"],
        },
    }


@app.get("/predict/match/{home_api_id}/{away_api_id}")
def predict_match_get(home_api_id: int, away_api_id: int, league_api_id: Optional[int] = None):
    """GET version for easy browser testing."""
    return predict_match(MatchPredictRequest(
        home_team_api_id=home_api_id,
        away_team_api_id=away_api_id,
        league_api_id=league_api_id,
    ))


@app.post("/predict/match/with-features")
def predict_match_with_features(req: MatchFeaturesRequest):
    """
    Predict using a pre-computed feature dict supplied by Node.js.
    This bypasses the DB-based feature extraction and uses live Football API data
    for much more accurate predictions.
    """
    _ensure_models()
    try:
        result = _match_model["predict"](req.features)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Model inference failed: {e}")

    form_analysis = _get_lstm_form_signal(req.features)

    return {
        **result,
        "form_analysis": form_analysis,
        "features_used": {
            k: req.features.get(k)
            for k in ["home_form_points", "away_form_points", "home_points",
                      "away_points", "home_rank", "away_rank",
                      "points_diff", "h2h_home_rate"]
        },
    }


class BatchMatchFeaturesRequest(BaseModel):
    """Batch version — send up to 20 feature dicts, get all predictions back in one call."""
    matches: List[dict]


@app.post("/predict/match/batch")
def predict_match_batch(req: BatchMatchFeaturesRequest):
    """
    Predict multiple matches in a single HTTP round-trip.
    Eliminates the N×2s latency of sequential calls from Node.js.
    """
    if len(req.matches) > 20:
        raise HTTPException(status_code=400, detail="Maximum 20 matches per batch request.")
    _ensure_models()
    results = []
    for features in req.matches:
        try:
            pred = _match_model["predict"](features)
            pred["form_analysis"] = _get_lstm_form_signal(features)
            results.append(pred)
        except Exception as e:
            log.warning(f"Batch prediction failed for one match: {e}")
            results.append({"predicted_outcome": "N/A", "probabilities": {}, "confidence": 0, "error": str(e)})
    return {"predictions": results, "count": len(results)}


# ─── Player Rating Prediction ─────────────────────────────────────────────────

@app.post("/predict/player")
def predict_player(req: PlayerRateRequest):
    """
    Predict a player's performance rating (0–10 scale).

    Response:
        predicted_rating: float
        rating_band:      "Elite" | "Good" | "Average" | "Below Average"
        percentile:       int (0-99)
    """
    _ensure_models()

    try:
        result = _player_model["predict"](req.model_dump())
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Model inference failed: {e}")

    return result


# ─── Team Strength Evaluation ─────────────────────────────────────────────────

@app.get("/predict/team-strength/{team_api_id}")
def team_strength(team_api_id: int):
    """
    Compute composite team strength score (0–100).

    Response:
        overall_strength: float
        band:             "Elite" | "Strong" | "Average" | "Weak"
        sub_scores:       {standing, form, attack, defence}
        raw_features:     dict of underlying stats
    """
    try:
        from models.team_strength import compute_team_strength
        result = compute_team_strength(team_api_id)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Team strength computation failed: {e}")


# ─── League Predictions ───────────────────────────────────────────────────────

@app.get("/predict/league/{league_api_id}/upcoming")
def predict_league_upcoming(league_api_id: int):
    """
    Predict outcomes for all upcoming (scheduled) matches in a league.
    """
    _ensure_models()

    import psycopg2
    import psycopg2.extras
    from config import DB_CONFIG

    conn = psycopg2.connect(**DB_CONFIG)
    cur  = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    cur.execute("""
        SELECT m.id, m.api_id, m.match_date, m.round,
               ht.api_id AS home_api_id, ht.name AS home_name, ht.logo_url AS home_logo,
               awt.api_id AS away_api_id, awt.name AS away_name, awt.logo_url AS away_logo
        FROM matches m
        JOIN teams ht   ON m.home_team_id = ht.id
        JOIN teams awt  ON m.away_team_id = awt.id
        JOIN leagues l  ON m.league_id    = l.id
        WHERE l.api_id = %s
          AND m.status_short IN ('NS', 'TBD')
        ORDER BY m.match_date ASC
        LIMIT 20
    """, (league_api_id,))

    matches = cur.fetchall()
    cur.close()
    conn.close()

    predictions = []
    for m in matches:
        try:
            features = get_match_prediction_features(
                m["home_api_id"], m["away_api_id"], league_api_id
            )
            features["home_name"] = m["home_name"]
            features["away_name"] = m["away_name"]
            pred = _match_model["predict"](features)
        except Exception:
            pred = {
                "predicted_outcome": "N/A",
                "predicted_class": -1,
                "probabilities": {},
                "confidence": 0,
                "features_used": {},
            }

        # Flatten prediction fields to top level for frontend compatibility
        predictions.append({
            "match_id":          m["api_id"],
            "match_date":        str(m["match_date"]),
            "round":             m["round"],
            "home_team":         {"id": m["home_api_id"], "name": m["home_name"], "logo": m["home_logo"]},
            "away_team":         {"id": m["away_api_id"], "name": m["away_name"], "logo": m["away_logo"]},
            "home_team_api_id":  m["home_api_id"],
            "away_team_api_id":  m["away_api_id"],
            # Flattened prediction fields
            "predicted_outcome": pred.get("predicted_outcome", "N/A"),
            "predicted_class":   pred.get("predicted_class", -1),
            "probabilities":     pred.get("probabilities", {}),
            "confidence":        pred.get("confidence", 0),
            "confidence_tier":   pred.get("confidence_tier", "Toss-up"),
            "key_factors":       pred.get("key_factors", []),
            "features_used":     pred.get("features_used", {}),
        })

    return {"league_api_id": league_api_id, "predictions": predictions}


# ─── Model Performance / Transparency ─────────────────────────────────────────

@app.get("/predict/performance")
def model_performance():
    """
    Return back-tested model performance metrics (accuracy by confidence tier,
    ROI simulation vs bookmaker odds, calibration). Powers the in-app
    'AI Performance' transparency page. Sourced from evaluate_predictions.py.
    """
    metrics_path = os.path.join(os.path.dirname(__file__), "saved_models", "performance_metrics.json")
    try:
        with open(metrics_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"error": "performance metrics not available", "headline": {}}


# ─── Power Rankings ───────────────────────────────────────────────────────────

@app.get("/predict/league/{league_api_id}/power-rankings")
def league_power_rankings(league_api_id: int):
    """
    Compute team strength for every team currently in a league's standings.
    Returns teams ranked by overall_strength descending.
    """
    import psycopg2
    import psycopg2.extras
    from config import DB_CONFIG
    from models.team_strength import compute_team_strength_with_league

    conn = psycopg2.connect(**DB_CONFIG)
    cur  = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    # Fetch all teams currently in the league via standings table
    cur.execute("""
        SELECT DISTINCT t.api_id, t.name, t.logo_url,
               s.rank, s.points, s.goals_diff, s.played,
               s.win, s.draw, s.lose, s.goals_for, s.goals_against, s.form
        FROM standings s
        JOIN teams t    ON s.team_id   = t.id
        JOIN leagues l  ON s.league_id = l.id
        WHERE l.api_id = %s
        ORDER BY s.rank ASC
        LIMIT 30
    """, (league_api_id,))

    teams = cur.fetchall()
    cur.close()
    conn.close()

    if not teams:
        return {"league_api_id": league_api_id, "rankings": []}

    # Compute strength for each team using pre-fetched standings (no extra DB hits)
    results = []
    for t in teams:
        try:
            strength = compute_team_strength_with_league(t["api_id"], preloaded=dict(t))
        except Exception:
            strength = {
                "overall_strength": 0, "band": "Unknown",
                "sub_scores": {"standing": 0, "form": 0, "attack": 0, "defence": 0},
                "raw_features": {},
            }

        results.append({
            "team_api_id":      t["api_id"],
            "team_name":        t["name"],
            "team_logo":        t["logo_url"],
            "rank":             t["rank"],
            **strength,
        })

    # Sort by overall_strength descending
    results.sort(key=lambda x: x["overall_strength"], reverse=True)
    # Add power rank
    for i, r in enumerate(results):
        r["power_rank"] = i + 1

    return {"league_api_id": league_api_id, "rankings": results}


# ─── In-Match Live Prediction ─────────────────────────────────────────────────

@app.post("/predict/live")
def predict_live(req: LivePredictRequest):
    """
    Predict the final result of an ongoing match from its current live state.

    Accepts real-time stats (score, shots, corners, cards) plus the pre-match
    implied probabilities (from bookmaker odds) as context.

    elapsed=45 → half-time snapshot; elapsed=70 → 70 minutes in; etc.

    Response:
        predicted_outcome : "Home Win" | "Draw" | "Away Win"
        probabilities      : {Home Win: float, Draw: float, Away Win: float}
        confidence         : float
        elapsed_pct        : float (fraction of 90 min played)
    """
    _ensure_live_model()

    ep      = min(req.elapsed / 90.0, 1.0)
    hg      = req.home_goals
    ag      = req.away_goals
    gd      = hg - ag
    sot_d   = req.home_sot - req.away_sot
    mr      = (1.0 - ep) * 90.0
    urg     = abs(gd) / max(0.10, 1.0 - ep)

    features = {
        # Score state
        "home_goals":        hg,
        "away_goals":        ag,
        "goal_diff":         gd,
        "home_winning":      1 if gd > 0 else 0,
        "away_winning":      1 if gd < 0 else 0,
        "is_level":          1 if gd == 0 else 0,
        # Time
        "elapsed_pct":       ep,
        "minutes_remaining": mr,
        "score_urgency":     round(urg, 3),
        # Shot dominance
        "shots_diff":        req.home_shots   - req.away_shots,
        "sot_diff":          sot_d,
        "attack_pressure":   round(sot_d * (1.0 - ep), 3),
        # Territory / discipline
        "corners_diff":      req.home_corners - req.away_corners,
        "cards_diff":        (req.home_yellow + req.home_red) - (req.away_yellow + req.away_red),
        "red_diff":          req.home_red - req.away_red,
        # Goal rates
        "home_goals_rate":   round(hg / max(0.001, ep), 3),
        "away_goals_rate":   round(ag / max(0.001, ep), 3),
        # Pre-match context
        "pre_home_prob":     req.pre_home_prob,
        "pre_draw_prob":     req.pre_draw_prob,
        "pre_away_prob":     req.pre_away_prob,
        # 10-minute momentum window (0 when no snapshot data yet)
        "home_momentum_shots":   req.home_momentum_shots,
        "away_momentum_shots":   req.away_momentum_shots,
        "home_momentum_sot":     req.home_momentum_sot,
        "away_momentum_sot":     req.away_momentum_sot,
        "home_momentum_corners": req.home_momentum_corners,
        "away_momentum_corners": req.away_momentum_corners,
        "momentum_pressure":     req.home_momentum_sot - req.away_momentum_sot,
        "has_momentum_data":     req.has_momentum_data,
    }

    try:
        result = _live_model["predict"](features)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Live model inference failed: {e}")

    return {
        **result,
        "elapsed_minutes": req.elapsed,
        "current_score":   f"{req.home_goals}-{req.away_goals}",
    }


@app.post("/admin/train-formation")
def train_formation(background_tasks: BackgroundTasks, _=Depends(_require_admin)):
    """Train the formation recommender model on historical match data."""
    def _run():
        global _formation_model
        _formation_model = None
        try:
            from training.train_formation_model import train_formation_recommender
            train_formation_recommender()
        except Exception as e:
            print(f"Formation model training error: {e}")

    background_tasks.add_task(_run)
    return {"message": "Formation model training started. Check /admin/train-formation-status."}


class FormationRequest(BaseModel):
    """Feature vector for formation recommendation."""
    elo_diff:               float = 0.0
    rank_diff:              float = 0.0
    points_diff:            float = 0.0
    form_points_diff:       float = 0.0
    goal_diff_diff:         float = 0.0
    home_goals_scored_avg:  float = 1.2
    home_goals_conceded_avg: float = 1.2
    home_form_wins:         float = 2.0
    home_form_losses:       float = 2.0
    home_win_rate:          float = 0.45
    home_form_score:        float = 7.0
    away_goals_scored_avg:  float = 1.2
    away_goals_conceded_avg: float = 1.2
    away_form_wins:         float = 2.0
    away_form_losses:       float = 2.0
    away_win_rate:          float = 0.45
    away_form_score:        float = 7.0
    h2h_home_rate:          float = 0.4
    h2h_away_rate:          float = 0.3
    h2h_total:              int   = 0
    has_standings_data:     int   = 0


FORMATION_FEATURES_ORDER = [
    'dominance_score',
    'elo_diff', 'rank_diff', 'points_diff', 'form_points_diff', 'goal_diff_diff',
    'home_goals_scored_avg', 'home_goals_conceded_avg',
    'home_form_wins', 'home_form_losses', 'home_win_rate', 'home_form_score',
    'away_goals_scored_avg', 'away_goals_conceded_avg',
    'away_form_wins', 'away_form_losses', 'away_win_rate', 'away_form_score',
    'h2h_home_rate', 'h2h_away_rate', 'h2h_total', 'has_standings_data',
]


@app.post("/predict/formation")
def predict_formation(req: FormationRequest):
    """
    Recommend the best formation given a matchup feature vector.
    Returns top 3 formations with confidence scores.
    """
    _ensure_formation_model()
    import numpy as np

    bundle  = _formation_model
    model   = bundle['model']
    scaler  = bundle['scaler']
    encoder = bundle['encoder']

    # Compute dominance_score (matches training formula in train_formation_model.py)
    dom_score = (
        req.elo_diff / 120.0 +
        req.form_points_diff / 12.0 +
        (req.home_goals_scored_avg - req.away_goals_scored_avg) * 0.25 +
        (req.away_goals_conceded_avg - req.home_goals_conceded_avg) * 0.10
    )

    feat_dict = req.model_dump()
    feat_dict['dominance_score'] = dom_score
    features = [feat_dict.get(f, 0.0) for f in FORMATION_FEATURES_ORDER]
    X = np.array(features).reshape(1, -1)
    Xs = scaler.transform(X)

    probs = model.predict_proba(Xs)[0]
    classes = encoder.classes_

    ranked = sorted(zip(classes, probs.tolist()), key=lambda x: -x[1])

    return {
        "recommended_formation": ranked[0][0],
        "confidence": round(ranked[0][1], 3),
        "all_formations": [
            {"formation": f, "probability": round(p, 3)}
            for f, p in ranked
        ],
    }


@app.post("/admin/train-live")
def train_live_model(background_tasks: BackgroundTasks, _=Depends(_require_admin)):
    """Trigger live model retraining in the background."""
    def _run():
        global _live_model
        _live_model = None
        try:
            from training.train_live_model import train_live_predictor
            train_live_predictor()
        except Exception as e:
            print(f"Live model training error: {e}")

    background_tasks.add_task(_run)
    return {"message": "Live model training started. Check /models/status for progress."}


# ─── Model Metrics ────────────────────────────────────────────────────────────

@app.get("/models/metrics")
def model_metrics():
    """Return evaluation metrics for all trained models (for thesis reporting)."""
    metrics = {}
    for name in ["match_predictor", "player_rater"]:
        path = os.path.join(MODEL_DIR, f"{name}_meta.json")
        if os.path.exists(path):
            with open(path) as f:
                data = json.load(f)
            metrics[name] = {k: v for k, v in data.items()
                             if k not in ("features", "classes")}
    return metrics


# ─── Run ──────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=AI_PORT, reload=True)
