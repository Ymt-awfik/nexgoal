"""
Feature Engineering Module
Extracts machine-learning-ready features from the PostgreSQL database.

Data profile (diagnosed 2026-03-16):
  - 2,576 finished matches across 395 leagues, 4,779 unique teams
  - Median matches per team: 1  (no form history for most teams)
  - Only 67 teams have standings data
  - Match window: ~20 days  →  form & H2H are always zero from DB history
  - All meaningful signal comes from: standings table + ELO ratings

Design choices:
  - ELO is computed in-memory over all matches (propagates signal even with 1 match/team)
  - Standings features use the live standings table (populated for main-league teams)
  - Form/H2H kept but acknowledged as sparse; they are non-zero for inference via live API
"""

import psycopg2
import psycopg2.extras
import psycopg2.pool
import pandas as pd
import numpy as np
from collections import defaultdict, deque
from config import DB_CONFIG

# ── Connection pool ───────────────────────────────────────────────────────────
# Predicting a league's upcoming fixtures used to open ~5 fresh Postgres
# connections per match (~100 per request). A pool reuses connections instead,
# which is the single biggest speed-up for the GET prediction/ranking endpoints.
_POOL = None

def _get_pool():
    global _POOL
    if _POOL is None:
        _POOL = psycopg2.pool.ThreadedConnectionPool(1, 20, **DB_CONFIG)
    return _POOL

def get_connection():
    """Borrow a connection from the pool (falls back to a direct connect)."""
    try:
        return _get_pool().getconn()
    except Exception:
        return psycopg2.connect(**DB_CONFIG)

def release_connection(conn):
    """Return a connection to the pool (closes it if the pool can't take it)."""
    try:
        _get_pool().putconn(conn)
    except Exception:
        try:
            conn.close()
        except Exception:
            pass


# =============================================================================
# ELO RATING ENGINE
# =============================================================================
ELO_DEFAULT = 1500.0
ELO_K       = 32.0     # update factor per match

# Pi-rating constants
PI_DEFAULT = 1.35      # global average goals per game
PI_ALPHA   = 0.20      # EMA smoothing factor


def _elo_expected(rating_a: float, rating_b: float) -> float:
    return 1.0 / (1.0 + 10 ** ((rating_b - rating_a) / 400.0))


def compute_elo_ratings(matches: list) -> dict:
    """
    Compute ELO ratings for all teams from a chronologically sorted list of matches.
    Returns {team_api_id: elo_float} snapshot AFTER all matches (for inference).
    """
    elo = defaultdict(lambda: ELO_DEFAULT)
    for m in matches:
        h = m["home_api_id"];  a = m["away_api_id"]
        hs = int(m["home_score"]); aws = int(m["away_score"])

        exp_h = _elo_expected(elo[h], elo[a])
        actual_h = 1.0 if hs > aws else (0.5 if hs == aws else 0.0)

        delta = ELO_K * (actual_h - exp_h)
        elo[h] += delta
        elo[a] -= delta
    return dict(elo)


def compute_pi_ratings(matches: list) -> dict:
    """
    Compute Pi-ratings (separate attack/defence EMA) from chronologically sorted matches.
    Returns {team_api_id: {'attack': float, 'defence': float}}.
    """
    pi_attack  = defaultdict(lambda: PI_DEFAULT)
    pi_defence = defaultdict(lambda: PI_DEFAULT)
    for m in matches:
        h  = m["home_api_id"]; a = m["away_api_id"]
        hg = int(m["home_score"]); ag = int(m["away_score"])
        pi_attack[h]  = (1 - PI_ALPHA) * pi_attack[h]  + PI_ALPHA * hg
        pi_defence[h] = (1 - PI_ALPHA) * pi_defence[h] + PI_ALPHA * ag
        pi_attack[a]  = (1 - PI_ALPHA) * pi_attack[a]  + PI_ALPHA * ag
        pi_defence[a] = (1 - PI_ALPHA) * pi_defence[a] + PI_ALPHA * hg
    return {tid: {"attack": pi_attack[tid], "defence": pi_defence[tid]}
            for tid in set(list(pi_attack.keys()) + list(pi_defence.keys()))}


