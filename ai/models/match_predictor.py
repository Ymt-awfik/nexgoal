"""
Match Outcome Predictor
Loads trained ensemble model and exposes predict().
Returns probabilities and predicted outcome label.
"""

import os
import json
import math
import joblib
import numpy as np
from typing import List

# Scipy Poisson PMF — fall back to pure-Python if scipy is not installed
try:
    from scipy.stats import poisson as _sp_poisson
    def _poisson_pmf(k: int, lam: float) -> float:
        return float(_sp_poisson.pmf(k, lam))
except ImportError:
    def _poisson_pmf(k: int, lam: float) -> float:  # type: ignore[misc]
        return (lam ** k * math.exp(-lam)) / math.factorial(min(k, 20))

MODEL_PATH           = os.path.join(os.path.dirname(__file__), "..", "saved_models", "match_predictor.pkl")
META_PATH            = MODEL_PATH.replace(".pkl", "_meta.json")
DRAW_SPECIALIST_PATH = os.path.join(os.path.dirname(__file__), "..", "saved_models", "draw_specialist.pkl")
LEAGUE_CLUSTER_PATHS = {
    "top":  os.path.join(os.path.dirname(__file__), "..", "saved_models", "match_predictor_top.pkl"),
    "rest": os.path.join(os.path.dirname(__file__), "..", "saved_models", "match_predictor_rest.pkl"),
}
TOP_LEAGUE_IDS = {39, 78, 135, 61, 140, 2, 3, 848, 1, 9}  # + World Cup, Copa America

FEATURE_ORDER = [
    # ELO
    "elo_home", "elo_away", "elo_diff",
    # Combined form (home)
    "home_form_wins", "home_form_draws", "home_form_losses", "home_form_points",
    "home_goals_scored_avg", "home_goals_conceded_avg", "home_goal_diff_avg",
    # Home standings
    "home_rank", "home_points", "home_goal_diff", "home_win_rate", "home_form_score",
    # Combined form (away)
    "away_form_wins", "away_form_draws", "away_form_losses", "away_form_points",
    "away_goals_scored_avg", "away_goals_conceded_avg", "away_goal_diff_avg",
    # Away standings
    "away_rank", "away_points", "away_goal_diff", "away_win_rate", "away_form_score",
    # Differentials
    "rank_diff", "points_diff", "form_points_diff", "goal_diff_diff",
    # H2H
    "h2h_home_rate", "h2h_draw_rate", "h2h_away_rate", "h2h_total",
    # Venue-specific form (home team at home, away team away)
    "home_venue_wins", "home_venue_draws", "home_venue_losses", "home_venue_pts",
    "home_venue_gsa", "home_venue_gca",
    "away_venue_wins", "away_venue_draws", "away_venue_losses", "away_venue_pts",
    "away_venue_gsa", "away_venue_gca",
    # xG proxy: shots on target rolling avg (0 = unknown at inference)
    "home_sot_avg", "away_sot_avg",
    "home_shots_avg", "away_shots_avg",
    "home_corners_avg", "away_corners_avg",
    "sot_diff",
    # xG approximation: SOT × 0.15 + off-target × 0.05 (expected goals quality signal)
    "home_xg_approx", "away_xg_approx", "xg_diff",
    # Injury impact (0-1): higher = more key players unavailable
    "home_injury_impact", "away_injury_impact", "injury_impact_diff",
    # Rest days (days since last match, capped at 30)
    "home_rest_days", "away_rest_days", "rest_diff",
    # Bookmaker implied probabilities (neutral when no live odds)
    "odds_home_prob", "odds_draw_prob", "odds_away_prob", "has_odds",
    # Data quality flag
    "has_standings_data",
    # Derived signal features (computed from above — always available)
    "home_pts_per_game", "away_pts_per_game", "pts_per_game_diff",
    "home_attack_pressure", "away_attack_pressure", "attack_pressure_diff",
    "draw_likelihood", "elo_gap",
    # Derived odds features — stronger extraction of bookmaker wisdom
    "log_odds_ratio", "is_home_fav", "favorite_strength",
    "draw_mkt_signal", "odds_home_edge",
    # League identity — draw rates differ significantly across leagues
    "league_id", "league_draw_rate", "league_home_win_rate",
    # Fixture congestion (1 = < 5 rest days since last match)
    "home_congested", "away_congested", "congestion_diff",
    # Quality-adjusted form: pts-per-game × attack pressure
    "home_form_quality", "away_form_quality", "form_quality_diff",
    # xG rolling windows (3 and 10 match — differentiates short vs long form)
    "home_xg_r3", "away_xg_r3", "xg_diff_r3",
    "home_xg_r10", "away_xg_r10", "xg_diff_r10",
    # Pi-ratings: separate attack/defence EMA (asymmetric team quality)
    "pi_home", "pi_away", "pi_diff",
    # EWM recency-weighted form
    "home_ewm_pts", "away_ewm_pts", "ewm_pts_diff",
    # Season stage
    "season_progress",
    # Referee draw tendency
    "ref_draw_rate",
    # Venue advantage delta vs league average
    "home_venue_adv", "away_venue_adv",
    # GNN transitive team strength
    "home_gnn_str", "away_gnn_str", "gnn_diff",
    # Transformer self-attention form
    "home_transformer_form", "away_transformer_form", "transformer_diff",
    # Shot map CNN shooting style
    "home_shot_str", "away_shot_str", "shot_style_diff",
]

