"""Transparent facility rankings and scenario-based capacity economics."""
from datetime import date, timedelta
import math
import numpy as np
from src.config import INFRA_CONSTANTS


def allocate(clinics_df, surge_multiplier, w1=1, w2=1, w3=1, alpha_scale=1, gamma_buffer=1):
    parameters = np.array([surge_multiplier, w1, w2, w3, alpha_scale, gamma_buffer], dtype=float)
    if not np.isfinite(parameters).all() or (parameters < 0).any():
        raise ValueError("Parameters must be finite and nonnegative")
    if not .75 <= surge_multiplier <= 2.25:
        raise ValueError("Surge multiplier must be between 0.75 and 2.25")
    frame = clinics_df.copy()
    ops = frame['estimated_operatories'].to_numpy(dtype=float)
    shortage = frame['shortage_index'].to_numpy(dtype=float)
    if not np.isfinite(ops).all() or not np.isfinite(shortage).all() or (ops < 0).any():
        raise ValueError("Facility capacity and shortage estimates must be finite and capacity nonnegative")
    base = ops * INFRA_CONSTANTS['GPU_UNITS_PER_OPERATORY']
    rate = INFRA_CONSTANTS['GPU_HOURLY_COST_USD']
    raw = w1 * surge_multiplier + w2 * np.log1p(ops) + w3 * shortage
    # Normalize by a transparent fixed reference so surge-weight changes remain
    # visible even when every facility shares the same metro surge prediction.
    reference = w1 * 2.25 + w2 * np.log1p(max(ops.max(), 1) if len(ops) else 1) + w3 * .98
    frame['priority_score'] = np.clip(100 * raw / reference, 0, 100) if reference else np.zeros(len(ops))
    frame['dynamic_gpus'] = np.ceil(base * (1 + alpha_scale * max(0, surge_multiplier - 1)) + gamma_buffer).astype(int)
    frame['static_gpus'] = np.ceil(base * INFRA_CONSTANTS['STATIC_PEAK_MULTIPLIER']).astype(int)
    frame['action_brief'] = [
        f"Review {int(op)} estimated operatories for passive charting deployment; "
        f"plan {int(gpu)} GPUs for a {surge_multiplier:.2f}x demand scenario. "
        f"Staffing pressure proxy {pressure:.2f}."
        for op, gpu, pressure in zip(ops, frame['dynamic_gpus'], shortage)
    ]
    dynamic = int(frame['dynamic_gpus'].sum())
    static = int(frame['static_gpus'].sum())
    hours = (static - dynamic) * 730
    predicted_load = float(base.sum() * surge_multiplier)
    metrics = dict(static_gpus_required=static, dynamic_gpus_allocated=dynamic,
                   gpu_hours_saved_monthly=hours, monthly_cost_savings_usd=round(hours * rate, 2),
                   sla_headroom_pct=100 * (dynamic - predicted_load) / predicted_load if predicted_load else 0,
                   high_priority_count=int((frame['priority_score'] >= 75).sum()))
    forecast = []
    for day in range(14):
        # Explicit illustrative scenario relaxation with weekly variation.
        projected = np.clip(1 + (surge_multiplier - 1) * math.exp(-day / 10) + .06 * math.sin(2 * math.pi * day / 7), .75, 2.25)
        total = int(np.ceil(base * (1 + alpha_scale * max(0, projected - 1)) + gamma_buffer).sum())
        forecast.append(dict(date=(date.today() + timedelta(days=day)).isoformat(), static_gpus=static, dynamic_gpus=total))
    return dict(clinics=frame.sort_values('priority_score', ascending=False).to_dict('records'),
                metrics=metrics, forecast=forecast,
                forecast_note="Illustrative 14-day scenario projection. Savings assume the current allocation persists for 730 hours.")
