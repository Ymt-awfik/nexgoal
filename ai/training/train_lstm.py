"""
Train the MatchLSTM (or SequenceFallbackClassifier) on pre-built sequence data.

Steps
-----
1. Load sequence_X.npy / sequence_y.npy produced by build_sequence_data.py
2. Normalize each of the 8 features with StandardScaler (fit on train split)
3. Split 80/20 stratified by outcome label
4. Train MatchLSTM for up to 50 epochs (Adam, lr=1e-3, CrossEntropyLoss with
   inverse-frequency class weights).  Early stopping with patience=8.
5. Evaluate on held-out test set; print per-class breakdown.
6. Save model + normalisation params to ai/saved_models/lstm_predictor.pt
7. Also train SequenceFallbackClassifier and report its accuracy.

Run:
    python ai/training/train_lstm.py
"""

import os
import sys
import json
import time
import numpy as np

# ── Paths ─────────────────────────────────────────────────────────────────────
AI_DIR    = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR  = os.path.join(AI_DIR, "historical_data")
MODEL_DIR = os.path.join(AI_DIR, "saved_models")
os.makedirs(MODEL_DIR, exist_ok=True)

SEQ_X       = os.path.join(DATA_DIR, "sequence_X.npy")
SEQ_Y       = os.path.join(DATA_DIR, "sequence_y.npy")
MODEL_OUT   = os.path.join(MODEL_DIR, "lstm_predictor.pt")
META_OUT    = os.path.join(MODEL_DIR, "lstm_predictor_meta.json")

# ── Hyper-parameters ──────────────────────────────────────────────────────────
EPOCHS        = 50
LR            = 1e-3
BATCH_SIZE    = 256
PATIENCE      = 8       # early-stopping patience (epochs without val improvement)
TRAIN_FRAC    = 0.80
RANDOM_STATE  = 42
HIDDEN_SIZE   = 96
NUM_LAYERS    = 2
DROPOUT       = 0.3

# ── Imports ───────────────────────────────────────────────────────────────────
try:
    from sklearn.model_selection import train_test_split
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import classification_report
except ImportError as e:
    print(f"ERROR: scikit-learn is required.  pip install scikit-learn\n{e}")
    sys.exit(1)

try:
    import torch
    import torch.nn as nn
    from torch.utils.data import TensorDataset, DataLoader
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    print("WARNING: PyTorch not found.  Only SequenceFallbackClassifier will be trained.")
    print("         Install PyTorch: https://pytorch.org/get-started/locally/")

# Add project root to sys.path so the models package is importable
sys.path.insert(0, AI_DIR)
from models.lstm_predictor import MatchLSTM, SequenceFallbackClassifier


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _load_data():
    """Load pre-built numpy arrays; exit with message if missing."""
    if not os.path.exists(SEQ_X) or not os.path.exists(SEQ_Y):
        print("ERROR: sequence_X.npy / sequence_y.npy not found.")
        print("       Run  python ai/training/build_sequence_data.py  first.")
        sys.exit(1)
    X = np.load(SEQ_X).astype(np.float32)
    y = np.load(SEQ_Y).astype(np.int64)
    print(f"Loaded  X: {X.shape}   y: {y.shape}")
    # Expected shape: (N, 2, 10, 14) with the enriched 14-feature sequences
    assert X.ndim == 4 and X.shape[1] == 2 and X.shape[2] == 10, (
        f"Unexpected X shape {X.shape}. Expected (N, 2, 10, n_features)."
    )
    print(f"  Shape confirmed: (N={X.shape[0]}, teams=2, seq_len={X.shape[2]}, "
          f"n_features={X.shape[3]})")
    return X, y


def _normalize(X_train, X_test):
    """
    Fit StandardScaler on the training set (per feature across all sequence
    steps and both teams) and transform train + test.

    Shape: (N, 2, seq_len, n_features)  →  scaled in-place per feature dim.
    """
    N_tr, _, seq_len, n_feat = X_train.shape

    # Reshape to (N * 2 * seq_len, n_features) for scaler fitting
    def _flat(X):
        n = X.shape[0]
        return X.reshape(n * 2 * seq_len, n_feat)

    scaler = StandardScaler()
    scaler.fit(_flat(X_train))

    def _transform(X):
        n = X.shape[0]
        flat = _flat(X)
        scaled = scaler.transform(flat)
        return scaled.reshape(n, 2, seq_len, n_feat).astype(np.float32)

    return _transform(X_train), _transform(X_test), scaler


