"""Verify local serving and refresh the live sources from a normal terminal."""
import argparse
import json
from datetime import datetime, timezone

import numpy as np
import requests

from src.allocator import allocate
from src.config import PROCESSED_DIR, TARGET_METROS, atomic_write
from src.features import FEATURE_COLUMNS, apply_scenario, build_features
from src.ingest_clinics import load_clinics
from src.ingest_trends import get_trends_status, load_trends
from src.model import predict


def verify(dashboard_url):
    report = {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "dashboard": {},
        "metros": {},
        "browser_visuals": "Manual inspection required for map tiles, neural graph and responsive layout",
    }
    try:
        response = requests.get(f"{dashboard_url.rstrip('/')}/_stcore/health", timeout=5)
        report["dashboard"] = {
            "reachable": response.ok and response.text.strip() == "ok",
            "http_status": response.status_code,
        }
    except requests.RequestException as exc:
        report["dashboard"] = {"reachable": False, "error": str(exc)}

    print("Refreshing clinic records for both metros. Public-source requests may take a few minutes.", flush=True)
    clinics = load_clinics(refresh=True)
    for metro in TARGET_METROS:
        print(f"Checking {metro} search trends and weather…", flush=True)
        facilities = clinics[clinics.metro == metro]
        trends = load_trends(metro, refresh=True)
        clinic_sources = sorted(facilities.data_source.unique().tolist())
        trend_sources = sorted(trends.data_source.unique().tolist())
        weather_sources = sorted(trends.weather_source.unique().tolist())
        result = {
            "clinic_count": len(facilities),
            "clinic_sources": clinic_sources,
            "clinic_live": bool(clinic_sources) and all(s == "npi_registry" for s in clinic_sources),
            "trend_days": len(trends),
            "trend_sources": trend_sources,
            "trends_live": trend_sources == ["google_trends"],
            "trends_imported": trend_sources == ["google_trends_csv"],
            "trends_diagnostic": get_trends_status(metro),
            "weather_sources": weather_sources,
            "weather_live": weather_sources == ["nws_alerts"],
            "scenarios": {},
        }
        for scenario in ("baseline", "inversion", "q4", "storm"):
            features = build_features(apply_scenario(trends, scenario))
            prediction = predict(features)
            allocation = allocate(facilities, prediction["surge_multiplier"])
            weights = np.asarray(prediction["attention_weights"])
            valid = bool(
                len(features) == 90
                and np.isfinite(features[FEATURE_COLUMNS].to_numpy()).all()
                and .75 <= prediction["surge_multiplier"] <= 2.25
                and len(weights) == 14
                and np.isfinite(weights).all()
                and np.isclose(weights.sum(), 1)
            )
            result["scenarios"][scenario] = {
                "valid": valid,
                "surge_multiplier": prediction["surge_multiplier"],
                "dynamic_gpus": allocation["metrics"]["dynamic_gpus_allocated"],
                "monthly_savings_usd": allocation["metrics"]["monthly_cost_savings_usd"],
            }
        report["metros"][metro] = result
        for name, flag in (("NPI", result["clinic_live"]), ("Google Trends", result["trends_live"]), ("NWS", result["weather_live"])):
            source_label = "LIVE" if flag else "FALLBACK / UNAVAILABLE"
            if name == "Google Trends" and result["trends_imported"]:
                source_label = "IMPORTED GOOGLE CSV (not an automatic live fetch)"
            print(f"  {metro} {name} — {source_label}", flush=True)

    report["live_checks_passed"] = bool(
        report["dashboard"].get("reachable")
        and all(
            result["clinic_live"] and result["trends_live"] and result["weather_live"]
            and all(scenario["valid"] for scenario in result["scenarios"].values())
            for result in report["metros"].values()
        )
    )
    report_path = PROCESSED_DIR / "live_verification.json"
    atomic_write(report_path, json.dumps(report, indent=2, allow_nan=False))
    print(f"Report saved to {report_path}")
    print("Live checks passed." if report["live_checks_passed"] else "Some live checks remain unresolved. See the report for source status.")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dashboard-url", default="http://localhost:8501")
    args = parser.parse_args()
    verify(args.dashboard_url)


if __name__ == "__main__":
    main()
