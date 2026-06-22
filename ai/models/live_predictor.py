"""
In-Match (Live) Outcome Predictor
===================================
Loads the trained live model and exposes predict().
Features must be built from real-time match stats (score, shots, corners, etc.)
plus the pre-match bookmaker probabilities as context.
"""

import os
import json
import joblib
import numpy as np

MODEL_PATH = os.path.join(os.path.dirname(__file__), "..", "saved_models", "live_predictor.pkl")
META_PATH  = MODEL_PATH.replace(".pkl", "_meta.json")

FEATURE_ORDER = [
    # Score state
    "home_goals",
    "away_goals",
    "goal_diff",
    "home_winning",
    "away_winning",
    "is_level",
    # Time
    "elapsed_pct",
    "minutes_remaining",
    "score_urgency",
    # Shot dominance
    "shots_diff",
    "sot_diff",
    "attack_pressure",
    # Territory / discipline
    "corners_diff",
    "cards_diff",
    "red_diff",
    # Goal rates
    "home_goals_rate",
    "away_goals_rate",
    # Pre-match context
    "pre_home_prob",
    "pre_draw_prob",
    "pre_away_prob",
    # 10-minute momentum window — 0 when not enough match time has passed
    # The model falls back gracefully via .get(f, 0.0) when absent
    "home_momentum_shots",
    "away_momentum_shots",
    "home_momentum_sot",
    "away_momentum_sot",
    "home_momentum_corners",
    "away_momentum_corners",
    "momentum_pressure",
    "has_momentum_data",
]

OUTCOME_LABELS = ["Home Win", "Draw", "Away Win"]
_model = None


def _load():
    global _model
    if _model is None:
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError(
                f"Live model not found at {MODEL_PATH}. "
                "Run training/train_live_model.py first."
            )
        _model = joblib.load(MODEL_PATH)
    return _model


def predict(features: dict) -> dict:
    """
    features: dict with keys matching FEATURE_ORDER.
    All new derived features are computed by the caller (main.py /predict/live).

    Returns:
      predicted_outcome : str ("Home Win" | "Draw" | "Away Win")
      predicted_class   : int (0 | 1 | 2)
      probabilities     : dict {label: float}
      confidence        : float
      elapsed_pct       : float (echoed back)
    """
    model = _load()

    X = np.array([[features.get(f, 0.0) for f in FEATURE_ORDER]])
    proba = model.predict_proba(X)[0]

    p_home, p_draw, p_away = float(proba[0]), float(proba[1]), float(proba[2])

    goal_diff = features.get("goal_diff", 0)
    elapsed   = features.get("elapsed_pct", 0.5)

    # Score-aware calibration:
    #  • 2+ goal lead after 70 min → leading team wins (high certainty)
    #  • Level match after 70 min + draw is plausible → prefer draw
    #  • Otherwise standard draw-boost threshold
    if abs(goal_diff) >= 2 and elapsed >= 0.78:
        pred = 0 if goal_diff > 0 else 2
    elif goal_diff == 0 and elapsed >= 0.67 and p_draw >= 0.20:
        if max(p_home, p_away) - p_draw <= 0.22:
            pred = 1
        else:
            pred = int(np.argmax(proba))
    else:
        DRAW_THRESHOLD = 0.22
        DRAW_MARGIN    = 0.18
        if p_draw >= DRAW_THRESHOLD and (max(p_home, p_away) - p_draw) <= DRAW_MARGIN:
            pred = 1
        else:
            pred = int(np.argmax(proba))

    probs = {OUTCOME_LABELS[i]: round(float(p), 4) for i, p in enumerate(proba)}

    return {
        "predicted_outcome": OUTCOME_LABELS[pred],
        "predicted_class":   pred,
        "probabilities":     probs,
        "confidence":        round(float(max(proba)), 4),
        "elapsed_pct":       elapsed,
    }


def get_meta() -> dict:
    if os.path.exists(META_PATH):
        with open(META_PATH) as f:
            return json.load(f)
    return {}
