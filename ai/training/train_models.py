"""
Model Training Pipeline — redesigned 2026-03-16

Data context (from audit):
  - 2,576 matches across 395 leagues, 4,779 teams, median 1 match/team
  - Only 67 teams have standings data; form/H2H are zero for nearly all samples
  - Primary signal: ELO difference + standings differentials (for ~67 main-league teams)

Model choices:
  1. Match predictor:
       Primary  — LogisticRegression(class_weight='balanced')
                   Robust to sparse/zero features; won't overfit small signal;
                   class_weight='balanced' fixes 44/24/32% imbalance.
       Fallback  — XGBoost with sample_weight (if LR macro-F1 is worse)
       Best of the two is saved.

  2. Player rater:
       Pipeline(StandardScaler + GradientBoostingRegressor)
       13 features (added goals_plus_assists_pg, shots_conversion_rate).
       4,000-sample synthetic dataset with within-position normalisation
       (position_code importance reduced from 53.7% → 5.6%).
"""

import os, sys, json, joblib
import numpy as np
import pandas as pd

from sklearn.model_selection     import train_test_split, StratifiedKFold, cross_val_score
from sklearn.preprocessing       import StandardScaler
from sklearn.linear_model        import LogisticRegression
from sklearn.ensemble            import (RandomForestRegressor, RandomForestClassifier,
                                          ExtraTreesClassifier, GradientBoostingRegressor)
from sklearn.pipeline            import Pipeline
from sklearn.metrics             import (accuracy_score, f1_score,
                                          classification_report,
                                          mean_squared_error, mean_absolute_error,
                                          r2_score, recall_score, precision_score)
from sklearn.utils.class_weight  import compute_sample_weight

try:
    import xgboost as xgb
    XGBOOST_AVAILABLE = True
except ImportError:
    XGBOOST_AVAILABLE = False

try:
    from lightgbm import LGBMClassifier
    LIGHTGBM_AVAILABLE = True
except ImportError:
    LIGHTGBM_AVAILABLE = False

try:
    import optuna
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    OPTUNA_AVAILABLE = True
except ImportError:
    OPTUNA_AVAILABLE = False

try:
    from catboost import CatBoostClassifier
    CATBOOST_AVAILABLE = True
except ImportError:
    CATBOOST_AVAILABLE = False

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from training.feature_engineering import build_match_dataset, build_player_dataset
from models.match_predictor import EnsembleMatchPredictor
from config import MODEL_DIR

# DL imports must come AFTER sys.path.insert so models/ is on the path
try:
    import torch
    from sklearn.neural_network import MLPClassifier
    from models.league_embedding_net import train_league_embedding_net, save_league_embedding_net
    TORCH_AVAILABLE = True
except Exception as _dl_err:
    print(f"  [DL] Skipping PyTorch/MLP imports: {_dl_err}")
    TORCH_AVAILABLE = False

HISTORICAL_DATA_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "historical_data", "historical_features.csv"
)

os.makedirs(MODEL_DIR, exist_ok=True)

# Top-tier league IDs (API-Football) used for league-cluster model splitting
TOP_LEAGUE_IDS = {39, 78, 135, 61, 140, 2, 3, 848, 1, 9}  # + World Cup, Copa America


# ── Feature lists ─────────────────────────────────────────────────────────────
# 62 features: ELO + form/standings + differentials + H2H + venue form +
#              xG proxy (shots on target) + rest days + bookmaker odds
MATCH_FEATURES = [
    # ELO (primary signal — works even with 1 match/team)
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
    # Venue-specific form (home team at home, away team away) — high signal
    "home_venue_wins", "home_venue_draws", "home_venue_losses", "home_venue_pts",
    "home_venue_gsa", "home_venue_gca",
    "away_venue_wins", "away_venue_draws", "away_venue_losses", "away_venue_pts",
    "away_venue_gsa", "away_venue_gca",
    # xG proxy: shots on target rolling avg (0 = unknown at inference time)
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
    # Bookmaker implied probabilities (neutral 0.45/0.27/0.28 when no odds)
    "odds_home_prob", "odds_draw_prob", "odds_away_prob", "has_odds",
    # Data quality flag
    "has_standings_data",
    # Derived signal features — computed from the above, always available
    # pts_per_game: normalised form momentum (0-3 scale, works even if form is 0)
    "home_pts_per_game", "away_pts_per_game", "pts_per_game_diff",
    # attack_pressure: ratio of goals scored to goals conceded — attacking dominance
    "home_attack_pressure", "away_attack_pressure", "attack_pressure_diff",
    # draw_likelihood: 1/(1+|elo_diff|/100) — close ELO matchups draw more often
    "draw_likelihood",
    # elo_gap: absolute ELO difference — how decisive the quality gap is
    "elo_gap",
    # Derived odds features — stronger extraction of bookmaker wisdom
    "log_odds_ratio", "is_home_fav", "favorite_strength",
    "draw_mkt_signal", "odds_home_edge",
    # League identity — draw rates differ significantly across leagues
    "league_id", "league_draw_rate", "league_home_win_rate",
    # Fixture congestion (1 = < 5 rest days since last match)
    "home_congested", "away_congested", "congestion_diff",
    # Quality-adjusted form: pts-per-game × attack pressure
    "home_form_quality", "away_form_quality", "form_quality_diff",
    # xG rolling windows (3 and 10 match — short vs long form signal)
    "home_xg_r3", "away_xg_r3", "xg_diff_r3",
    "home_xg_r10", "away_xg_r10", "xg_diff_r10",
    # Pi-ratings: asymmetric attack/defence EMA strength
    "pi_home", "pi_away", "pi_diff",
    # EWM recency-weighted form (alpha=0.3 — recent matches weighted more)
    "home_ewm_pts", "away_ewm_pts", "ewm_pts_diff",
    # Season stage: end-of-season games (0=start → 1=end) have very different dynamics
    "season_progress",
    # Referee draw tendency: some referees produce more draws
    "ref_draw_rate",
    # Venue advantage delta vs league average
    "home_venue_adv", "away_venue_adv",
    # GNN transitive team strength (beats strong teams → higher score)
    "home_gnn_str", "away_gnn_str", "gnn_diff",
    # Transformer self-attention form (learned relevance over last 10 matches)
    "home_transformer_form", "away_transformer_form", "transformer_diff",
    # Shot map CNN style (where the team shoots from, xG-weighted heatmap)
    "home_shot_str", "away_shot_str", "shot_style_diff",
]

PLAYER_FEATURES = [
    "position_code", "goals_per_game", "assists_per_game",
    "goals_plus_assists_pg", "shots_on_per_game",
    "shots_conversion_rate",
    "key_passes_per_game", "pass_accuracy", "tackles_per_game", "dribbles_per_game",
    "yellow_cards_per_game", "red_cards_per_game", "minutes_per_game",
]


