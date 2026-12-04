"""Daentra Pulse operational dashboard.

Run from the repository root with ``streamlit run src/dashboard.py``.
All clinic capacity, interest, GPU and cost values are illustrative demo
proxies; they are not observed access, staffing, or infrastructure costs.
"""
from __future__ import annotations

import sys
import base64
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import numpy as np
import pandas as pd
import pydeck as pdk
import streamlit as st

from src.allocator import allocate
from src.config import GPU_HOURLY_COST_USD, TARGET_METROS
from src.features import apply_scenario, build_features
from src.ingest_clinics import load_clinics
from src.ingest_trends import get_trends_status, import_google_csv, load_trends
from src.trends_csv import google_trends_links
from src.model import predict
from src.react_bits import render_deployment_cards, render_tutorial, load_tutorial_lessons
from src.tutorial import build_tutorial_payload
from src.nn_visualizer import (
    render_attention_and_allocation_charts,
    render_fft_decomposition_chart,
    render_live_nn_graph,
)

SCENARIOS = {
    "Baseline": "baseline",
    "Inversion": "inversion",
    "Q4 deductible rush": "q4",
    "Storm disruption": "storm",
}
SCENARIO_NOTES = {
    "baseline": "Current available inputs, with no added demand shock.",
    "inversion": "Simulates a 14-day increase in respiratory searches and weather pressure.",
    "q4": "Simulates rising dental searches as year-end insurance benefits expire.",
    "storm": "Simulates cancellations followed by a concentrated rescheduling wave.",
}
SPECIALTIES = ("All", "Dental", "Urgent Care / Medical")

st.set_page_config(
    page_title="Daentra Pulse",
    layout="wide",
    initial_sidebar_state="auto",
)

st.markdown("<style>" + (ROOT / "src/dashboard.css").read_text() + "</style>", unsafe_allow_html=True)


def _source_note(clinics: pd.DataFrame, trends: pd.DataFrame) -> str:
    labels = []
    for frame in (clinics, trends):
        for column in ("data_source", "weather_source"):
            if column in frame and not frame.empty:
                names = {"google_trends_csv": "Google Trends · imported CSV",
                         "google_trends": "Google Trends · automatic source",
                         "google_trends_cached_stale": "Google Trends · stale cached snapshot",
                         "synthetic_trends_unavailable": "Synthetic search data · Google unavailable"}
                labels.extend(names.get(str(v), str(v)) for v in frame[column].dropna().unique())
    return " · ".join(dict.fromkeys(labels)) or "Cached public inputs / synthetic demo"


def _source_strip(clinics: pd.DataFrame, trends: pd.DataFrame):
    def sources(frame, column):
        return set(frame[column].dropna().astype(str)) if column in frame else set()
    clinic_sources = sources(clinics, "data_source")
    search_sources = sources(trends, "data_source")
    weather_sources = sources(trends, "weather_source")
    if any(s.startswith("synthetic") for s in clinic_sources):
        clinic_label, clinic_tone = "Synthetic clinics", "notice"
    elif "npi_partial" in clinic_sources:
        clinic_label, clinic_tone = "Partial NPI registry", "notice"
    elif clinic_sources:
        clinic_label, clinic_tone = "NPI registry snapshot", "good"
    else:
        clinic_label, clinic_tone = "No clinic records", "notice"
    search_label, search_tone = {
        "google_trends_csv": ("Google Trends · imported CSV", "good"),
        "google_trends": ("Google Trends · automatic", "good"),
        "google_trends_cached_stale": ("Google Trends · stale cache", "notice"),
    }.get(next(iter(search_sources), ""), ("Synthetic search data", "notice"))
    weather_label, weather_tone = ("NWS · cached alerts", "good") if weather_sources == {"nws_cached"} else (
        ("NWS · fetched alerts", "good") if weather_sources == {"nws_alerts"} else ("Weather · demo / unavailable", "notice"))
    items = [(clinic_label, clinic_tone), (search_label, search_tone), (weather_label, weather_tone), ("Synthetic-trained model", "notice")]
    html = ''.join(f'<span class="source-item {tone}"><i class="source-dot" aria-hidden="true"></i>{escape(label)}</span>' for label, tone in items)
    st.markdown(f'<div class="source-strip" aria-label="Data sources">{html}</div>', unsafe_allow_html=True)


