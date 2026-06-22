"""
Shot Map CNN — Computer Vision for football match prediction
Uses 2D shot location heatmaps from Understat to learn team shooting patterns.

A CNN sees WHERE a team shoots from (not just how many), learning patterns like:
- Teams that shoot from central positions score more per shot
- Teams with high long-range shot % have inflated total shot counts
- Shooting pattern consistency vs volatility

Architecture:
  Input: 2-channel pitch image (48×32) — shots_for + xG weight, shots_against
  Conv2d(2,16) → BN → ReLU → MaxPool
  Conv2d(16,32) → BN → ReLU → GlobalAvgPool
  Linear(32, 8) → team shooting style embedding

Integration:
  - New features: home_shot_style[4 dims], away_shot_style[4 dims] (8 total)
    → home_shot_str, away_shot_str, shot_style_diff (3 scalar features)
"""

import os
import math
import asyncio
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset
from collections import defaultdict

SAVE_PATH      = os.path.join(os.path.dirname(__file__), "..", "saved_models", "shot_map_cnn.pt")
SHOT_DATA_PATH = os.path.join(os.path.dirname(__file__), "..", "historical_data", "team_shot_maps.npz")

PITCH_H  = 48   # height grid (corresponds to ~105m pitch length, normalized)
PITCH_W  = 32   # width grid  (corresponds to ~68m pitch width, normalized)
N_CHAN   = 2    # shots_for (xG-weighted) + shots_against (xG-weighted)
EMB_DIM  = 8


# ── Pitch heatmap builder ─────────────────────────────────────────────────────

def shots_to_heatmap(shots: list, pitch_h: int = PITCH_H, pitch_w: int = PITCH_W,
                     sigma: float = 1.5) -> np.ndarray:
    """
    Convert a list of shot dicts (each with 'X', 'Y', 'xG') to a 2D heatmap.
    X=0 is goal line (attacking direction), X=1 is halfway.
    Y=0 is left side, Y=1 is right side.
    xG-weighted Gaussian kernel placed at each shot location.
    """
    heatmap = np.zeros((pitch_h, pitch_w), dtype=np.float32)
    if not shots:
        return heatmap

    for shot in shots:
        try:
            x   = float(shot.get("X", 0.5))   # 0-1 along pitch
            y   = float(shot.get("Y", 0.5))   # 0-1 across pitch
            xg  = max(float(shot.get("xG", 0.05)), 0.01)
        except (TypeError, ValueError):
            continue

        # Map to grid — X=1.0 is the goal line (attacking end), X=0.5 is halfway
        # Flip so attacking direction is top of image
        gi = int(np.clip((1.0 - x) * pitch_h, 0, pitch_h - 1))
        gj = int(np.clip(y * pitch_w, 0, pitch_w - 1))

        # Gaussian spread (σ ~ 1.5 cells)
        for di in range(-3, 4):
            for dj in range(-3, 4):
                ii, jj = gi + di, gj + dj
                if 0 <= ii < pitch_h and 0 <= jj < pitch_w:
                    dist2 = di * di + dj * dj
                    heatmap[ii, jj] += xg * math.exp(-dist2 / (2 * sigma ** 2))

    # Normalise to [0, 1]
    peak = heatmap.max()
    if peak > 0:
        heatmap /= peak
    return heatmap


def build_team_heatmaps(team_shots_for: list, team_shots_against: list) -> np.ndarray:
    """
    Build a 2-channel (N_CHAN, H, W) array:
      channel 0 = team's shot locations (for)
      channel 1 = shot locations conceded (against)
    """
    hm_for = shots_to_heatmap(team_shots_for)
    hm_ag  = shots_to_heatmap(team_shots_against)
    return np.stack([hm_for, hm_ag], axis=0).astype(np.float32)


# ── Fetch shot data from Understat ────────────────────────────────────────────

UNDERSTAT_LEAGUES = {
    "EPL":        39,
    "La liga":    140,
    "Bundesliga": 78,
    "Serie A":    135,
    "Ligue 1":    61,
}
FETCH_SEASONS = [2021, 2022, 2023, 2024]   # last 4 seasons — sufficient for team style


