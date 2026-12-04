"""Small, live views of the Pulse model and its allocation assumptions."""
from __future__ import annotations

import numpy as np
import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st
from streamlit_agraph import agraph, Config, Edge, Node

FEATURE_COLUMNS = [
    "dental_velocity", "medical_velocity", "dental_acceleration", "medical_acceleration",
    "fft_residual", "weekly_harmonic_power", "dow_sin", "dow_cos",
    "is_q4_deductible_rush", "weather_shock_index",
]
FEATURE_LABELS = [
    "Dental momentum", "Medical momentum", "Dental acceleration", "Medical acceleration",
    "Spectral residual", "Weekly rhythm", "Weekday · sin", "Weekday · cos",
    "Year-end benefits", "Weather pressure",
]
PALETTE = {
    "bg": "rgba(11, 16, 21, .18)",
    "surface": "rgba(18, 27, 35, .78)",
    "grid": "rgba(165, 185, 200, .10)",
    "text": "#edf3f5",
    "mint": "#79dcc5",
    "blue": "#a5b9eb",
    "amber": "#e9bd7a",
    "red": "#ee9199",
    "muted": "#a2b2bd",
}


def _values(raw, count, default=0.0):
    try:
        arr = np.asarray(raw, dtype=float).reshape(-1)
    except (TypeError, ValueError):
        arr = np.array([], dtype=float)
    arr = np.nan_to_num(arr, nan=default, posinf=default, neginf=default)
    return np.pad(arr, (0, max(0, count - len(arr))), constant_values=default)[:count]


def _normalise(x):
    x = np.asarray(x, dtype=float)
    if not x.size or np.ptp(x) < 1e-9:
        return np.full(x.shape, .5, dtype=float)
    return (x - np.min(x)) / np.ptp(x)


def _color(value):
    if value >= .72:
        return "#713d45"
    if value >= .42:
        return "#6b532f"
    return "#28564e"


def _dark_layout(height=380, **kwargs):
    layout = dict(
        height=height, paper_bgcolor="rgba(0,0,0,0)", plot_bgcolor=PALETTE["bg"],
        font={"color": PALETTE["text"], "family": "Inter, system-ui, sans-serif", "size": 12},
        margin={"l": 48, "r": 18, "t": 30, "b": 44},
        xaxis={"gridcolor": PALETTE["grid"], "zerolinecolor": PALETTE["grid"]},
        yaxis={"gridcolor": PALETTE["grid"], "zerolinecolor": PALETTE["grid"]},
        hoverlabel={"bgcolor": "#121b23", "bordercolor": "#40525e", "font_color": PALETTE["text"]},
    )
    layout.update(kwargs)
    return layout