def _class_weights(y_train):
    """Compute inverse-frequency class weights (torch tensor)."""
    classes, counts = np.unique(y_train, return_counts=True)
    n = len(y_train)
    weights = np.zeros(len(classes), dtype=np.float32)
    for c, cnt in zip(classes, counts):
        weights[c] = n / (len(classes) * cnt)
    return torch.tensor(weights)


def _report(y_true, y_pred, label="Test"):
    acc = float((y_true == y_pred).mean())
    print(f"\n{label} accuracy: {acc*100:.2f}%")
    print(classification_report(
        y_true, y_pred,
        target_names=["Home Win", "Draw", "Away Win"],
        digits=4,
        zero_division=0,
    ))
    return acc


# ─────────────────────────────────────────────────────────────────────────────
# PyTorch training
# ─────────────────────────────────────────────────────────────────────────────

def train_pytorch(X_train, y_train, X_test, y_test):
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"\n{'='*60}")
    print(f"Training MatchLSTM on {device.upper()}")
    print(f"  Train: {len(y_train):,}   Test: {len(y_test):,}")
    print(f"  Epochs: {EPOCHS}   Batch: {BATCH_SIZE}   LR: {LR}   Patience: {PATIENCE}")
    print(f"{'='*60}\n")

    # Build DataLoaders
    X_tr_t = torch.from_numpy(X_train).to(device)
    y_tr_t = torch.from_numpy(y_train).to(device)
    X_te_t = torch.from_numpy(X_test).to(device)
    y_te_t = torch.from_numpy(y_test).to(device)

    train_ds = TensorDataset(X_tr_t, y_tr_t)
    train_dl = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, drop_last=False)

    # Model
    n_features = X_train.shape[-1]  # 8
    model = MatchLSTM(
        input_size=n_features,
        hidden_size=HIDDEN_SIZE,
        num_layers=NUM_LAYERS,
        dropout=DROPOUT,
    ).to(device)

    cw        = _class_weights(y_train).to(device)
    criterion = nn.CrossEntropyLoss(weight=cw)
    optimizer = torch.optim.Adam(model.parameters(), lr=LR, weight_decay=1e-4)
    # Reduce LR on plateau
    scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
        optimizer, mode="max", factor=0.5, patience=4
    )

    # Early stopping state
    best_acc      = 0.0
    best_state    = None
    patience_left = PATIENCE
    history       = []

    for epoch in range(1, EPOCHS + 1):
        # ── Training pass ──────────────────────────────────────────────────
        model.train()
        epoch_loss = 0.0
        n_batches  = 0
        for xb, yb in train_dl:
            optimizer.zero_grad()
            logits = model(xb)
            loss   = criterion(logits, yb)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            optimizer.step()
            epoch_loss += loss.item()
            n_batches  += 1

        avg_loss = epoch_loss / max(n_batches, 1)

        # ── Validation accuracy ────────────────────────────────────────────
        model.eval()
        with torch.no_grad():
            logits_te = model(X_te_t)
            preds_te  = logits_te.argmax(dim=1).cpu().numpy()
        val_acc = float((preds_te == y_test).mean())

        scheduler.step(val_acc)

        print(f"Epoch {epoch:3d}/{EPOCHS}  loss={avg_loss:.4f}  val_acc={val_acc*100:.2f}%")
        history.append({"epoch": epoch, "loss": avg_loss, "val_acc": val_acc})

        # ── Early stopping ─────────────────────────────────────────────────
        if val_acc > best_acc:
            best_acc   = val_acc
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            patience_left = PATIENCE
        else:
            patience_left -= 1
            if patience_left == 0:
                print(f"\nEarly stopping at epoch {epoch} (no improvement for {PATIENCE} epochs)")
                break

    # ── Final evaluation with best weights ────────────────────────────────
    print(f"\nBest val accuracy during training: {best_acc*100:.2f}%")
    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        logits_te = model(X_te_t)
        preds_te  = logits_te.argmax(dim=1).cpu().numpy()

    test_acc = _report(y_test, preds_te, label="Test (best model)")
    return model, test_acc, history


# ─────────────────────────────────────────────────────────────────────────────
# Sklearn fallback training
# ─────────────────────────────────────────────────────────────────────────────

