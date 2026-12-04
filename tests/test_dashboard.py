"""Streamlit interaction checks with isolated source fixtures and no network."""
from pathlib import Path
import unittest
import json
from unittest.mock import patch

import numpy as np
import pandas as pd
from streamlit.testing.v1 import AppTest

ROOT = Path(__file__).resolve().parents[1]


def clinic_fixture(metro="SF", offline=False, **kwargs):
    rows = []
    for i, specialty in enumerate(["Dental", "Dental", "Urgent Care / Medical"]):
        rows.append(dict(name=f"{metro} <Clinic> & Co {i}", city="San Francisco" if metro == "SF" else "Provo",
                         zip="94102" if metro == "SF" else "84601", metro=metro, specialty=specialty,
                         lat=37.77 if metro == "SF" else 40.23, lon=-122.42 if metro == "SF" else -111.66,
                         estimated_operatories=4+i*3, shortage_index=.65+i*.05, provider_count=3+i,
                         data_source="synthetic_offline" if offline else "npi_registry"))
    return pd.DataFrame(rows)


def trend_fixture(metro="SF", offline=False, **kwargs):
    days = np.arange(90)
    frame = pd.DataFrame({"dental_interest": 50+8*np.sin(days*2*np.pi/7),
                          "medical_interest": 55+6*np.cos(days*2*np.pi/7), "weather_shock_index": 0.,
                          "data_source": "synthetic_offline" if offline else ("google_trends_csv" if metro == "SF" else "synthetic_trends_unavailable"),
                          "weather_source": "synthetic_weather_offline" if offline else "nws_cached"},
                         index=pd.date_range(end=pd.Timestamp.today().normalize(), periods=90, name="date"))
    return frame