def _elo_snapshot(elo_state: dict, home_id: int, away_id: int) -> dict:
    """Return ELO features from current state (before this match)."""
    h_elo = elo_state.get(home_id, ELO_DEFAULT)
    a_elo = elo_state.get(away_id, ELO_DEFAULT)
    return {
        "elo_home": round(h_elo, 1),
        "elo_away": round(a_elo, 1),
        "elo_diff": round(h_elo - a_elo, 1),
    }


# =============================================================================
# TEAM FORM — last N matches (used for inference via live API data)
# =============================================================================
def compute_team_form(team_api_id: int, before_date: str = None, n: int = 5) -> dict:
    """
    Compute a team's recent form from last `n` finished matches.
    NOTE: In the current DB (20-day window), this returns zeros for most teams.
          At inference time the Node.js layer injects live API form data.
    """
    conn = get_connection()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    if before_date:
        cur.execute("""
            SELECT m.home_score, m.away_score,
                   ht.api_id AS home_api_id, awt.api_id AS away_api_id
            FROM matches m
            JOIN teams ht  ON m.home_team_id = ht.id
            JOIN teams awt ON m.away_team_id = awt.id
            WHERE (ht.api_id = %s OR awt.api_id = %s)
              AND m.status_short = 'FT'
              AND m.home_score IS NOT NULL
              AND m.match_date < %s
            ORDER BY m.match_date DESC
            LIMIT %s
        """, (team_api_id, team_api_id, before_date, n))
    else:
        cur.execute("""
            SELECT m.home_score, m.away_score,
                   ht.api_id AS home_api_id, awt.api_id AS away_api_id
            FROM matches m
            JOIN teams ht  ON m.home_team_id = ht.id
            JOIN teams awt ON m.away_team_id = awt.id
            WHERE (ht.api_id = %s OR awt.api_id = %s)
              AND m.status_short = 'FT'
              AND m.home_score IS NOT NULL
            ORDER BY m.match_date DESC
            LIMIT %s
        """, (team_api_id, team_api_id, n))

    rows = cur.fetchall()
    cur.close(); release_connection(conn)

    wins = draws = losses = goals_for = goals_against = 0
    for r in rows:
        is_home = (r["home_api_id"] == team_api_id)
        gf = r["home_score"] if is_home else r["away_score"]
        ga = r["away_score"] if is_home else r["home_score"]
        if gf is None or ga is None: continue
        goals_for += gf; goals_against += ga
        if gf > ga:    wins += 1
        elif gf == ga: draws += 1
        else:          losses += 1

    total = max(wins + draws + losses, 1)
    return {
        "form_wins":          wins,
        "form_draws":         draws,
        "form_losses":        losses,
        "form_points":        wins * 3 + draws,
        "goals_scored_avg":   round(goals_for  / total, 3),
        "goals_conceded_avg": round(goals_against / total, 3),
        "goal_diff_avg":      round((goals_for - goals_against) / total, 3),
    }


# =============================================================================
# STANDINGS FEATURES — live standings table (best available for main leagues)
# =============================================================================
def get_standings_features(team_api_id: int, league_api_id: int = None) -> dict:
    """
    Pull the most recent standings row for a team from the standings table.
    Returns well-populated data for the 67 teams in standings;
    returns sensible defaults for all others.
    """
    conn = get_connection()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    if league_api_id:
        cur.execute("""
            SELECT s.rank, s.points, s.goals_diff, s.played, s.win,
                   s.draw, s.lose, s.goals_for, s.goals_against, s.form
            FROM standings s
            JOIN teams   t ON s.team_id   = t.id
            JOIN leagues l ON s.league_id = l.id
            WHERE t.api_id = %s AND l.api_id = %s
            ORDER BY s.updated_at DESC
            LIMIT 1
        """, (team_api_id, league_api_id))
    else:
        cur.execute("""
            SELECT s.rank, s.points, s.goals_diff, s.played, s.win,
                   s.draw, s.lose, s.goals_for, s.goals_against, s.form
            FROM standings s
            JOIN teams   t ON s.team_id   = t.id
            JOIN leagues l ON s.league_id = l.id
            WHERE t.api_id = %s
            ORDER BY s.updated_at DESC
            LIMIT 1
        """, (team_api_id,))

    row = cur.fetchone()
    cur.close(); release_connection(conn)

    if not row:
        return {
            "rank": 15, "points": 20, "goal_diff": 0, "played": 20,
            "win_rate": 0.33, "draw_rate": 0.33, "loss_rate": 0.34,
            "goals_for_avg": 1.2, "goals_against_avg": 1.2, "form_score": 5,
            "has_standings": 0,
        }

    played = max(row["played"], 1)
    form_str   = row["form"] or ""
    form_score = sum({"W": 3, "D": 1, "L": 0}.get(c, 0) for c in form_str[-5:])

    return {
        "rank":               row["rank"] or 15,
        "points":             row["points"] or 0,
        "goal_diff":          row["goals_diff"] or 0,
        "played":             row["played"] or 0,
        "win_rate":           round((row["win"] or 0) / played, 3),
        "draw_rate":          round((row["draw"] or 0) / played, 3),
        "loss_rate":          round((row["lose"] or 0) / played, 3),
        "goals_for_avg":      round((row["goals_for"] or 0) / played, 3),
        "goals_against_avg":  round((row["goals_against"] or 0) / played, 3),
        "form_score":         form_score,
        "has_standings":      1,
    }


