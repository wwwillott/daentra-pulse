"""Small CPU Attention-GRU demo for dental/medical demand surge estimates.

The model is trained on seeded synthetic examples. Its outputs are a demo signal,
not operational demand forecasts or clinical recommendations.
"""

from __future__ import annotations

import fcntl
import json
import os
import tempfile
import threading
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import numpy as np

try:
    import torch
    from torch import nn
except ImportError:  # Keep module import available for data-only tooling.
    torch = None
    nn = None

FEATURE_COLUMNS = [
    "dental_velocity",
    "medical_velocity",
    "dental_acceleration",
    "medical_acceleration",
    "fft_residual",
    "weekly_harmonic_power",
    "dow_sin",
    "dow_cos",
    "is_q4_deductible_rush",
    "weather_shock_index",
]
SEQUENCE_LENGTH = 14
HIDDEN_SIZE = 32
MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "surge_attention_gru.pt"
LOCK_PATH = MODEL_PATH.with_suffix(".lock")
_LOADED: tuple[Any, np.ndarray, np.ndarray, dict] | None = None
_CACHE_LOCK = threading.RLock()


def _torch():
    if torch is None or nn is None:  # pragma: no cover - environment dependent
        raise RuntimeError("The surge demo requires PyTorch; install it to train or predict.")
    return torch, nn


if nn is not None:
    class SurgeAttentionGRU(nn.Module):
        """Two-layer 10-input/14-step Attention-GRU returning named tensors."""

        def __init__(self):
            super().__init__()
            self.gru = nn.GRU(10, HIDDEN_SIZE, num_layers=2, dropout=0.1, batch_first=True)
            self.attention = nn.Linear(HIDDEN_SIZE, 1)
            self.projection = nn.Linear(HIDDEN_SIZE, 16)
            self.output = nn.Linear(16, 1)

        def forward(self, values):
            activations, _ = self.gru(values)
            weights = torch.softmax(self.attention(activations).squeeze(-1), dim=1)
            context = torch.sum(activations * weights.unsqueeze(-1), dim=1)
            logits = self.output(torch.relu(self.projection(context)))
            multiplier = 0.75 + 1.5 * torch.sigmoid(logits)
            # Attention-weighted feature magnitude is a normalized salience view;
            # predict() also reports local gradient sensitivity in scaled inputs.
            salience = torch.sum(values.abs() * weights.unsqueeze(-1), dim=1)
            salience = salience / salience.sum(dim=-1, keepdim=True).clamp_min(1e-12)
            return {
                "surge_multiplier": multiplier,
                "attention_weights": weights,
                "input_importance": salience,
                "hidden_activations": activations.mean(dim=1),
            }
else:
    class SurgeAttentionGRU:  # pragma: no cover - torch-less import fallback
        def __init__(self):
            _torch()


def _make_model():
    _torch()
    return SurgeAttentionGRU()


