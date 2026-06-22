"""
Graph Neural Network for Team Strength
Models the league as a directed graph — beating a strong team propagates
to your own rating through message passing (transitive strength).

Architecture: 2-layer GraphSAGE (mean aggregation) implemented in pure PyTorch.
No PyTorch Geometric required.

Integration:
  - For each (league, season), train a GNN on all finished matches
  - Extract per-team embeddings (8-dim)
  - 'Last season GNN strength' becomes a feature for current-season predictions
  - New features: home_gnn_str, away_gnn_str, gnn_diff
"""

import os
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from collections import defaultdict

SAVE_DIR = os.path.join(os.path.dirname(__file__), "..", "saved_models")


class GraphSAGE(nn.Module):
    """2-layer GraphSAGE with mean aggregation — no external graph library needed."""

    def __init__(self, in_dim: int, hidden: int = 32, out_dim: int = 8, dropout: float = 0.2):
        super().__init__()
        # Layer 1: concat(self, mean_neigh) → hidden
        self.fc1_self  = nn.Linear(in_dim,  hidden, bias=False)
        self.fc1_neigh = nn.Linear(in_dim,  hidden, bias=False)
        self.bn1       = nn.BatchNorm1d(hidden)
        # Layer 2: concat(self, mean_neigh) → out_dim
        self.fc2_self  = nn.Linear(hidden, out_dim, bias=False)
        self.fc2_neigh = nn.Linear(hidden, out_dim, bias=False)
        self.bn2       = nn.BatchNorm1d(out_dim)
        self.drop      = nn.Dropout(dropout)
        self.act       = nn.GELU()

    def _sage_layer(self, x, adj_norm, fc_self, fc_neigh, bn):
        # x: (N, d)  adj_norm: (N, N) row-normalised adjacency
        agg  = adj_norm @ x               # mean neighbourhood aggregate
        h    = fc_self(x) + fc_neigh(agg)
        h    = bn(h)
        return self.act(h)

    def forward(self, x: torch.Tensor, adj_norm: torch.Tensor) -> torch.Tensor:
        h = self.drop(self._sage_layer(x, adj_norm, self.fc1_self, self.fc1_neigh, self.bn1))
        h = self._sage_layer(h, adj_norm, self.fc2_self, self.fc2_neigh, self.bn2)
        # No L2 norm — keep raw magnitudes so stronger teams have larger norms
        # (L2 would force every embedding to norm=1.0, making all strengths identical)
        return h


class GNNPredictor(nn.Module):
    """Predict match outcome from two team embeddings."""
    def __init__(self, emb_dim: int = 8):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(emb_dim * 2, 32), nn.GELU(), nn.Dropout(0.2),
            nn.Linear(32, 3),
        )

    def forward(self, h_home: torch.Tensor, h_away: torch.Tensor) -> torch.Tensor:
        return self.net(torch.cat([h_home, h_away], dim=1))


# ──────────────────────────────────────────────────────────────────────────────
# Build graph from match list
# ──────────────────────────────────────────────────────────────────────────────