# =============================================================================
# HEAD-TO-HEAD FEATURES
# =============================================================================
def compute_h2h(home_api_id: int, away_api_id: int, n: int = 10,
                before_date: str = None) -> dict:
    """
    Historical head-to-head stats.
    before_date: ISO string — prevents temporal leakage during training.
    """
    conn = get_connection()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    if before_date:
        cur.execute("""
            SELECT m.home_score, m.away_score, ht.api_id AS home_api_id
            FROM matches m
            JOIN teams ht  ON m.home_team_id = ht.id
            JOIN teams awt ON m.away_team_id = awt.id
            WHERE ((ht.api_id = %s AND awt.api_id = %s)
                OR (ht.api_id = %s AND awt.api_id = %s))
              AND m.status_short = 'FT'
              AND m.home_score IS NOT NULL
              AND m.match_date < %s
            ORDER BY m.match_date DESC
            LIMIT %s
        """, (home_api_id, away_api_id, away_api_id, home_api_id, before_date, n))
    else:
        cur.execute("""
            SELECT m.home_score, m.away_score, ht.api_id AS home_api_id
            FROM matches m
            JOIN teams ht  ON m.home_team_id = ht.id
            JOIN teams awt ON m.away_team_id = awt.id
            WHERE ((ht.api_id = %s AND awt.api_id = %s)
                OR (ht.api_id = %s AND awt.api_id = %s))
              AND m.status_short = 'FT'
              AND m.home_score IS NOT NULL
            ORDER BY m.match_date DESC
            LIMIT %s
        """, (home_api_id, away_api_id, away_api_id, home_api_id, n))

    rows = cur.fetchall()
    cur.close(); release_connection(conn)

    h2h_home_wins = h2h_draws = h2h_away_wins = 0
    for r in rows:
        hs = r["home_score"]; aws = r["away_score"]
        if r["home_api_id"] == home_api_id:
            if hs > aws:    h2h_home_wins += 1
            elif hs == aws: h2h_draws += 1
            else:           h2h_away_wins += 1
        else:
            if hs > aws:    h2h_away_wins += 1
            elif hs == aws: h2h_draws += 1
            else:           h2h_home_wins += 1

    total = h2h_home_wins + h2h_draws + h2h_away_wins
    denom = max(total, 1)
    return {
        "h2h_home_wins":  h2h_home_wins,
        "h2h_draws":      h2h_draws,
        "h2h_away_wins":  h2h_away_wins,
        "h2h_total":      total,
        "h2h_home_rate":  round(h2h_home_wins / denom, 3),
        "h2h_draw_rate":  round(h2h_draws      / denom, 3),
        "h2h_away_rate":  round(h2h_away_wins  / denom, 3),
    }


