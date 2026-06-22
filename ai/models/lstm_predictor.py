"""
LSTM-based football match outcome predictor.

Architecture
------------
MatchLSTM  (PyTorch)
    Two independent LSTM branches process the home team's last N matches and
    the away team's last N matches separately.  The final hidden states are
    concatenated and passed through two fully-connected layers to produce
    logits for 3 classes: 0=Home Win, 1=Draw, 2=Away Win.

SequenceFallbackClassifier  (scikit-learn style)
    When PyTorch is not available, flattens the (2, N_SEQ, 14) tensor into a
    280-dimensional feature vector and wraps a RandomForestClassifier.

Input tensor expected by both classes:
    X  shape (batch, 2, N_seq, n_features)
        axis-1 : 0 = home team, 1 = away team
        axis-2 : sequence steps (oldest → newest)
        axis-3 : 14 features per step
"""

import numpy as np

# ── Try to import PyTorch; fall back gracefully ───────────────────────────────
try:
    import torch
    import torch.nn as nn
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    # Provide stub so the rest of the file can still be imported
    class _Stub:
        Module = object
    nn = _Stub()


# ═════════════════════════════════════════════════════════════════════════════
# PyTorch model
# ═════════════════════════════════════════════════════════════════════════════

if TORCH_AVAILABLE:

    class MatchLSTM(nn.Module):
        """
        Dual-branch LSTM for football match prediction.

        Parameters
        ----------
        input_size  : features per time-step (default 14)
        hidden_size : LSTM hidden units per branch (default 96)
        num_layers  : stacked LSTM layers (default 2)
        dropout     : applied between LSTM layers and inside the FC head
        num_classes : output classes (default 3)
        """

        def __init__(
            self,
            input_size: int  = 14,
            hidden_size: int = 96,
            num_layers: int  = 2,
            dropout: float   = 0.3,
            num_classes: int = 3,
        ):
            super().__init__()
            self.hidden_size = hidden_size
            self.num_layers  = num_layers

            lstm_kwargs = dict(
                input_size=input_size,
                hidden_size=hidden_size,
                num_layers=num_layers,
                batch_first=True,
                dropout=dropout if num_layers > 1 else 0.0,
            )

            # Separate LSTM branches — home history and away history
            self.home_lstm = nn.LSTM(**lstm_kwargs)
            self.away_lstm = nn.LSTM(**lstm_kwargs)

            # Batch-norm on concatenated hidden states
            self.bn = nn.BatchNorm1d(hidden_size * 2)

            # Fully-connected head
            self.fc = nn.Sequential(
                nn.Linear(hidden_size * 2, 64),
                nn.ReLU(),
                nn.Dropout(dropout),
                nn.Linear(64, num_classes),
            )

        def _last_hidden(self, lstm_out, h_n):
            """Return the last-layer final hidden state, shape (batch, hidden)."""
            # h_n shape: (num_layers * num_directions, batch, hidden_size)
            # We want the last layer's hidden state (index -1 on dim 0)
            return h_n[-1]  # (batch, hidden_size)

        def forward(self, x):
            """
            Parameters
            ----------
            x : torch.Tensor  shape (batch, 2, seq_len, input_size)

            Returns
            -------
            logits : torch.Tensor  shape (batch, num_classes)
            """
            # Split into home and away sequences
            home_seq = x[:, 0, :, :]  # (batch, seq_len, input_size)
            away_seq = x[:, 1, :, :]  # (batch, seq_len, input_size)

            # Run each branch
            home_out, (h_home, _) = self.home_lstm(home_seq)
            away_out, (h_away, _) = self.away_lstm(away_seq)

            h_home = self._last_hidden(home_out, h_home)  # (batch, hidden)
            h_away = self._last_hidden(away_out, h_away)  # (batch, hidden)

            # Concatenate and project
            combined = torch.cat([h_home, h_away], dim=1)  # (batch, hidden*2)
            combined = self.bn(combined)
            logits   = self.fc(combined)                    # (batch, 3)
            return logits

        def predict_proba(self, x):
            """
            Convenience method: returns softmax probabilities.

            Parameters
            ----------
            x : torch.Tensor  shape (batch, 2, seq_len, input_size)

            Returns
            -------
            probs : np.ndarray  shape (batch, 3)
            """
            self.eval()
            with torch.no_grad():
                logits = self.forward(x)
                probs  = torch.softmax(logits, dim=1)
            return probs.cpu().numpy()

        @staticmethod
        def load(path: str, device: str = "cpu") -> "MatchLSTM":
            """Load a saved checkpoint produced by train_lstm.py."""
            checkpoint = torch.load(path, map_location=device)
            cfg = checkpoint.get("model_config", {})
            model = MatchLSTM(**cfg)
            model.load_state_dict(checkpoint["model_state_dict"])
            model.to(device)
            model.eval()
            return model