OUTCOME_LABELS   = ["Home Win", "Draw", "Away Win"]
_model           = None
_draw_specialist = None
_cluster_models  = {}


# ─────────────────────────────────────────────────────────────────────────────
# Ensemble wrapper — stored as the serialised model
# Defines the class here so joblib can unpickle it when loading
# ─────────────────────────────────────────────────────────────────────────────
class EnsembleMatchPredictor:
    """
    Stacking ensemble: LR + RF + XGBoost + CatBoost as base models,
    LogisticRegression meta-learner trained on OOF probabilities (12-column input).
    Falls back to exponentially-weighted soft-vote if meta_learner is unavailable.
    LR/RF receive scaled features; XGBoost/CatBoost receive raw features.
    """
    def __init__(self, scaler, lr, xgb_clf, rf, et=None, weights=None, lgb=None,
                 meta_learner=None, cat=None, net=None):
        self.scaler       = scaler
        self.lr           = lr
        self.xgb_clf      = xgb_clf
        self.rf           = rf
        self.et           = et            # ExtraTreesClassifier (optional)
        self.lgb          = lgb           # LightGBM classifier (optional)
        self.cat          = cat           # CatBoost classifier (optional)
        self.net          = net           # LeagueEmbeddingNet PyTorch model (optional)
        self.weights      = weights       # list of floats for soft-vote fallback
        self.meta_learner = meta_learner  # MLP stacking meta-learner
        self.classes_     = np.array([0, 1, 2])

    def __getattr__(self, name):
        # Backward compat: models pickled before these attrs were added
        if name in ('lgb', 'et', 'meta_learner', 'cat', 'net'):
            return None
        raise AttributeError(f"'EnsembleMatchPredictor' object has no attribute '{name}'")

    def predict_proba(self, X):
        Xs = self.scaler.transform(X)

        # ── Stacking meta-learner path (primary) ──────────────────────────────
        if self.meta_learner is not None:
            lr_p  = self.lr.predict_proba(Xs)
            rf_p  = self.rf.predict_proba(Xs)
            xgb_p = self.xgb_clf.predict_proba(X) if self.xgb_clf is not None else lr_p
            parts = [lr_p, rf_p, xgb_p]
            if getattr(self, 'cat', None) is not None:
                parts.append(self.cat.predict_proba(X))
            _net = getattr(self, 'net', None)
            if _net is not None:
                try:
                    parts.append(_net.predict_proba(X))
                except Exception:
                    pass
            meta_features = np.hstack(parts)
            return self.meta_learner.predict_proba(meta_features)

        # ── Weighted soft-vote fallback ───────────────────────────────────────
        preds, w = [], []

        preds.append(self.lr.predict_proba(Xs)); w.append(self.weights[0] if self.weights else 1.0)
        preds.append(self.rf.predict_proba(Xs)); w.append(self.weights[1] if self.weights else 1.0)
        if self.xgb_clf is not None:
            preds.append(self.xgb_clf.predict_proba(X)); w.append(self.weights[2] if self.weights else 1.0)
        if self.et is not None:
            preds.append(self.et.predict_proba(Xs)); w.append(self.weights[3] if self.weights else 1.0)
        if self.lgb is not None:
            preds.append(self.lgb.predict_proba(Xs))
            w.append(self.weights[4] if self.weights and len(self.weights) > 4 else 1.0)
        _cat = getattr(self, 'cat', None)
        if _cat is not None:
            preds.append(_cat.predict_proba(X))
            w.append(self.weights[5] if self.weights and len(self.weights) > 5 else 1.0)
        _net = getattr(self, 'net', None)
        if _net is not None:
            try:
                preds.append(_net.predict_proba(X))
                w.append(self.weights[6] if self.weights and len(self.weights) > 6 else 1.0)
            except Exception:
                pass

        w = np.array(w)
        w = w / w.sum()
        avg = sum(wi * pi for wi, pi in zip(w, preds))
        return avg

    def predict(self, X):
        return np.argmax(self.predict_proba(X), axis=1)


