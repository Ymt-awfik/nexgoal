"""
Formation Recommender — Inference Module
=========================================
Loads the trained formation recommender model and exposes a `predict()` function
that returns a formation recommendation with tactical rationale, confidence score,
and ranked alternatives.

Supported formations (6):
  4-3-3   High press / attacking
  4-4-2   Balanced classic
  4-2-3-1 Controlled attack / solid midfield
  3-5-2   Midfield width / exploiting wide areas
  5-3-2   Defensive compact / protection block
  4-5-1   Deep block + counter-attack
"""

import os
import sys
import joblib
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import MODEL_DIR

# ---------------------------------------------------------------------------
# Known formations (must match what was trained)
# ---------------------------------------------------------------------------
KNOWN_FORMATIONS = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2', '4-5-1']

FORMATION_FEATURES = [
    'dominance_score',          # composite signal: primary predictor
    'elo_diff',
    'rank_diff',
    'points_diff',
    'form_points_diff',
    'goal_diff_diff',
    'home_goals_scored_avg',
    'home_goals_conceded_avg',
    'home_form_wins',
    'home_form_losses',
    'home_win_rate',
    'home_form_score',
    'away_goals_scored_avg',
    'away_goals_conceded_avg',
    'away_form_wins',
    'away_form_losses',
    'away_win_rate',
    'away_form_score',
    'h2h_home_rate',
    'h2h_away_rate',
    'h2h_total',
    'has_standings_data',
]


def _compute_dominance_score(features: dict) -> float:
    """
    Compute the composite dominance score (no noise) from inference features.
    Must match the formula in training/_dominance_score().
    """
    elo_diff   = features.get('elo_diff', 0) or 0
    form_diff  = features.get('form_points_diff', 0) or 0
    home_gf    = features.get('home_goals_scored_avg', 1.3) or 1.3
    away_gf    = features.get('away_goals_scored_avg', 1.3) or 1.3
    away_ga    = features.get('away_goals_conceded_avg', 1.3) or 1.3
    home_ga    = features.get('home_goals_conceded_avg', 1.3) or 1.3
    return (
        elo_diff  / 120.0 +
        form_diff / 12.0 +
        (home_gf - away_gf) * 0.25 +    # home vs away attack differential
        (away_ga - home_ga) * 0.10      # away defensive weakness
    )

# ---------------------------------------------------------------------------
# Model loading (lazy singleton)
# ---------------------------------------------------------------------------
_bundle = None


def _load_bundle():
    global _bundle
    if _bundle is None:
        model_path = os.path.join(MODEL_DIR, 'formation_recommender.pkl')
        if not os.path.exists(model_path):
            raise FileNotFoundError(
                f"Formation model not found at {model_path}. "
                "Run ai/training/train_formation_model.py first."
            )
        _bundle = joblib.load(model_path)
    return _bundle


# ---------------------------------------------------------------------------
# Tactical rationale helper
# ---------------------------------------------------------------------------
def _formation_rationale(formation: str, features: dict) -> str:
    """
    Returns a one-sentence tactical rationale based on the recommended
    formation and the key match-context features.
    """
    elo_diff        = features.get('elo_diff', 0)
    form_diff       = features.get('form_points_diff', 0)
    opp_gf          = features.get('away_goals_scored_avg', 1.3)
    opp_ga          = features.get('away_goals_conceded_avg', 1.3)
    home_gf         = features.get('home_goals_scored_avg', 1.3)
    h2h_home        = features.get('h2h_home_rate', 0.45)

    opp_attack_str  = "dangerous" if opp_gf > 1.7 else ("average" if opp_gf > 1.3 else "weak")
    opp_defence_str = "leaky" if opp_ga > 1.6 else ("average" if opp_ga > 1.1 else "solid")
    home_str        = "strong" if elo_diff > 100 else ("weaker" if elo_diff < -100 else "evenly matched")
    form_str        = "good" if form_diff > 3 else ("poor" if form_diff < -3 else "neutral")

    rationales = {
        '4-3-3': (
            f"High press recommended - home team is {home_str} in quality "
            f"with {form_str} form and opponent defence is {opp_defence_str}; "
            "aggressive width and pressing will create clear chances."
        ),
        '4-4-2': (
            f"Balanced 4-4-2 suits this {home_str} contest - "
            f"opponent has {opp_attack_str} attack and {opp_defence_str} defence; "
            "solid midfield block with twin strikers provides stability and threat."
        ),
        '4-2-3-1': (
            f"Controlled 4-2-3-1 recommended - home team is {home_str} "
            f"with {form_str} recent form; double pivot shields defence while "
            "the attacking three can exploit transition against "
            f"an {opp_attack_str} opponent."
        ),
        '3-5-2': (
            f"3-5-2 exploits wide channels - home is {home_str} against a "
            f"{opp_attack_str} opponent; wing-backs provide width and overloads "
            "in midfield while protecting against pace on the flanks."
        ),
        '5-3-2': (
            f"Defensive 5-3-2 is prudent - opponent is {home_str} with a "
            f"{opp_attack_str} attack; a compact back-five limits space "
            "and two forwards can threaten on the counter."
        ),
        '4-5-1': (
            f"Deep block 4-5-1 recommended - facing a {opp_attack_str} opponent "
            f"in a {home_str} match-up; the five-man midfield clogs central areas "
            "and the lone striker presses high to trigger turnovers."
        ),
    }
    return rationales.get(
        formation,
        f"Formation {formation} recommended based on opponent profile and current form."
    )