else:
    # ── Stub so imports don't crash when torch is absent ─────────────────────
    class MatchLSTM:  # type: ignore[no-redef]
        """
        Placeholder when PyTorch is not installed.
        Use SequenceFallbackClassifier instead.
        """

        def __init__(self, *args, **kwargs):
            raise RuntimeError(
                "PyTorch is not installed.  Install it with:\n"
                "    pip install torch\n"
                "or use SequenceFallbackClassifier for a CPU-only fallback."
            )


# ═════════════════════════════════════════════════════════════════════════════
# Scikit-learn fallback
# ═════════════════════════════════════════════════════════════════════════════

class SequenceFallbackClassifier:
    """
    Sklearn-compatible classifier that flattens (2, N_seq, n_features) →
    (2 * N_seq * n_features,) and feeds a RandomForestClassifier.

    With the updated 14-feature representation:
        2 teams × 10 steps × 14 features = 280 features

    Useful when PyTorch is unavailable or for a quick baseline comparison.

    Parameters
    ----------
    n_estimators : int   — trees in the RandomForest (default 300)
    n_jobs       : int   — parallel jobs (-1 = all cores)
    random_state : int
    """

    def __init__(
        self,
        n_estimators: int = 300,
        n_jobs: int       = -1,
        random_state: int = 42,
    ):
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.preprocessing import StandardScaler
        from sklearn.pipeline import Pipeline

        self.model = Pipeline([
            ("scaler", StandardScaler()),
            ("rf", RandomForestClassifier(
                n_estimators=n_estimators,
                max_depth=None,
                min_samples_leaf=3,
                n_jobs=n_jobs,
                random_state=random_state,
                class_weight="balanced",
            )),
        ])
        self._fitted = False

    @staticmethod
    def _flatten(X: np.ndarray) -> np.ndarray:
        """
        Flatten (N, 2, seq_len, n_features) → (N, 2*seq_len*n_features).
        With 14 features: (N, 2, 10, 14) → (N, 280).
        """
        n = X.shape[0]
        return X.reshape(n, -1)

    def fit(self, X: np.ndarray, y: np.ndarray):
        """
        Parameters
        ----------
        X : np.ndarray  shape (N, 2, seq_len, n_features)
        y : np.ndarray  shape (N,)  integer class labels
        """
        X_flat = self._flatten(X)
        self.model.fit(X_flat, y)
        self._fitted = True
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        if not self._fitted:
            raise RuntimeError("Call .fit() first.")
        return self.model.predict(self._flatten(X))

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        if not self._fitted:
            raise RuntimeError("Call .fit() first.")
        return self.model.predict_proba(self._flatten(X))

    def score(self, X: np.ndarray, y: np.ndarray) -> float:
        return float((self.predict(X) == y).mean())


# ═════════════════════════════════════════════════════════════════════════════
# Quick sanity check when run directly
# ═════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    print(f"PyTorch available: {TORCH_AVAILABLE}")

    batch, n_seq, n_feat = 4, 10, 14
    X_np = np.random.randn(batch, 2, n_seq, n_feat).astype(np.float32)

    if TORCH_AVAILABLE:
        model = MatchLSTM(input_size=n_feat, hidden_size=96, num_layers=2)
        x_t   = torch.from_numpy(X_np)
        out   = model(x_t)
        print(f"MatchLSTM  output shape : {out.shape}")   # expected (4, 3)
        probs = model.predict_proba(x_t)
        print(f"Probabilities sum (row 0): {probs[0].sum():.6f}")  # ~1.0
    else:
        print("Skipping MatchLSTM test (torch not installed).")

    clf = SequenceFallbackClassifier(n_estimators=10)
    y_np = np.array([0, 1, 2, 0])
    clf.fit(X_np, y_np)
    preds = clf.predict(X_np)
    print(f"SequenceFallbackClassifier predictions: {preds}")
    # Confirm flatten size: 2 * 10 * 14 = 280
    print(f"Flattened feature size: {SequenceFallbackClassifier._flatten(X_np).shape[1]}")
    print("Sanity check passed.")