# =============================================================================
# BUILD MATCH TRAINING DATASET
# =============================================================================
def build_match_dataset() -> pd.DataFrame:
    """
    Build a labelled training dataset for match outcome prediction.
    Label: 0 = Home Win, 1 = Draw, 2 = Away Win

    Feature strategy (informed by data audit):
      - ELO ratings: computed in-memory from all match results (works even with
        1 match/team since it propagates signal through win/loss chains)
      - Standings: live standings table (populated for ~67 main-league teams;
        returns sensible defaults for others — differentials stay near 0)
      - Form: DB query with before_date (mostly 0 for current sparse DB, but
        non-zero for teams with history and for live-API inference)
      - H2H: DB query with before_date (temporal-correct)
      - has_standings_data: binary flag — lets model learn "I have real data here"
    """
    conn = get_connection()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    cur.execute("""
        SELECT m.id, m.match_date,
               m.home_score, m.away_score,
               ht.api_id  AS home_api_id,
               awt.api_id AS away_api_id,
               COALESCE(l.api_id, 0) AS league_api_id
        FROM matches m
        JOIN teams  ht  ON m.home_team_id = ht.id
        JOIN teams  awt ON m.away_team_id = awt.id
        LEFT JOIN leagues l ON m.league_id = l.id
        WHERE m.home_score IS NOT NULL
          AND m.away_score IS NOT NULL
          AND m.status_short IN ('FT', 'AET', 'PEN')
        ORDER BY m.match_date ASC
    """)
    matches = cur.fetchall()
    cur.close(); release_connection(conn)

    # --- ELO running state (updated AFTER each match) ---
    elo_state = defaultdict(lambda: ELO_DEFAULT)

    records = []
    for match in matches:
        date_str = str(match["match_date"])[:10]
        hid      = match["home_api_id"]
        aid      = match["away_api_id"]
        lid      = match["league_api_id"] if match["league_api_id"] else None
        hs       = int(match["home_score"])
        aws      = int(match["away_score"])

        # ── ELO snapshot BEFORE this match ──────────────────────────────────
        elo = _elo_snapshot(elo_state, hid, aid)

        # ── Form (before_date — temporal; mostly 0 in current sparse DB) ───
        home_form = compute_team_form(hid, before_date=date_str, n=5)
        away_form = compute_team_form(aid, before_date=date_str, n=5)

        # ── Standings (live table — best available signal for main leagues) ─
        home_std  = get_standings_features(hid, lid)
        away_std  = get_standings_features(aid, lid)

        # ── H2H (temporal) ───────────────────────────────────────────────────
        h2h = compute_h2h(hid, aid, n=10, before_date=date_str)

        # Label
        if hs > aws:    label = 0
        elif hs == aws: label = 1
        else:           label = 2

        records.append({
            # ELO — primary discriminative signal
            "elo_home":   elo["elo_home"],
            "elo_away":   elo["elo_away"],
            "elo_diff":   elo["elo_diff"],

            # Form
            "home_form_wins":          home_form["form_wins"],
            "home_form_draws":         home_form["form_draws"],
            "home_form_losses":        home_form["form_losses"],
            "home_form_points":        home_form["form_points"],
            "home_goals_scored_avg":   home_form["goals_scored_avg"],
            "home_goals_conceded_avg": home_form["goals_conceded_avg"],
            "home_goal_diff_avg":      home_form["goal_diff_avg"],

            # Standings (home)
            "home_rank":       home_std["rank"],
            "home_points":     home_std["points"],
            "home_goal_diff":  home_std["goal_diff"],
            "home_win_rate":   home_std["win_rate"],
            "home_form_score": home_std["form_score"],

            # Form (away)
            "away_form_wins":          away_form["form_wins"],
            "away_form_draws":         away_form["form_draws"],
            "away_form_losses":        away_form["form_losses"],
            "away_form_points":        away_form["form_points"],
            "away_goals_scored_avg":   away_form["goals_scored_avg"],
            "away_goals_conceded_avg": away_form["goals_conceded_avg"],
            "away_goal_diff_avg":      away_form["goal_diff_avg"],

            # Standings (away)
            "away_rank":       away_std["rank"],
            "away_points":     away_std["points"],
            "away_goal_diff":  away_std["goal_diff"],
            "away_win_rate":   away_std["win_rate"],
            "away_form_score": away_std["form_score"],

            # Differentials (key signals for tree/linear models)
            "rank_diff":        home_std["rank"]          - away_std["rank"],
            "points_diff":      home_std["points"]        - away_std["points"],
            "form_points_diff": home_form["form_points"]  - away_form["form_points"],
            "goal_diff_diff":   home_std["goal_diff"]     - away_std["goal_diff"],

            # H2H
            "h2h_home_rate": h2h["h2h_home_rate"],
            "h2h_draw_rate": h2h["h2h_draw_rate"],
            "h2h_away_rate": h2h["h2h_away_rate"],
            "h2h_total":     h2h["h2h_total"],

            # Data quality flag — 1 if at least one team has real standings
            "has_standings_data": max(home_std["has_standings"],
                                      away_std["has_standings"]),

            "outcome": label,
        })

        # ── Update ELO AFTER snapshot ────────────────────────────────────────
        exp_h = _elo_expected(elo_state[hid], elo_state[aid])
        actual_h = 1.0 if hs > aws else (0.5 if hs == aws else 0.0)
        delta = ELO_K * (actual_h - exp_h)
        elo_state[hid] += delta
        elo_state[aid] -= delta

    return pd.DataFrame(records)


