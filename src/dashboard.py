"""Daentra Pulse oscilloscope neural pipeline dashboard.

Run from the repository root with ``streamlit run src/dashboard.py``.
All clinic capacity, interest, GPU and cost values are illustrative demo
proxies; they are not observed access, staffing, or infrastructure costs.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import streamlit as st

from src.config import TARGET_METROS
from src.ingest_trends import import_google_csv
from src.pipeline_payload import build_oscilloscope_payload
from src.react_bits import render_oscilloscope

st.set_page_config(
    page_title="Daentra Pulse",
    layout="wide",
    initial_sidebar_state="collapsed",
)

st.markdown("<style>" + (ROOT / "src/dashboard.css").read_text() + "</style>", unsafe_allow_html=True)


def main():
    if "metro" not in st.session_state:
        st.session_state["metro"] = "SF"
    if "offline" not in st.session_state:
        st.session_state["offline"] = False
    if "refresh_pending" not in st.session_state:
        st.session_state["refresh_pending"] = False
    if "last_event_id" not in st.session_state:
        st.session_state["last_event_id"] = None
    if "import_feedback" not in st.session_state:
        st.session_state["import_feedback"] = None

    metro = st.session_state["metro"]
    offline = st.session_state["offline"]
    refresh = bool(st.session_state.pop("refresh_pending", False))
    feedback = st.session_state.get("import_feedback")

    try:
        payload = build_oscilloscope_payload(
            metro=metro,
            offline=offline,
            refresh=refresh,
            import_feedback=feedback,
        )
    except Exception as exc:
        st.error(f"Pipeline unavailable: {exc}")
        st.stop()

    event = render_oscilloscope(payload)
    if isinstance(event, dict) and event.get("id") and event.get("id") != st.session_state.get("last_event_id"):
        st.session_state["last_event_id"] = event.get("id")
        changed = False

        next_metro = event.get("metro")
        if isinstance(next_metro, str) and next_metro.upper() in TARGET_METROS and next_metro.upper() != metro:
            st.session_state["metro"] = next_metro.upper()
            st.session_state["import_feedback"] = None
            changed = True

        if "offline" in event and bool(event["offline"]) != offline:
            st.session_state["offline"] = bool(event["offline"])
            changed = True

        if event.get("refresh"):
            st.session_state["refresh_pending"] = True
            changed = True

        csv_import = event.get("csvImport")
        if isinstance(csv_import, dict) and csv_import.get("dental") and csv_import.get("medical"):
            target_metro = str(csv_import.get("metro") or st.session_state["metro"]).upper()
            try:
                import_google_csv(target_metro, csv_import["dental"], csv_import["medical"])
                st.session_state["import_feedback"] = {"ok": True, "message": f"{target_metro} CSV imported"}
            except (ValueError, OSError) as exc:
                st.session_state["import_feedback"] = {"ok": False, "message": str(exc)}
            changed = True

        if changed:
            st.rerun()


if __name__ == "__main__":
    main()