def render_live_nn_graph(features: pd.DataFrame, prediction: dict):
    """Draw ten current input features through eight aggregates to attention/output."""
    if features is None or features.empty:
        st.info("No feature rows are available for this selection.")
        return
    latest = features.iloc[-1]
    input_values = _values([latest.get(key, 0) for key in FEATURE_COLUMNS], 10)
    salience = _values(prediction.get("input_importance"), 10, .1)
    salience = salience / salience.max() if salience.max(initial=0) > 0 else np.full(10, .1)
    raw_hidden = _values(prediction.get("hidden_activations"), 32, 0)
    # The model has 32 hidden units; the requested graph groups them into eight
    # readable nodes while retaining the full temporal attention sequence below.
    hidden = raw_hidden.reshape(8, 4).mean(axis=1)
    hidden_level = _normalise(hidden)
    temporal_attention = _values(prediction.get("attention_weights"), 14, 1 / 14)
    temporal_attention = temporal_attention / temporal_attention.sum() if temporal_attention.sum() > 0 else np.full(14, 1 / 14)

    nodes = []
    for i, (key, value) in enumerate(zip(FEATURE_COLUMNS, input_values)):
        intensity = float(salience[i])
        readable_name = FEATURE_LABELS[i]
        nodes.append(Node(
            id=f"input-{i}", label=readable_name, size=17 + 8 * salience[i],
            color={"background": _color(intensity), "border": "#dce5ec", "highlight": {"background": "#294877", "border": "#ffffff"}, "hover": {"background": "#294877", "border": "#ffffff"}},
            font={"color": "#e6edf3", "size": 12},
            title=f"Current value: {value:.3f}\nRelative local sensitivity: {salience[i]:.2f}", level=0,
        ))
    for i, value in enumerate(hidden):
        level = float(hidden_level[i])
        nodes.append(Node(
            id=f"hidden-{i}", label=f"Group {i + 1}", size=21 + 8 * level,
            color={"background": _color(level), "border": "#dce5ec", "highlight": {"background": "#294877", "border": "#ffffff"}, "hover": {"background": "#294877", "border": "#ffffff"}},
            font={"color": "#f1f5f8", "size": 15}, title=f"Grouped activation: {value:.3f}", level=1,
        ))
    surge = float(prediction.get("surge_multiplier", 1) or 1)
    nodes.extend([
        Node(id="attention", label="14-day\nattention", size=28, color={"background": "#28564e", "border": PALETTE["mint"], "highlight": {"background": "#294877", "border": "#ffffff"}, "hover": {"background": "#294877", "border": "#ffffff"}}, font={"color": "#fff", "size": 12}, title="Pools information across the 14-day input sequence", level=2),
        Node(id="output", label=f"Surge\n{surge:.2f}×", size=31, color={"background": _color((surge-.75)/1.5), "border": "#a9dbf2", "highlight": {"background": "#294877", "border": "#ffffff"}, "hover": {"background": "#294877", "border": "#ffffff"}}, font={"color": "#fff", "size": 13}, title=f"Modeled surge: {surge:.2f}×", level=3),
    ])
    edges = []
    for i in range(10):
        for j in range(8):
            # Connectivity is schematic; edge styling intentionally carries no model weights.
            edges.append(Edge(source=f"input-{i}", target=f"hidden-{j}", width=.8, color="rgba(162,178,189,.16)"))
    for j in range(8):
        edges.append(Edge(source=f"hidden-{j}", target="attention", width=1.1, color="rgba(121,220,197,.32)"))
    edges.append(Edge(source="attention", target="output", width=4, color=PALETTE["mint"], title="Attention pooled surge estimate"))
    config = Config(
        width=1000, height=540, directed=False, physics=False,
        hierarchical=True, direction="LR", sortMethod="directed", levelSeparation=190, nodeSpacing=58,
        backgroundColor="transparent",
        nodeHighlightBehavior=True, highlightColor="#294877", collapsible=False,
        node={"shape": "dot", "font": {"color": PALETTE["text"]}},
        link={"color": "#577182"},
    )
    # streamlit-agraph appends 'px' to its constructor width, including strings.
    config.width = "100%"
    st.markdown('<div class="section-rule"></div>', unsafe_allow_html=True)
    agraph(nodes=nodes, edges=edges, config=config)
    st.caption("Schematic view: 32 recurrent activations are averaged into eight display groups. Connections do not represent learned edge weights. Input node size shows relative local sensitivity; the 14-day attention distribution is shown below.")
    render_attention_and_allocation_charts(prediction, {}, {}, {}, show_attention=True, show_allocation=False)


