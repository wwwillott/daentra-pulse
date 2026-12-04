"""Prepare a bounded snapshot of the active pipeline for the walkthrough."""

from __future__ import annotations

import numpy as np
import pandas as pd

from . import model
from .allocator import allocate
from .config import INFRA_CONSTANTS, TARGET_METROS


CLINIC_FIELDS = (
    "name", "city", "specialty", "provider_count", "estimated_operatories", "shortage_index", "data_source",
)
TREND_FIELDS = ("dental_interest", "medical_interest", "weather_shock_index", "data_source", "weather_source")
SIGNAL_FIELDS = {
    "raw": "raw_interest",
    "baseline": "fft_expected_baseline",
    "residual": "fft_residual",
    "dental_velocity": "dental_velocity",
    "medical_velocity": "medical_velocity",
}


def _source(frame, column):
    if column not in frame:
        return "unavailable"
    return ", ".join(sorted(set(frame[column].dropna().astype(str)))) or "unavailable"


def _sample(fields, row):
    sample = {}
    for field in fields:
        value = row.get(field)
        if isinstance(value, np.generic):
            value = value.item()
        sample[field] = None if pd.isna(value) or (isinstance(value, float) and not np.isfinite(value)) else value
    return sample


def _tensor(features):
    count = model.SEQUENCE_LENGTH
    recent = features.tail(count)
    raw = recent[model.FEATURE_COLUMNS].to_numpy(dtype=np.float32)
    raw = np.nan_to_num(raw, nan=0.0, posinf=0.0, neginf=0.0)
    if not len(raw):
        raw = np.zeros((1, len(model.FEATURE_COLUMNS)), dtype=np.float32)
    if len(raw) < count:
        raw = np.concatenate([np.repeat(raw[:1], count - len(raw), axis=0), raw], axis=0)
    _, mean, scale, _ = model._load_model()
    return {
        "columns": list(model.FEATURE_COLUMNS),
        "dates": model._dates_for(recent, count),
        "raw": raw.tolist(),
        "scaled": ((raw - mean) / scale).tolist(),
    }


def build_tutorial_payload(clinics, raw_trends, features, model_result, metro, scenario, weights):
    """Package the selected clinics, scenario features, and model readouts."""
    recent = features.tail(30)
    signal_dates = model._dates_for(recent, len(recent))
    dates = model._dates_for(raw_trends, len(raw_trends))
    surge = float(model_result["surge_multiplier"])
    w1, w2, w3, alpha, gamma = (float(weights[name]) for name in ("w1", "w2", "w3", "alpha", "gamma"))
    if clinics.empty:
        clinic_sample = {}
        example = {
            "name": "Illustrative clinic",
            "operatories": 8,
            "shortage": 0.65,
            "max_operatories": 8,
            "illustrative": True,
        }
    else:
        ranking_inputs = clinics.loc[:, [field for field in CLINIC_FIELDS if field in clinics]]
        top = allocate(ranking_inputs, surge, w1, w2, w3, alpha, gamma)["clinics"][0]
        clinic_sample = _sample(CLINIC_FIELDS, top)
        example = {
            "name": clinic_sample["name"] or "Selected clinic",
            "operatories": float(top["estimated_operatories"]),
            "shortage": float(top["shortage_index"]),
            "max_operatories": max(float(clinics["estimated_operatories"].max()), 1.0),
            "illustrative": False,
        }
    example.update(w1=w1, w2=w2, w3=w3, alpha=alpha, gamma=gamma, surge=surge)
    trend_sample = _sample(TREND_FIELDS, raw_trends.iloc[-1]) if dates else {}
    feature_sample = _sample(model.FEATURE_COLUMNS, recent.iloc[-1]) if signal_dates else {}
    if dates:
        trend_sample = {"date": dates[-1], **trend_sample}
    if signal_dates:
        feature_sample = {"date": signal_dates[-1], **feature_sample}
    return {
        "context": {
            "metro": TARGET_METROS[metro]["name"],
            "scenario": scenario,
            "clinic_count": len(clinics),
            "dates": {"start": dates[0] if dates else None, "end": dates[-1] if dates else None},
            "clinic_source": _source(clinics, "data_source"),
            "trends_source": _source(raw_trends, "data_source"),
            "weather_source": _source(raw_trends, "weather_source"),
        },
        "signals": {"dates": signal_dates, **{key: recent[column].tolist() for key, column in SIGNAL_FIELDS.items()}},
        "tensor": _tensor(features),
        "model": {
            "attention": [float(value) for value in model_result["attention_weights"][:model.SEQUENCE_LENGTH]],
            "hidden": [float(value) for value in model_result["hidden_activations"][:model.HIDDEN_SIZE]],
            "surge": surge,
        },
        "example": example,
        "constants": {
            "gpu_per_operatory": INFRA_CONSTANTS["GPU_UNITS_PER_OPERATORY"],
            "rate": INFRA_CONSTANTS["GPU_HOURLY_COST_USD"],
            "static_multiplier": INFRA_CONSTANTS["STATIC_PEAK_MULTIPLIER"],
            "hours": 730,
        },
        "schemas": {"clinics": clinic_sample, "trends": trend_sample, "features": feature_sample},
    }