async def _fetch_league_shots(session, league: str, season: int,
                               team_shots_for: dict, team_shots_against: dict):
    """Fetch all match shots for one league-season and accumulate per team."""
    import understat as understat_pkg
    u = understat_pkg.Understat(session)
    try:
        results = await u.get_league_results(league, season)
    except Exception:
        return

    sem = asyncio.Semaphore(5)   # max 5 concurrent requests

    async def fetch_one(match):
        async with sem:
            try:
                await asyncio.sleep(0.2)
                shots = await u.get_match_shots(match["id"])
                h_name = match.get("h", {}).get("title", "")
                a_name = match.get("a", {}).get("title", "")
                team_shots_for[h_name].extend(shots.get("h", []))
                team_shots_against[h_name].extend(shots.get("a", []))
                team_shots_for[a_name].extend(shots.get("a", []))
                team_shots_against[a_name].extend(shots.get("h", []))
            except Exception:
                pass

    await asyncio.gather(*[fetch_one(m) for m in results])


async def fetch_all_shot_data():
    """Fetch shot data for all leagues × seasons. Returns two dicts per team."""
    import aiohttp
    team_shots_for     = defaultdict(list)
    team_shots_against = defaultdict(list)

    async with aiohttp.ClientSession() as session:
        for league in UNDERSTAT_LEAGUES:
            for season in FETCH_SEASONS:
                print(f"  Fetching shots: {league} {season}...", flush=True)
                await _fetch_league_shots(session, league, season,
                                          team_shots_for, team_shots_against)
                await asyncio.sleep(0.5)

    return dict(team_shots_for), dict(team_shots_against)


def save_shot_maps(team_shots_for: dict, team_shots_against: dict):
    """Build and save heatmaps for all teams."""
    os.makedirs(os.path.dirname(SHOT_DATA_PATH), exist_ok=True)
    teams = sorted(set(team_shots_for.keys()) | set(team_shots_against.keys()))
    team_names = np.array(teams)
    maps = np.stack([
        build_team_heatmaps(team_shots_for.get(t, []), team_shots_against.get(t, []))
        for t in teams
    ])  # (N_teams, 2, H, W)
    np.savez_compressed(SHOT_DATA_PATH, maps=maps, teams=team_names)
    print(f"  Saved shot maps for {len(teams)} teams -> {SHOT_DATA_PATH}")
    return maps, team_names


def load_shot_maps():
    if not os.path.exists(SHOT_DATA_PATH):
        return None, None
    data = np.load(SHOT_DATA_PATH, allow_pickle=True)
    return data["maps"], data["teams"]


# ── CNN Model ─────────────────────────────────────────────────────────────────

class ShotMapCNN(nn.Module):
    """
    Lightweight CNN that encodes a team's shot heatmap into an 8-dim style vector.
    Trained to predict match outcome from the pair of team heatmaps.
    """
    def __init__(self, emb_dim: int = EMB_DIM):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv2d(N_CHAN, 16, kernel_size=3, padding=1), nn.BatchNorm2d(16), nn.ReLU(),
            nn.MaxPool2d(2),
            nn.Conv2d(16, 32, kernel_size=3, padding=1), nn.BatchNorm2d(32), nn.ReLU(),
            nn.MaxPool2d(2),
            nn.Conv2d(32, 64, kernel_size=3, padding=1), nn.BatchNorm2d(64), nn.ReLU(),
            nn.AdaptiveAvgPool2d(1),   # global average pooling → (batch, 64, 1, 1)
            nn.Flatten(),              # (batch, 64)
            nn.Linear(64, emb_dim * 2), nn.GELU(),
            nn.Linear(emb_dim * 2, emb_dim),
        )
        self.pred_head = nn.Sequential(
            nn.Linear(emb_dim * 2, 32), nn.GELU(), nn.Dropout(0.2),
            nn.Linear(32, 3),
        )

    def encode(self, x: torch.Tensor) -> torch.Tensor:
        """x: (batch, 2, H, W) → (batch, emb_dim), L2-normalised (used by pred head)."""
        return nn.functional.normalize(self.encoder(x), p=2, dim=1)

    def encode_raw(self, x: torch.Tensor) -> torch.Tensor:
        """Raw (un-normalised) embedding — keeps magnitude so stronger shooting
        teams have larger norms. Used for the scalar strength feature.
        (L2-normalised encode() would force every norm to 1.0 → no signal.)"""
        return self.encoder(x)

    def forward(self, home_map: torch.Tensor, away_map: torch.Tensor) -> torch.Tensor:
        h_emb = self.encode(home_map)
        a_emb = self.encode(away_map)
        return self.pred_head(torch.cat([h_emb, a_emb], dim=1))

    def predict_proba(self, home_maps: np.ndarray, away_maps: np.ndarray) -> np.ndarray:
        self.eval()
        with torch.no_grad():
            logits = self.forward(torch.FloatTensor(home_maps), torch.FloatTensor(away_maps))
            return torch.softmax(logits, dim=1).numpy()