def render_fft_decomposition_chart(trends: pd.DataFrame, features: pd.DataFrame | None = None):
    """Show the feature pipeline's rolling FFT expected baseline and residual."""
    frame = features if features is not None and not features.empty else trends
    if frame is None or frame.empty or "fft_expected_baseline" not in frame or "fft_residual" not in frame:
        st.info("FFT diagnostics are not available for this trend history.")
        return
    raw = pd.to_numeric(frame.get("raw_interest", (frame.get("dental_interest", 0) + frame.get("medical_interest", 0)) / 2), errors="coerce")
    baseline = pd.to_numeric(frame["fft_expected_baseline"], errors="coerce")
    residual = pd.to_numeric(frame["fft_residual"], errors="coerce")
    if isinstance(frame.index, pd.DatetimeIndex):
        dates = frame.index
    elif "date" in frame:
        dates = pd.to_datetime(frame["date"])
    else:
        dates = np.arange(len(frame))
    top, bottom = st.columns([1.15, 1])
    with top:
        st.markdown("#### Search interest and expected baseline")
        fig = make_subplots(rows=2, cols=1, shared_xaxes=True, vertical_spacing=.13, row_heights=[.62, .38])
        positive_anomaly = np.where(raw.to_numpy(dtype=float) > baseline.to_numpy(dtype=float), raw.to_numpy(dtype=float), baseline.to_numpy(dtype=float))
        fig.add_trace(go.Scatter(x=dates, y=baseline, name="FFT expected baseline", line={"color": PALETTE["blue"], "width": 1.5, "dash": "dash"}), row=1, col=1)
        fig.add_trace(go.Scatter(x=dates, y=positive_anomaly, name="Above baseline", line={"width": 0}, fill="tonexty", fillcolor="rgba(238,145,153,.16)", hoverinfo="skip"), row=1, col=1)
        fig.add_trace(go.Scatter(x=dates, y=raw, name="Raw interest", line={"color": PALETTE["mint"], "width": 2}), row=1, col=1)
        fig.add_trace(go.Scatter(x=dates, y=residual, name="Residual", line={"color": PALETTE["red"], "width": 1.5}, fill="tozeroy", fillcolor="rgba(238,145,153,.13)"), row=2, col=1)
        fig.update_layout(**_dark_layout(height=430), legend={"orientation": "h", "y": 1.12, "x": 0, "font": {"size": 10}}, hovermode="x unified")
        fig.update_xaxes(gridcolor=PALETTE["grid"], zerolinecolor=PALETTE["grid"])
        fig.update_yaxes(gridcolor=PALETTE["grid"], zerolinecolor=PALETTE["grid"])
        fig.update_yaxes(title_text="Interest index", row=1, col=1)
        fig.update_yaxes(title_text="Residual", zeroline=True, zerolinecolor=PALETTE["muted"], row=2, col=1)
        st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})
        st.caption("The baseline uses the top three Fourier harmonics from each trailing 30-day window. Shading marks input values above baseline; residual equals raw interest minus baseline.")
    with bottom:
        st.markdown("#### Search power by cycle period")
        values = raw.tail(30).fillna(0).to_numpy(dtype=float)
        if len(values) >= 4:
            x_days = np.arange(len(values), dtype=float)
            if len(values) >= 3:
                values = values - np.polyval(np.polyfit(x_days, values, 1), x_days)
            else:
                values = values - np.mean(values)
            frequencies = np.fft.rfftfreq(len(values), d=1)
            power = np.abs(np.fft.rfft(values)) ** 2 / len(values)
            valid = (frequencies > 0) & (frequencies >= 1 / 365) & (frequencies <= .5)
            periods, powers = 1 / frequencies[valid], power[valid]
        else:
            periods, powers = np.array([]), np.array([])
        psd = go.Figure()
        if len(periods):
            nearest = int(np.argmin(np.abs(periods - 7)))
            bar_colors = [PALETTE["blue"]] * len(periods)
            if abs(periods[nearest] - 7) <= 1.5:
                bar_colors[nearest] = PALETTE["amber"]
            psd.add_trace(go.Bar(x=[f"{p:.1f}" for p in periods], y=powers, marker_color=bar_colors, hovertemplate="Period: %{x} days<br>Power: %{y:.2f}<extra></extra>"))
        else:
            psd.add_annotation(text="Not enough history for a stable spectrum", x=.5, y=.5, xref="paper", yref="paper", showarrow=False)
        psd.update_layout(**_dark_layout(height=430), xaxis_title="Cycle period (days)", yaxis_title="Detrended power")
        st.plotly_chart(psd, use_container_width=True, config={"displayModeBar": False})
        resolution = (len(raw.tail(30)) / 2) if len(raw.tail(30)) else 0
        st.caption(f"Weekly cycle is highlighted when a sampled period is near 7 days. With {len(raw.tail(30))} daily samples, frequency spacing is about 1/{len(raw.tail(30))} cycles/day (≈{resolution:.0f}-day period resolution at the lowest frequency); peaks are descriptive only.")