# =============================================================================
# BUILD PLAYER RATING DATASET
# =============================================================================
def build_player_dataset() -> pd.DataFrame:
    rows = []
    try:
        conn = get_connection()
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute("""
            SELECT ps.*, p.position
            FROM player_statistics ps
            JOIN players p ON ps.player_id = p.id
            WHERE ps.rating IS NOT NULL AND ps.appearances > 0
        """)
        rows = cur.fetchall()
        cur.close(); release_connection(conn)
    except Exception:
        pass  # DB unavailable — fall through to synthetic data

    if len(rows) >= 200:
        records = []
        for r in rows:
            apps      = max(r["appearances"], 1)
            goals     = r["goals"] or 0
            assists   = r["assists"] or 0
            shots_on  = r["shots_on"] or 0
            shots_tot = r.get("shots_total") or max(shots_on, 1)
            records.append({
                "position_code":           _encode_position(r["position"]),
                "goals_per_game":          round(goals / apps, 3),
                "assists_per_game":        round(assists / apps, 3),
                "goals_plus_assists_pg":   round((goals + assists) / apps, 3),
                "shots_on_per_game":       round(shots_on / apps, 3),
                "shots_conversion_rate":   round(goals / max(shots_on, 1), 3),
                "key_passes_per_game":     round((r["passes_key"] or 0) / apps, 3),
                "pass_accuracy":           float(r["passes_accuracy"] or 70),
                "tackles_per_game":        round((r["tackles_total"] or 0) / apps, 3),
                "dribbles_per_game":       round((r["dribbles_success"] or 0) / apps, 3),
                "yellow_cards_per_game":   round((r["yellow_cards"] or 0) / apps, 3),
                "red_cards_per_game":      round((r["red_cards"] or 0) / apps, 3),
                "minutes_per_game":        round((r["minutes"] or 70) / apps, 1),
                "rating":                  float(r["rating"]),
            })
        return pd.DataFrame(records)

    return _generate_synthetic_player_data(n=8000)


def _encode_position(pos: str) -> int:
    if not pos: return 2
    p = pos.upper()
    if "G" in p: return 0
    if "D" in p: return 1
    if "M" in p: return 2
    return 3