# ── Training ─────────────────────────────────────────────────────────────────

def train_shot_cnn(maps: np.ndarray, teams: np.ndarray, df,
                    class_weights: dict, epochs: int = 80,
                    batch_size: int = 256, lr: float = 1e-3,
                    patience: int = 15) -> "ShotMapCNN":
    """
    Train the CNN using match-level (home_map, away_map) → outcome pairs.
    """
    from difflib import SequenceMatcher
    team_list = list(teams)
    team_idx  = {t: i for i, t in enumerate(team_list)}

    def best_match(name):
        best_i, best_s = 0, 0.0
        nl = name.lower()
        for i, t in enumerate(team_list):
            s = SequenceMatcher(None, nl, t.lower()).ratio()
            if s > best_s:
                best_s, best_i = s, i
        return best_i if best_s > 0.55 else 0

    print("  Building training pairs from shot maps...")
    df = df.dropna(subset=["home", "away", "outcome"])
    h_maps, a_maps, labels = [], [], []
    for _, row in df.iterrows():
        hi = team_idx.get(str(row["home"]), best_match(str(row["home"])))
        ai = team_idx.get(str(row["away"]), best_match(str(row["away"])))
        h_maps.append(maps[hi])
        a_maps.append(maps[ai])
        labels.append(int(row["outcome"]))

    H = torch.FloatTensor(np.array(h_maps))
    A = torch.FloatTensor(np.array(a_maps))
    Y = torch.LongTensor(labels)
    SW = torch.FloatTensor([class_weights[l] for l in labels])

    n_val  = int(len(Y) * 0.15)
    ds     = TensorDataset(H[:-n_val], A[:-n_val], Y[:-n_val], SW[:-n_val])
    dl     = DataLoader(ds, batch_size=batch_size, shuffle=True)
    H_val, A_val, Y_val = H[-n_val:], A[-n_val:], Y[-n_val:]

    cw_t  = torch.FloatTensor([class_weights[0], class_weights[1], class_weights[2]])
    crit  = nn.CrossEntropyLoss(weight=cw_t, reduction="none")
    model = ShotMapCNN()
    opt   = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)

    best_loss, best_state, wait = float("inf"), None, 0

    for epoch in range(epochs):
        model.train()
        for hb, ab, yb, swb in dl:
            opt.zero_grad()
            loss = (crit(model(hb, ab), yb) * swb).mean()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()

        model.eval()
        with torch.no_grad():
            vl = crit(model(H_val, A_val), Y_val).mean().item()

        if vl < best_loss - 1e-4:
            best_loss  = vl
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            wait = 0
        else:
            wait += 1
            if wait >= patience:
                break

    if best_state:
        model.load_state_dict(best_state)
    torch.save(model, SAVE_PATH)
    print(f"  ShotMapCNN saved -> {SAVE_PATH}")
    return model


def load_shot_cnn() -> "ShotMapCNN | None":
    if not os.path.exists(SAVE_PATH):
        return None
    try:
        return torch.load(SAVE_PATH, map_location="cpu", weights_only=False)
    except Exception:
        return None