def _synthetic_data(seed: int = 4107, examples: int = 384):
    """Create realistic daily histories and synthetic 72-hour targets.

    The feature construction mirrors src/features.py. Five balanced history
    types cover baseline, demand inversion, Q4 ramp, storm rebound and a
    cancellation/rebound pattern so allocator stress scenarios are represented.
    """
    rng = np.random.default_rng(seed)
    x = np.zeros((examples, SEQUENCE_LENGTH, len(FEATURE_COLUMNS)), dtype=np.float32)
    y = np.zeros(examples, dtype=np.float32)
    for i in range(examples):
        days = np.arange(30 + SEQUENCE_LENGTH + 3, dtype=np.float32)
        pattern = i % 5
        dental_trend, medical_trend = rng.uniform(-.025, .04, 2)
        dental = (rng.uniform(45, 70) + dental_trend * days
                  + rng.uniform(2, 7) * np.sin(2 * np.pi * days / 7)
                  + rng.normal(0, .6, len(days)))
        medical = (rng.uniform(45, 70) + medical_trend * days
                   + rng.uniform(2, 7) * np.sin(2 * np.pi * (days - 1) / 7)
                   + rng.normal(0, .6, len(days)))

        start = date(2024, 11, 1) if pattern == 2 else date(
            2024, int(rng.integers(1, 10)), int(rng.integers(1, 20)))
        dates = [start + timedelta(days=int(day)) for day in days]
        q4 = np.array([float(d.month in (11, 12)) for d in dates])
        ramp_start = 30
        ramp = np.linspace(0, 1, SEQUENCE_LENGTH + 3)
        storm_start = int(rng.integers(36, 42))
        if pattern == 1:  # medical inversion ramp, with weather shock
            medical[ramp_start:] += 35.0 * ramp
        elif pattern == 2:  # Q4 deductible rush
            if rng.random() < .5:
                dental[ramp_start:] += 30.0 * ramp
        elif pattern == 3:  # storm interruption then recovery
            dental[storm_start:storm_start + 5] *= np.array([.60, .65, 1.15, 1.40, 1.45])
            medical[storm_start:storm_start + 5] *= np.array([.60, .65, 1.15, 1.40, 1.45])
        elif pattern == 4:  # cancellations followed by a sharp return
            dental[-5:] *= np.array([1.0, .88, .62, 1.10, 1.38])
            medical[-5:] *= np.array([1.0, .92, .70, 1.05, 1.30])

        weather_shock = np.zeros(len(days), dtype=np.float32)
        weather_shock[0] = np.clip(rng.normal(.02, .04), 0, 1)
        for t in range(1, len(days)):
            weather_shock[t] = np.clip(.52 * weather_shock[t - 1] + rng.normal(.0, .09), 0, 1)
        if pattern == 3:
            weather_shock[storm_start:storm_start + 5] = np.array([1.0, .8, .2, 0.0, 0.0])
        elif pattern == 1:
            weather_shock[ramp_start:] = np.maximum(weather_shock[ramp_start:], .70 * ramp)
        weather = np.clip(weather_shock + .65 * np.r_[0, 0, weather_shock[:-2]], 0, 1)

        # Match rolling MA7/MA30 ratios and 3-day differences in features.py.
        d7 = np.convolve(dental, np.ones(7) / 7, mode="full")[:len(days)]
        m7 = np.convolve(medical, np.ones(7) / 7, mode="full")[:len(days)]
        d30 = np.convolve(dental, np.ones(30) / 30, mode="full")[:len(days)]
        m30 = np.convolve(medical, np.ones(30) / 30, mode="full")[:len(days)]
        dvel, mvel = d7 / (d30 + 1e-5), m7 / (m30 + 1e-5)
        dacc = np.r_[np.zeros(3), dvel[3:] - dvel[:-3]]
        macc = np.r_[np.zeros(3), mvel[3:] - mvel[:-3]]
        raw_interest = (dental + medical) / 2
        fft_residual = np.zeros(len(days), dtype=np.float32)
        weekly_power = np.zeros(len(days), dtype=np.float32)
        for t in range(len(days)):
            segment = raw_interest[max(0, t - 29):t + 1]
            n = len(segment)
            if n < 3:
                continue
            axis = np.arange(n)
            trend = np.polyval(np.polyfit(axis, segment, 1), axis)
            spectrum = np.fft.rfft(segment - trend)
            power = np.abs(spectrum) ** 2
            power[0] = 0
            frequencies = np.fft.rfftfreq(n)
            keep = np.argsort(power[1:])[-min(3, len(power) - 1):] + 1
            filtered = np.zeros_like(spectrum)
            filtered[keep] = spectrum[keep]
            baseline = float((np.fft.irfft(filtered, n=n) + trend)[-1])
            fft_residual[t] = raw_interest[t] - baseline
            total = power.sum()
            weekly_bin = int(np.argmin(np.abs(frequencies - 1 / 7)))
            weekly_power[t] = power[weekly_bin] / total if total > 1e-12 else 0.0
        dow = np.array([d.weekday() for d in dates])
        raw = np.stack([
            dvel, mvel, dacc, macc, fft_residual, weekly_power,
            np.sin(2 * np.pi * dow / 7), np.cos(2 * np.pi * dow / 7), q4, weather,
        ], axis=1)
        input_start, input_end = 30, 30 + SEQUENCE_LENGTH
        x[i] = raw[input_start:input_end]

        # Synthetic 72-hour target: baseline is around 1.0; rising ratios,
        # positive acceleration/residual, Q4 and weather rebound raise it.
        recent = slice(input_end - 3, input_end)
        vel_d, vel_m = float(dvel[recent].mean()), float(mvel[recent].mean())
        acc_d, acc_m = float(dacc[recent].mean()), float(macc[recent].mean())
        rebound = max(float(weather[input_end:input_end + 3].mean()), float(weather[recent].mean()))
        velocity_pressure = .90 * (max(0.0, vel_d - 1.0) + max(0.0, vel_m - 1.0))
        velocity_relief = .12 * (min(0.0, vel_d - 1.0) + min(0.0, vel_m - 1.0))
        acceleration_pressure = .65 * (max(0.0, acc_d) + max(0.0, acc_m))
        spectral_pressure = .016 * float(np.maximum(0, fft_residual[recent]).mean())
        calendar_pressure = .05 * float(q4[input_start:input_end].max())
        weather_pressure = .24 * rebound
        y[i] = np.clip(1.0 + velocity_pressure + velocity_relief + acceleration_pressure
                       + spectral_pressure + calendar_pressure + weather_pressure
                       + rng.normal(0, .02), .75, 2.25)
    return x, y