def _generate_synthetic_player_data(n: int = 8000) -> pd.DataFrame:
    """
    Synthetic player data — improved v2.

    Position distribution (realistic):
        40% defenders (1), 25% midfielders (2), 25% attackers (3), 10% goalkeepers (0)

    Position-specific rating formulas:
        Attackers  (3): goals×10 + assists×6 + shots_conv×15 + key_passes×3
        Midfielders(2): key_passes×8 + assists×7 + pass_acc/10 + tackles×4 + goals×6
        Defenders  (1): tackles×8 + pass_acc/8 + yellow_cards×(−4) + dribbles×3
        Goalkeepers(0): rule-based (pass accuracy dominates for GK)

    After formula, ratings are normalized WITHIN each position group to
    the 6.0–9.5 scale so position_code cannot dominate feature importance.
    """
    np.random.seed(42)
    # Real-world position distribution: 40% DEF, 25% MID, 25% ATT, 10% GK
    positions = np.random.choice([0, 1, 2, 3], n, p=[0.10, 0.40, 0.25, 0.25])

    goals_per_game    = np.where(positions == 3, np.random.beta(2, 8, n) * 1.2,
                        np.where(positions == 2, np.random.beta(1, 12, n) * 0.6,
                        np.where(positions == 1, np.random.beta(1, 30, n) * 0.15,
                                 np.zeros(n))))
    assists_per_game  = np.where(positions == 3, np.random.beta(1.5, 9, n) * 0.8,
                        np.where(positions == 2, np.random.beta(2, 8, n) * 0.9,
                                 np.random.beta(1, 15, n) * 0.3))
    shots_on_per_game = np.clip(
        goals_per_game * np.random.uniform(3, 6, n) + np.random.exponential(0.3, n),
        0, 6,
    )
    key_passes_per_game = np.where(positions == 2, np.random.beta(2, 5, n) * 3.0,
                          np.where(positions == 3, np.random.beta(1.5, 6, n) * 2.0,
                                   np.random.beta(1, 8, n) * 1.0))
    pass_accuracy     = np.clip(
                        np.where(positions == 0, np.random.normal(72, 6, n),
                        np.where(positions == 1, np.random.normal(80, 7, n),
                        np.where(positions == 2, np.random.normal(83, 6, n),
                                 np.random.normal(75, 8, n)))), 40, 98)
    tackles_per_game  = np.where(positions == 1, np.random.beta(2, 4, n) * 4.0,
                        np.where(positions == 2, np.random.beta(1.5, 5, n) * 3.0,
                                 np.random.beta(1, 8, n) * 1.5))
    dribbles_per_game = np.where(positions == 3, np.random.beta(2, 4, n) * 3.0,
                        np.where(positions == 2, np.random.beta(1.5, 5, n) * 2.0,
                                 np.random.beta(1, 8, n) * 0.8))
    yellow_per_game   = np.clip(np.random.exponential(0.12, n), 0, 0.8)
    red_per_game      = np.clip(np.random.exponential(0.015, n), 0, 0.2)
    minutes_per_game  = np.clip(np.random.normal(75, 18, n), 20, 95)

    shots_conversion = np.where(
        shots_on_per_game > 0,
        np.clip(goals_per_game / np.maximum(shots_on_per_game, 0.01), 0, 1),
        0.0,
    )

    # ── Position-specific rating formulas ────────────────────────────────────
    raw = np.zeros(n)

    # Attackers (3): goals×10 + assists×6 + shots_conv×15 + key_passes×3
    mask3 = positions == 3
    raw[mask3] = (goals_per_game[mask3] * 10 +
                  assists_per_game[mask3] * 6 +
                  shots_conversion[mask3] * 15 +
                  key_passes_per_game[mask3] * 3)

    # Midfielders (2): key_passes×8 + assists×7 + pass_acc/10 + tackles×4 + goals×6
    mask2 = positions == 2
    raw[mask2] = (key_passes_per_game[mask2] * 8 +
                  assists_per_game[mask2] * 7 +
                  pass_accuracy[mask2] / 10.0 +
                  tackles_per_game[mask2] * 4 +
                  goals_per_game[mask2] * 6)

    # Defenders (1): tackles×8 + pass_acc/8 + yellow_cards×(−4) + dribbles×3
    mask1 = positions == 1
    raw[mask1] = (tackles_per_game[mask1] * 8 +
                  pass_accuracy[mask1] / 8.0 +
                  yellow_per_game[mask1] * (-4) +
                  dribbles_per_game[mask1] * 3)

    # Goalkeepers (0): rule-based — pass accuracy is the main proxy for GK quality
    mask0 = positions == 0
    raw[mask0] = (pass_accuracy[mask0] / 8.0 +
                  tackles_per_game[mask0] * 2.0 -
                  yellow_per_game[mask0] * 2.0)

    # ── Within-position normalization → rating scale 6.0–9.5 ─────────────────
    rating = np.zeros(n)
    for pos in [0, 1, 2, 3]:
        mask = positions == pos
        if mask.sum() > 0:
            pos_raw = raw[mask]
            r_min, r_max = pos_raw.min(), pos_raw.max()
            # Map [r_min, r_max] → [6.0, 9.5]  (range = 3.5)
            rating[mask] = 6.0 + (pos_raw - r_min) / (r_max - r_min + 1e-9) * 3.5

    # Add small Gaussian noise to simulate real-world rating variance
    rating = np.clip(rating + np.random.normal(0, 0.20, n), 6.0, 9.5)

    return pd.DataFrame({
        "position_code":           positions,
        "goals_per_game":          np.round(goals_per_game, 3),
        "assists_per_game":        np.round(assists_per_game, 3),
        "goals_plus_assists_pg":   np.round(goals_per_game + assists_per_game, 3),
        "shots_on_per_game":       np.round(shots_on_per_game, 3),
        "shots_conversion_rate":   np.round(shots_conversion, 3),
        "key_passes_per_game":     np.round(key_passes_per_game, 3),
        "pass_accuracy":           np.round(pass_accuracy, 1),
        "tackles_per_game":        np.round(tackles_per_game, 3),
        "dribbles_per_game":       np.round(dribbles_per_game, 3),
        "yellow_cards_per_game":   np.round(yellow_per_game, 3),
        "red_cards_per_game":      np.round(red_per_game, 3),
        "minutes_per_game":        np.round(minutes_per_game, 1),
        "rating":                  np.round(rating, 2),
    })


