"""
Transformer Sequence Model for Team Form
Self-attention over the last N matches — learns which past matches are most
*relevant* to predicting the next one, not just recent ones.

A team's last 3 matches against top opposition matter more before a big game
than 3 wins against relegated sides.

Architecture:
  - 10-match sequence per team, each match as an 8-feature vector
  - [CLS] token prepended, 2-layer Transformer encoder, 4 attention heads
  - [CLS] output → 8-dim team form embedding
  - home_embedding and away_embedding concatenated → prediction

Integration:
  - New features: home_transformer_form, away_transformer_form, transformer_diff
"""

import os
import math
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset

SAVE_PATH = os.path.join(os.path.dirname(__file__), "..", "saved_models", "match_transformer.pt")

# ── Feature encoding per match (8 features) ──────────────────────────────────
# [result_norm, gf, ga, xg_for, xg_against, was_home, rest_days_norm, elo_diff_norm]
SEQ_FEATURES = 8
SEQ_LEN      = 10   # last N matches

# ── Model ─────────────────────────────────────────────────────────────────────

class MatchTransformer(nn.Module):
    """
    Processes a sequence of past matches per team using Transformer self-attention.
    Two independent encoders (home team history + away team history).
    Prediction head: concat the two [CLS] outputs → 3-class logit.
    """

    def __init__(self, seq_features: int = SEQ_FEATURES, seq_len: int = SEQ_LEN,
                 d_model: int = 64, nhead: int = 4, n_layers: int = 2,
                 emb_dim: int = 8, dropout: float = 0.2):
        super().__init__()
        self.seq_len     = seq_len
        self.d_model     = d_model
        self.emb_dim     = emb_dim

        # Project raw features to d_model
        self.input_proj = nn.Linear(seq_features, d_model)

        # Learnable [CLS] token
        self.cls_token = nn.Parameter(torch.randn(1, 1, d_model) * 0.02)

        # Positional encoding (sine/cosine)
        self.register_buffer("pos_enc", self._build_pos_enc(seq_len + 1, d_model))

        enc_layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=nhead, dim_feedforward=d_model * 2,
            dropout=dropout, batch_first=True, norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(enc_layer, num_layers=n_layers)

        # Project [CLS] output → compact team embedding
        self.emb_head = nn.Sequential(
            nn.Linear(d_model, emb_dim * 2), nn.GELU(), nn.Linear(emb_dim * 2, emb_dim)
        )

        # Match outcome prediction head (uses both team embeddings)
        self.pred_head = nn.Sequential(
            nn.Linear(emb_dim * 2, 32), nn.GELU(), nn.Dropout(dropout),
            nn.Linear(32, 3),
        )

    @staticmethod
    def _build_pos_enc(max_len: int, d_model: int) -> torch.Tensor:
        pe  = torch.zeros(max_len, d_model)
        pos = torch.arange(max_len).unsqueeze(1).float()
        div = torch.exp(torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(pos * div)
        pe[:, 1::2] = torch.cos(pos * div)
        return pe.unsqueeze(0)  # (1, max_len, d_model)

    def encode_team(self, seq: torch.Tensor) -> torch.Tensor:
        """seq: (batch, seq_len, seq_features) → (batch, emb_dim)"""
        B = seq.shape[0]
        x  = self.input_proj(seq)                         # (B, L, d_model)
        cls = self.cls_token.expand(B, 1, self.d_model)    # (B, 1, d_model)
        x  = torch.cat([cls, x], dim=1)                    # (B, L+1, d_model)
        x  = x + self.pos_enc[:, :x.shape[1], :]           # add positional encoding
        x  = self.encoder(x)                               # (B, L+1, d_model)
        return self.emb_head(x[:, 0, :])                   # (B, emb_dim) — [CLS] output

    def forward(self, home_seq: torch.Tensor, away_seq: torch.Tensor) -> torch.Tensor:
        h_emb = self.encode_team(home_seq)
        a_emb = self.encode_team(away_seq)
        return self.pred_head(torch.cat([h_emb, a_emb], dim=1))

    def get_team_embedding(self, seq: torch.Tensor) -> np.ndarray:
        self.eval()
        with torch.no_grad():
            return self.encode_team(seq).numpy()


# ── Sequence building ─────────────────────────────────────────────────────────

def encode_match_for_team(row: dict, team: str) -> list:
    """
    Encode one historical match as an 8-float vector from the perspective
    of `team` (whether they were home or away).
    """
    is_home  = (row.get("home", "") == team)
    outcome  = int(row.get("outcome", 0))
    if is_home:
        result = 0 if outcome == 0 else (0.5 if outcome == 1 else 1.0)  # 0=win 0.5=draw 1=loss
        gf     = float(row.get("home_goals_scored_avg", 1.0))
        ga     = float(row.get("away_goals_scored_avg", 1.0))
        xg_f   = float(row.get("home_xg_approx", gf))
        xg_a   = float(row.get("away_xg_approx", ga))
    else:
        result = 0 if outcome == 2 else (0.5 if outcome == 1 else 1.0)
        gf     = float(row.get("away_goals_scored_avg", 1.0))
        ga     = float(row.get("home_goals_scored_avg", 1.0))
        xg_f   = float(row.get("away_xg_approx", gf))
        xg_a   = float(row.get("home_xg_approx", ga))

    rest_norm = min(float(row.get("home_rest_days" if is_home else "away_rest_days", 7)), 14) / 14.0
    elo_diff  = float(row.get("elo_diff", 0)) * (1 if is_home else -1)
    elo_norm  = max(-1.0, min(1.0, elo_diff / 200.0))

    return [result, min(gf, 5.0) / 5.0, min(ga, 5.0) / 5.0,
            min(xg_f, 4.0) / 4.0, min(xg_a, 4.0) / 4.0,
            1.0 if is_home else 0.0, rest_norm, elo_norm]


def build_team_sequences(df, seq_len: int = SEQ_LEN):
    """
    From historical features DataFrame, build per-team match sequences.
    Returns:
        home_seqs: (N, seq_len, 8)
        away_seqs: (N, seq_len, 8)
        labels:    (N,)
    """
    df = df.sort_values("date").reset_index(drop=True)
    team_history = {}  # team → list of row dicts

    home_seqs, away_seqs, labels = [], [], []

    for _, row in df.iterrows():
        ht = str(row["home"]); at = str(row["away"])

        def get_seq(team):
            hist = team_history.get(team, [])
            vecs = [encode_match_for_team(h, team) for h in hist[-seq_len:]]
            pad  = seq_len - len(vecs)
            return [[0.0] * SEQ_FEATURES] * pad + vecs

        home_seqs.append(get_seq(ht))
        away_seqs.append(get_seq(at))
        labels.append(int(row["outcome"]))

        # Update history AFTER capturing snapshot
        row_dict = row.to_dict()
        team_history.setdefault(ht, []).append(row_dict)
        team_history.setdefault(at, []).append(row_dict)

    return (np.array(home_seqs, dtype=np.float32),
            np.array(away_seqs, dtype=np.float32),
            np.array(labels, dtype=np.int64))


# ── Training ─────────────────────────────────────────────────────────────────

def train_match_transformer(df, class_weights: dict,
                              epochs: int = 80, batch_size: int = 512,
                              lr: float = 5e-4, patience: int = 12) -> "MatchTransformer":
    print("  Building team sequences...")
    home_seqs, away_seqs, labels = build_team_sequences(df)
    print(f"  Sequences built: {len(labels)} samples")

    sw = np.array([class_weights[l] for l in labels], dtype=np.float32)

    n_val       = int(len(labels) * 0.15)
    X_h_tr, X_h_val = home_seqs[:-n_val], home_seqs[-n_val:]
    X_a_tr, X_a_val = away_seqs[:-n_val], away_seqs[-n_val:]
    y_tr,   y_val   = labels[:-n_val],    labels[-n_val:]
    sw_tr           = sw[:-n_val]

    ds  = TensorDataset(torch.FloatTensor(X_h_tr), torch.FloatTensor(X_a_tr),
                        torch.LongTensor(y_tr), torch.FloatTensor(sw_tr))
    dl  = DataLoader(ds, batch_size=batch_size, shuffle=True)

    X_h_val_t = torch.FloatTensor(X_h_val)
    X_a_val_t = torch.FloatTensor(X_a_val)
    y_val_t   = torch.LongTensor(y_val)

    cw_tensor = torch.FloatTensor([class_weights[0], class_weights[1], class_weights[2]])
    crit      = nn.CrossEntropyLoss(weight=cw_tensor, reduction="none")

    model = MatchTransformer()
    opt   = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)

    best_loss, best_state, wait = float("inf"), None, 0

    for epoch in range(epochs):
        model.train()
        for Xh, Xa, yb, swb in dl:
            opt.zero_grad()
            loss = (crit(model(Xh, Xa), yb) * swb).mean()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()

        model.eval()
        with torch.no_grad():
            val_loss = crit(model(X_h_val_t, X_a_val_t), y_val_t).mean().item()

        if val_loss < best_loss - 1e-4:
            best_loss  = val_loss
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            wait = 0
        else:
            wait += 1
            if wait >= patience:
                break

    if best_state:
        model.load_state_dict(best_state)
    torch.save(model, SAVE_PATH)
    return model