def _safe_float(value, default=0.0) -> float:
    try:
        result = float(value)
        return result if np.isfinite(result) else default
    except (TypeError, ValueError):
        return default


def _prepare_clinics(clinics: pd.DataFrame, allocation: dict) -> pd.DataFrame:
    rows = allocation.get("clinics", [])
    result = pd.DataFrame(rows) if rows else clinics.copy()
    for col, default in (("priority_score", 0), ("dynamic_gpus", 0), ("static_gpus", 0), ("action_brief", "Review capacity signal")):
        if col not in result:
            result[col] = default
    result["priority_score"] = pd.to_numeric(result["priority_score"], errors="coerce").fillna(0)
    result["priority_color"] = [
        [238, 145, 153, 235] if value >= 75 else [233, 189, 122, 220] if value >= 45 else [121, 220, 197, 195]
        for value in result["priority_score"]
    ]
    return result


def _map(clinics: pd.DataFrame, metro: str, surge: float):
    points = clinics.copy()
    if "lat" not in points and "latitude" in points:
        points["lat"] = points["latitude"]
    if "lon" not in points and "longitude" in points:
        points["lon"] = points["longitude"]
    points = points.dropna(subset=["lat", "lon"]) if {"lat", "lon"}.issubset(points.columns) else pd.DataFrame()
    if points.empty:
        st.info("No geocoded clinics match these filters. Adjust the specialty or metro selection.")
        return
    points["lat"] = pd.to_numeric(points["lat"], errors="coerce")
    points["lon"] = pd.to_numeric(points["lon"], errors="coerce")
    points = points.dropna(subset=["lat", "lon"])
    if points.empty:
        st.info("The matching rows do not contain usable coordinates.")
        return
    operatory = pd.to_numeric(points.get("estimated_operatories", pd.Series(1, index=points.index)), errors="coerce").fillna(0)
    points["column_height"] = np.maximum(120, operatory * 100)
    points["heat_weight"] = np.maximum(.05, operatory * surge)
    points["priority_label"] = points["priority_score"].map(lambda value: f"{value:.2f}")
    center = TARGET_METROS[metro]
    layers = [
        pdk.Layer(
            "HeatmapLayer", data=points, get_position="[lon, lat]",
            get_weight="heat_weight", radiusPixels=42, intensity=.65,
            threshold=0.06, colorRange=[[25, 87, 93, 0], [82, 159, 142, 80], [233, 189, 122, 130], [238, 145, 153, 180]],
        ),
        pdk.Layer(
            "ColumnLayer", data=points, get_position="[lon, lat]",
            get_elevation="column_height", elevation_scale=1, radius=90,
            get_fill_color="priority_color", pickable=True, auto_highlight=True,
            extruded=True, coverage=0.78, material={"ambient": 0.25, "diffuse": 0.65, "shininess": 32, "specularColor": [60, 70, 80]},
        ),
    ]
    deck = pdk.Deck(
        layers=layers,
        initial_view_state=pdk.ViewState(latitude=center.get("center_lat", center.get("lat", 0)), longitude=center.get("center_lon", center.get("lon", 0)), zoom=center.get("zoom", 8.2), pitch=48, bearing=-14),
        map_provider="carto",
        map_style="https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
        tooltip={"text": "{name}\nPriority {priority_label} / 100\n{estimated_operatories} estimated operatories\n{dynamic_gpus} planned GPUs", "style": {"backgroundColor": "#17232c", "color": "#edf3f5"}},
    )
    st.pydeck_chart(deck, use_container_width=True, height=460)
    st.markdown('<div class="map-legend"><span><i style="background:#79dcc5"></i>Priority &lt;45</span><span><i style="background:#e9bd7a"></i>45 to &lt;75</span><span><i style="background:#ee9199"></i>75–100</span><span>Height = estimated operatories</span></div>', unsafe_allow_html=True)


