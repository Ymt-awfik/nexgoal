"""
League Embedding Neural Network
A tabular neural network that replaces the raw league_id integer with a
learned dense embedding, capturing latent league characteristics that can't
be expressed as scalar features (tactical style, home advantage character,
draw tendency, pace of play, etc.).

Architecture:
  numeric features (105) + league_embedding (8) → FC(256) → FC(128) → FC(64) → 3 classes

The league_id column is extracted, mapped to an embedding index, then the
embedding is concatenated with the remaining numeric features.
"""

import os
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset


LEAGUE_EMB_PATH = os.path.join(
    os.path.dirname(__file__), "..", "saved_models", "league_embedding_net.pt"
)


class LeagueEmbeddingNet(nn.Module):
    def __init__(self, n_features: int, league_id_col: int, league_ids,
                 embed_dim: int = 8, hidden=(256, 128, 64), dropout: float = 0.3):
        super().__init__()
        self.league_id_col = league_id_col
        self.embed_dim     = embed_dim
        self.n_features    = n_features

        # Build league-ID → embedding-index mapping (0 = unknown/padding)
        unique_ids = sorted(set(int(i) for i in league_ids if i > 0))
        self.league_to_idx = {lid: i + 1 for i, lid in enumerate(unique_ids)}
        n_leagues = len(unique_ids) + 1

        self.embedding = nn.Embedding(n_leagues, embed_dim, padding_idx=0)
        nn.init.xavier_uniform_(self.embedding.weight[1:])

        in_dim = (n_features - 1) + embed_dim
        layers, d = [], dropout
        for h in hidden:
            layers += [nn.Linear(in_dim, h), nn.BatchNorm1d(h), nn.GELU(), nn.Dropout(d)]
            in_dim = h
            d = max(d - 0.05, 0.10)

        layers.append(nn.Linear(in_dim, 3))
        self.net = nn.Sequential(*layers)

    def _league_idx(self, X: torch.Tensor) -> torch.Tensor:
        raw = X[:, self.league_id_col].long().tolist()
        return torch.tensor(
            [self.league_to_idx.get(int(v), 0) for v in raw],
            dtype=torch.long, device=X.device,
        )

    def forward(self, X: torch.Tensor) -> torch.Tensor:
        emb  = self.embedding(self._league_idx(X))
        cols = [i for i in range(X.shape[1]) if i != self.league_id_col]
        x    = torch.cat([X[:, cols], emb], dim=1)
        return self.net(x)

    # ── sklearn-compatible interface ──────────────────────────────────────────
    def predict_proba(self, X_np: np.ndarray) -> np.ndarray:
        self.eval()
        with torch.no_grad():
            probs = torch.softmax(self.forward(torch.FloatTensor(X_np)), dim=1)
        return probs.numpy()

    def predict(self, X_np: np.ndarray) -> np.ndarray:
        return np.argmax(self.predict_proba(X_np), axis=1)

    @property
    def classes_(self):
        return np.array([0, 1, 2])


# ── Training helper ───────────────────────────────────────────────────────────

def train_league_embedding_net(
    X_train: np.ndarray, y_train: np.ndarray,
    sample_weights: np.ndarray,
    league_id_col: int,
    class_weights: dict,
    epochs: int = 120,
    batch_size: int = 512,
    lr: float = 1e-3,
    patience: int = 15,
    device: str = "cpu",
) -> "LeagueEmbeddingNet":
    """Train the LeagueEmbeddingNet and return the best checkpoint."""

    league_ids = X_train[:, league_id_col]
    model = LeagueEmbeddingNet(
        n_features=X_train.shape[1],
        league_id_col=league_id_col,
        league_ids=league_ids,
        embed_dim=8,
        hidden=(256, 128, 64),
        dropout=0.30,
    ).to(device)

    # Class-weighted loss
    cw_tensor = torch.FloatTensor([class_weights[0], class_weights[1], class_weights[2]]).to(device)
    criterion = nn.CrossEntropyLoss(weight=cw_tensor, reduction="none")

    optimizer = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=lr, steps_per_epoch=max(1, len(X_train) // batch_size),
        epochs=epochs, pct_start=0.15,
    )

    # Train / val split (stratified-ish: last 15% chronologically)
    n_val = int(len(X_train) * 0.15)
    X_tr, X_val = X_train[:-n_val], X_train[-n_val:]
    y_tr, y_val = y_train[:-n_val], y_train[-n_val:]
    sw_tr       = sample_weights[:-n_val]

    ds_tr = TensorDataset(
        torch.FloatTensor(X_tr),
        torch.LongTensor(y_tr),
        torch.FloatTensor(sw_tr),
    )
    dl_tr = DataLoader(ds_tr, batch_size=batch_size, shuffle=True, drop_last=False)
    X_val_t = torch.FloatTensor(X_val).to(device)
    y_val_t  = torch.LongTensor(y_val).to(device)

    best_val_loss = float("inf")
    best_state    = None
    wait          = 0

    for epoch in range(epochs):
        model.train()
        for Xb, yb, swb in dl_tr:
            Xb, yb, swb = Xb.to(device), yb.to(device), swb.to(device)
            optimizer.zero_grad()
            loss = (criterion(model(Xb), yb) * swb).mean()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            scheduler.step()

        # Validation
        model.eval()
        with torch.no_grad():
            val_loss = criterion(model(X_val_t), y_val_t).mean().item()

        if val_loss < best_val_loss - 1e-4:
            best_val_loss = val_loss
            best_state    = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            wait          = 0
        else:
            wait += 1
            if wait >= patience:
                break

    if best_state:
        model.load_state_dict(best_state)
        model.to(device)

    return model


def load_league_embedding_net() -> "LeagueEmbeddingNet | None":
    if not os.path.exists(LEAGUE_EMB_PATH):
        return None
    try:
        return torch.load(LEAGUE_EMB_PATH, map_location="cpu", weights_only=False)
    except Exception:
        return None


def save_league_embedding_net(model: "LeagueEmbeddingNet") -> None:
    os.makedirs(os.path.dirname(LEAGUE_EMB_PATH), exist_ok=True)
    torch.save(model, LEAGUE_EMB_PATH)