def build_graph(matches: list, team_to_idx: dict) -> tuple:
    """
    Build adjacency and edge weight matrices from a list of match dicts.
    Each match: {'home': str, 'away': str, 'outcome': int(0=H,1=D,2=A),
                 'home_goals': int, 'away_goals': int,
                 'home_xg': float, 'away_xg': float}

    Returns:
        adj     (N×N float32) — weighted directed adjacency (row=source, col=target)
        node_features (N×F float32)
    """
    N = len(team_to_idx)
    adj = np.zeros((N, N), dtype=np.float32)

    # Accumulators for node features
    goals_for  = np.zeros(N, dtype=np.float32)
    goals_ag   = np.zeros(N, dtype=np.float32)
    xg_for     = np.zeros(N, dtype=np.float32)
    xg_ag      = np.zeros(N, dtype=np.float32)
    wins       = np.zeros(N, dtype=np.float32)
    n_matches  = np.zeros(N, dtype=np.float32)

    for m in matches:
        h = team_to_idx.get(m["home"], -1)
        a = team_to_idx.get(m["away"], -1)
        if h < 0 or a < 0:
            continue

        hg = float(m.get("home_goals", 1))
        ag = float(m.get("away_goals", 1))
        hxg = float(m.get("home_xg", hg))
        axg = float(m.get("away_xg", ag))
        outcome = int(m.get("outcome", 0))

        # Edge weight = goal margin (min 0.1)
        weight = max(abs(hg - ag), 0.1)
        if outcome == 0:   # Home win: edge home→away
            adj[h, a] += weight
            wins[h] += 1.0
        elif outcome == 2: # Away win: edge away→home
            adj[a, h] += weight
            wins[a] += 1.0
        else:              # Draw: bidirectional with half weight
            adj[h, a] += weight * 0.5
            adj[a, h] += weight * 0.5

        goals_for[h] += hg;  goals_ag[h] += ag
        goals_for[a] += ag;  goals_ag[a] += hg
        xg_for[h]    += hxg; xg_ag[h]   += axg
        xg_for[a]    += axg; xg_ag[a]   += hxg
        n_matches[h] += 1.0; n_matches[a] += 1.0

    n_safe = np.maximum(n_matches, 1)
    # Node features: [win_rate, goals_for_avg, goals_ag_avg, xg_for_avg, xg_ag_avg, n_matches_norm]
    node_feats = np.stack([
        wins / n_safe,
        goals_for / n_safe,
        goals_ag  / n_safe,
        xg_for    / n_safe,
        xg_ag     / n_safe,
        n_matches / 38.0,   # normalised by max league games
    ], axis=1).astype(np.float32)

    # Row-normalise adjacency (add self-loop for stability)
    np.fill_diagonal(adj, 1.0)
    row_sum = adj.sum(axis=1, keepdims=True).clip(min=1e-6)
    adj_norm = adj / row_sum

    return adj_norm, node_feats


# ──────────────────────────────────────────────────────────────────────────────
# Training
# ──────────────────────────────────────────────────────────────────────────────

def train_gnn_for_season(matches: list, team_to_idx: dict,
                          epochs: int = 200, lr: float = 5e-3,
                          patience: int = 20) -> np.ndarray:
    """
    Train GNN+predictor on one league-season.
    Returns (N, 8) team embeddings array.
    """
    N = len(team_to_idx)
    if N < 4 or len(matches) < 10:
        return np.zeros((N, 8), dtype=np.float32)

    adj_norm, node_feats = build_graph(matches, team_to_idx)
    adj_t  = torch.FloatTensor(adj_norm)
    feat_t = torch.FloatTensor(node_feats)

    idx_to_team = {v: k for k, v in team_to_idx.items()}
    home_idx = torch.LongTensor([team_to_idx.get(m["home"], 0) for m in matches])
    away_idx = torch.LongTensor([team_to_idx.get(m["away"], 0) for m in matches])
    labels   = torch.LongTensor([int(m["outcome"]) for m in matches])

    gnn  = GraphSAGE(in_dim=node_feats.shape[1], hidden=32, out_dim=8)
    pred = GNNPredictor(emb_dim=8)

    opt   = optim.Adam(list(gnn.parameters()) + list(pred.parameters()), lr=lr, weight_decay=1e-4)
    crit  = nn.CrossEntropyLoss()
    sched = optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)

    best_loss = float("inf")
    best_embs = None
    wait = 0

    for epoch in range(epochs):
        gnn.train(); pred.train()
        embs   = gnn(feat_t, adj_t)
        logits = pred(embs[home_idx], embs[away_idx])
        loss   = crit(logits, labels)

        opt.zero_grad(); loss.backward(); opt.step(); sched.step()

        val_loss = loss.item()
        if val_loss < best_loss - 1e-4:
            best_loss = val_loss
            best_embs = embs.detach().numpy().copy()
            wait = 0
        else:
            wait += 1
            if wait >= patience:
                break

    return best_embs if best_embs is not None else embs.detach().numpy()