@st.fragment
def _target_table(frame: pd.DataFrame):
    view = frame.sort_values("priority_score", ascending=False).copy()
    with st.container(key="pulse-table-tools"):
        search, download = st.columns([3, 1])
        query = search.text_input("Find a clinic", placeholder="Search clinic, city, or ZIP", key="clinic_search")
        if query.strip():
            fields = [c for c in ("name", "city", "zip") if c in view]
            mask = view[fields].astype(str).apply(lambda column: column.str.contains(query.strip(), case=False, regex=False)).any(axis=1)
            view = view[mask]
        export_cols = [c for c in ("name", "city", "zip", "specialty", "priority_score", "estimated_operatories", "static_gpus", "dynamic_gpus", "action_brief") if c in view]
        download.download_button("Export shortlist", view[export_cols].to_csv(index=False), file_name="daentra-shortlist.csv", mime="text/csv", use_container_width=True, disabled=view.empty)
    cols = [c for c in ("name", "city", "specialty", "priority_score", "estimated_operatories", "dynamic_gpus", "static_gpus", "action_brief") if c in view]
    if view.empty:
        st.info("No clinics match this search. Clear the search or choose another service line.")
    else:
        st.dataframe(view[cols], hide_index=True, use_container_width=True, height=min(460, 38 + 35 * len(view)), column_config={
            "name": st.column_config.TextColumn("Clinic", width="large"),
            "city": "City", "specialty": "Service line",
            "priority_score": st.column_config.ProgressColumn("Priority / 100", min_value=0, max_value=100, format="%.1f"),
            "estimated_operatories": st.column_config.NumberColumn("Operatories · est.", format="%d"),
            "dynamic_gpus": st.column_config.NumberColumn("Planned GPUs", format="%d"),
            "static_gpus": st.column_config.NumberColumn("Static GPUs", format="%d"),
            "action_brief": st.column_config.TextColumn("Deployment brief", width="large"),
        })
    st.caption(f"{len(view):,} of {len(frame):,} selected clinics · Sorted by priority. Search affects this table and export; allocation totals include the full selected service line.")


def _priority_briefs(clinics):
    st.markdown("### Deployment focus")
    st.caption("The three highest-scoring facilities in this selection.")
    if clinics.empty:
        st.info("No clinics match the selected service line.")
        return
    interactive = render_deployment_cards(clinics)
    with st.expander("Plain-text briefs") if interactive else st.container():
        _plain_priority_briefs(clinics)
    st.caption("Review estimated capacity and staffing pressure before planning a deployment. Full action briefs also appear in the shortlist and export.")


def _plain_priority_briefs(clinics):
    for rank, (_, row) in enumerate(clinics.sort_values("priority_score", ascending=False).head(3).iterrows(), 1):
        score = _safe_float(row.get("priority_score", 0))
        tier = "High" if score >= 75 else "Review" if score >= 45 else "Monitor"
        st.markdown(
            f'<article class="priority-item"><span class="priority-rank">{rank:02}</span><div>'
            f'<h4>{escape(str(row.get("name", "Clinic")))}</h4>'
            f'<p>{escape(str(row.get("city", "")))} · {escape(str(row.get("specialty", "")))}</p>'
            f'<p>{int(row.get("estimated_operatories", 0))} est. operatories · {int(row.get("dynamic_gpus", 0))} planned GPUs</p>'
            f'</div><span class="priority-score" aria-label="Priority {score:.2f}, {tier}">{np.floor(score*10)/10:.1f}<small>{tier}</small></span></article>',
            unsafe_allow_html=True,
        )
        st.caption(str(row.get("action_brief", "Review estimated capacity before planning a deployment.")))