# =============================================================================
# TEAM STRENGTH (rule-based, no training needed)
# =============================================================================
def get_team_strength_features(team_api_id: int) -> dict:
    form = compute_team_form(team_api_id, n=10)
    std  = get_standings_features(team_api_id)
    if form["form_points"] == 0 and std.get("form_score", 0) > 0:
        form["form_points"] = std["form_score"]
    if form["goals_scored_avg"] == 0 and std.get("goals_for_avg", 0) > 0:
        form["goals_scored_avg"]   = std["goals_for_avg"]
        form["goals_conceded_avg"] = std.get("goals_against_avg", 1.0)
    return {**form, **std, "team_api_id": team_api_id}


# =============================================================================
# MATCH PREDICTION FEATURES (inference — used by Python service)
# =============================================================================
import time as _time
_ratings_cache: dict = {}   # {'elo': {team_id: float}, 'pi': {team_id: {'attack', 'defence'}}}
_ratings_cache_ts: float = 0.0
_ELO_TTL: float = 300.0  # recompute at most once every 5 minutes


def _get_current_ratings() -> dict:
    """Return cached Elo + Pi ratings, recomputing only when stale (>5 min)."""
    global _ratings_cache, _ratings_cache_ts
    if _ratings_cache and (_time.time() - _ratings_cache_ts) < _ELO_TTL:
        return _ratings_cache
    try:
        conn = get_connection()
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute("""
            SELECT m.home_score, m.away_score,
                   ht.api_id AS home_api_id, awt.api_id AS away_api_id
            FROM matches m
            JOIN teams ht  ON m.home_team_id = ht.id
            JOIN teams awt ON m.away_team_id = awt.id
            WHERE m.status_short IN ('FT','AET','PEN') AND m.home_score IS NOT NULL
            ORDER BY m.match_date ASC
        """)
        all_matches = cur.fetchall()
        cur.close(); release_connection(conn)
        _ratings_cache = {
            "elo": compute_elo_ratings(all_matches),
            "pi":  compute_pi_ratings(all_matches),
        }
        _ratings_cache_ts = _time.time()
    except Exception:
        pass  # keep stale cache if DB unavailable
    return _ratings_cache


def _get_current_elo() -> dict:
    """Backward-compatible wrapper."""
    return _get_current_ratings().get("elo", {})