def load_match_transformer():
    if not os.path.exists(SAVE_PATH):
        return None
    try:
        return torch.load(SAVE_PATH, map_location="cpu", weights_only=False)
    except Exception:
        return None


# ── Inference features ────────────────────────────────────────────────────────

def build_transformer_features(df, model: "MatchTransformer") -> dict:
    """Compute transformer form scores for every row in df."""
    df = df.sort_values("date").reset_index(drop=True)
    model.eval()
    team_history = {}
    results = {}

    for _, row in df.iterrows():
        ht = str(row["home"]); at = str(row["away"])

        def get_seq(team):
            hist = team_history.get(team, [])
            vecs = [encode_match_for_team(h, team) for h in hist[-SEQ_LEN:]]
            pad  = SEQ_LEN - len(vecs)
            return [[0.0] * SEQ_FEATURES] * pad + vecs

        h_seq_t = torch.FloatTensor([get_seq(ht)])
        a_seq_t = torch.FloatTensor([get_seq(at)])

        with torch.no_grad():
            h_emb = model.encode_team(h_seq_t)[0].numpy()
            a_emb = model.encode_team(a_seq_t)[0].numpy()

        h_str = float(np.linalg.norm(h_emb))
        a_str = float(np.linalg.norm(a_emb))
        results[row.name] = {
            "home_transformer_form": round(h_str, 4),
            "away_transformer_form": round(a_str, 4),
            "transformer_diff":      round(h_str - a_str, 4),
        }

        row_dict = row.to_dict()
        team_history.setdefault(ht, []).append(row_dict)
        team_history.setdefault(at, []).append(row_dict)

    return results