def _trends_import_controls(metro: str, offline: bool):
    with st.sidebar.expander("Google Trends data"):
        status = get_trends_status(metro)
        if status.get("http_status") == 429:
            st.warning("Google rate-limited the last automatic download. Use CSV exports to load real search data.")
            st.caption("Automatic requests pause for at least one hour after a rate limit. Repeated refreshes do not bypass it.")
        elif status and not status.get("ok"):
            st.caption("The last automatic download failed. Google CSV exports can supply search data.")
        st.caption(f"Import for {TARGET_METROS[metro]['name']}. Open each chart below and download its Interest over time CSV. Keep Past 90 days and all five terms selected.")
        links = google_trends_links(metro)
        st.link_button("Open dental searches", links["dental"], use_container_width=True)
        st.link_button("Open medical searches", links["medical"], use_container_width=True)
        dental = st.file_uploader("Dental search CSV", type=["csv"], key=f"dental_csv_{metro}", disabled=offline)
        medical = st.file_uploader("Medical search CSV", type=["csv"], key=f"medical_csv_{metro}", disabled=offline)
        if offline:
            st.caption("Turn off Offline demo above to use these imports.")
        if st.button("Use Google Trends exports", key=f"import_trends_{metro}",
                     disabled=offline or dental is None or medical is None, use_container_width=True):
            try:
                import_google_csv(metro, dental.getvalue(), medical.getvalue())
            except (ValueError, OSError) as exc:
                st.error(str(exc))
            else:
                st.success("Both exports saved. This dashboard now uses your Google search data.")
        st.caption("Exports are saved for reuse and labeled as imported data. Weekly points are interpolated; values below 1 use 0.5. Download fresh exports at least weekly.")
        st.markdown("[Google’s CSV export instructions](https://support.google.com/trends/answer/4365538?hl=en)")


def _brand_header():
    assets = ROOT / "src/assets"
    logo = next((assets / f"daentra-logo{suffix}" for suffix in (".svg", ".png", ".webp")
                 if (assets / f"daentra-logo{suffix}").is_file()), None)
    if logo is not None:
        mime = {".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp"}[logo.suffix]
        encoded = base64.b64encode(logo.read_bytes()).decode("ascii")
        st.sidebar.markdown(
            f'<div class="pulse-brand official-brand"><img src="data:{mime};base64,{encoded}" alt="Daentra" />'
            '<span class="brand-product">Pulse</span></div>'
            '<p class="brand-caption official-caption">Clinic & capacity intelligence</p>', unsafe_allow_html=True,
        )
    else:
        st.sidebar.markdown('<div class="pulse-brand"><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" stroke="currentColor" stroke-opacity=".3"/><path d="M6 17h5l3-7 4 13 3-6h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Daentra Pulse</div><p class="brand-caption">Clinic & capacity intelligence</p>', unsafe_allow_html=True)