def _train_and_save() -> dict:
    torch, _ = _torch()
    torch.set_num_threads(1)
    torch.manual_seed(4107)
    np.random.seed(4107)
    x, y = _synthetic_data()
    rng = np.random.default_rng(4107)
    order = rng.permutation(len(x))
    split = max(1, int(len(x) * .8))
    train_idx, val_idx = order[:split], order[split:]
    mean = x[train_idx].reshape(-1, 10).mean(axis=0).astype(np.float32)
    scale = x[train_idx].reshape(-1, 10).std(axis=0).astype(np.float32)
    scale[scale < 1e-6] = 1.0
    x_scaled = (x - mean) / scale
    tx = torch.tensor(x_scaled, dtype=torch.float32)
    ty = torch.tensor(y, dtype=torch.float32)
    model = _make_model()
    optimizer = torch.optim.Adam(model.parameters(), lr=.008)
    loss_fn = torch.nn.MSELoss()
    model.train()
    # Small full-batch CPU job with a fixed seed for reproducible demo artifacts.
    train_ids = torch.tensor(train_idx, dtype=torch.long)
    for _ in range(80):
        optimizer.zero_grad()
        prediction = model(tx[train_ids])["surge_multiplier"].squeeze(-1)
        loss = loss_fn(prediction, ty[train_ids])
        loss.backward()
        optimizer.step()
    model.eval()
    with torch.no_grad():
        train_pred = model(tx[train_idx])["surge_multiplier"].squeeze(-1).numpy()
        val_pred = model(tx[val_idx])["surge_multiplier"].squeeze(-1).numpy() if len(val_idx) else train_pred
    report = {
        "data": "seeded synthetic baseline, inversion, Q4, storm and rebound histories with a 72-hour-ahead target",
        "examples": int(len(x)),
        "train_examples": int(len(train_idx)),
        "validation_examples": int(len(val_idx)),
        "epochs": 80,
        "train_mae": float(np.mean(np.abs(train_pred - y[train_idx]))),
        "validation_mae": float(np.mean(np.abs(val_pred - y[val_idx]))) if len(val_idx) else None,
        "validation_note": "random holdout from the same synthetic generator; not real-world validation",
    }
    payload = {
        "state_dict": model.state_dict(),
        "mean": torch.tensor(mean),
        "scale": torch.tensor(scale),
        "feature_columns": FEATURE_COLUMNS,
        "report": report,
        "version": 1,
    }
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix="surge_attention_gru.", suffix=".tmp", dir=MODEL_PATH.parent)
    os.close(fd)
    try:
        torch.save(payload, temp_name)
        os.replace(temp_name, MODEL_PATH)
    finally:
        if os.path.exists(temp_name):
            os.unlink(temp_name)
    return report