# ──────────────────────────────────────────────────────────────────────────────
# Build GNN features for the entire historical CSV
# ──────────────────────────────────────────────────────────────────────────────

def build_gnn_features(df) -> dict:
    """
    For each match in df, compute GNN team strength features using
    all completed matches in the same league-season that came BEFORE
    this match date.

    Returns a dict: {df_index → {'home_gnn_str': float, 'away_gnn_str': float, 'gnn_diff': float}}
    """
    import pandas as pd
    df = df.copy().sort_values("date").reset_index(drop=True)

    results = {}
    # Group by league_id + season
    for (lid, season), grp in df.groupby(["league_id", "season"]):
        grp = grp.sort_values("date")
        teams = sorted(set(grp["home"].tolist() + grp["away"].tolist()))
        team_to_idx = {t: i for i, t in enumerate(teams)}
        N = len(teams)

        match_list = []  # accumulates as we go
        embs = np.zeros((N, 8), dtype=np.float32)  # default embeddings

        for _, row in grp.iterrows():
            orig_idx = row.name

            # Snapshot embeddings BEFORE adding this match
            home_i = team_to_idx.get(str(row["home"]), 0)
            away_i = team_to_idx.get(str(row["away"]), 0)
            h_emb  = embs[home_i]
            a_emb  = embs[away_i]
            # Scalar summary: L2 norm of each embedding (strength), diff
            h_str = float(np.linalg.norm(h_emb))
            a_str = float(np.linalg.norm(a_emb))
            results[orig_idx] = {
                "home_gnn_str": round(h_str, 4),
                "away_gnn_str": round(a_str, 4),
                "gnn_diff":     round(h_str - a_str, 4),
            }

            # Update match list and retrain GNN at key season checkpoints
            # Retrain at matchdays 10, 20, 30, 38 (not every 5 — too slow)
            m = {
                "home": str(row["home"]), "away": str(row["away"]),
                "outcome": int(row["outcome"]),
                "home_goals": float(row.get("home_goals_scored_avg", 1)),
                "away_goals": float(row.get("away_goals_scored_avg", 1)),
                "home_xg": float(row.get("home_xg_approx", 1)),
                "away_xg": float(row.get("away_xg_approx", 1)),
            }
            match_list.append(m)

            # Retrain at checkpoints: first 10, then every 15 matches
            n = len(match_list)
            if n == 10 or (n > 10 and (n - 10) % 15 == 0):
                embs = train_gnn_for_season(match_list, team_to_idx, epochs=60, patience=8)

    return results


def compute_live_gnn(current_season_matches: list, home_team: str, away_team: str) -> dict:
    """
    Compute GNN embeddings from the current season's matches and return features
    for a specific home/away matchup. Used at inference time.
    """
    if not current_season_matches:
        return {"home_gnn_str": 0.0, "away_gnn_str": 0.0, "gnn_diff": 0.0}

    teams = sorted(set(m["home"] for m in current_season_matches) |
                   set(m["away"] for m in current_season_matches) |
                   {home_team, away_team})
    team_to_idx = {t: i for i, t in enumerate(teams)}

    embs = train_gnn_for_season(current_season_matches, team_to_idx, epochs=80, patience=10)

    h_i  = team_to_idx.get(home_team, 0)
    a_i  = team_to_idx.get(away_team, 0)
    h_str = float(np.linalg.norm(embs[h_i]))
    a_str = float(np.linalg.norm(embs[a_i]))
    return {
        "home_gnn_str": round(h_str, 4),
        "away_gnn_str": round(a_str, 4),
        "gnn_diff":     round(h_str - a_str, 4),
    }