def render_attention_and_allocation_charts(prediction: dict, allocation: dict, metrics: dict, infra: dict, *, show_attention: bool = False, show_allocation: bool = True):
    """Plot temporal attention and the allocator's 14-day static/dynamic curve."""
    attention = _values(prediction.get("attention_weights"), 14, 1 / 14)
    dates = prediction.get("dates", [])
    if len(dates) != len(attention):
        dates = [f"T−{len(attention) - i - 1}d" for i in range(len(attention))]
    if show_attention and show_allocation:
        left, right = st.columns([1, 1.4])
    elif show_attention:
        left, right = st.container(), None
    else:
        left, right = None, st.container()
    if show_attention:
        with left:
            st.markdown("#### Temporal attention · 14 input days")
            fig = go.Figure(go.Bar(x=dates, y=attention, marker_color=[PALETTE["amber"] if i == int(np.argmax(attention)) else PALETTE["blue"] for i in range(len(attention))], hovertemplate="Day: %{x}<br>Attention: %{y:.1%}<extra></extra>"))
            fig.update_layout(**_dark_layout(height=300), xaxis_title="Input day", yaxis_title="Attention share")
            fig.update_yaxes(tickformat=".0%", rangemode="tozero")
            st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False}, key="pulse_temporal_attention")
    if show_allocation:
        with right:
            st.markdown("#### Illustrative GPU allocation · 14-day projection")
            forecast = allocation.get("forecast", []) if allocation else []
            if forecast:
                frame = pd.DataFrame(forecast)
                x = frame["date"] if "date" in frame else frame.index
                fig = go.Figure()
                if "static_gpus" in frame:
                    fig.add_trace(go.Scatter(x=x, y=frame["static_gpus"], name="Static allocation", mode="lines", line={"color": PALETTE["muted"], "dash": "dash", "width": 1.8}, hovertemplate="%{x}<br>Static: %{y:.2f} GPUs<extra></extra>"))
                if "dynamic_gpus" in frame:
                    fig.add_trace(go.Scatter(x=x, y=frame["dynamic_gpus"], name="Dynamic allocation", mode="lines", line={"color": PALETTE["mint"], "width": 2.4}, fill="tonexty" if "static_gpus" in frame else None, fillcolor="rgba(121,220,197,.09)", hovertemplate="%{x}<br>Dynamic: %{y:.2f} GPUs<extra></extra>"))
                fig.update_layout(**_dark_layout(height=300), xaxis_title="Forecast date", yaxis_title="GPU count", legend={"orientation": "h", "y": 1.12, "x": 0, "font": {"size": 10}})
                fig.update_yaxes(rangemode="tozero")
                st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False}, key="pulse_gpu_allocation")
            else:
                st.info("The allocator did not return a forecast curve for this view.")
    if show_allocation:
        hourly = float(infra.get("GPU_HOURLY_COST_USD", 1.15))
        hours = float(metrics.get("gpu_hours_saved_monthly", 0) or 0)
        savings = float(metrics.get("monthly_cost_savings_usd", hours * hourly) or 0)
        st.markdown(f"<div class='source-note'>Illustrative economics: {hours:,.0f} GPU-hours × ${hourly:.2f}/hour = ${savings:,.0f} modeled monthly savings, assuming a 730-hour month. These are demo assumptions, not quoted cloud prices.</div>", unsafe_allow_html=True)