def train_model() -> dict:
    """Train once under a process lock and atomically save weights plus scaler."""
    global _LOADED
    torch, _ = _torch()
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("a+b") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        if MODEL_PATH.exists():
            payload = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
            report = payload.get("report", {"status": "already trained"})
        else:
            report = _train_and_save()
        fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
    with _CACHE_LOCK:
        _LOADED = None
    return report


def _load_model():
    global _LOADED
    if _LOADED is not None:
        return _LOADED
    torch, _ = _torch()
    if not MODEL_PATH.exists():
        train_model()
    with _CACHE_LOCK:
        if _LOADED is None:
            payload = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
            if payload.get("feature_columns") != FEATURE_COLUMNS:
                raise RuntimeError("Saved model feature columns do not match this source version.")
            model = _make_model()
            model.load_state_dict(payload["state_dict"])
            model.eval()
            _LOADED = (model, payload["mean"].numpy(), payload["scale"].numpy(), payload.get("report", {}))
        return _LOADED


def _dates_for(df: Any, count: int) -> list[str]:
    from datetime import date, datetime

    if "date" in df.columns:
        raw = list(df["date"])
        values = []
        for item in raw:
            try:
                if hasattr(item, "to_pydatetime"):
                    item = item.to_pydatetime()
                parsed = item if isinstance(item, (date, datetime)) else datetime.fromisoformat(str(item))
                values.append(parsed.strftime("%Y-%m-%d"))
            except (TypeError, ValueError, OverflowError):
                values.append("")
    elif hasattr(df.index, "strftime"):
        values = df.index.strftime("%Y-%m-%d").tolist()
    else:
        values = [str(i) for i in range(len(df))]
    values = values[-count:]
    if len(values) < count:
        values = ["" for _ in range(count - len(values))] + values
    return values


def predict(features_df: Any) -> dict:
    """Predict one bounded demo surge multiplier from the latest 14 feature rows."""
    if not hasattr(features_df, "columns") or not hasattr(features_df, "__getitem__"):
        raise TypeError("features_df must be a DataFrame-like object")
    missing = [c for c in FEATURE_COLUMNS if c not in features_df.columns]
    if missing:
        raise ValueError(f"Missing required feature columns: {', '.join(missing)}")
    values = features_df[FEATURE_COLUMNS].to_numpy(dtype=np.float32)
    values = np.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0)
    if not len(values):
        values = np.zeros((1, 10), dtype=np.float32)
    values = values[-SEQUENCE_LENGTH:]
    if len(values) < SEQUENCE_LENGTH:
        values = np.concatenate([np.repeat(values[:1], SEQUENCE_LENGTH - len(values), axis=0), values], axis=0)
    model, mean, scale, _ = _load_model()
    torch, _ = _torch()
    x = torch.tensor(((values - mean) / scale)[None, :, :], dtype=torch.float32, requires_grad=True)
    output = model(x)
    multiplier = output["surge_multiplier"]
    # Absolute gradient in standardized input coordinates, aggregated over time;
    # this is local sensitivity, not causal attribution.
    grads = torch.autograd.grad(multiplier.sum(), x, retain_graph=False)[0].abs()[0]
    importance = grads.mean(dim=0).detach().numpy()
    total = float(importance.sum())
    importance = importance / total if total > 1e-12 else np.full(10, .1)
    return {
        "surge_multiplier": float(multiplier.detach().item()),
        "attention_weights": [float(v) for v in output["attention_weights"].detach().numpy()[0]],
        "input_importance": [float(v) for v in importance],
        "input_importance_method": "normalized mean absolute local sensitivity in standardized input coordinates; not causal attribution",
        "hidden_activations": [float(v) for v in output["hidden_activations"].detach().numpy()[0]],
        "dates": _dates_for(features_df, SEQUENCE_LENGTH),
        "limitations": "Demo model trained on seeded synthetic data; its holdout score does not establish real-world accuracy.",
    }


if __name__ == "__main__":
    print(json.dumps(train_model(), indent=2, sort_keys=True))