# ---------------------------------------------------------------------------
# Public inference function
# ---------------------------------------------------------------------------
def predict(features: dict) -> dict:
    """
    Recommend a formation given match-context features.

    Parameters
    ----------
    features : dict
        Keys should match FORMATION_FEATURES; missing keys default to 0.

    Returns
    -------
    dict with keys:
        formation   : str   — recommended formation e.g. "4-3-3"
        confidence  : float — model's max class probability (0-1)
        rationale   : str   — one-sentence tactical explanation
        alternatives: list  — top 2 runner-up formations with probabilities
                              e.g. [{"formation": "4-2-3-1", "probability": 0.24}, ...]
    """
    bundle  = _load_bundle()
    model   = bundle['model']
    scaler  = bundle['scaler']
    encoder = bundle['encoder']

    # Inject computed dominance_score so the model's primary feature is available
    enriched = dict(features)
    dom_score = _compute_dominance_score(features)
    enriched['dominance_score'] = dom_score

    # Build feature vector: use scaler mean for unspecified features so that
    # missing context features don't pull the prediction toward a biased region.
    # After scaling, mean-filled features become 0 (neutral), whereas a raw 0
    # would be shifted by the scaler and introduce unwanted signal.
    feature_means = dict(zip(FORMATION_FEATURES, scaler.mean_))
    x_raw = np.array(
        [[enriched[f] if f in enriched else feature_means[f] for f in FORMATION_FEATURES]],
        dtype=float
    )
    x_scaled = scaler.transform(x_raw)

    # Get class probabilities from ML model
    proba = model.predict_proba(x_scaled)[0]          # shape: (n_classes,)
    classes = encoder.classes_                         # original formation labels

    # Determine primary formation using the score thresholds saved at training time.
    # The quantile boundaries on the deterministic dominance score guarantee that
    # the formation label is consistent with how the training labels were generated,
    # regardless of the tree-splitting patterns in the ensemble.
    score_info = bundle.get('score_thresholds')
    if score_info is not None:
        boundaries = score_info['boundaries']  # 5 values splitting into 6 buckets
        labels     = score_info['labels']      # 6 labels from low to high
        formation  = labels[-1]                # default: highest bucket
        for boundary, label in zip(boundaries, labels[:-1]):
            if dom_score <= boundary:
                formation = label
                break
        # Confidence = model probability for the score-determined formation
        # (may be lower than model's argmax if model and score disagree)
        cls_list   = classes.tolist()
        if formation in cls_list:
            best_idx   = cls_list.index(formation)
            confidence = float(proba[best_idx])
        else:
            ranked_idx = np.argsort(proba)[::-1]
            best_idx   = ranked_idx[0]
            formation  = classes[best_idx]
            confidence = float(proba[best_idx])
    else:
        # Fallback: use model argmax
        ranked_idx = np.argsort(proba)[::-1]
        best_idx   = ranked_idx[0]
        formation  = classes[best_idx]
        confidence = float(proba[best_idx])

    # Alternatives: top-2 formations by model probability, excluding the primary
    ranked_idx   = np.argsort(proba)[::-1]
    alternatives = [
        {"formation": classes[i], "probability": round(float(proba[i]), 4)}
        for i in ranked_idx
        if classes[i] != formation
    ][:2]

    rationale = _formation_rationale(formation, features)

    return {
        "formation":    formation,
        "confidence":   round(confidence, 4),
        "rationale":    rationale,
        "alternatives": alternatives,
    }
