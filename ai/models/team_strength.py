"""
Team Strength Evaluator
Rule-based composite scoring model (no training required).
Produces a normalised strength score 0–100 from:
  - League standing (rank, points, goal difference)
  - Recent form (last 10 matches)
  - Attack / Defence ratings

Designed to be explainable for the thesis.
"""

import numpy as np
from training.feature_engineering import get_team_strength_features


def _normalise(value: float, min_v: float, max_v: float) -> float:
    """Clamp and normalise to [0, 1]."""
    span = max_v - min_v
    if span == 0:
        return 0.5
    return max(0.0, min(1.0, (value - min_v) / span))


def _score_from_features(feat: dict, max_rank: int = 20, max_points: int = 90) -> dict:
    """Core scoring logic — extracted so it can be reused with preloaded data."""
    # ── Standing score ─────────────────────────────────────────────────────
    rank_norm   = _normalise(feat["rank"], max_rank, 1)   # rank 1 = best
    points_norm = _normalise(feat["points"], 0, max_points)
    gd_norm     = _normalise(feat["goal_diff"], -60, 60)
    standing_score = 100 * (rank_norm * 0.5 + points_norm * 0.3 + gd_norm * 0.2)

    # ── Form score ─────────────────────────────────────────────────────────
    form_pts   = feat.get("form_points", 0)               # max 15 (5×W)
    form_score = 100 * _normalise(form_pts, 0, 15)

    # ── Attack score ───────────────────────────────────────────────────────
    goals_avg    = feat.get("goals_scored_avg", 1.0)
    attack_score = 100 * _normalise(goals_avg, 0, 3.5)

    # ── Defence score (lower goals conceded = better) ──────────────────────
    conceded_avg  = feat.get("goals_conceded_avg", 1.5)
    defence_score = 100 * _normalise(conceded_avg, 3.5, 0)  # inverted

    # ── Weighted composite ─────────────────────────────────────────────────
    overall = (
        0.35 * standing_score +
        0.30 * form_score     +
        0.20 * attack_score   +
        0.15 * defence_score
    )

    if overall >= 75:   band = "Elite"
    elif overall >= 55: band = "Strong"
    elif overall >= 35: band = "Average"
    else:               band = "Weak"

    return {
        "overall_strength": round(overall, 1),
        "band":             band,
        "sub_scores": {
            "standing": round(standing_score, 1),
            "form":     round(form_score, 1),
            "attack":   round(attack_score, 1),
            "defence":  round(defence_score, 1),
        },
        "raw_features": {
            "rank":               feat.get("rank", 0),
            "points":             feat.get("points", 0),
            "goal_diff":          feat.get("goal_diff", 0),
            "form_wins":          feat.get("form_wins", 0),
            "form_draws":         feat.get("form_draws", 0),
            "form_losses":        feat.get("form_losses", 0),
            "form_points":        form_pts,
            "goals_scored_avg":   goals_avg,
            "goals_conceded_avg": conceded_avg,
        },
    }


def compute_team_strength(team_api_id: int) -> dict:
    """
    Compute the overall team strength score (0–100) and sub-components.
    Fetches all features from the database.
    """
    feat = get_team_strength_features(team_api_id)
    result = _score_from_features(feat)
    result["team_api_id"] = team_api_id
    return result


def compute_team_strength_with_league(team_api_id: int, preloaded: dict = None) -> dict:
    """
    Compute team strength using pre-loaded standings data (no extra DB round-trip).
    `preloaded` is a dict with keys: rank, points, goals_diff, played,
    win, draw, lose, goals_for, goals_against, form.
    """
    if preloaded:
        played = max(preloaded.get("played", 1), 1)
        form_str = preloaded.get("form") or ""
        form_score = sum({"W": 3, "D": 1, "L": 0}.get(c, 0) for c in form_str[-5:])
        goals_for     = preloaded.get("goals_for", 0) or 0
        goals_against = preloaded.get("goals_against", 0) or 0

        feat = {
            "rank":               preloaded.get("rank", 15),
            "points":             preloaded.get("points", 0),
            "goal_diff":          preloaded.get("goals_diff", 0),
            "played":             played,
            "form_points":        form_score,
            "form_wins":          preloaded.get("win", 0),
            "form_draws":         preloaded.get("draw", 0),
            "form_losses":        preloaded.get("lose", 0),
            "goals_scored_avg":   round(goals_for / played, 3),
            "goals_conceded_avg": round(goals_against / played, 3),
        }

        # Derive dynamic normalization: max points = played * 3 * 0.9
        max_pts = max(int(played * 3 * 0.85), 30)
        max_rank = 30  # safe upper bound for any league

        result = _score_from_features(feat, max_rank=max_rank, max_points=max_pts)
        result["team_api_id"] = team_api_id
        return result

    # Fallback: fetch from DB
    return compute_team_strength(team_api_id)
