"""Read-only pipeline payload builder for the oscilloscope neural UI.

Orchestrates existing ingestion, feature engineering, model inference, and
configuration modules without altering any underlying math or data flow.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import ingest_clinics, ingest_trends, model
from .config import INFRA_CONSTANTS, TARGET_METROS
from .features import FEATURE_COLUMNS, apply_scenario, build_features
from .trends_csv import google_trends_links

SCENARIO_IDS = ("baseline", "inversion", "q4", "storm")


def _safe_float(value, default: float = 0.0) -> float:
    """Return a finite Python float, falling back to default on NaN/Inf."""
    try:
        numeric = float(value)
        return numeric if np.isfinite(numeric) else float(default)
    except (TypeError, ValueError):
        return float(default)


def _safe_list(values, default: float = 0.0) -> list[float]:
    return [_safe_float(v, default) for v in values]


def _source_label(frame: pd.DataFrame, column: str) -> str:
    if column not in frame or frame.empty:
        return "unavailable"
    values = [str(v) for v in frame[column].dropna().unique()]
    return ", ".join(dict.fromkeys(values)) or "unavailable"


def _fft_spectrum(raw_interest: pd.Series) -> list[dict[str, float]]:
    """Compute trailing 30-day detrended periodogram matching nn_visualizer."""
    values = pd.to_numeric(raw_interest.tail(30), errors="coerce").fillna(0.0).to_numpy(dtype=float)
    if len(values) < 4:
        return []
    x_days = np.arange(len(values), dtype=float)
    values = values - np.polyval(np.polyfit(x_days, values, 1), x_days)
    frequencies = np.fft.rfftfreq(len(values), d=1.0)
    power = np.abs(np.fft.rfft(values)) ** 2 / len(values)
    valid = (frequencies > 0) & (frequencies >= 1.0 / 365.0) & (frequencies <= 0.5)
    periods = 1.0 / frequencies[valid]
    powers = power[valid]
    return [
        {"period_days": round(_safe_float(p), 2), "power": round(_safe_float(pw), 4)}
        for p, pw in zip(periods, powers)
    ]


def _serialize_clinics(clinics: pd.DataFrame, metro: str) -> list[dict]:
    if clinics is None or clinics.empty:
        return []
    records = []
    for idx, (_, row) in enumerate(clinics.iterrows()):
        cid = row.get("clinic_id") or row.get("address_key") or f"{metro}-{idx}"
        records.append({
            "id": str(cid),
            "name": str(row.get("name", "Clinic")),
            "city": str(row.get("city", "")),
            "zip": str(row.get("zip", "")),
            "specialty": str(row.get("specialty", "")),
            "provider_count": int(max(0.0, _safe_float(row.get("provider_count", 1), 1.0))),
            "estimated_operatories": _safe_float(row.get("estimated_operatories", 1), 1.0),
            "shortage_index": _safe_float(row.get("shortage_index", 0.5), 0.5),
            "lat": _safe_float(row.get("lat", 0.0), 0.0),
            "lon": _safe_float(row.get("lon", 0.0), 0.0),
            "data_source": str(row.get("data_source", "unavailable")),
        })
    return records


def _serialize_scenario(raw_trends: pd.DataFrame, scenario: str, mean: np.ndarray, scale: np.ndarray) -> dict:
    trends = apply_scenario(raw_trends.copy(), scenario)
    features = build_features(trends)
    prediction = model.predict(features)

    seq_len = model.SEQUENCE_LENGTH
    recent_tensor = features.tail(seq_len)
    raw_mat = np.nan_to_num(
        recent_tensor[FEATURE_COLUMNS].to_numpy(dtype=np.float32),
        nan=0.0, posinf=0.0, neginf=0.0,
    )
    if not len(raw_mat):
        raw_mat = np.zeros((1, len(FEATURE_COLUMNS)), dtype=np.float32)
    if len(raw_mat) < seq_len:
        raw_mat = np.concatenate([np.repeat(raw_mat[:1], seq_len - len(raw_mat), axis=0), raw_mat], axis=0)
    scaled_mat = (raw_mat - mean) / scale

    latest = features.iloc[-1] if not features.empty else pd.Series(0.0, index=FEATURE_COLUMNS)
    latest_features = [_safe_float(latest.get(col, 0.0)) for col in FEATURE_COLUMNS]

    hidden = np.asarray(prediction.get("hidden_activations", np.zeros(32)), dtype=float).reshape(-1)
    hidden = np.nan_to_num(np.pad(hidden, (0, max(0, 32 - len(hidden))))[:32], nan=0.0)
    hidden_groups = hidden.reshape(8, 4).mean(axis=1)

    signal_frame = features.tail(90)
    signal_dates = model._dates_for(signal_frame, len(signal_frame))

    return {
        "surge_multiplier": _safe_float(prediction.get("surge_multiplier", 1.0), 1.0),
        "attention_weights": _safe_list(prediction.get("attention_weights", [1.0 / seq_len] * seq_len), 1.0 / seq_len),
        "input_importance": _safe_list(prediction.get("input_importance", [0.1] * len(FEATURE_COLUMNS)), 0.1),
        "hidden_activations": _safe_list(hidden),
        "hidden_groups": _safe_list(hidden_groups),
        "dates": list(prediction.get("dates", model._dates_for(recent_tensor, seq_len))),
        "latest_features": latest_features,
        "tensor_scaled": [_safe_list(row) for row in scaled_mat],
        "signals": {
            "dates": signal_dates,
            "dental_interest": _safe_list(signal_frame["dental_interest"]),
            "medical_interest": _safe_list(signal_frame["medical_interest"]),
            "raw_interest": _safe_list(signal_frame["raw_interest"]),
            "fft_expected_baseline": _safe_list(signal_frame["fft_expected_baseline"]),
            "fft_residual": _safe_list(signal_frame["fft_residual"]),
            "weather_shock_index": _safe_list(signal_frame["weather_shock_index"]),
            "dow_sin": _safe_list(signal_frame["dow_sin"]),
            "dow_cos": _safe_list(signal_frame["dow_cos"]),
            "is_q4_deductible_rush": _safe_list(signal_frame["is_q4_deductible_rush"]),
        },
        "fft_spectrum": _fft_spectrum(signal_frame["raw_interest"]),
    }


def build_oscilloscope_payload(
    metro: str = "SF",
    offline: bool = False,
    refresh: bool = False,
    import_feedback: dict | None = None,
) -> dict:
    """Build the complete JSON-safe oscilloscope payload for all four scenarios."""
    metro = metro.upper()
    if metro not in TARGET_METROS:
        raise ValueError(f"Unsupported metro: {metro}")

    all_clinics = ingest_clinics.load_clinics(metro=metro, refresh=refresh, offline=offline)
    raw_trends = ingest_trends.load_trends(metro=metro, refresh=refresh, offline=offline)
    _, mean, scale, _ = model._load_model()

    scenarios = {
        sc: _serialize_scenario(raw_trends, sc, mean, scale)
        for sc in SCENARIO_IDS
    }
    trend_dates = model._dates_for(raw_trends, len(raw_trends)) if not raw_trends.empty else []

    return {
        "meta": {
            "metro": metro,
            "metro_name": TARGET_METROS[metro]["name"],
            "metros": {k: v["name"] for k, v in TARGET_METROS.items()},
            "center": {
                "lat": _safe_float(TARGET_METROS[metro].get("center_lat", 37.7749), 37.7749),
                "lon": _safe_float(TARGET_METROS[metro].get("center_lon", -122.4194), -122.4194),
                "zoom": _safe_float(TARGET_METROS[metro].get("zoom", 10.5), 10.5),
            },
            "offline": bool(offline),
            "clinic_source": _source_label(all_clinics, "data_source"),
            "trends_source": _source_label(raw_trends, "data_source"),
            "weather_source": _source_label(raw_trends, "weather_source"),
            "trends_status": ingest_trends.get_trends_status(metro),
            "trends_links": google_trends_links(metro),
            "date_start": trend_dates[0] if trend_dates else None,
            "date_end": trend_dates[-1] if trend_dates else None,
            "constants": {
                "gpu_per_operatory": _safe_float(INFRA_CONSTANTS["GPU_UNITS_PER_OPERATORY"], 0.5),
                "rate": _safe_float(INFRA_CONSTANTS["GPU_HOURLY_COST_USD"], 1.15),
                "static_multiplier": _safe_float(INFRA_CONSTANTS["STATIC_PEAK_MULTIPLIER"], 1.85),
                "hours": 730,
            },
            "import_feedback": import_feedback,
        },
        "feature_columns": list(FEATURE_COLUMNS),
        "clinics": _serialize_clinics(all_clinics, metro),
        "scenarios": scenarios,
    }