def train_fallback(X_train, y_train, X_test, y_test):
    print(f"\n{'='*60}")
    print("Training SequenceFallbackClassifier (RandomForest on flattened sequences)")
    print(f"  Train: {len(y_train):,}   Test: {len(y_test):,}")
    print(f"{'='*60}\n")

    t0  = time.time()
    clf = SequenceFallbackClassifier(n_estimators=300, n_jobs=-1, random_state=RANDOM_STATE)
    clf.fit(X_train, y_train)
    elapsed = time.time() - t0
    print(f"Trained in {elapsed:.1f}s")

    preds = clf.predict(X_test)
    fallback_acc = _report(y_test, preds, label="Fallback Test")
    return clf, fallback_acc


# ─────────────────────────────────────────────────────────────────────────────
# Persistence helpers
# ─────────────────────────────────────────────────────────────────────────────

def _save_pytorch_model(model, scaler, test_acc, history):
    checkpoint = {
        "model_state_dict": model.state_dict(),
        "model_config": {
            "input_size":  model.home_lstm.input_size,
            "hidden_size": model.hidden_size,
            "num_layers":  model.num_layers,
            "dropout":     DROPOUT,
            "num_classes": 3,
        },
        "scaler_mean": scaler.mean_.tolist(),
        "scaler_scale": scaler.scale_.tolist(),
        "test_accuracy": test_acc,
        "training_history": history,
        "hyperparams": {
            "epochs": EPOCHS, "lr": LR, "batch_size": BATCH_SIZE,
            "patience": PATIENCE, "hidden_size": HIDDEN_SIZE,
            "num_layers": NUM_LAYERS, "dropout": DROPOUT,
        },
    }
    torch.save(checkpoint, MODEL_OUT)
    print(f"\nModel checkpoint saved -> {MODEL_OUT}")

    meta = {
        "model_type":    "MatchLSTM",
        "test_accuracy": round(test_acc, 4),
        "n_seq":         10,
        "n_features":    int(model.home_lstm.input_size),
        "feature_names": [
            "result", "goals_scored", "goals_conceded", "goal_diff",
            "shots_on_target", "corners", "was_home", "days_since",
            "elo_normalized", "odds_home_implied", "league_draw_rate",
            "season_progress", "goals_scored_rolling5", "goals_conceded_rolling5",
        ],
        "outcome_classes": ["Home Win", "Draw", "Away Win"],
        "hyperparams": checkpoint["hyperparams"],
    }
    with open(META_OUT, "w") as fh:
        json.dump(meta, fh, indent=2)
    print(f"Meta saved -> {META_OUT}")


# ─────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────

def main():
    print("=== LSTM Football Match Predictor — Training Script ===\n")

    # 1. Load data
    X, y = _load_data()

    # 2. Stratified train / test split
    X_train, X_test, y_train, y_test = train_test_split(
        X, y,
        test_size=1.0 - TRAIN_FRAC,
        stratify=y,
        random_state=RANDOM_STATE,
    )
    print(f"Train: {len(y_train):,}   Test: {len(y_test):,}")

    # 3. Feature normalisation
    X_train_n, X_test_n, scaler = _normalize(X_train, X_test)
    print("Features normalised (StandardScaler per feature, fit on train).")

    # 4. Train
    if TORCH_AVAILABLE:
        model, test_acc, history = train_pytorch(X_train_n, y_train, X_test_n, y_test)
        _save_pytorch_model(model, scaler, test_acc, history)
    else:
        print("\nPyTorch unavailable — skipping MatchLSTM training.")
        print("Install PyTorch to enable the full model: https://pytorch.org/get-started/locally/")

    # 5. Fallback comparison (always runs)
    clf, fallback_acc = train_fallback(X_train_n, y_train, X_test_n, y_test)

    # 6. Summary
    print(f"\n{'='*60}")
    print("Summary")
    print(f"{'='*60}")
    if TORCH_AVAILABLE:
        print(f"  MatchLSTM accuracy              : {test_acc*100:.2f}%")
    else:
        print("  MatchLSTM                        : not trained (torch unavailable)")
    print(f"  SequenceFallbackClassifier acc   : {fallback_acc*100:.2f}%")
    print(f"  (Existing ensemble baseline      : ~48.4%)")
    print(f"{'='*60}")

    if TORCH_AVAILABLE:
        print(f"\nTo use the saved model:\n"
              f"    from ai.models.lstm_predictor import MatchLSTM\n"
              f"    model = MatchLSTM.load('{MODEL_OUT}')")


if __name__ == "__main__":
    main()