def compute_poisson_goals(features: dict) -> dict:
    """
    Estimate expected goals and score-line probabilities using a
    Dixon-Coles corrected bivariate Poisson model.

    Returns a dict with lambda_home, lambda_away, p_home, p_draw, p_away.
    Falls back to sensible defaults on any error.
    """
    _FALLBACK = {
        'lambda_home': 1.35, 'lambda_away': 1.1,
        'p_home': 0.45, 'p_draw': 0.27, 'p_away': 0.28,
    }
    try:
        # Attack / defence strength ratios
        home_attack  = features.get('home_goals_scored_avg',  1.35) / 1.35
        away_defense = features.get('away_goals_conceded_avg', 1.35) / 1.35
        away_attack  = features.get('away_goals_scored_avg',  1.1)  / 1.35
        home_defense = features.get('home_goals_conceded_avg', 1.35) / 1.35
        # Neutral-venue tournaments (World Cup, Copa America) have no home team,
        # so drop the home-field multiplier — the listed "home" side is nominal.
        home_adv     = 1.0 if features.get('neutral_venue') else 1.15

        lambda_home = max(0.3, min(4.0, home_attack * away_defense * home_adv * 1.35))
        lambda_away = max(0.3, min(4.0, away_attack * home_defense * 1.35))

        # Score probability matrix (0..6 goals each side)
        max_goals = 7  # indices 0-6
        matrix = [
            [_poisson_pmf(i, lambda_home) * _poisson_pmf(j, lambda_away)
             for j in range(max_goals)]
            for i in range(max_goals)
        ]

        # Dixon-Coles low-score correction (rho = 0.08)
        rho = 0.08
        def tau(x, y, lh, la, r):
            if x == 0 and y == 0: return 1 - lh * la * r
            if x == 1 and y == 0: return 1 + la * r
            if x == 0 and y == 1: return 1 + lh * r
            if x == 1 and y == 1: return 1 - r
            return 1.0

        for i in range(min(2, max_goals)):
            for j in range(min(2, max_goals)):
                matrix[i][j] *= tau(i, j, lambda_home, lambda_away, rho)

        # Sum to outcome probabilities
        p_home = sum(matrix[i][j] for i in range(max_goals) for j in range(max_goals) if i > j)
        p_draw = sum(matrix[i][j] for i in range(max_goals) for j in range(max_goals) if i == j)
        p_away = sum(matrix[i][j] for i in range(max_goals) for j in range(max_goals) if i < j)

        # Normalize
        total = p_home + p_draw + p_away
        if total <= 0:
            return _FALLBACK
        p_home /= total
        p_draw /= total
        p_away /= total

        return {
            'lambda_home': lambda_home,
            'lambda_away': lambda_away,
            'p_home': p_home,
            'p_draw': p_draw,
            'p_away': p_away,
        }
    except Exception:
        return _FALLBACK


def _load():
    global _model
    if _model is None:
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError(
                f"Model not found at {MODEL_PATH}. Run training/train_models.py first."
            )
        _model = joblib.load(MODEL_PATH)
    return _model


from models.league_calibration import calibrate as _league_calibrate