def get_match_prediction_features(home_api_id: int, away_api_id: int,
                                   league_api_id: int = None) -> dict:
    """Build 35-feature inference vector for a single upcoming match."""
    home_form = compute_team_form(home_api_id)
    away_form = compute_team_form(away_api_id)
    home_std  = get_standings_features(home_api_id, league_api_id)
    away_std  = get_standings_features(away_api_id, league_api_id)
    h2h       = compute_h2h(home_api_id, away_api_id)

    ratings     = _get_current_ratings()
    current_elo = ratings.get("elo", {})
    current_pi  = ratings.get("pi", {})

    h_elo = current_elo.get(home_api_id, ELO_DEFAULT)
    a_elo = current_elo.get(away_api_id, ELO_DEFAULT)

    h_pi_data = current_pi.get(home_api_id, {"attack": PI_DEFAULT, "defence": PI_DEFAULT})
    a_pi_data = current_pi.get(away_api_id, {"attack": PI_DEFAULT, "defence": PI_DEFAULT})
    pi_h = h_pi_data["attack"] - a_pi_data["defence"]
    pi_a = a_pi_data["attack"] - h_pi_data["defence"]

    return {
        "elo_home":   round(h_elo, 1),
        "elo_away":   round(a_elo, 1),
        "elo_diff":   round(h_elo - a_elo, 1),

        "home_form_wins":          home_form["form_wins"],
        "home_form_draws":         home_form["form_draws"],
        "home_form_losses":        home_form["form_losses"],
        "home_form_points":        home_form["form_points"],
        "home_goals_scored_avg":   home_form["goals_scored_avg"],
        "home_goals_conceded_avg": home_form["goals_conceded_avg"],
        "home_goal_diff_avg":      home_form["goal_diff_avg"],
        "home_rank":               home_std["rank"],
        "home_points":             home_std["points"],
        "home_goal_diff":          home_std["goal_diff"],
        "home_win_rate":           home_std["win_rate"],
        "home_form_score":         home_std["form_score"],

        "away_form_wins":          away_form["form_wins"],
        "away_form_draws":         away_form["form_draws"],
        "away_form_losses":        away_form["form_losses"],
        "away_form_points":        away_form["form_points"],
        "away_goals_scored_avg":   away_form["goals_scored_avg"],
        "away_goals_conceded_avg": away_form["goals_conceded_avg"],
        "away_goal_diff_avg":      away_form["goal_diff_avg"],
        "away_rank":               away_std["rank"],
        "away_points":             away_std["points"],
        "away_goal_diff":          away_std["goal_diff"],
        "away_win_rate":           away_std["win_rate"],
        "away_form_score":         away_std["form_score"],

        "rank_diff":        home_std["rank"]         - away_std["rank"],
        "points_diff":      home_std["points"]       - away_std["points"],
        "form_points_diff": home_form["form_points"] - away_form["form_points"],
        "goal_diff_diff":   home_std["goal_diff"]    - away_std["goal_diff"],

        "h2h_home_rate": h2h["h2h_home_rate"],
        "h2h_draw_rate": h2h["h2h_draw_rate"],
        "h2h_away_rate": h2h["h2h_away_rate"],
        "h2h_total":     h2h["h2h_total"],

        "has_standings_data": max(home_std["has_standings"], away_std["has_standings"]),

        # ── Derived signal features (must match MATCH_FEATURES in train_models.py) ──
        "home_pts_per_game":    round(home_form["form_points"] / max(home_form["form_wins"] + home_form["form_draws"] + home_form["form_losses"], 1), 3),
        "away_pts_per_game":    round(away_form["form_points"] / max(away_form["form_wins"] + away_form["form_draws"] + away_form["form_losses"], 1), 3),
        "pts_per_game_diff":    round(home_form["form_points"] / max(home_form["form_wins"] + home_form["form_draws"] + home_form["form_losses"], 1)
                                     - away_form["form_points"] / max(away_form["form_wins"] + away_form["form_draws"] + away_form["form_losses"], 1), 3),
        "home_attack_pressure": round(home_form["goals_scored_avg"] / max(home_form["goals_conceded_avg"], 0.5), 3),
        "away_attack_pressure": round(away_form["goals_scored_avg"] / max(away_form["goals_conceded_avg"], 0.5), 3),
        "attack_pressure_diff": round(home_form["goals_scored_avg"] / max(home_form["goals_conceded_avg"], 0.5)
                                     - away_form["goals_scored_avg"] / max(away_form["goals_conceded_avg"], 0.5), 3),
        "draw_likelihood":      round(1.0 / (1.0 + abs(h_elo - a_elo) / 100.0), 4),
        "elo_gap":              round(abs(h_elo - a_elo), 1),

        # Derived odds features (use neutral probs if no live odds available)
        "log_odds_ratio":    0.0,   # overridden by Node.js layer when odds available
        "is_home_fav":       1 if h_elo > a_elo else 0,
        "favorite_strength": 0.0,
        "draw_mkt_signal":   0.0,
        "odds_home_edge":    0.0,

        # League identity (defaults — overridden by Node.js layer per match)
        "league_id":            0,
        "league_draw_rate":     0.27,
        "league_home_win_rate": 0.45,

        # Pi-ratings (attack/defence EMA, computed from DB match history)
        "pi_home": round(pi_h, 3),
        "pi_away": round(pi_a, 3),
        "pi_diff": round(pi_h - pi_a, 3),

        # xG rolling windows (3/10) — fallback to single-window approx at inference;
        # properly populated from historical CSV during training
        "home_xg_r3":  0.0, "away_xg_r3":  0.0, "xg_diff_r3":  0.0,
        "home_xg_r10": 0.0, "away_xg_r10": 0.0, "xg_diff_r10": 0.0,
    }
