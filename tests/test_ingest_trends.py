"""Isolated source-boundary checks; never contact Google or modify demo data."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from pytrends.exceptions import TooManyRequestsError
from requests import Response

from src import ingest_trends as trends


class TrendsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in ("TRENDS_CACHE", "PROCESSED_DIR"):
            mock = patch.object(trends, name, self.root)
            mock.start()
            self.addCleanup(mock.stop)

    def test_google_success_records_actual_coverage(self):
        # Google's most recent point can precede today; padding isn't observed data.
        dates = trends._dates()[:-1]
        source = pd.DataFrame({"a": 40., "b": 60., "isPartial": False}, index=dates)
        with patch("pytrends.request.TrendReq") as cls:
            cls.return_value.interest_over_time.return_value = source
            actual = trends._google_trends("SF")
        self.assertEqual(len(actual), 90)
        self.assertTrue(np.allclose(actual, 50.))
        self.assertGreater(cls.call_args.kwargs["tz"], 0)
        status = trends.get_trends_status("SF")
        self.assertTrue(status["ok"])
        self.assertEqual(status["observed_rows"], 89)
        self.assertEqual(status["observed_end"], str(dates[-1].date()))

    def test_rate_limit_records_failure_without_retry(self):
        response = Response()
        response.status_code = 429
        with patch("pytrends.request.TrendReq") as cls:
            cls.return_value.build_payload.side_effect = TooManyRequestsError.from_response(response)
            self.assertIsNone(trends._google_trends("SLC"))
        status = trends.get_trends_status("SLC")
        self.assertEqual((status["http_status"], status["stage"]), (429, "explore"))
        self.assertEqual(cls.return_value.build_payload.call_count, 1)

    def test_weekly_and_nonmidnight_points_are_preserved(self):
        index = pd.date_range("2026-11-02", periods=7)
        source = pd.DataFrame({"dental_interest": [20., 90.], "medical_interest": [30., 100.]},
                              index=pd.to_datetime(["2026-11-01 12:00", "2026-11-08 12:00"]))
        result = trends._daily_interest(source, index)
        np.testing.assert_allclose(result.dental_interest, np.arange(30., 100., 10.))

    def test_failed_refresh_preserves_google_cache_and_offline_does_too(self):
        original = trends._synthetic_trends("SF", trends._dates())
        original["data_source"] = "google_trends"
        original["weather_source"] = "nws_alerts"
        original.to_csv(self.root / "trends_SF.csv", index_label="date")
        with patch.object(trends, "_google_trends", return_value=None), patch.object(trends, "_get_weather", return_value=(0., "nws_unavailable")):
            result = trends.load_trends("SF", refresh=True)
            self.assertTrue(result.data_source.eq("google_trends_cached_stale").all())
            preserved = (self.root / "trends_google_SF.csv").read_bytes()
            offline = trends.load_trends("SF", offline=True)
        self.assertTrue(offline.data_source.eq("synthetic_offline").all())
        self.assertEqual((self.root / "trends_google_SF.csv").read_bytes(), preserved)

    def test_empty_google_response_is_diagnosed(self):
        with patch("pytrends.request.TrendReq") as cls:
            cls.return_value.interest_over_time.return_value = pd.DataFrame()
            self.assertIsNone(trends._google_trends("SF"))
        status = trends.get_trends_status("SF")
        self.assertFalse(status["ok"])
        self.assertIn("no interest-over-time", status["error"])


if __name__ == "__main__":
    unittest.main()