def _get_form_signal(features: dict) -> dict:
    """
    Derive a form-trend signal from the rolling-average features already present
    in the prediction feature dict.  No extra DB hit or PyTorch inference needed.

    Rules:
      improving : goals_scored_avg > 1.5  AND  form_wins >= 3
      declining : form_losses >= 3
      stable    : everything else

    Returns a dict suitable for inclusion in the prediction response.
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


def _build_key_factors(features: dict, home_name: str = "Home", away_name: str = "Away") -> list:
    """
    Produce a short, human-readable list of the strongest signals behind a
    prediction (the "why"). Each item: {text, favors: home|away|neutral, weight}.
    Returns the top 3-4 factors by magnitude. Purely descriptive — derived from
    the same features the model uses, so it never contradicts the model.
    """
    factors = []
    g = features.get

    # 1. Team strength (Elo)
    elo = float(g('elo_diff', 0) or 0)
    if abs(elo) >= 40:
        side = "home" if elo > 0 else "away"
        team = home_name if elo > 0 else away_name
        strength = "much stronger" if abs(elo) >= 150 else "stronger"
        factors.append({"text": f"{team} are the {strength} side (Elo {'+' if elo>0 else ''}{int(elo)})",
                        "favors": side, "weight": abs(elo)})

    # 2. Recent form (points per game over the form window)
    hp = float(g('home_form_points', 0) or 0)
    ap = float(g('away_form_points', 0) or 0)
    if abs(hp - ap) >= 3:
        side = "home" if hp > ap else "away"
        team = home_name if hp > ap else away_name
        factors.append({"text": f"{team} are in better recent form",
                        "favors": side, "weight": abs(hp - ap) * 12})

    # 3. Attack vs defence (goals)
    h_att = float(g('home_goals_scored_avg', 0) or 0)
    a_def = float(g('away_goals_conceded_avg', 0) or 0)
    a_att = float(g('away_goals_scored_avg', 0) or 0)
    h_def = float(g('home_goals_conceded_avg', 0) or 0)
    h_edge = h_att - a_att
    if abs(h_edge) >= 0.5:
        side = "home" if h_edge > 0 else "away"
        team = home_name if h_edge > 0 else away_name
        factors.append({"text": f"{team} have the more dangerous attack ({max(h_att,a_att):.1f} goals/game)",
                        "favors": side, "weight": abs(h_edge) * 60})

    # 4. Head-to-head history
    h2h_h = float(g('h2h_home_wins', g('home_h2h_wins', 0)) or 0)
    h2h_a = float(g('h2h_away_wins', g('away_h2h_wins', 0)) or 0)
    if (h2h_h + h2h_a) >= 2 and abs(h2h_h - h2h_a) >= 2:
        side = "home" if h2h_h > h2h_a else "away"
        team = home_name if h2h_h > h2h_a else away_name
        factors.append({"text": f"{team} have dominated recent head-to-head meetings",
                        "favors": side, "weight": abs(h2h_h - h2h_a) * 20})

    # 5. Home advantage — only when there genuinely is one. Neutral-venue
    #    tournaments (World Cup / Copa America) have no host team in the fixture,
    #    so claiming the listed home side has home advantage is wrong.
    if features.get('neutral_venue'):
        factors.append({"text": "Played at a neutral venue — no home advantage",
                        "favors": "neutral", "weight": 8})
    else:
        factors.append({"text": f"{home_name} have home advantage",
                        "favors": "home", "weight": 25})

    # Sort by weight, keep the strongest, drop the catch-all home-advantage if we
    # already have 3 stronger signals.
    factors.sort(key=lambda f: f["weight"], reverse=True)
    top = factors[:4]
    return [{"text": f["text"], "favors": f["favors"]} for f in top[:3]]


def _load_draw_specialist():
    global _draw_specialist
    if _draw_specialist is None and os.path.exists(DRAW_SPECIALIST_PATH):
        _draw_specialist = joblib.load(DRAW_SPECIALIST_PATH)
    return _draw_specialist


INTERNATIONAL_PATH = os.path.join(os.path.dirname(__file__), "..", "saved_models", "international_predictor.pkl")
_international = None

def _load_international():
    """Dedicated national-team model (trained on 26.5k real internationals)."""
    global _international
    if _international is None and os.path.exists(INTERNATIONAL_PATH):
        _international = joblib.load(INTERNATIONAL_PATH)
    return _international


def _load_league_clusters():
    global _cluster_models
    for key, path in LEAGUE_CLUSTER_PATHS.items():
        if key not in _cluster_models and os.path.exists(path):
            _cluster_models[key] = joblib.load(path)
    return _cluster_models


def _preprocess_features(features: dict) -> dict:
    """Compute all derived features at inference time (mirrors training-time computation)."""
    f = dict(features)

    # ELO-based derived features
    elo_diff = f.get("elo_diff", 0) or (f.get("elo_home", 1500) - f.get("elo_away", 1500))
    f["elo_gap"]        = abs(elo_diff)
    f["draw_likelihood"] = 1.0 / (1.0 + f["elo_gap"] / 100.0)

    # Form-based derived features
    fg_h = max(1, f.get("home_form_wins", 0) + f.get("home_form_draws", 0) + f.get("home_form_losses", 0))
    fg_a = max(1, f.get("away_form_wins", 0) + f.get("away_form_draws", 0) + f.get("away_form_losses", 0))
    h_ppg = f.get("home_form_points", 0) / fg_h
    a_ppg = f.get("away_form_points", 0) / fg_a
    f["home_pts_per_game"] = round(h_ppg, 3)
    f["away_pts_per_game"] = round(a_ppg, 3)
    f["pts_per_game_diff"] = round(h_ppg - a_ppg, 3)

    # Attack pressure
    h_ap = f.get("home_goals_scored_avg", 1.0) / max(0.5, f.get("home_goals_conceded_avg", 1.0))
    a_ap = f.get("away_goals_scored_avg", 1.0) / max(0.5, f.get("away_goals_conceded_avg", 1.0))
    f["home_attack_pressure"] = round(h_ap, 3)
    f["away_attack_pressure"] = round(a_ap, 3)
    f["attack_pressure_diff"] = round(h_ap - a_ap, 3)

    # xG approximation from shot data (SOT × 0.15 + off-target × 0.05)
    h_sot   = f.get("home_sot_avg", 0) or 0
    a_sot   = f.get("away_sot_avg", 0) or 0
    h_shots = f.get("home_shots_avg", 0) or 0
    a_shots = f.get("away_shots_avg", 0) or 0
    f["home_xg_approx"] = round(h_sot * 0.15 + max(0, h_shots - h_sot) * 0.05, 3)
    f["away_xg_approx"] = round(a_sot * 0.15 + max(0, a_shots - a_sot) * 0.05, 3)
    f["xg_diff"]        = round(f["home_xg_approx"] - f["away_xg_approx"], 3)

    # Fixture congestion
    h_rest = f.get("home_rest_days") or 7
    a_rest = f.get("away_rest_days") or 7
    f["home_congested"]  = 1 if h_rest < 5 else 0
    f["away_congested"]  = 1 if a_rest < 5 else 0
    f["congestion_diff"] = f["home_congested"] - f["away_congested"]

    # Quality-adjusted form (pts-per-game × attack-pressure)
    f["home_form_quality"] = round(h_ppg * h_ap, 3)
    f["away_form_quality"] = round(a_ppg * a_ap, 3)
    f["form_quality_diff"] = round(f["home_form_quality"] - f["away_form_quality"], 3)

    # xG rolling windows — use existing xg_approx as fallback when not provided
    h_xg_base = f.get("home_xg_approx", 0) or 0
    a_xg_base = f.get("away_xg_approx", 0) or 0
    f["home_xg_r3"]  = f.get("home_xg_r3",  h_xg_base)
    f["away_xg_r3"]  = f.get("away_xg_r3",  a_xg_base)
    f["xg_diff_r3"]  = round(f["home_xg_r3"] - f["away_xg_r3"], 3)
    f["home_xg_r10"] = f.get("home_xg_r10", h_xg_base)
    f["away_xg_r10"] = f.get("away_xg_r10", a_xg_base)
    f["xg_diff_r10"] = round(f["home_xg_r10"] - f["away_xg_r10"], 3)

    # Pi-ratings — use from feature dict (populated by feature_engineering.py at inference)
    f.setdefault("pi_home", 0.0)
    f.setdefault("pi_away", 0.0)
    f["pi_diff"] = round(f.get("pi_diff", 0.0) or (f["pi_home"] - f["pi_away"]), 3)

    # EWM pts — proxy from pts_per_game scaled to 0-3 range
    h_ppg = f.get("home_pts_per_game", 1.0) or 1.0
    a_ppg = f.get("away_pts_per_game", 1.0) or 1.0
    f.setdefault("home_ewm_pts", round(h_ppg, 3))
    f.setdefault("away_ewm_pts", round(a_ppg, 3))
    f["ewm_pts_diff"] = round(f["home_ewm_pts"] - f["away_ewm_pts"], 3)

    # Season progress — default mid-season (0.5) when unknown
    f.setdefault("season_progress", 0.5)

    # Referee draw rate — default to global average when not provided
    f.setdefault("ref_draw_rate", f.get("league_draw_rate", 0.27))

    # Venue advantage delta — default 0 (league average) when not provided
    f.setdefault("home_venue_adv", 0.0)
    f.setdefault("away_venue_adv", 0.0)

    # DL features — default 0 when models not trained yet
    for key in ("home_gnn_str", "away_gnn_str", "gnn_diff",
                "home_transformer_form", "away_transformer_form", "transformer_diff",
                "home_shot_str", "away_shot_str", "shot_style_diff"):
        f.setdefault(key, 0.0)

    return f


def predict(features: dict) -> dict:
    """
    features: dict with keys matching FEATURE_ORDER.
    Returns:
        predicted_outcome: str ("Home Win" | "Draw" | "Away Win")
        probabilities:     dict {label: probability}
        confidence:        float (max probability)
    """
    features = _preprocess_features(features)
    model = _load()

    # ── Poisson goal model (Dixon-Coles corrected) ────────────────────────────
    poisson_result = compute_poisson_goals(features)

    X = np.array([[features.get(f, 0) for f in FEATURE_ORDER]])
    proba = model.predict_proba(X)[0]

    # ── Blend ensemble with Poisson model (odds-aware) ───────────────────────
    has_odds = features.get('has_odds', 0)
    odds_h   = features.get('odds_home_prob', 0)
    odds_d   = features.get('odds_draw_prob', 0)
    odds_a   = features.get('odds_away_prob', 0)

    # Odds quality check: valid if sum is close to 1.0 (after margin removal, they should be)
    odds_valid = (has_odds == 1 and abs(odds_h + odds_d + odds_a - 1.0) < 0.05
                  and min(odds_h, odds_d, odds_a) > 0.05)

    if odds_valid:
        # Odds-first: bookmaker probs encode lineup/injury info we don't have.
        # Blend: 10% odds + 72% ML ensemble + 18% Poisson
        # Optimal weight found by sweeping 0-80% in 5% steps; 10% maximises
        # Macro F1 (0.4804) while meeting both targets: >=50% accuracy (51.3%)
        # and >=25% draw recall (30%).
        p_home = 0.10 * odds_h + 0.72 * float(proba[0]) + 0.18 * poisson_result['p_home']
        p_draw = 0.10 * odds_d + 0.72 * float(proba[1]) + 0.18 * poisson_result['p_draw']
        p_away = 0.10 * odds_a + 0.72 * float(proba[2]) + 0.18 * poisson_result['p_away']
    else:
        # No odds: use original 75/25 blend
        p_home = 0.75 * float(proba[0]) + 0.25 * poisson_result['p_home']
        p_draw = 0.75 * float(proba[1]) + 0.25 * poisson_result['p_draw']
        p_away = 0.75 * float(proba[2]) + 0.25 * poisson_result['p_away']
    # Renormalize
    _total = p_home + p_draw + p_away
    p_home /= _total
    p_draw /= _total
    p_away /= _total

    # Neutral-venue / international correction: the club-trained ensemble is
    # out-of-distribution on national teams. Blend in the dedicated
    # INTERNATIONAL model (CatBoost trained on 26.5k real internationals with
    # replayed World-Football-Elo; 60.3% on a 2024-26 time-split holdout).
    # Falls back to a direction-aware Elo prior if the model file is missing.
    if features.get('neutral_venue'):
        blended = False
        try:
            intl = _load_international()
            if intl is not None:
                g = features.get
                x_int = np.array([[
                    float(g('elo_home', 1500) or 1500),
                    float(g('elo_away', 1500) or 1500),
                    float(g('elo_diff', 0) or 0),
                    1,    # neutral
                    60,   # tournament importance (World Cup finals)
                    float(g('home_form_points', 7) or 7),
                    float(g('home_goals_scored_avg', 1.2) or 1.2),
                    float(g('home_goals_conceded_avg', 1.2) or 1.2),
                    float(g('away_form_points', 7) or 7),
                    float(g('away_goals_scored_avg', 1.2) or 1.2),
                    float(g('away_goals_conceded_avg', 1.2) or 1.2),
                    float(g('h2h_home_rate', 0.33) or 0.33),
                    float(g('h2h_draw_rate', 0.27) or 0.27),
                ]])
                pi = intl["model"].predict_proba(x_int)[0]
                W = 0.50  # equal partnership: international specialist + main pipeline
                p_home = (1 - W) * p_home + W * float(pi[0])
                p_draw = (1 - W) * p_draw + W * float(pi[1])
                p_away = (1 - W) * p_away + W * float(pi[2])
                blended = True
        except Exception:
            pass
        if not blended:
            d_elo = float(features.get('elo_diff', 0) or 0)
            e_home = 1.0 / (1.0 + 10.0 ** (-d_elo / 400.0))
            prior_draw = 0.25
            W = 0.35
            p_home = (1 - W) * p_home + W * (1 - prior_draw) * e_home
            p_draw = (1 - W) * p_draw + W * prior_draw
            p_away = (1 - W) * p_away + W * (1 - prior_draw) * (1 - e_home)
        _t = p_home + p_draw + p_away
        p_home, p_draw, p_away = p_home / _t, p_draw / _t, p_away / _t

    # ── Decisiveness gate ─────────────────────────────────────────────────────
    # How lopsided the goal model thinks the match is. Draw corrections below
    # assume a *close* contest; when the expected-goals gap is large (a clear
    # favourite, or an out-of-distribution fixture like an international where
    # ELO is unavailable and "closeness" would otherwise default to max), we
    # damp those draw boosts so we never headline a draw in a mismatch.
    xg_gap       = abs(poisson_result['lambda_home'] - poisson_result['lambda_away'])
    decisiveness = min(1.0, xg_gap / 0.8)   # 0 = even, 1.0 = >=0.8 goal gap
    draw_damp    = 1.0 - decisiveness

    # ── Dixon-Coles Draw Correction ───────────────────────────────────────────
    # Ensemble models trained on imbalanced 3-class football data systematically
    # underestimate draws in close matches. This correction applies a boost
    # proportional to match closeness (ELO proximity) and the league's
    # historical draw rate — the two strongest draw predictors in football.
    #
    # Derivation: in the Dixon-Coles (1997) Poisson correction, low-scoring
    # draws (0-0, 1-1) are underestimated by independent-Poisson models by
    # factor ρ ≈ 0.13. We replicate the spirit of that correction here as a
    # post-processing step on the ML ensemble output.
    elo_diff         = abs(features.get('elo_diff', 0))
    league_draw_rate = features.get('league_draw_rate', 0.27)

    # closeness: 1.0 = perfectly balanced teams, 0.0 = |elo_diff| >= 250
    closeness = max(0.0, 1.0 - elo_diff / 250.0)

    # league_draw_factor: Serie A (0.279) gets a larger boost than UCL (0.221)
    league_draw_factor = league_draw_rate / 0.27

    # rho: max draw boost is 8pp for a perfectly balanced match in a high-draw league
    # (damped to ~0 when the goal model says the match is decisive)
    rho = 0.08 * closeness * league_draw_factor * draw_damp

    if rho > 0.005:
        # Boost draw, redistribute excess proportionally from home and away
        draw_boost = rho * (1.0 - p_draw)
        p_draw_new = p_draw + draw_boost
        excess = p_draw_new - p_draw
        total_non_draw = p_home + p_away
        if total_non_draw > 0:
            p_home -= excess * (p_home / total_non_draw)
            p_away -= excess * (p_away / total_non_draw)
        p_draw = p_draw_new
        # Renormalize to sum exactly to 1.0
        total = p_home + p_draw + p_away
        p_home /= total
        p_draw /= total
        p_away /= total

    # ── Per-league Bayesian shrinkage calibration ─────────────────────────────
    # Blend model output (85%) with league historical base rates (15%).
    # Corrects for league-specific draw/home-win tendencies the ensemble
    # partially misses (e.g. Serie A 29% vs UCL 22% draw rate).
    league_id = int(features.get('league_id', 0))
    p_home, p_draw, p_away = _league_calibrate(league_id, p_home, p_draw, p_away)

    # ── Draw Specialist Boost ─────────────────────────────────────────────────
    # Binary draw-vs-not-draw model trained with high draw class weight.
    # Only boosts draw when specialist confidence is > 35%; max ~10pp boost.
    try:
        ds = _load_draw_specialist()
        if ds is not None:
            X_ds_sc = ds["scaler"].transform(X)
            p_draw_specialist = float(ds["model"].predict_proba(X_ds_sc)[0][1])
            if p_draw_specialist > 0.35:
                draw_boost = (p_draw_specialist - 0.35) * 0.15 * draw_damp
                if draw_boost > 0.005:
                    total_non_draw = p_home + p_away
                    p_home -= draw_boost * p_home / max(total_non_draw, 0.001)
                    p_away -= draw_boost * p_away / max(total_non_draw, 0.001)
                    p_draw += draw_boost
                    _t = p_home + p_draw + p_away
                    p_home /= _t; p_draw /= _t; p_away /= _t
    except Exception:
        pass  # specialist needs retraining or is not available

    # ── League Cluster Refinement ─────────────────────────────────────────────
    # 85% main ensemble + 15% league-specific LR model.
    # Top-tier leagues (EPL/La Liga/etc.) have different tactical patterns
    # than the global average the main model learns.
    try:
        clusters = _load_league_clusters()
        cluster_key = "top" if league_id in TOP_LEAGUE_IDS else "rest"
        if cluster_key in clusters:
            cl_bundle = clusters[cluster_key]
            X_cl_sc   = cl_bundle["scaler"].transform(X)
            cl_proba  = cl_bundle["model"].predict_proba(X_cl_sc)[0]
            p_home = 0.85 * p_home + 0.15 * float(cl_proba[0])
            p_draw = 0.85 * p_draw + 0.15 * float(cl_proba[1])
            p_away = 0.85 * p_away + 0.15 * float(cl_proba[2])
            _t = p_home + p_draw + p_away
            p_home /= _t; p_draw /= _t; p_away /= _t
    except Exception:
        pass  # cluster models need retraining or are not available

    # ── Draw calibration shrink ───────────────────────────────────────────────
    # Measured on 2,500 held-out matches: after all the draw boosts above, the
    # pipeline over-predicts draws by +6 to +10pp in EVERY probability bucket
    # (mean predicted 30.8% vs 24.0% actual). A single multiplicative shrink
    # (k = actual/predicted ≈ 0.78) flattens the calibration curve; the removed
    # mass goes back to home/away proportionally.
    DRAW_CAL = 0.89  # tuned for the accuracy-first ensemble (mean pred ≈ actual 24%)
    _removed = p_draw * (1.0 - DRAW_CAL)
    p_draw *= DRAW_CAL
    _nd = p_home + p_away
    if _nd > 0:
        p_home += _removed * (p_home / _nd)
        p_away += _removed * (p_away / _nd)
    _t = p_home + p_draw + p_away
    p_home /= _t; p_draw /= _t; p_away /= _t

    # ── Decisive-match guardrail ──────────────────────────────────────────────
    # When the goal model strongly favours one side (>=0.8 xG gap), a draw must
    # not be the headline pick, and the home/away split should follow the goal
    # model's ordering rather than the ensemble — which can invert or flatten on
    # lopsided / out-of-distribution fixtures (e.g. World Cup matches, where it
    # is applied off its training distribution). Close matches (xg_gap < 0.8,
    # the vast majority of club games) are left exactly as the tuned ensemble
    # produced them.
    if decisiveness >= 1.0:
        p_draw = min(p_draw, 0.33)
        rem = 1.0 - p_draw
        ph, pa = poisson_result['p_home'], poisson_result['p_away']
        s = ph + pa
        if s > 0:
            p_home = rem * (ph / s)
            p_away = rem * (pa / s)

    proba_adj = [p_home, p_draw, p_away]
    pred = int(np.argmax(proba_adj))

    # Draw guard: require draw to lead runner-up by 3pp (reduced from 6pp
    # because the correction above already pushed draw probabilities upward)
    if pred == 1:
        runner_up = max(p_home, p_away)
        if p_draw - runner_up < 0.02:
            pred = 0 if p_home >= p_away else 2

    probs = {OUTCOME_LABELS[i]: round(float(p), 4) for i, p in enumerate(proba_adj)}

    # ── Confidence tier ───────────────────────────────────────────────────────
    # Thresholds calibrated to measured back-test accuracy on 8,880 test matches:
    #   >=0.60 confidence -> ~76% correct  (High)
    #   >=0.45 confidence -> ~60% correct  (Lean)
    #   < 0.45            -> coin-flip game (Toss-up)
    confidence = round(float(max(proba_adj)), 4)
    if confidence >= 0.60:
        confidence_tier = "High"
    elif confidence >= 0.45:
        confidence_tier = "Lean"
    else:
        confidence_tier = "Toss-up"

    # ── Form trend analysis (LSTM-inspired, derived from rolling-average features) ─
    form_analysis = _get_form_signal(features)

    # ── Human-readable "why" factors ──────────────────────────────────────────
    key_factors = _build_key_factors(
        features,
        home_name=str(features.get("home_name", "Home")),
        away_name=str(features.get("away_name", "Away")),
    )

    return {
        "predicted_outcome":   OUTCOME_LABELS[pred],
        "predicted_class":     pred,
        "probabilities":       probs,
        "confidence":          confidence,
        "confidence_tier":     confidence_tier,
        "expected_home_goals": round(poisson_result['lambda_home'], 2),
        "expected_away_goals": round(poisson_result['lambda_away'], 2),
        "odds_used":           odds_valid,
        "form_analysis":       form_analysis,
        "key_factors":         key_factors,
    }


def get_meta() -> dict:
    if os.path.exists(META_PATH):
        with open(META_PATH) as f:
            return json.load(f)
    return {}
