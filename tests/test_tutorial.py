"""Walkthrough snapshots and calculator fixtures derived from the live pipeline."""

import json
from pathlib import Path
import unittest

import numpy as np
import pandas as pd

from src import model
from src.allocator import allocate
from src.features import apply_scenario, build_features, compute_fft_features
from src.tutorial import build_tutorial_payload


FIXTURES = Path(__file__).with_name("fixtures") / "tutorial_allocations.json"


def trends():
    day = np.arange(60)
    return pd.DataFrame({
        "dental_interest": 48 + 10 * np.sin(day * 2 * np.pi / 7),
        "medical_interest": 54 + day / 10 + 8 * np.cos(day * 2 * np.pi / 7),
        "weather_shock_index": 0.0,
        "data_source": "google_trends_csv",
        "weather_source": "nws_cached",
    }, index=pd.date_range("2024-10-01", periods=len(day), name="date"))


def clinics():
    return pd.DataFrame([
        {"name": "Large clinic", "estimated_operatories": 12, "shortage_index": .4},
        {"name": "Staffing pressure clinic", "estimated_operatories": 7, "shortage_index": .95},
    ]).assign(data_source="npi_registry", street_1="Omit this address", patient_name="Omit this field")


def fixture_expected(example):
    sample = pd.DataFrame({
        "estimated_operatories": [example["operatories"]],
        "shortage_index": [example["shortage"]],
    })
    reference = pd.DataFrame({
        "estimated_operatories": [example["max_operatories"]],
        "shortage_index": [0.0],
    })
    settings = [example[key] for key in ("surge", "w1", "w2", "w3", "alpha", "gamma")]
    ranked = allocate(pd.concat([sample, reference], ignore_index=True), *settings)["clinics"]
    row = next(row for row in ranked if row["shortage_index"] == example["shortage"]
               and row["estimated_operatories"] == example["operatories"])
    metrics = allocate(sample, *settings)["metrics"]
    return {
        "score": row["priority_score"],
        "dynamic": metrics["dynamic_gpus_allocated"],
        "static": metrics["static_gpus_required"],
        "savings": metrics["monthly_cost_savings_usd"],
        "headroom": metrics["sla_headroom_pct"],
    }


class TutorialTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = trends()
        cls.features = build_features(apply_scenario(cls.raw, "inversion"))
        cls.prediction = model.predict(cls.features)
        cls.weights = {"w1": 0.4, "w2": 0.2, "w3": 2.5, "alpha": 0.7, "gamma": 1.3}

    def build(self, facilities):
        return build_tutorial_payload(facilities, self.raw, self.features, self.prediction, "SF", "inversion",
                                      self.weights)

    def test_payload_matches_active_features_and_model(self):
        payload = self.build(clinics())
        encoded = json.dumps(payload, allow_nan=False)
        self.assertLess(len(encoded), 20000)
        self.assertNotIn("Omit this", encoded)
        self.assertEqual(payload["context"], {
            "metro": "San Francisco Bay Area, CA",
            "scenario": "inversion",
            "clinic_count": 2,
            "dates": {"start": "2024-10-01", "end": "2024-11-29"},
            "clinic_source": "npi_registry",
            "trends_source": "google_trends_csv",
            "weather_source": "nws_cached",
        })
        signals = payload["signals"]
        self.assertEqual(signals["dates"], self.features.index[-30:].strftime("%Y-%m-%d").tolist())
        np.testing.assert_allclose(signals["raw"], self.features.raw_interest.tail(30))
        np.testing.assert_allclose(signals["baseline"], self.features.fft_expected_baseline.tail(30))
        np.testing.assert_allclose(signals["residual"], self.features.fft_residual.tail(30))
        np.testing.assert_allclose(signals["dental_velocity"], self.features.dental_velocity.tail(30))
        np.testing.assert_allclose(signals["medical_velocity"], self.features.medical_velocity.tail(30))
        tensor = payload["tensor"]
        self.assertEqual(tensor["columns"], model.FEATURE_COLUMNS)
        self.assertEqual(tensor["dates"], self.prediction["dates"])
        self.assertEqual(np.shape(tensor["raw"]), (14, 10))
        _, mean, scale, _ = model._load_model()
        raw = self.features[model.FEATURE_COLUMNS].tail(14).to_numpy(dtype=np.float32)
        np.testing.assert_array_equal(tensor["raw"], raw)
        np.testing.assert_array_equal(tensor["scaled"], (raw - mean) / scale)
        self.assertEqual(payload["model"], {
            "attention": self.prediction["attention_weights"],
            "hidden": self.prediction["hidden_activations"],
            "surge": self.prediction["surge_multiplier"],
        })
        self.assertEqual(payload["example"], {
            "name": "Staffing pressure clinic", "operatories": 7, "max_operatories": 12, "shortage": .95,
            "surge": self.prediction["surge_multiplier"], "illustrative": False, **self.weights,
        })
        self.assertEqual(payload["schemas"]["clinics"]["name"], "Staffing pressure clinic")
        self.assertEqual(payload["schemas"]["trends"]["medical_interest"], self.raw.medical_interest.iloc[-1])
        self.assertEqual(payload["schemas"]["features"]["weather_shock_index"],
                         self.features.weather_shock_index.iloc[-1])

    def test_fft_at_each_date_uses_only_observations_through_that_date(self):
        series = self.features.raw_interest
        signals = self.build(clinics())["signals"]
        for date, baseline, residual in zip(signals["dates"], signals["baseline"], signals["residual"]):
            prefix = series.loc[:date].tail(30)
            sample = compute_fft_features(prefix).iloc[-1]
            self.assertAlmostEqual(baseline, sample.fft_expected_baseline)
            self.assertAlmostEqual(residual, sample.fft_residual)
            self.assertAlmostEqual(residual, series.loc[date] - baseline)

    def test_empty_clinics_uses_labeled_example(self):
        payload = self.build(pd.DataFrame())
        json.dumps(payload, allow_nan=False)
        self.assertEqual(payload["context"]["clinic_count"], 0)
        self.assertEqual(payload["context"]["clinic_source"], "unavailable")
        self.assertEqual(payload["schemas"]["clinics"], {})
        self.assertEqual(payload["example"], {
            "name": "Illustrative clinic", "operatories": 8, "max_operatories": 8, "shortage": .65,
            "surge": self.prediction["surge_multiplier"], "illustrative": True, **self.weights,
        })

    def test_fixture_values_match_backend_allocator(self):
        for case in json.loads(FIXTURES.read_text()):
            with self.subTest(name=case["name"]):
                result = fixture_expected(case["example"])
                for key in case["expected"]:
                    self.assertAlmostEqual(result[key], case["expected"][key])


if __name__ == "__main__":
    unittest.main()