class DashboardTests(unittest.TestCase):
    def setUp(self):
        patches = [patch("src.ingest_clinics.load_clinics", side_effect=clinic_fixture),
                   patch("src.ingest_trends.load_trends", side_effect=trend_fixture),
                   patch("src.ingest_trends.get_trends_status", return_value={})]
        for mocked in patches:
            mocked.start()
            self.addCleanup(mocked.stop)
        self.app = AppTest.from_file(str(ROOT / "src/dashboard.py"), default_timeout=60).run()

    def assert_healthy(self):
        self.assertFalse(self.app.exception, [e.message for e in self.app.exception])
        self.assertFalse(self.app.error, [e.value for e in self.app.error])
        self.assertEqual(len(self.app.metric), 6)
        self.assertEqual(len(self.app.get("plotly_chart")), 4)
        self.assertTrue(all(not m.delta for m in self.app.metric))

    def test_metros_scenarios_and_service_lines(self):
        for metro in ["SF", "SLC"]:
            for scenario in ["Baseline", "Inversion", "Q4 deductible rush", "Storm disruption"]:
                for specialty in ["All", "Dental", "Urgent Care / Medical"]:
                    with self.subTest(metro=metro, scenario=scenario, specialty=specialty):
                        self.app.selectbox(key="metro").set_value(metro)
                        self.app.selectbox(key="specialty").set_value(specialty)
                        self.app.radio(key="scenario").set_value(scenario)
                        self.app.run()
                        self.assert_healthy()
                        table = self.app.dataframe[0].value
                        self.assertEqual(len(table), 3 if specialty == "All" else 2 if specialty == "Dental" else 1)
                        self.assertTrue(table.priority_score.is_monotonic_decreasing)

    def test_tutorial_snapshots_and_return_to_dashboard(self):
        self.app.radio(key="workspace").set_value("Tutorial")
        for metro in ["SF", "SLC"]:
            for scenario in ["Baseline", "Inversion", "Q4 deductible rush", "Storm disruption"]:
                with self.subTest(metro=metro, scenario=scenario):
                    self.app.selectbox(key="metro").set_value(metro)
                    self.app.radio(key="scenario").set_value(scenario).run()
                    self.assertFalse(self.app.exception)
                    self.assertFalse(self.app.error)
                    components = [json.loads(item.proto.json_args) for item in self.app.get("component_instance")
                                  if "pulse_deployment_cards" in item.proto.component_name]
                    self.assertEqual(len(components), 1)
                    payload = components[0]
                    self.assertEqual(payload["mode"], "tutorial")
                    self.assertEqual(len(payload["lessons"]), 6)
                    self.assertEqual(len(payload["data"]["tensor"]["scaled"]), 14)
                    self.assertEqual(len(payload["data"]["tensor"]["scaled"][0]), 10)
                    self.assertAlmostEqual(sum(payload["data"]["model"]["attention"]), 1, places=5)
        self.app.radio(key="workspace").set_value("Dashboard").run()
        self.assert_healthy()

    def test_source_labels_and_safe_clinic_names(self):
        self.assert_healthy()
        html = "\n".join(item.value for item in self.app.markdown)
        self.assertIn("Google Trends · imported CSV", html)
        self.assertIn("NPI registry snapshot", html)
        self.assertIn("&lt;Clinic&gt; &amp; Co", html)
        self.app.selectbox(key="metro").set_value("SLC").run()
        self.assertIn("Synthetic search data", "\n".join(item.value for item in self.app.markdown))

    def test_search_empty_and_recovery_preserve_allocation(self):
        totals = [m.value for m in self.app.metric]
        self.app.text_input(key="clinic_search").set_value("no-such-clinic").run()
        self.assert_healthy()
        self.assertEqual(len(self.app.dataframe), 0)
        self.assertTrue(any("No clinics match" in message.value for message in self.app.info))
        self.assertEqual([m.value for m in self.app.metric], totals)
        self.app.text_input(key="clinic_search").set_value("Co 1").run()
        self.assertEqual(len(self.app.dataframe[0].value), 1)
        self.assertEqual([m.value for m in self.app.metric], totals)

    def test_offline_and_slider_extremes(self):
        self.app.toggle(key="offline").set_value(True).run()
        self.assert_healthy()
        self.assertTrue(self.app.button(key="refresh").disabled)
        self.assertTrue(self.app.button(key="import_trends_SF").disabled)
        self.assertIn("Synthetic clinics", "\n".join(item.value for item in self.app.markdown))
        for value in [0., 2.5]:
            for key in ["w1", "w2", "w3"]:
                self.app.slider(key=key).set_value(value)
            self.app.slider(key="alpha").set_value(.25 if value == 0 else 2.5)
            self.app.slider(key="gamma").set_value(0. if value == 0 else 5.)
            self.app.run()
            self.assert_healthy()

    def test_empty_specialty_keeps_registry_provenance(self):
        frame = clinic_fixture()
        frame = frame[frame.specialty.eq("Dental")]
        with patch("src.ingest_clinics.load_clinics", return_value=frame):
            self.app.selectbox(key="specialty").set_value("Urgent Care / Medical").run()
        self.assert_healthy()
        self.assertIn("NPI registry snapshot", "\n".join(item.value for item in self.app.markdown))
        self.assertTrue(any("No clinics match" in item.value for item in self.app.info))

    def test_legacy_specialty_names_still_filter(self):
        frame = clinic_fixture()
        frame.loc[frame.specialty.eq("Dental"), "specialty"] = "General Dentistry"
        frame.loc[frame.specialty.eq("Urgent Care / Medical"), "specialty"] = "primary care"
        with patch("src.ingest_clinics.load_clinics", return_value=frame):
            self.app.selectbox(key="specialty").set_value("Dental").run()
            self.assertEqual(len(self.app.dataframe[0].value), 2)
            self.app.selectbox(key="specialty").set_value("Urgent Care / Medical").run()
            self.assertEqual(len(self.app.dataframe[0].value), 1)
            self.assert_healthy()


class NeuralGraphTests(unittest.TestCase):
    def test_graph_emits_valid_responsive_width(self):
        from src.features import build_features
        from src.nn_visualizer import render_live_nn_graph
        with patch("src.nn_visualizer.agraph") as graph, patch("src.nn_visualizer.st.markdown"), \
             patch("src.nn_visualizer.st.caption"), patch("src.nn_visualizer.render_attention_and_allocation_charts"):
            render_live_nn_graph(build_features(trend_fixture()), {"surge_multiplier": 1.2})
        options = graph.call_args.kwargs["config"].to_dict()
        self.assertEqual(options["width"], "100%")  # Constructor alone emits invalid '100%px'.
        self.assertFalse(options["physics"]["enabled"])
        self.assertEqual(len(graph.call_args.kwargs["nodes"]), 20)


if __name__ == "__main__":
    unittest.main()
