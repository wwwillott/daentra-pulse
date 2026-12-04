"""Tests for validated Google Trends CSV imports; no live network or real data."""
from datetime import date, timedelta
import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import pandas as pd
from pytrends.exceptions import TooManyRequestsError
from requests import Response

from src import ingest_trends as trends
from src.trends_csv import KEYWORD_GROUPS, google_trends_links, parse_google_export


class GoogleExportTests(unittest.TestCase):
    TODAY = date.today()

    def make_export(self, cluster="dental", metro="SF", *, start=None, count=90,
                    values=None, dates=None, preamble=True):
        start = start or (self.TODAY - timedelta(days=count - 1))
        if dates is None:
            dates = [start + timedelta(days=i) for i in range(count)]
        city = "San Francisco, CA" if metro == "SF" else "Salt Lake City, UT"
        header = ["Day"] + [f"{term}: ({city})" for term in KEYWORD_GROUPS[cluster]]
        if values is None:
            values = [[str(10 + i % 80)] * len(KEYWORD_GROUPS[cluster]) for i in range(len(dates))]
        rows = [header]
        for day, row_values in zip(dates, values):
            rows.append([day.isoformat(), *row_values])
        output = io.StringIO()
        if preamble:
            output.write("Category: All categories\n\n")
        writer = csv.writer(output)
        writer.writerows(rows)
        return output.getvalue()

    def test_parses_google_preamble_bom_and_less_than_one(self):
        content = "\ufeff" + self.make_export(values=[["<1", "20", "30", "40", "10"]] +
            [["20"] * 5 for _ in range(89)])
        series = parse_google_export(content.encode("utf-8"), "SF", "dental", today=self.TODAY)
        self.assertEqual(len(series), 90)
        self.assertEqual(series.name, "dental_interest")
        self.assertAlmostEqual(series.iloc[0], 20.1)
        self.assertEqual(series.index[0].date(), self.TODAY - timedelta(days=89))

    def test_weekly_google_export_accepts_date_ranges(self):
        dates = [self.TODAY - timedelta(days=84 - 7 * i) for i in range(13)]
        text = self.make_export(start=dates[0], dates=dates)
        text = text.replace("Day,", "Week,", 1)
        text = text.replace(dates[0].isoformat(), f"{dates[0].isoformat()} - {dates[0] + timedelta(days=6)}")
        result = parse_google_export(text, "SF", "dental", today=self.TODAY)
        self.assertEqual(len(result), 13)

    def test_rejects_wrong_region_and_missing_or_extra_terms(self):
        good = self.make_export()
        wrong_region = good.replace("San Francisco, CA", "Chicago, IL")
        missing_term = good.replace("broken tooth: (San Francisco, CA)", "other term: (San Francisco, CA)")
        extra_term = good.replace("Day,", "Day,extra: (San Francisco, CA),", 1)
        for content in (wrong_region, missing_term, extra_term):
            with self.subTest(content=content[:60]):
                with self.assertRaises(ValueError):
                    parse_google_export(content, "SF", "dental", today=self.TODAY)

    def test_rejects_malformed_values_old_future_and_duplicate_dates(self):
        invalid_values = self.make_export(values=[["bad", "20", "30", "40", "10"]] + [["20"] * 5 for _ in range(89)])
        out_of_range = self.make_export(values=[["101", "20", "30", "40", "10"]] + [["20"] * 5 for _ in range(89)])
        old = self.make_export(start=self.TODAY - timedelta(days=120), count=90)
        future = self.make_export(dates=[self.TODAY - timedelta(days=88 + i) for i in range(89)] + [self.TODAY + timedelta(days=1)])
        dates = [self.TODAY - timedelta(days=89 - i) for i in range(90)]
        dates[-1] = dates[-2]
        duplicate = self.make_export(dates=dates)
        for content in (invalid_values, out_of_range, old, future, duplicate):
            with self.subTest(content=content[-40:]):
                with self.assertRaises(ValueError):
                    parse_google_export(content, "SF", "dental", today=self.TODAY)

    def test_links_are_metro_specific_and_cover_both_clusters(self):
        links = google_trends_links("SLC")
        self.assertEqual(set(links), {"dental", "medical"})
        self.assertTrue(all("US-UT-770" in link for link in links.values()))

    def test_utc_rollover_accepts_export_but_excludes_next_local_day(self):
        local_day = date(2026, 12, 3)
        text = self.make_export(start=local_day - timedelta(days=89), count=91)
        result = parse_google_export(text, "SF", "dental", today=local_day, utc_today=date(2026, 12, 4))
        self.assertEqual(len(result), 90)
        self.assertEqual(result.index.max().date(), local_day)
        # An actual future date is still rejected, including during rollover.
        future = self.make_export(start=local_day - timedelta(days=89), count=92)
        with self.assertRaisesRegex(ValueError, "current local/UTC day"):
            parse_google_export(future, "SF", "dental", today=local_day, utc_today=date(2026, 12, 4))


class GoogleImportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in ("TRENDS_CACHE", "PROCESSED_DIR"):
            mock = patch.object(trends, name, self.root)
            mock.start()
            self.addCleanup(mock.stop)

    def make_export(self, cluster, *, override=None):
        today = date.today()
        city = "San Francisco, CA"
        header = ["Day"] + [f"{term}: ({city})" for term in KEYWORD_GROUPS[cluster]]
        output = io.StringIO()
        output.write("Category: All categories\n")
        writer = csv.writer(output)
        writer.writerow(header)
        for i in range(90):
            day = today - timedelta(days=89 - i)
            values = [str(25 + i % 30)] * 5
            if override and i == 12:
                values[0] = override
            writer.writerow([day.isoformat(), *values])
        return output.getvalue()

    def test_invalid_second_file_keeps_previous_import_atomically(self):
        prior = {"dental": self.make_export("dental"), "medical": self.make_export("medical")}
        path = self.root / "trends_import_SF.json"
        path.write_text(json.dumps(prior))
        bad_medical = self.make_export("medical", override="not-a-number")
        with self.assertRaises(ValueError):
            trends.import_google_csv("SF", self.make_export("dental"), bad_medical)
        self.assertEqual(json.loads(path.read_text()), prior)

    def test_imported_load_uses_csv_and_never_calls_google(self):
        trends.import_google_csv("SF", self.make_export("dental"), self.make_export("medical"))
        with patch.object(trends, "_google_trends", side_effect=AssertionError("unexpected Google request")), \
             patch.object(trends, "_get_weather", return_value=(0.0, "nws_unavailable")):
            result = trends.load_trends("SF")
        self.assertEqual(len(result), 90)
        self.assertTrue(result.data_source.eq("google_trends_csv").all())
        self.assertTrue((self.root / "trends_SF.csv").exists())
        self.assertTrue((self.root / "trends_import_SF.json").exists())

    def test_429_retry_after_is_shared_and_does_not_retry(self):
        response = Response()
        response.status_code = 429
        response.headers["Retry-After"] = "7200"
        with patch("pytrends.request.TrendReq") as client:
            client.return_value.build_payload.side_effect = TooManyRequestsError.from_response(response)
            self.assertIsNone(trends._google_trends("SF"))
            first_status = trends.get_trends_status("SF")
            deadline = pd.Timestamp(first_status["retry_at"])
            self.assertGreater(deadline, pd.Timestamp.now(tz="UTC") + pd.Timedelta(minutes=110))

            # The SLC call sees the SF status and exits before constructing a client.
            self.assertIsNone(trends._google_trends("SLC"))
            self.assertEqual(client.call_count, 1)
            self.assertEqual(client.return_value.build_payload.call_count, 1)
            self.assertEqual(trends.get_trends_status("SF")["retry_at"], first_status["retry_at"])


if __name__ == "__main__":
    unittest.main()
