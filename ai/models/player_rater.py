"""
Player Performance Rating Predictor
Loads trained RandomForest pipeline and exposes predict().
"""

import os
import json
import joblib
import numpy as np

MODEL_PATH = os.path.join(os.path.dirname(__file__), "..", "saved_models", "player_rater.pkl")
META_PATH  = MODEL_PATH.replace(".pkl", "_meta.json")

FEATURE_ORDER = [
    "position_code", "goals_per_game", "assists_per_game", "shots_on_per_game",
    "key_passes_per_game", "pass_accuracy", "tackles_per_game", "dribbles_per_game",
    "yellow_cards_per_game", "red_cards_per_game", "minutes_per_game",
]

POSITION_MAP = {"GK": 0, "G": 0, "D": 1, "M": 2, "F": 3, "A": 3}

_model = None


def _load():
    global _model
    if _model is None:
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError(
                f"Model not found at {MODEL_PATH}. Run training/train_models.py first."
            )
        _model = joblib.load(MODEL_PATH)
    return _model


def encode_position(pos: str) -> int:
    if not pos:
        return 2
    p = pos.upper()
    for key, val in POSITION_MAP.items():
        if key in p:
            return val
    return 2


def _goalkeeper_rating(appearances: int, minutes, pass_accuracy: float,
                       yellow_cards: int, red_cards: int) -> float:
    """
    Dedicated rating path for goalkeepers.
    Outfield stats (goals/assists/shots/tackles) are near-zero for GKs and give
    meaningless ratings via the outfield model. Instead, rate on:
      - Reliability: minutes per game (starts every 90 = max reliability)
      - Volume: 30+ game season = more meaningful
      - Distribution: pass accuracy proxy (typical GK range 55-80%)
      - Discipline: inverse of cards per game
    Rating scale: 5.0–9.0
    """
    apps          = max(appearances, 1)
    mins_per_game = (minutes or apps * 70) / apps

    reliability  = min(1.0, mins_per_game / 90)               # 0–1
    volume       = min(1.0, apps / 30)                         # 0–1
    pass_score   = min(1.0, max(0.0, (pass_accuracy - 55) / 30))  # 0–1
    card_penalty = min(0.35, (yellow_cards * 0.05 + red_cards * 0.15) / apps)

    raw = 6.0 + reliability * 1.2 + volume * 0.8 + pass_score * 0.5 - card_penalty
    return round(max(5.0, min(9.0, raw)), 2)


def predict(features: dict) -> dict:
    """
    features dict keys:
        position (str), goals, assists, shots_on, key_passes, pass_accuracy,
        tackles, dribbles_success, yellow_cards, red_cards, minutes, appearances
    Returns:
        predicted_rating: float
        rating_band:      str (Elite / Good / Average / Below Average)
        percentile:       int (estimated)
    """
    appearances  = max(features.get("appearances", 1) or 1, 1)
    minutes      = features.get("minutes") or (70 * appearances)
    yellow_cards = features.get("yellow_cards", 0) or 0
    red_cards    = features.get("red_cards", 0)
    pass_acc     = float(features.get("pass_accuracy", 75))
    pos_code     = encode_position(features.get("position", "M"))

    # Goalkeepers: use dedicated path — outfield stats are irrelevant for GKs
    if pos_code == 0:
        rating = _goalkeeper_rating(appearances, minutes, pass_acc, yellow_cards, red_cards)
    else:
        model = _load()
        def _pg(key_pg, key_raw, default=0):
            v = features.get(key_pg)
            if v is not None:
                return round(float(v), 3)
            raw = features.get(key_raw) or default
            return round(float(raw) / appearances, 3)

        goals_pg              = _pg("goals_per_game",   "goals")
        assists_pg            = _pg("assists_per_game",  "assists")
        shots_pg              = _pg("shots_on_per_game", "shots_on")
        goals_plus_assists_pg = round(goals_pg + assists_pg, 3)
        shots_conversion_rate = round(goals_pg / max(shots_pg, 0.01), 3)
        key_passes_pg = _pg("key_passes_per_game",  "key_passes")
        tackles_pg    = _pg("tackles_per_game",     "tackles")
        dribbles_pg   = _pg("dribbles_per_game",    "dribbles_success")
        yc_pg         = _pg("yellow_cards_per_game", "yellow_cards", yellow_cards)
        rc_pg         = _pg("red_cards_per_game",    "red_cards",    red_cards or 0)
        mins_pg       = round(float(features.get("minutes_per_game") or (minutes / appearances)), 1)

        X = np.array([[
            pos_code,
            goals_pg,
            assists_pg,
            goals_plus_assists_pg,
            shots_pg,
            shots_conversion_rate,
            key_passes_pg,
            pass_acc,
            tackles_pg,
            dribbles_pg,
            yc_pg,
            rc_pg,
            mins_pg,
        ]])
        rating = float(model.predict(X)[0])

    rating = round(max(4.0, min(10.0, rating)), 2)

    if rating >= 8.0:    band = "Elite"
    elif rating >= 7.0:  band = "Good"
    elif rating >= 6.0:  band = "Average"
    else:                band = "Below Average"

    # Approximate percentile using logistic mapping over typical range 5.5–8.5
    pct = int(max(1, min(99, (rating - 5.0) / 4.0 * 100)))

    return {
        "predicted_rating": rating,
        "rating_band":       band,
        "percentile":        pct,
    }


def get_meta() -> dict:
    if os.path.exists(META_PATH):
        with open(META_PATH) as f:
            return json.load(f)
    return {}
