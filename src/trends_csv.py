"""Parse user-provided exports from Google's Interest over time chart."""
import csv
import io
from urllib.parse import urlencode

import pandas as pd

from .config import TARGET_METROS

KEYWORD_GROUPS = {
    "dental": ["emergency dentist", "toothache relief", "broken tooth", "wisdom tooth pain", "dental insurance expire"],
    "medical": ["urgent care near me", "flu symptoms", "strep throat", "sinus infection", "walk in clinic"],
}


def google_trends_links(metro):
    info = TARGET_METROS[metro]
    return {cluster: "https://trends.google.com/trends/explore?" + urlencode({
        "date": "today 3-m", "geo": f"US-{info['state']}-{info['dma_code']}",
        "q": ",".join(words), "hl": "en-US",
    }) for cluster, words in KEYWORD_GROUPS.items()}


def parse_google_export(content: bytes | str, metro: str, cluster: str, today=None, utc_today=None):
    """Validate terms, metro, values, and recent daily/weekly date coverage.

    Accept only the English Interest over time export. `<1` is represented by
    0.5 index points, not zero. A CSV's provenance is user-supplied; validation
    cannot authenticate a file as downloaded from Google.
    """
    if len(content) > 2_000_000:
        raise ValueError("CSV is too large. Download only the Interest over time chart.")
    if isinstance(content, bytes):
        try:
            content = content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("Use the original UTF-8 CSV downloaded from Google Trends.") from exc
    rows = list(csv.reader(io.StringIO(content.lstrip("\ufeff"))))
    start = next((i for i, row in enumerate(rows) if row and row[0].strip() in {"Day", "Week"}), None)
    if start is None:
        raise ValueError("Use the English Interest over time CSV, with a Day or Week column.")
    header = rows[start]
    words = KEYWORD_GROUPS[cluster]
    if len(header) != len(words) + 1:
        raise ValueError(f"Use the {cluster} link provided here and export all five terms.")
    columns = []
    info = TARGET_METROS[metro]
    metro_names = ("san francisco", "807") if metro == "SF" else ("salt lake city", "770")
    for term in words:
        matching = [i for i, title in enumerate(header[1:], 1) if title.casefold().startswith(term + ": (")]
        if len(matching) != 1:
            raise ValueError(f"The {cluster} CSV must include the term '{term}'. Use the provided link.")
        column = matching[0]
        region = header[column].casefold().split(": (", 1)[1].rstrip(")")
        if not any(name in region for name in metro_names):
            raise ValueError(f"CSV region must be {info['name']}. Export using the provided metro link.")
        columns.append(column)
    observations = []
    for row in rows[start + 1:]:
        if not row or not any(cell.strip() for cell in row):
            continue
        if len(row) != len(header):
            raise ValueError("CSV contains an incomplete row. Download the original chart again.")
        # Weekly exports can contain either the starting date or a date range.
        label = row[0].strip().split(" - ")[0]
        try:
            timestamp = pd.to_datetime(label, format="%Y-%m-%d", errors="raise")
            values = [0.5 if row[i].strip() == "<1" else float(row[i]) for i in columns]
        except (ValueError, TypeError) as exc:
            raise ValueError("CSV contains an invalid date or interest value.") from exc
        if not all(0 <= value <= 100 for value in values):
            raise ValueError("Search interest must be a number from 0 to 100, or <1.")
        observations.append((timestamp, sum(values) / len(values)))
    if len(observations) < 10:
        raise ValueError("Export the past 90 days of search history.")
    series = pd.Series([v for _, v in observations], index=pd.DatetimeIndex([t for t, _ in observations]), name=f"{cluster}_interest").sort_index()
    if series.index.has_duplicates:
        raise ValueError("CSV contains duplicate dates.")
    now = pd.Timestamp(today).normalize() if today is not None else pd.Timestamp.today().normalize()
    # Google can include the current UTC day before the local calendar rolls
    # over. Accept that export, but exclude the ahead-of-local-day observation
    # so interpolation cannot leak it into the local forecast. Explicit test
    # clocks use the same date unless a separate UTC date is supplied.
    utc_day = (pd.Timestamp(utc_today).normalize() if utc_today is not None else
               now if today is not None else pd.Timestamp.now(tz="UTC").tz_localize(None).normalize())
    latest_allowed = max(now, utc_day)
    if series.index.max() > latest_allowed:
        raise ValueError(f"CSV contains a date after the current local/UTC day ({latest_allowed.date()}). Check the export's date range.")
    series = series.loc[series.index <= now]
    if len(series) < 10:
        raise ValueError("Export the past 90 days of search history.")
    if series.index.max() < now - pd.Timedelta(days=7):
        raise ValueError("This export is more than seven days old. Download a current export.")
    if series.index.min() > now - pd.Timedelta(days=82) or series.index.min() < now - pd.Timedelta(days=110):
        raise ValueError("Select Past 90 days in Google Trends before exporting.")
    max_gap = 1 if header[0].strip() == "Day" else 7
    if series.index.to_series().diff().dropna().max() > pd.Timedelta(days=max_gap):
        raise ValueError("CSV has missing dates. Download a complete Interest over time export.")
    return series
