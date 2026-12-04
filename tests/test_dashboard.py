"""Dashboard, pipeline payload, and FastAPI endpoint checks without network."""
from pathlib import Path
import asyncio
import json
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from streamlit.testing.v1 import AppTest

ROOT = Path(__file__).resolve().parents[1]


def clinic_fixture(metro="SF", offline=False, **kwargs):
    rows = []
    for i, specialty in enumerate(["Dental", "Dental", "Urgent Care / Medical"]):
        rows.append(dict(
            name=f"{metro} <Clinic> & Co {i}",
            city="San Francisco" if metro == "SF" else "Provo",
            zip="94102" if metro == "SF" else "84601",
            metro=metro,
            specialty=specialty,
            lat=37.77 if metro == "SF" else 40.23,
            lon=-122.42 if metro == "SF" else -111.66,
            estimated_operatories=4 + i * 3,
            shortage_index=0.65 + i * 0.05,
            provider_count=3 + i,
            data_source="synthetic_offline" if offline else "npi_registry",
        ))
    return pd.DataFrame(rows)


def trend_fixture(metro="SF", offline=False, **kwargs):
    days = np.arange(90)
    return pd.DataFrame({
        "dental_interest": 50 + 8 * np.sin(days * 2 * np.pi / 7),
        "medical_interest": 55 + 6 * np.cos(days * 2 * np.pi / 7),
        "weather_shock_index": 0.0,
        "data_source": "synthetic_offline" if offline else ("google_trends_csv" if metro == "SF" else "synthetic_trends_unavailable"),
        "weather_source": "synthetic_weather_offline" if offline else "nws_cached",
    }, index=pd.date_range(end=pd.Timestamp.today().normalize(), periods=90, name="date"))


class PipelineAndDashboardTests(unittest.TestCase):
    def setUp(self):
        patches = [
            patch("src.ingest_clinics.load_clinics", side_effect=clinic_fixture),
            patch("src.ingest_trends.load_trends", side_effect=trend_fixture),
            patch("src.ingest_trends.get_trends_status", return_value={}),
            patch("src.api.load_clinics", side_effect=clinic_fixture),
            patch("src.api.load_trends", side_effect=trend_fixture),
        ]
        for mocked in patches:
            mocked.start()
            self.addCleanup(mocked.stop)

    def test_pipeline_payload_serializes_all_metros_and_scenarios(self):
        from src.pipeline_payload import build_oscilloscope_payload

        for metro in ("SF", "SLC"):
            for offline in (False, True):
                with self.subTest(metro=metro, offline=offline):
                    payload = build_oscilloscope_payload(metro=metro, offline=offline)
                    encoded = json.dumps(payload, allow_nan=False)
                    self.assertTrue(encoded)
                    self.assertEqual(payload["meta"]["metro"], metro)
                    self.assertEqual(len(payload["clinics"]), 3)
                    self.assertEqual(set(payload["scenarios"]), {"baseline", "inversion", "q4", "storm"})
                    for sc in payload["scenarios"].values():
                        self.assertEqual(len(sc["tensor_scaled"]), 14)
                        self.assertEqual(len(sc["tensor_scaled"][0]), 10)
                        self.assertEqual(len(sc["hidden_activations"]), 32)
                        self.assertEqual(len(sc["hidden_groups"]), 8)
                        self.assertAlmostEqual(sum(sc["attention_weights"]), 1.0, places=5)

    def test_streamlit_dashboard_renders_oscilloscope_without_sidebar_chrome(self):
        app = AppTest.from_file(str(ROOT / "src/dashboard.py"), default_timeout=60).run()
        self.assertFalse(app.exception, [e.message for e in app.exception])
        self.assertFalse(app.error, [e.value for e in app.error])
        self.assertEqual(len(app.sidebar), 0)
        components = [
            json.loads(item.proto.json_args)
            for item in app.get("component_instance")
            if "pulse_deployment_cards" in item.proto.component_name
        ]
        self.assertEqual(len(components), 1)
        args = components[0]
        self.assertEqual(args["mode"], "oscilloscope")
        self.assertEqual(args["payload"]["meta"]["metro"], "SF")
        self.assertEqual(len(args["payload"]["clinics"]), 3)
        self.assertEqual(set(args["payload"]["scenarios"]), {"baseline", "inversion", "q4", "storm"})

    def test_fastapi_routes_and_oscilloscope_spa(self):
        from src import api

        async def asgi_get(path: str, query: str = ""):
            messages = []
            scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "path": path,
                "raw_path": path.encode("ascii"),
                "query_string": query.encode("ascii"),
                "headers": [],
                "scheme": "http",
                "server": ("127.0.0.1", 8000),
            }

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                messages.append(message)

            await api.app(scope, receive, send)
            status = next(m["status"] for m in messages if m["type"] == "http.response.start")
            body = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
            return status, body

        status_health, body_health = asyncio.run(asgi_get("/health"))
        self.assertEqual(status_health, 200)
        self.assertEqual(json.loads(body_health)["status"], "ok")

        pred = api.prediction(api.PredictionRequest(metro=api.Metro.SLC, scenario="inversion"))
        self.assertIn("surge_multiplier", pred)

        alloc = api.allocation(api.AllocationRequest(metro=api.Metro.SF, scenario="q4", specialty="Dental"))
        self.assertEqual(len(alloc["clinics"]), 2)

        status_pipe, body_pipe = asyncio.run(asgi_get("/api/pipeline", "metro=SF&offline=false"))
        self.assertEqual(status_pipe, 200)
        pipe_json = json.loads(body_pipe)
        self.assertEqual(pipe_json["meta"]["metro"], "SF")
        self.assertEqual(set(pipe_json["scenarios"]), {"baseline", "inversion", "q4", "storm"})

        self.assertTrue((api.FRONTEND_DIST / "index.html").is_file())
        self.assertIn("Daentra Pulse", (api.FRONTEND_DIST / "index.html").read_text())

    def test_static_export_writes_all_four_finite_payloads(self):
        from src.export_static import export_static_payloads

        with tempfile.TemporaryDirectory() as tmp:
            paths = export_static_payloads(Path(tmp))
            self.assertEqual(len(paths), 4)
            names = sorted(p.name for p in paths)
            self.assertEqual(
                names,
                ["pipeline-SF-live.json", "pipeline-SF-sim.json", "pipeline-SLC-live.json", "pipeline-SLC-sim.json"],
            )
            for p in paths:
                parsed = json.loads(p.read_text(encoding="utf-8"))
                self.assertIn(parsed["meta"]["metro"], {"SF", "SLC"})
                self.assertEqual(set(parsed["scenarios"]), {"baseline", "inversion", "q4", "storm"})


class NeuralGraphTests(unittest.TestCase):
    def test_graph_emits_valid_responsive_width(self):
        from src.features import build_features
        from src.nn_visualizer import render_live_nn_graph

        with patch("src.nn_visualizer.agraph") as graph, patch("src.nn_visualizer.st.markdown"), \
             patch("src.nn_visualizer.st.caption"), patch("src.nn_visualizer.render_attention_and_allocation_charts"):
            render_live_nn_graph(build_features(trend_fixture()), {"surge_multiplier": 1.2})
        options = graph.call_args.kwargs["config"].to_dict()
        self.assertEqual(options["width"], "100%")
        self.assertFalse(options["physics"]["enabled"])
        self.assertEqual(len(graph.call_args.kwargs["nodes"]), 20)


if __name__ == "__main__":
    unittest.main()
