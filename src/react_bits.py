"""Locally bundled React Bits presentation for deployment recommendations."""
from pathlib import Path
import math
import json

import streamlit.components.v1 as components

BUILD_DIR = Path(__file__).resolve().parents[1] / "frontend/deployment-cards/dist"
_cards = components.declare_component("pulse_deployment_cards", path=str(BUILD_DIR)) if (BUILD_DIR / "index.html").exists() else None


def _number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) else 0.0
    except (TypeError, ValueError):
        return 0.0


def clinic_payload(clinics):
    """Only send the top-three public planning fields to the browser."""
    rows = clinics.sort_values("priority_score", ascending=False).head(3)
    return [dict(
        id=f"{row.get('metro', '')}:{row.get('clinic_id') or row.get('address_key') or row.get('name', '')}:{row.get('specialty', '')}",
        name=str(row.get("name", "Clinic")), city=str(row.get("city", "")),
        specialty=str(row.get("specialty", "")),
        priority_score=_number(row.get("priority_score", 0)),
        estimated_operatories=_number(row.get("estimated_operatories", 0)),
        dynamic_gpus=_number(row.get("dynamic_gpus", 0)),
        action_brief=str(row.get("action_brief", "Review estimated capacity before planning a deployment.")),
    ) for _, row in rows.iterrows()]


def render_deployment_cards(clinics):
    """False selects the native fallback if the checked-in bundle is missing."""
    if _cards is None or not (BUILD_DIR / "index.html").exists():
        return False
    _cards(clinics=clinic_payload(clinics), key="pulse_deployment_cards", default=None)
    return True


LESSONS_PATH = Path(__file__).resolve().parents[1] / "tutorial/lessons.json"


def load_tutorial_lessons():
    """Read on each run so editorial changes need no JavaScript rebuild."""
    lessons = json.loads(LESSONS_PATH.read_text())
    if not isinstance(lessons, list) or not lessons:
        raise ValueError("Tutorial must contain at least one chapter")
    required = ("id", "label", "title", "summary", "takeaway", "formula", "detail", "schema")
    ids = set()
    for lesson in lessons:
        if not isinstance(lesson, dict) or any(not isinstance(lesson.get(key), str) or not lesson[key].strip() for key in required):
            raise ValueError("Each tutorial chapter needs nonempty text fields: " + ", ".join(required))
        if lesson["id"] in ids:
            raise ValueError("Tutorial chapter IDs must be unique")
        ids.add(lesson["id"])
        for field in ("flow_label", "visual_title", "visual_caption"):
            if field in lesson and (not isinstance(lesson[field], str) or not lesson[field].strip()):
                raise ValueError(f"Tutorial {field} must be nonempty text")
        if not isinstance(lesson.get("files"), list) or any(not isinstance(file, str) for file in lesson["files"]):
            raise ValueError("Tutorial chapter files must be a list of source paths")
    return lessons


def render_tutorial(data, lessons):
    if _cards is None or not (BUILD_DIR / "index.html").exists():
        return False
    _cards(mode="tutorial", data=data, lessons=lessons, key="pulse_tutorial", default=None)
    return True


def render_oscilloscope(payload, key="pulse_oscilloscope"):
    """Render the full-viewport oscilloscope neural pipeline component."""
    if _cards is None or not (BUILD_DIR / "index.html").exists():
        return None
    return _cards(mode="oscilloscope", payload=payload, key=key, default=None)