def main():
    _brand_header()
    view = st.sidebar.radio("Workspace", ["Dashboard", "Tutorial"], horizontal=True, key="workspace")
    metro = st.sidebar.selectbox("Metro", options=list(TARGET_METROS), format_func=lambda m: TARGET_METROS[m]["name"], key="metro")
    specialty = st.sidebar.selectbox("Service line", SPECIALTIES, key="specialty")
    st.sidebar.markdown('<div class="section-rule"></div>', unsafe_allow_html=True)
    scenario_label = st.sidebar.radio("Demand scenario", list(SCENARIOS), key="scenario")
    scenario = SCENARIOS[scenario_label]
    st.sidebar.markdown(f'<div class="scenario-summary">{SCENARIO_NOTES[scenario]}</div>', unsafe_allow_html=True)
    with st.sidebar.expander("Clinic ranking weights"):
        st.caption("Balance regional demand, facility size, and the staffing-pressure proxy.")
        w1 = st.slider("Search Surge · w1", 0.0, 2.5, 1.0, 0.05, key="w1")
        w2 = st.slider("Facility Scale · w2", 0.0, 2.5, 1.0, 0.05, key="w2")
        w3 = st.slider("Staffing Shortage · w3", 0.0, 2.5, 1.0, 0.05, key="w3")
    with st.sidebar.expander("Capacity assumptions"):
        alpha_scale = st.slider("Elasticity · α", 0.25, 2.5, 1.0, 0.05, key="alpha", help="How strongly planned capacity responds to demand above 1.0×.")
        gamma_buffer = st.slider("Reserve buffer · γ", 0.0, 5.0, 1.0, 0.1, key="gamma", help="Additional GPU units reserved at each facility.")
        st.caption("0.5 GPU / operatory · 1.85× static peak · $1.15 / GPU-hour. All are planning assumptions.")
    st.sidebar.markdown('<div class="section-rule"></div>', unsafe_allow_html=True)
    offline = st.sidebar.toggle("Offline demo", value=False, key="offline", help="Generate synthetic clinics and search histories. Imported data is used when this is off.")
    refresh = st.sidebar.button("Refresh public inputs", use_container_width=True, disabled=offline, key="refresh")
    _trends_import_controls(metro, offline)

    if view == "Dashboard":
        st.markdown(f'<div class="workspace-header"><div><h1>Clinic intelligence</h1><p>{escape(TARGET_METROS[metro]["name"])} · {escape(scenario_label)}</p></div><span class="scope">72-hour planning window</span></div>', unsafe_allow_html=True)
    try:
        all_clinics = load_clinics(metro=metro, refresh=refresh, offline=offline)
        raw_trends = load_trends(metro=metro, refresh=refresh, offline=offline)
        if view == "Dashboard":
            _source_strip(all_clinics, raw_trends)
        trends = apply_scenario(raw_trends.copy(), scenario)
        features = build_features(trends)
        model_result = predict(features)
        surge = _safe_float(model_result.get("surge_multiplier", 1.0), 1.0)
        clinics = all_clinics.copy()
        if specialty != "All":
            labels = clinics["specialty"].astype(str).str.casefold()
            pattern = "dental|dentistry|oral surgery" if specialty == "Dental" else "medical|primary care|urgent|immediate|multi.specialty"
            clinics = clinics[labels.str.contains(pattern, regex=True)].copy()
        allocation = allocate(clinics, surge, w1=w1, w2=w2, w3=w3, alpha_scale=alpha_scale, gamma_buffer=gamma_buffer)
    except Exception as exc:
        st.error(f"This view could not load: {exc}")
        st.info("Try another metro or enable Offline demo in the sidebar.")
        st.stop()

    clinics = _prepare_clinics(clinics, allocation)
    if view == "Tutorial":
        try:
            lessons = load_tutorial_lessons()
            payload = build_tutorial_payload(clinics, raw_trends, features, model_result, metro, scenario,
                                             dict(w1=w1, w2=w2, w3=w3, alpha=alpha_scale, gamma=gamma_buffer))
            if not render_tutorial(payload, lessons):
                st.info("Animated tutorial bundle is unavailable. The text walkthrough is shown below.")
                for lesson in lessons:
                    st.subheader(lesson["title"])
                    st.write(lesson["summary"])
                    st.code(lesson["formula"], language=None)
                    st.write(lesson["takeaway"])
                    with st.expander("Technical details · " + lesson["label"]):
                        st.write(lesson["detail"])
        except (ValueError, OSError, KeyError) as exc:
            st.error(f"Tutorial could not load: {exc}")
            st.info("Check tutorial/lessons.json, or select Dashboard to continue using the app.")
        return
    metrics = allocation.get("metrics", {})
    static = _safe_float(metrics.get("static_gpus_required"))
    dynamic = _safe_float(metrics.get("dynamic_gpus_allocated"))
    saved = _safe_float(metrics.get("gpu_hours_saved_monthly"))
    savings = _safe_float(metrics.get("monthly_cost_savings_usd"))
    headroom = _safe_float(metrics.get("sla_headroom_pct"))
    high_count = int(_safe_float(metrics.get("high_priority_count")))
    with st.container(key="pulse-kpis"):
        kpis = st.columns(4)
        with kpis[0]:
            st.metric("72-hour demand", f"{surge:.2f}×", help="Regional multiplier from a model trained on synthetic examples. 1.0× is its reference level.")
            st.caption("Relative to modeled baseline")
        with kpis[1]:
            st.metric("Planned GPUs", f"{dynamic:,.0f}", help="Proposed capacity across the selected clinics. No infrastructure is provisioned.")
            st.caption(f"{static:,.0f} with static peak capacity")
        with kpis[2]:
            st.metric("Estimated monthly savings", f"${savings:,.0f}", help="Static minus planned GPU capacity × 730 hours × $1.15. Assumes this allocation persists all month.")
            st.caption("Above static cost" if savings < 0 else "At $1.15 / GPU-hour · 730 hours")
        with kpis[3]:
            st.metric("Priority clinics", f"{high_count:,}", help="Clinics with a normalized priority score of at least 75 out of 100.")
            st.caption(f"Score ≥75 · {len(clinics):,} selected clinics")

    market_tab, neural_tab, capacity_tab = st.tabs(["Clinic targets", "Neural inspector", "Signal & capacity"])
    with market_tab:
        with st.container(key="pulse-market-layout"):
            map_column, focus_column = st.columns([2.2, 1], gap="medium")
            with map_column, st.container(key="pulse-map"):
                st.markdown("### Market demand & capacity")
                st.caption("Approximate clinic locations. Heat combines metro demand with estimated facility size.")
                _map(clinics, metro, surge)
            with focus_column, st.container(key="pulse-targets"):
                _priority_briefs(clinics)
        with st.container(key="pulse-shortlist"):
            st.markdown("### Ranked clinic shortlist")
            _target_table(clinics)
    with neural_tab:
        with st.container(key="pulse-neural"):
            st.markdown("### How the model reads demand")
            st.caption("10 daily features → 14 days of history → recurrent memory → temporal attention → one regional surge estimate.")
            render_live_nn_graph(features, model_result)
    with capacity_tab:
        with st.container(key="pulse-allocation"):
            st.markdown("### Capacity against a static peak")
            st.caption("An illustrative 14-day allocation path derived from the current 72-hour demand estimate.")
            hours_column, reserve_column = st.columns(2)
            hours_column.metric("Monthly GPU-hours saved", f"{saved:,.0f}", help="Current static versus planned capacity difference multiplied by 730 hours.")
            reserve_column.metric("Modeled capacity headroom", f"{headroom:.1f}%", help="Margin between proposed GPU capacity and estimated demand. This is not an SLA guarantee.")
            if headroom < 0:
                st.warning("Planned capacity is below modeled load. Increase elasticity or the reserve buffer to test more headroom.")
            render_attention_and_allocation_charts(model_result, allocation, metrics, {"GPU_HOURLY_COST_USD": GPU_HOURLY_COST_USD})
        with st.container(key="pulse-spectrum"):
            st.markdown("### Recurring patterns & unusual demand")
            st.caption("FFT decomposition compares search interest with its recurring cyclic baseline.")
            render_fft_decomposition_chart(trends, features)

    with st.expander("Data coverage & model assumptions"):
        st.write(f"Search window: {raw_trends.index.min():%b %d, %Y} – {raw_trends.index.max():%b %d, %Y}. Sources: {_source_note(all_clinics, raw_trends)}.")
        st.write("Clinic locations use ZIP or city centroids with small display offsets. Provider counts, operatories, and staffing pressure are estimates. Search interest is metro-level and does not measure searches around individual map pins.")
        st.write("The Attention-GRU is trained on synthetic examples. Its output, clinic priorities, capacity headroom, and monthly economics are planning estimates. The four scenarios modify inputs; they do not establish that a real outbreak or disruption is occurring.")
        st.caption("Allocation totals cover the selected service line. No cloud resources are provisioned and no clinics are contacted.")


if __name__ == "__main__":
    main()