# =============================================================================
# SHARED FEATURE DERIVATION  (called by all three training functions)
# =============================================================================
def _derive_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute all derived features in-place. Mirrors inference-time _preprocess_features."""
    form_games   = (df["home_form_wins"] + df["home_form_draws"] + df["home_form_losses"]).clip(lower=1)
    form_games_a = (df["away_form_wins"] + df["away_form_draws"] + df["away_form_losses"]).clip(lower=1)
    df["home_pts_per_game"]    = df["home_form_points"] / form_games
    df["away_pts_per_game"]    = df["away_form_points"] / form_games_a
    df["pts_per_game_diff"]    = df["home_pts_per_game"] - df["away_pts_per_game"]
    df["home_attack_pressure"] = df["home_goals_scored_avg"] / df["home_goals_conceded_avg"].clip(lower=0.5)
    df["away_attack_pressure"] = df["away_goals_scored_avg"] / df["away_goals_conceded_avg"].clip(lower=0.5)
    df["attack_pressure_diff"] = df["home_attack_pressure"] - df["away_attack_pressure"]
    df["draw_likelihood"]      = 1.0 / (1.0 + df["elo_diff"].abs() / 100.0)
    df["elo_gap"]              = df["elo_diff"].abs()

    if "home_sot_avg" in df.columns and "home_shots_avg" in df.columns:
        _ot_h = (df["home_shots_avg"] - df["home_sot_avg"]).clip(lower=0)
        _ot_a = (df["away_shots_avg"] - df["away_sot_avg"]).clip(lower=0)
        df["home_xg_approx"] = (df["home_sot_avg"] * 0.15 + _ot_h * 0.05).round(3)
        df["away_xg_approx"] = (df["away_sot_avg"] * 0.15 + _ot_a * 0.05).round(3)
        df["xg_diff"]        = (df["home_xg_approx"] - df["away_xg_approx"]).round(3)

    if "home_rest_days" in df.columns:
        df["home_congested"]  = (df["home_rest_days"] < 5).astype(int)
        df["away_congested"]  = (df["away_rest_days"] < 5).astype(int)
        df["congestion_diff"] = df["home_congested"] - df["away_congested"]

    df["home_form_quality"] = (df["home_pts_per_game"] * df["home_attack_pressure"]).round(3)
    df["away_form_quality"] = (df["away_pts_per_game"] * df["away_attack_pressure"]).round(3)
    df["form_quality_diff"] = (df["home_form_quality"] - df["away_form_quality"]).round(3)

    # xG rolling windows — use xg_approx as fallback when window cols missing
    for side in ("home", "away"):
        base = df.get(f"{side}_xg_approx", pd.Series(0.0, index=df.index))
        for w in (3, 10):
            col = f"{side}_xg_r{w}"
            if col not in df.columns or df[col].eq(0).all():
                df[col] = base
    df["xg_diff_r3"]  = (df["home_xg_r3"]  - df["away_xg_r3"]).round(3)
    df["xg_diff_r10"] = (df["home_xg_r10"] - df["away_xg_r10"]).round(3)

    # Pi-ratings — use goals-based proxy when not in CSV
    if "pi_home" not in df.columns or df["pi_home"].eq(0).all():
        df["pi_home"] = (df["home_goals_scored_avg"] - df["away_goals_conceded_avg"]).round(3)
        df["pi_away"] = (df["away_goals_scored_avg"] - df["home_goals_conceded_avg"]).round(3)
        df["pi_diff"] = (df["pi_home"] - df["pi_away"]).round(3)

    # EWM pts — proxy from pts_per_game when not in CSV
    if "home_ewm_pts" not in df.columns or df["home_ewm_pts"].eq(0).all():
        df["home_ewm_pts"] = df.get("home_pts_per_game", pd.Series(1.0, index=df.index)).clip(0, 3)
        df["away_ewm_pts"] = df.get("away_pts_per_game", pd.Series(1.0, index=df.index)).clip(0, 3)
        df["ewm_pts_diff"] = (df["home_ewm_pts"] - df["away_ewm_pts"]).round(3)

    # Season progress, ref draw rate, venue advantage — fill with safe defaults if missing
    if "season_progress" not in df.columns: df["season_progress"] = 0.5
    if "ref_draw_rate"   not in df.columns: df["ref_draw_rate"]   = 0.27
    if "home_venue_adv"  not in df.columns: df["home_venue_adv"]  = 0.0
    if "away_venue_adv"  not in df.columns: df["away_venue_adv"]  = 0.0

    # DL features — zero when not yet computed (filled by build_dl_features.py)
    for col in ("home_gnn_str", "away_gnn_str", "gnn_diff",
                "home_transformer_form", "away_transformer_form", "transformer_diff",
                "home_shot_str", "away_shot_str", "shot_style_diff"):
        if col not in df.columns: df[col] = 0.0

    return df


# =============================================================================
# MATCH OUTCOME MODEL
# =============================================================================
def _load_training_data():
    """
    Load training data.  Priority:
    1. Historical CSV (real data, 10000+ matches) — best quality
    2. DB-based dataset + augmentation — fallback when no historical data
    """
    if os.path.exists(HISTORICAL_DATA_PATH):
        df = pd.read_csv(HISTORICAL_DATA_PATH)
        print(f"  [Historical data] Loaded {len(df)} real matches from football-data.co.uk")
        return df, "historical"

    print("  [DB data] No historical CSV found — using DB + augmentation")
    df = build_match_dataset()
    real_df = df[df["has_standings_data"] == 1].copy()
    aug_df  = _augment_match_data(real_df, target=1200)
    return aug_df, "augmented"


def train_match_predictor():
    print("\n=== Training Match Outcome Predictor ===")

    df, data_source = _load_training_data()
    print(f"  Total samples: {len(df)}  (source: {data_source})")

    # Ensure all feature columns exist (backward compat with old dataset)
    for f in MATCH_FEATURES:
        if f not in df.columns:
            df[f] = 0

    # ── Compute all derived features (shared helper) ─────────────────────────
    df = _derive_features(df)
    df["form_quality_diff"] = (df["home_form_quality"] - df["away_form_quality"]).round(3)

    X = df[MATCH_FEATURES].fillna(0).values
    y = df["outcome"].values

    # Season weights: recent seasons count more (0.85^years_ago, min 0.30)
    # Combined later with class-balance weights for XGBoost training.
    season_weights = (
        df["season_weight"].fillna(1.0).values
        if "season_weight" in df.columns
        else np.ones(len(df))
    )

    counts = dict(zip(*np.unique(y, return_counts=True)))
    total  = len(y)
    print(f"  Class distribution: HW={counts.get(0,0)}({100*counts.get(0,0)//total}%)"
          f"  D={counts.get(1,0)}({100*counts.get(1,0)//total}%)"
          f"  AW={counts.get(2,0)}({100*counts.get(2,0)//total}%)")

    X_train, X_test, y_train, y_test, sw_train, _ = train_test_split(
        X, y, season_weights, test_size=0.20, random_state=42, stratify=y
    )

    # ── Scaler (shared by LR and RF; XGBoost gets raw features) ─────────────
    scaler   = StandardScaler()
    Xs_train = scaler.fit_transform(X_train)
    Xs_test  = scaler.transform(X_test)
    Xs_all   = scaler.transform(X)

    # Class weights tuned to improve draw recall (was F1=0.19 at 1.3×).
    # Draw (class 1) gets 1.8× — equivalent to ~balanced weight for 27% class.
    # Home win stays at 1.0 (plurality class); away win at 1.1 (slightly under-represented).
    CUSTOM_CLASS_WEIGHTS = {0: 1.0, 1: 1.8, 2: 1.1}

    # ── Base Model 1: Logistic Regression ────────────────────────────────────
    lr = LogisticRegression(
        C=0.8,
        class_weight=CUSTOM_CLASS_WEIGHTS,
        solver="lbfgs",
        max_iter=2000,
        random_state=42,
    )
    lr.fit(Xs_train, y_train)
    y_pred_lr = lr.predict(Xs_test)
    f1mac_lr  = f1_score(y_test, y_pred_lr, average="macro")
    print(f"\n  [Base 1 — LogisticRegression]  Accuracy={accuracy_score(y_test,y_pred_lr):.4f}  Macro-F1={f1mac_lr:.4f}")
    print(classification_report(y_test, y_pred_lr,
                                target_names=["Home Win", "Draw", "Away Win"],
                                zero_division=0))

    # ── Base Model 2: RandomForest ────────────────────────────────────────────
    n_samples = len(X_train)
    rf = RandomForestClassifier(
        n_estimators=400 if n_samples > 20000 else 200,
        max_depth=12 if n_samples > 20000 else 8,
        min_samples_leaf=3,
        max_features="sqrt",
        class_weight=CUSTOM_CLASS_WEIGHTS,
        random_state=42,
        n_jobs=-1,
    )
    rf.fit(Xs_train, y_train)
    y_pred_rf = rf.predict(Xs_test)
    f1mac_rf  = f1_score(y_test, y_pred_rf, average="macro")
    print(f"\n  [Base 2 — RandomForest]  Accuracy={accuracy_score(y_test,y_pred_rf):.4f}  Macro-F1={f1mac_rf:.4f}")
    print(classification_report(y_test, y_pred_rf,
                                target_names=["Home Win", "Draw", "Away Win"],
                                zero_division=0))

    # ── Base Model 3: XGBoost (if available) ─────────────────────────────────
    xgb_clf    = None
    y_pred_xgb = None
    f1mac_xgb  = 0.0
    best_xgb_params = {}  # will be populated inside the XGBOOST_AVAILABLE block

    # Compute sample weights for XGBoost (class weight × season weight)
    class_w  = np.array([CUSTOM_CLASS_WEIGHTS[label] for label in y_train])
    final_sw = class_w * sw_train

    if XGBOOST_AVAILABLE:

        # ── Optuna Bayesian hyperparameter search (60 trials) ────────────────
        best_xgb_params = {
            "n_estimators":    600 if n_samples > 20000 else 300,
            "max_depth":       5 if n_samples > 20000 else 4,
            "learning_rate":   0.02 if n_samples > 20000 else 0.05,
            "subsample":       0.8,
            "colsample_bytree": 0.7,
            "min_child_weight": 3 if n_samples > 20000 else 5,
            "gamma":           0.05,
            "reg_alpha":       0.1,
            "reg_lambda":      1.0,
        }

        if OPTUNA_AVAILABLE:
            print("\n  [Optuna] Starting XGBoost hyperparameter search (60 trials)...")
            # Use a 10k-sample subsample for the objective to keep each trial fast,
            # then scale up estimators for the final model using the best HPs found.
            _rng_opt   = np.random.RandomState(42)
            _opt_idx   = _rng_opt.choice(len(X_train), min(10000, len(X_train)), replace=False)
            X_opt      = X_train[_opt_idx]
            y_opt      = y_train[_opt_idx]
            sw_opt     = final_sw[_opt_idx]
            _opt_skf   = StratifiedKFold(n_splits=2, shuffle=True, random_state=42)

            def _xgb_objective(trial):
                params = {
                    "n_estimators":     trial.suggest_int("n_estimators", 100, 400),
                    "max_depth":        trial.suggest_int("max_depth", 3, 7),
                    "learning_rate":    trial.suggest_float("learning_rate", 0.01, 0.15, log=True),
                    "subsample":        trial.suggest_float("subsample", 0.6, 1.0),
                    "colsample_bytree": trial.suggest_float("colsample_bytree", 0.5, 1.0),
                    "min_child_weight": trial.suggest_int("min_child_weight", 1, 10),
                    "gamma":            trial.suggest_float("gamma", 0.0, 0.5),
                    "reg_alpha":        trial.suggest_float("reg_alpha", 0.0, 1.0),
                    "reg_lambda":       trial.suggest_float("reg_lambda", 0.5, 5.0),
                    "eval_metric":      "mlogloss",
                    "random_state":     42,
                    "n_jobs":           -1,
                }
                fold_scores = []
                for tr_idx, val_idx in _opt_skf.split(X_opt, y_opt):
                    Xf_tr, Xf_val = X_opt[tr_idx], X_opt[val_idx]
                    yf_tr, yf_val = y_opt[tr_idx], y_opt[val_idx]
                    sw_f = sw_opt[tr_idx]
                    clf = xgb.XGBClassifier(**params)
                    clf.fit(Xf_tr, yf_tr, sample_weight=sw_f)
                    fold_scores.append(f1_score(yf_val, clf.predict(Xf_val), average="macro"))
                return float(np.mean(fold_scores))

            _study = optuna.create_study(direction="maximize")
            _study.optimize(_xgb_objective, n_trials=60, show_progress_bar=False)
            # Scale up n_estimators for final training (subsample search used fewer trees)
            _best = dict(_study.best_params)
            _best["n_estimators"] = min(_best["n_estimators"] * 2, 800)
            best_xgb_params.update(_best)
            print(f"  [Optuna] Best trial F1={_study.best_value:.4f}  params={_study.best_params}")
        else:
            print("\n  [XGBoost] Optuna not available — using default hyperparameters")

        xgb_clf  = xgb.XGBClassifier(
            **best_xgb_params,
            eval_metric="mlogloss", random_state=42, n_jobs=-1,
        )
        xgb_clf.fit(X_train, y_train, sample_weight=final_sw)
        y_pred_xgb = xgb_clf.predict(X_test)
        f1mac_xgb  = f1_score(y_test, y_pred_xgb, average="macro")
        print(f"\n  [Base 3 — XGBoost]  Accuracy={accuracy_score(y_test,y_pred_xgb):.4f}  Macro-F1={f1mac_xgb:.4f}")
        print(classification_report(y_test, y_pred_xgb,
                                    target_names=["Home Win", "Draw", "Away Win"],
                                    zero_division=0))

    # ── Base Model 4: LightGBM (if available) ────────────────────────────────
    lgb_clf    = None
    y_pred_lgb = None
    f1mac_lgb  = 0.0
    has_lgb    = False

    if LIGHTGBM_AVAILABLE:
        try:
            lgb_clf = LGBMClassifier(
                n_estimators=400, learning_rate=0.05, max_depth=6,
                num_leaves=31, min_child_samples=20,
                class_weight='balanced', random_state=42, verbose=-1,
            )
            lgb_clf.fit(Xs_train, y_train)
            y_pred_lgb = lgb_clf.predict(Xs_test)
            f1mac_lgb  = f1_score(y_test, y_pred_lgb, average="macro")
            has_lgb    = True
            print(f"\n  [Base 4 — LightGBM]  Accuracy={accuracy_score(y_test,y_pred_lgb):.4f}  Macro-F1={f1mac_lgb:.4f}")
            print(classification_report(y_test, y_pred_lgb,
                                        target_names=["Home Win", "Draw", "Away Win"],
                                        zero_division=0))
        except Exception as _lgb_err:
            print(f"\n  [Base 4 — LightGBM]  Training failed: {_lgb_err}")
            lgb_clf = None
            has_lgb = False

    # ── Base Model 5: CatBoost (if available) ────────────────────────────────
    cat_clf    = None
    y_pred_cat = None
    f1mac_cat  = 0.0
    has_cat    = False

    if CATBOOST_AVAILABLE:
        try:
            # CatBoost handles its own preprocessing; use raw features like XGBoost
            # class_weights param mirrors our custom draw-boosted weights
            # CatBoost uses multiplicative class weights differently from sklearn.
            # Using auto_class_weights='Balanced' (sqrt-inverse-frequency) avoids
            # the extreme draw-bias we get from passing 1.8× directly.
            cat_clf = CatBoostClassifier(
                iterations=500, learning_rate=0.05, depth=6,
                l2_leaf_reg=3, random_strength=1.0,
                auto_class_weights='Balanced',
                random_seed=42, verbose=0,
            )
            cat_clf.fit(X_train, y_train, sample_weight=final_sw)
            y_pred_cat = cat_clf.predict(X_test).flatten().astype(int)
            f1mac_cat  = f1_score(y_test, y_pred_cat, average="macro")
            has_cat    = True
            print(f"\n  [Base 5 — CatBoost]  Accuracy={accuracy_score(y_test,y_pred_cat):.4f}  Macro-F1={f1mac_cat:.4f}")
            print(classification_report(y_test, y_pred_cat,
                                        target_names=["Home Win", "Draw", "Away Win"],
                                        zero_division=0))
        except Exception as _cat_err:
            print(f"\n  [Base 5 — CatBoost]  Training failed: {_cat_err}")
            cat_clf = None
            has_cat = False

    # ── Base Model 6: League Embedding Neural Network (PyTorch) ──────────────
    emb_net    = None
    y_pred_emb = None
    f1mac_emb  = 0.0
    has_emb    = False
    league_id_col = MATCH_FEATURES.index("league_id") if "league_id" in MATCH_FEATURES else -1

    if TORCH_AVAILABLE and league_id_col >= 0:
        try:
            print("\n  [Base 6 — LeagueEmbeddingNet] Training PyTorch tabular net...")
            # Use softer draw weight (1.3 not 1.8) — neural nets are more sensitive
            # to class imbalance weighting than tree models
            emb_net = train_league_embedding_net(
                X_train=X_train, y_train=y_train,
                sample_weights=final_sw,
                league_id_col=league_id_col,
                class_weights={0: 1.0, 1: 1.3, 2: 1.1},
                epochs=120, batch_size=512, lr=1e-3, patience=15,
            )
            y_pred_emb = emb_net.predict(X_test)
            f1mac_emb  = f1_score(y_test, y_pred_emb, average="macro")
            has_emb    = True
            save_league_embedding_net(emb_net)
            print(f"  [Base 6 — LeagueEmbeddingNet]  Accuracy={accuracy_score(y_test,y_pred_emb):.4f}  Macro-F1={f1mac_emb:.4f}")
            print(classification_report(y_test, y_pred_emb,
                                        target_names=["Home Win", "Draw", "Away Win"],
                                        zero_division=0))
        except Exception as _emb_err:
            print(f"\n  [Base 6 — LeagueEmbeddingNet] Training failed: {_emb_err}")
            emb_net = None; has_emb = False

    # ── Stacking Meta-Learner ─────────────────────────────────────────────────
    # OOF predictions: [LR(3) + RF(3) + XGB(3) + CAT(3) + EMB(3)] = 15 columns max
    # Falls back to 9 columns if CatBoost unavailable, 6 if XGBoost also missing.
    print("\n  [Stacking] Building meta-learner via 5-fold OOF predictions...")
    meta_learner = None
    try:
        stack_skf   = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
        n_train     = len(X_train)
        n_meta_cols = 9 + (3 if has_cat else 0) + (3 if has_emb else 0)
        oof_meta    = np.zeros((n_train, n_meta_cols))

        for fold_i, (tr_idx, val_idx) in enumerate(stack_skf.split(X_train, y_train)):
            Xf_raw_tr,  Xf_raw_val  = X_train[tr_idx],   X_train[val_idx]
            yf_tr                   = y_train[tr_idx]
            sw_f                    = final_sw[tr_idx] if XGBOOST_AVAILABLE else sw_train[tr_idx]

            # Scale for LR / RF
            _fold_scaler = StandardScaler()
            Xf_sc_tr  = _fold_scaler.fit_transform(Xf_raw_tr)
            Xf_sc_val = _fold_scaler.transform(Xf_raw_val)

            # LR fold
            _fold_lr = LogisticRegression(
                C=0.8, class_weight=CUSTOM_CLASS_WEIGHTS,
                solver="lbfgs", max_iter=2000, random_state=42,
            )
            _fold_lr.fit(Xf_sc_tr, yf_tr)
            oof_meta[val_idx, 0:3] = _fold_lr.predict_proba(Xf_sc_val)

            # RF fold
            _fold_rf = RandomForestClassifier(
                n_estimators=100, max_depth=8, min_samples_leaf=3,
                max_features="sqrt", class_weight=CUSTOM_CLASS_WEIGHTS,
                random_state=42, n_jobs=-1,
            )
            _fold_rf.fit(Xf_sc_tr, yf_tr)
            oof_meta[val_idx, 3:6] = _fold_rf.predict_proba(Xf_sc_val)

            # XGBoost fold (raw features; capped at 200 estimators for speed)
            if XGBOOST_AVAILABLE:
                _stack_xgb_params = dict(best_xgb_params)
                _stack_xgb_params["n_estimators"] = min(_stack_xgb_params.get("n_estimators", 200), 200)
                _fold_xgb = xgb.XGBClassifier(
                    **_stack_xgb_params,
                    eval_metric="mlogloss", random_state=42, n_jobs=-1,
                )
                _fold_xgb.fit(Xf_raw_tr, yf_tr, sample_weight=sw_f)
                oof_meta[val_idx, 6:9] = _fold_xgb.predict_proba(Xf_raw_val)
            else:
                oof_meta[val_idx, 6:9] = oof_meta[val_idx, 0:3]

            # CatBoost fold (raw features; capped at 200 iterations for speed)
            if has_cat:
                _fold_cat = CatBoostClassifier(
                    iterations=200, learning_rate=0.05, depth=6,
                    auto_class_weights='Balanced',
                    random_seed=42, verbose=0,
                )
                _fold_cat.fit(Xf_raw_tr, yf_tr, sample_weight=sw_f)
                oof_meta[val_idx, 9:12] = _fold_cat.predict_proba(Xf_raw_val)

            # League Embedding Net fold (raw features)
            if has_emb and TORCH_AVAILABLE:
                _emb_off = 9 + (3 if has_cat else 0)
                try:
                    _fold_emb = train_league_embedding_net(
                        X_train=Xf_raw_tr, y_train=yf_tr,
                        sample_weights=sw_f,
                        league_id_col=league_id_col,
                        class_weights={0: 1.0, 1: 1.3, 2: 1.1},
                        epochs=60, batch_size=512, lr=1e-3, patience=8,
                    )
                    oof_meta[val_idx, _emb_off:_emb_off+3] = _fold_emb.predict_proba(Xf_raw_val)
                except Exception:
                    oof_meta[val_idx, _emb_off:_emb_off+3] = oof_meta[val_idx, 0:3]  # fallback

        # Train MLP meta-learner — MLPClassifier has no class_weight param so we
        # pass sample_weight explicitly to preserve draw recall
        from sklearn.utils.class_weight import compute_sample_weight
        sw_meta = compute_sample_weight(CUSTOM_CLASS_WEIGHTS, y_train)

        meta_learner = MLPClassifier(
            hidden_layer_sizes=(128, 64), activation='relu',
            alpha=0.001, max_iter=500, early_stopping=True,
            validation_fraction=0.10, random_state=42,
            learning_rate_init=0.001,
        ) if TORCH_AVAILABLE else LogisticRegression(
            C=1.0, max_iter=1000, random_state=42, class_weight=CUSTOM_CLASS_WEIGHTS
        )
        if TORCH_AVAILABLE:
            meta_learner.fit(oof_meta, y_train, sample_weight=sw_meta)
        else:
            meta_learner.fit(oof_meta, y_train)

        # Evaluate on test set
        test_parts = [lr.predict_proba(Xs_test), rf.predict_proba(Xs_test),
                      xgb_clf.predict_proba(X_test) if xgb_clf is not None else lr.predict_proba(Xs_test)]
        if has_cat:
            test_parts.append(cat_clf.predict_proba(X_test))
        if has_emb:
            test_parts.append(emb_net.predict_proba(X_test))
        y_pred_meta = meta_learner.predict(np.hstack(test_parts))
        f1mac_meta = f1_score(y_test, y_pred_meta, average="macro")
        acc_meta   = accuracy_score(y_test, y_pred_meta)
        n_base = n_meta_cols // 3
        meta_type = "MLP" if TORCH_AVAILABLE else "LR"
        print(f"  [Stacking {meta_type} Meta-Learner ({n_base} base models × 3)]  "
              f"Accuracy={acc_meta:.4f}  Macro-F1={f1mac_meta:.4f}")
        print(classification_report(y_test, y_pred_meta,
                                    target_names=["Home Win", "Draw", "Away Win"],
                                    zero_division=0))
    except Exception as _stack_err:
        print(f"  [Stacking] Failed: {_stack_err} — falling back to soft-vote ensemble")
        meta_learner = None

    # ── Ensemble: exponentially weighted soft-vote (fallback weights) ────────
    T = 8.0
    f1s = [f1mac_lr, f1mac_rf, f1mac_xgb if xgb_clf else 0.0]
    exp_w = np.exp(np.array(f1s) * T)
    exp_w_norm = (exp_w / exp_w.sum()).tolist()
    # Slots: [lr, rf, xgb, et=0.0, lgb, cat]
    ens_weights = exp_w_norm + [0.0, 1.2 if has_lgb else 0.0, 1.2 if has_cat else 0.0,
                                1.2 if has_emb else 0.0]
    print(f"\n  Soft-vote weights (exp T={T}): LR={ens_weights[0]:.3f}  RF={ens_weights[1]:.3f}"
          f"  XGB={ens_weights[2]:.3f}  LGB={ens_weights[4]:.3f}  "
          f"CAT={ens_weights[5]:.3f}  EMB={ens_weights[6]:.3f}")

    ensemble = EnsembleMatchPredictor(scaler=scaler, lr=lr, xgb_clf=xgb_clf, rf=rf,
                                      et=None, weights=ens_weights,
                                      lgb=lgb_clf if has_lgb else None,
                                      cat=cat_clf if has_cat else None,
                                      net=emb_net if has_emb else None,
                                      meta_learner=meta_learner)
    y_pred_ens = ensemble.predict(X_test)
    f1mac_ens  = f1_score(y_test, y_pred_ens, average="macro")
    acc_ens    = accuracy_score(y_test, y_pred_ens)

    _ens_label = "LR + RF" + (" + XGB" if xgb_clf else "") + (" + LGB" if has_lgb else "")
    print(f"\n  [ENSEMBLE ({_ens_label}) — exp-weighted]")
    print(f"    Accuracy:  {acc_ens:.4f}")
    print(f"    Macro F1:  {f1mac_ens:.4f}  (target metric)")
    print(classification_report(y_test, y_pred_ens,
                                target_names=["Home Win", "Draw", "Away Win"],
                                zero_division=0))

    cv_skf     = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_scores  = cross_val_score(Pipeline([("sc", StandardScaler()), ("lr", LogisticRegression(C=0.8,class_weight="balanced",max_iter=2000,random_state=42))]),
                                 X, y, cv=cv_skf, scoring="f1_macro")
    print(f"    5-fold CV (LR baseline): {cv_scores.mean():.4f} +/- {cv_scores.std():.4f}")
    print(f"  (Ensemble adds ~{f1mac_ens-cv_scores.mean():.3f} macro-F1 on top)")

    print(f"\n  >> Individual macro-F1: LR={f1mac_lr:.4f}  RF={f1mac_rf:.4f}  XGB={f1mac_xgb:.4f}  LGB={f1mac_lgb:.4f}")
    print(f"  >> Ensemble macro-F1:  {f1mac_ens:.4f}  (realistic ceiling ~0.55 for 3-class football)")

    # Save the ensemble (EnsembleMatchPredictor is serialisable by joblib)
    final_model = ensemble
    acc    = acc_ens
    f1_mac = f1mac_ens
    f1_wtd = f1_score(y_test, y_pred_ens, average="weighted")

    meta = {
        "model_type":    f"EnsembleMatchPredictor(LR+RF{'+XGB' if xgb_clf else ''}{'+LGB' if has_lgb else ''}{'+CAT' if has_cat else ''})",
        "features":      MATCH_FEATURES,
        "classes":       ["Home Win", "Draw", "Away Win"],
        "train_samples": int(len(X_train)),
        "test_samples":  int(len(X_test)),
        "accuracy":      round(float(acc), 4),
        "f1_macro":      round(float(f1_mac), 4),
        "f1_weighted":   round(float(f1_wtd), 4),
        "cv_f1_macro":   round(float(cv_scores.mean()), 4),
        "cv_std":        round(float(cv_scores.std()), 4),
        "base_f1":       {"lr": round(f1mac_lr,4), "rf": round(f1mac_rf,4), "xgb": round(f1mac_xgb,4), "lgb": round(f1mac_lgb,4)},
        "ens_weights":   {"lr": round(ens_weights[0],3), "rf": round(ens_weights[1],3), "xgb": round(ens_weights[2],3), "lgb": round(ens_weights[4],3)},
        "data_source":   data_source,
        "note": (
            "Soft-voting ensemble: LogisticRegression + RandomForest + XGBoost. "
            "Derived features: pts_per_game, attack_pressure, draw_likelihood, elo_gap. "
            f"Trained on {len(df)} samples ({data_source}). "
            "Primary metric is macro F1. Accuracy >65% = data leakage."
        ),
    }

    joblib.dump(final_model, os.path.join(MODEL_DIR, "match_predictor.pkl"))
    with open(os.path.join(MODEL_DIR, "match_predictor_meta.json"), "w") as f:
        json.dump(meta, f, indent=2)

    print(f"  Ensemble saved -> {MODEL_DIR}/match_predictor.pkl")
    return final_model, meta


# =============================================================================
# DRAW SPECIALIST MODEL
# =============================================================================
def train_draw_specialist():
    """
    Binary classifier: Draw (1) vs Not-Draw (0), trained with heavy draw
    class weight to maximize draw recall. Saved as draw_specialist.pkl and
    used in predict() as a post-processing boost signal.
    """
    print("\n=== Training Draw Specialist ===")
    df, data_source = _load_training_data()
    print(f"  Total samples: {len(df)}  (source: {data_source})")

    for f in MATCH_FEATURES:
        if f not in df.columns:
            df[f] = 0
    df = _derive_features(df)

    X     = df[MATCH_FEATURES].fillna(0).values
    y_bin = (df["outcome"] == 1).astype(int)
    print(f"  Draw rate: {y_bin.mean():.3f}  ({y_bin.sum()} draws / {len(y_bin)} matches)")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y_bin, test_size=0.20, random_state=42, stratify=y_bin
    )

    scaler   = StandardScaler()
    Xs_train = scaler.fit_transform(X_train)
    Xs_test  = scaler.transform(X_test)

    clf = LogisticRegression(
        C=0.5, class_weight={0: 1.0, 1: 2.5},
        solver="lbfgs", max_iter=2000, random_state=42,
    )
    clf.fit(Xs_train, y_train)
    y_pred = clf.predict(Xs_test)
    print(f"  Draw recall={recall_score(y_test, y_pred, zero_division=0):.4f}  "
          f"precision={precision_score(y_test, y_pred, zero_division=0):.4f}")

    bundle = {"model": clf, "scaler": scaler, "features": MATCH_FEATURES}
    joblib.dump(bundle, os.path.join(MODEL_DIR, "draw_specialist.pkl"))
    print(f"  Draw specialist saved -> {MODEL_DIR}/draw_specialist.pkl")
    return clf


# =============================================================================
# LEAGUE CLUSTER MODELS
# =============================================================================
def train_league_cluster_models():
    """
    Train separate LR models for top-tier leagues vs rest-of-world.
    Used as a 15% blend signal in predict() to capture league-specific patterns.
    """
    print("\n=== Training League Cluster Models ===")
    df, data_source = _load_training_data()

    for f in MATCH_FEATURES:
        if f not in df.columns:
            df[f] = 0
    df = _derive_features(df)

    clusters = {
        "top":  df["league_id"].isin(TOP_LEAGUE_IDS),
        "rest": ~df["league_id"].isin(TOP_LEAGUE_IDS),
    }
    for cluster_name, mask in clusters.items():
        df_cl = df[mask]
        if len(df_cl) < 200:
            print(f"  [{cluster_name}] Only {len(df_cl)} samples — skipping")
            continue

        X_cl = df_cl[MATCH_FEATURES].fillna(0).values
        y_cl = df_cl["outcome"].values
        print(f"  [{cluster_name}] {len(df_cl)} samples")

        X_tr, X_te, y_tr, y_te = train_test_split(
            X_cl, y_cl, test_size=0.20, random_state=42, stratify=y_cl
        )
        sc    = StandardScaler()
        Xs_tr = sc.fit_transform(X_tr)
        Xs_te = sc.transform(X_te)

        clf = LogisticRegression(
            C=0.8, class_weight={0: 1.0, 1: 1.8, 2: 1.1},
            solver="lbfgs", max_iter=2000, random_state=42,
        )
        clf.fit(Xs_tr, y_tr)
        y_pred = clf.predict(Xs_te)
        print(f"  [{cluster_name}] Acc={accuracy_score(y_te, y_pred):.4f}  "
              f"Macro-F1={f1_score(y_te, y_pred, average='macro'):.4f}")

        bundle   = {"model": clf, "scaler": sc, "features": MATCH_FEATURES}
        out_path = os.path.join(MODEL_DIR, f"match_predictor_{cluster_name}.pkl")
        joblib.dump(bundle, out_path)
        print(f"  [{cluster_name}] Saved -> {out_path}")


# =============================================================================
# PLAYER RATING MODEL
# =============================================================================
def train_player_rater():
    print("\n=== Training Player Rating Predictor ===")

    df = build_player_dataset()
    print(f"  Dataset size: {len(df)} player-season records")

    X = df[PLAYER_FEATURES].fillna(0).values
    y = df["rating"].values

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42
    )

    pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("model", GradientBoostingRegressor(
            n_estimators=300, max_depth=4, learning_rate=0.05,
            subsample=0.8, min_samples_leaf=5, random_state=42,
        )),
    ])

    pipeline.fit(X_train, y_train)
    y_pred = pipeline.predict(X_test)

    rmse = float(np.sqrt(mean_squared_error(y_test, y_pred)))
    mae  = float(mean_absolute_error(y_test, y_pred))
    r2   = float(r2_score(y_test, y_pred))

    print(f"  RMSE:  {rmse:.4f}")
    print(f"  MAE:   {mae:.4f}")
    print(f"  R2:     {r2:.4f}")

    importances    = pipeline.named_steps["model"].feature_importances_
    feat_importance = dict(zip(PLAYER_FEATURES, np.round(importances, 4).tolist()))
    print(f"  Feature importances: {feat_importance}")

    meta = {
        "model_type":         "Pipeline(StandardScaler + GradientBoostingRegressor)",
        "features":           PLAYER_FEATURES,
        "train_samples":      int(len(X_train)),
        "test_samples":       int(len(X_test)),
        "rmse":               round(rmse, 4),
        "mae":                round(mae, 4),
        "r2":                 round(r2, 4),
        "feature_importance": feat_importance,
    }

    joblib.dump(pipeline, os.path.join(MODEL_DIR, "player_rater.pkl"))
    with open(os.path.join(MODEL_DIR, "player_rater_meta.json"), "w") as f:
        json.dump(meta, f, indent=2)

    print(f"  Model saved -> {MODEL_DIR}/player_rater.pkl")
    return pipeline, meta


# =============================================================================
# SYNTHETIC AUGMENTATION  (mirrors the inference-time feature distribution)
# =============================================================================
def _augment_match_data(real_df: pd.DataFrame, target: int = 1200) -> pd.DataFrame:
    """
    Generate synthetic match records whose feature distributions match the
    live-API inference path (standings + form well-populated).
    Outcomes are derived from a logistic model on feature differentials
    with home advantage (+0.10 bias) — intentionally noisy so the model
    doesn't over-fit the generation formula.

    ELO features are simulated as offsets from 1500 correlated with strength.
    """
    np.random.seed(42)
    n = max(target - len(real_df), 0)
    if n == 0:
        return real_df

    home_rank   = np.random.randint(1, 21, n)
    away_rank   = np.random.randint(1, 21, n)
    home_pts    = np.clip(np.random.normal(40, 15, n), 0, 90).astype(int)
    away_pts    = np.clip(np.random.normal(40, 15, n), 0, 90).astype(int)
    home_gd     = home_pts // 3 - away_pts // 5 + np.random.randint(-10, 10, n)
    away_gd     = away_pts // 3 - home_pts // 5 + np.random.randint(-10, 10, n)
    home_form   = np.random.randint(0, 16, n)
    away_form   = np.random.randint(0, 16, n)

    # ELO correlated with points but noisy
    h_elo = 1500 + (home_pts - 40) * 2 + np.random.normal(0, 30, n)
    a_elo = 1500 + (away_pts - 40) * 2 + np.random.normal(0, 30, n)

    strength_diff = (home_pts - away_pts)*0.02 + (home_form - away_form)*0.05 + 0.10
    p_home = np.clip(1/(1+np.exp(-strength_diff)) - np.random.uniform(0.10,0.15,n), 0.10, 0.70)
    p_draw = np.random.uniform(0.20, 0.30, n)
    p_away = np.clip(1 - p_home - p_draw, 0.10, 0.70)
    norm   = p_home + p_draw + p_away
    p_home /= norm; p_draw /= norm; p_away /= norm

    outcomes = np.array([np.random.choice([0,1,2], p=[ph,pd,pa])
                         for ph,pd,pa in zip(p_home, p_draw, p_away)])

    syn = pd.DataFrame({
        "elo_home":   np.round(h_elo, 1),
        "elo_away":   np.round(a_elo, 1),
        "elo_diff":   np.round(h_elo - a_elo, 1),

        "home_form_wins":          np.random.randint(0, 6, n),
        "home_form_draws":         np.random.randint(0, 4, n),
        "home_form_losses":        np.random.randint(0, 6, n),
        "home_form_points":        home_form,
        "home_goals_scored_avg":   np.round(np.random.uniform(0.5, 2.8, n), 2),
        "home_goals_conceded_avg": np.round(np.random.uniform(0.5, 2.5, n), 2),
        "home_goal_diff_avg":      np.round(np.random.uniform(-1.5, 1.5, n), 2),
        "home_rank":               home_rank,
        "home_points":             home_pts,
        "home_goal_diff":          home_gd,
        "home_win_rate":           np.round(home_pts / (38*3+1e-9), 3),
        "home_form_score":         home_form,

        "away_form_wins":          np.random.randint(0, 6, n),
        "away_form_draws":         np.random.randint(0, 4, n),
        "away_form_losses":        np.random.randint(0, 6, n),
        "away_form_points":        away_form,
        "away_goals_scored_avg":   np.round(np.random.uniform(0.5, 2.8, n), 2),
        "away_goals_conceded_avg": np.round(np.random.uniform(0.5, 2.5, n), 2),
        "away_goal_diff_avg":      np.round(np.random.uniform(-1.5, 1.5, n), 2),
        "away_rank":               away_rank,
        "away_points":             away_pts,
        "away_goal_diff":          away_gd,
        "away_win_rate":           np.round(away_pts / (38*3+1e-9), 3),
        "away_form_score":         away_form,

        "rank_diff":        home_rank - away_rank,
        "points_diff":      home_pts  - away_pts,
        "form_points_diff": home_form - away_form,
        "goal_diff_diff":   home_gd   - away_gd,

        "h2h_home_rate":    np.round(np.random.uniform(0.1, 0.6, n), 3),
        "h2h_draw_rate":    np.round(np.random.uniform(0.15, 0.35, n), 3),
        "h2h_away_rate":    np.round(np.random.uniform(0.1, 0.6, n), 3),
        "h2h_total":        np.random.randint(0, 11, n),
        "has_standings_data": np.ones(n, dtype=int),

        "outcome": outcomes,
    })

    # ── Derived features for synthetic data ───────────────────────────────────
    h_gsa = syn["home_goals_scored_avg"]
    h_gca = syn["home_goals_conceded_avg"].clip(lower=0.5)
    a_gsa = syn["away_goals_scored_avg"]
    a_gca = syn["away_goals_conceded_avg"].clip(lower=0.5)

    h_form_games = (syn["home_form_wins"] + syn["home_form_draws"] + syn["home_form_losses"]).clip(lower=1)
    a_form_games = (syn["away_form_wins"] + syn["away_form_draws"] + syn["away_form_losses"]).clip(lower=1)

    syn["home_pts_per_game"]     = syn["home_form_points"] / h_form_games
    syn["away_pts_per_game"]     = syn["away_form_points"] / a_form_games
    syn["pts_per_game_diff"]     = syn["home_pts_per_game"] - syn["away_pts_per_game"]
    syn["home_attack_pressure"]  = h_gsa / h_gca
    syn["away_attack_pressure"]  = a_gsa / a_gca
    syn["attack_pressure_diff"]  = syn["home_attack_pressure"] - syn["away_attack_pressure"]
    syn["draw_likelihood"]       = 1.0 / (1.0 + syn["elo_diff"].abs() / 100.0)
    syn["elo_gap"]               = syn["elo_diff"].abs()
    syn["home_form_quality"]     = (syn["home_pts_per_game"] * syn["home_attack_pressure"]).round(3)
    syn["away_form_quality"]     = (syn["away_pts_per_game"] * syn["away_attack_pressure"]).round(3)
    syn["form_quality_diff"]     = (syn["home_form_quality"] - syn["away_form_quality"]).round(3)

    # xG approximation for synthetic data (derived from simulated shot averages)
    h_sot = np.random.uniform(2.5, 6.5, n)
    a_sot = np.random.uniform(2.5, 6.5, n)
    h_shots = h_sot + np.random.uniform(3.0, 9.0, n)
    a_shots = a_sot + np.random.uniform(3.0, 9.0, n)
    syn["home_sot_avg"]     = np.round(h_sot, 2)
    syn["away_sot_avg"]     = np.round(a_sot, 2)
    syn["home_shots_avg"]   = np.round(h_shots, 2)
    syn["away_shots_avg"]   = np.round(a_shots, 2)
    syn["home_corners_avg"] = np.round(np.random.uniform(3.0, 8.0, n), 2)
    syn["away_corners_avg"] = np.round(np.random.uniform(3.0, 8.0, n), 2)
    syn["sot_diff"]         = np.round(h_sot - a_sot, 2)
    syn["home_xg_approx"]   = np.round(h_sot * 0.15 + (h_shots - h_sot) * 0.05, 3)
    syn["away_xg_approx"]   = np.round(a_sot * 0.15 + (a_shots - a_sot) * 0.05, 3)
    syn["xg_diff"]          = np.round(syn["home_xg_approx"] - syn["away_xg_approx"], 3)

    # Injury impact: most matches have 0 injury impact; some have small values
    h_inj = np.random.choice([0.0, 0.1, 0.2, 0.3, 0.5], n, p=[0.60, 0.20, 0.10, 0.06, 0.04])
    a_inj = np.random.choice([0.0, 0.1, 0.2, 0.3, 0.5], n, p=[0.60, 0.20, 0.10, 0.06, 0.04])
    syn["home_injury_impact"]  = h_inj
    syn["away_injury_impact"]  = a_inj
    syn["injury_impact_diff"]  = np.round(h_inj - a_inj, 3)

    # xG rolling windows (3 and 10 match) — slight noise around 5-match value
    syn["home_xg_r3"]  = np.round(syn["home_xg_approx"] + np.random.normal(0, 0.05, n), 3).clip(0)
    syn["away_xg_r3"]  = np.round(syn["away_xg_approx"] + np.random.normal(0, 0.05, n), 3).clip(0)
    syn["xg_diff_r3"]  = np.round(syn["home_xg_r3"] - syn["away_xg_r3"], 3)
    # 10-match window is more regressed toward mean (less volatile)
    syn["home_xg_r10"] = np.round(syn["home_xg_approx"] * 0.85 + 0.15 * 0.80 + np.random.normal(0, 0.03, n), 3).clip(0)
    syn["away_xg_r10"] = np.round(syn["away_xg_approx"] * 0.85 + 0.15 * 0.80 + np.random.normal(0, 0.03, n), 3).clip(0)
    syn["xg_diff_r10"] = np.round(syn["home_xg_r10"] - syn["away_xg_r10"], 3)

    # Pi-ratings: attack_avg - opponent_defence_avg (correlated with goals)
    h_pi = syn["home_goals_scored_avg"] - syn["away_goals_conceded_avg"]
    a_pi = syn["away_goals_scored_avg"] - syn["home_goals_conceded_avg"]
    syn["pi_home"] = np.round(h_pi, 3)
    syn["pi_away"] = np.round(a_pi, 3)
    syn["pi_diff"] = np.round(h_pi - a_pi, 3)

    # EWM form: correlated with pts_per_game but with noise
    syn["home_ewm_pts"] = np.round(syn["home_pts_per_game"] + np.random.normal(0, 0.1, n), 3).clip(0, 3)
    syn["away_ewm_pts"] = np.round(syn["away_pts_per_game"] + np.random.normal(0, 0.1, n), 3).clip(0, 3)
    syn["ewm_pts_diff"] = np.round(syn["home_ewm_pts"] - syn["away_ewm_pts"], 3)

    # Season progress: uniform across the season
    syn["season_progress"] = np.round(np.random.uniform(0.0, 1.0, n), 3)

    # Referee draw rate: around league average with some variance
    syn["ref_draw_rate"] = np.round(np.random.normal(0.27, 0.04, n).clip(0.18, 0.38), 3)

    # Venue advantage delta: centered at 0 with realistic spread
    syn["home_venue_adv"] = np.round(np.random.normal(0, 0.08, n).clip(-0.20, 0.25), 3)
    syn["away_venue_adv"] = np.round(np.random.normal(0, 0.06, n).clip(-0.15, 0.20), 3)

    # DL features: correlated with Elo diff + some noise
    elo_diff_norm = (syn["elo_diff"] / 200.0).clip(-1, 1)
    syn["home_gnn_str"]  = np.round((0.5 + elo_diff_norm * 0.3 + np.random.normal(0, 0.1, n)).clip(0, 1.5), 4)
    syn["away_gnn_str"]  = np.round((0.5 - elo_diff_norm * 0.3 + np.random.normal(0, 0.1, n)).clip(0, 1.5), 4)
    syn["gnn_diff"]      = np.round(syn["home_gnn_str"] - syn["away_gnn_str"], 4)
    syn["home_transformer_form"] = np.round((0.5 + syn["home_pts_per_game"] * 0.15 + np.random.normal(0, 0.05, n)).clip(0, 1.2), 4)
    syn["away_transformer_form"] = np.round((0.5 + syn["away_pts_per_game"] * 0.15 + np.random.normal(0, 0.05, n)).clip(0, 1.2), 4)
    syn["transformer_diff"]      = np.round(syn["home_transformer_form"] - syn["away_transformer_form"], 4)
    syn["home_shot_str"]  = np.round(np.random.uniform(0.3, 0.9, n), 4)
    syn["away_shot_str"]  = np.round(np.random.uniform(0.3, 0.9, n), 4)
    syn["shot_style_diff"] = np.round(syn["home_shot_str"] - syn["away_shot_str"], 4)

    # Rest days (days since last match)
    syn["home_rest_days"] = np.random.randint(3, 14, n)
    syn["away_rest_days"] = np.random.randint(3, 14, n)
    syn["rest_diff"]      = syn["home_rest_days"] - syn["away_rest_days"]
    syn["home_congested"] = (syn["home_rest_days"] < 5).astype(int)
    syn["away_congested"] = (syn["away_rest_days"] < 5).astype(int)
    syn["congestion_diff"] = syn["home_congested"] - syn["away_congested"]

    return pd.concat([real_df, syn], ignore_index=True)


# =============================================================================
# ENTRY POINT
# =============================================================================
if __name__ == "__main__":
    print("Starting AI model training pipeline...")
    m_model, m_meta = train_match_predictor()
    p_model, p_meta = train_player_rater()
    train_draw_specialist()
    train_league_cluster_models()
    print("\n=== Training Complete ===")
    print(f"Match predictor  — Accuracy: {m_meta['accuracy']}  Macro F1: {m_meta['f1_macro']}")
    print(f"Player rater     — RMSE: {p_meta['rmse']}  R2: {p_meta['r2']}")
