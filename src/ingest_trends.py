"""Google Trends, NWS alert context, and labeled offline trend synthesis."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from .trends_csv import KEYWORD_GROUPS, parse_google_export

try:
    from .config import (
        atomic_write, HTTP_TIMEOUT_SECONDS, PROCESSED_DIR, REQUEST_USER_AGENT, TARGET_METROS,
        TRENDS_CACHE, WEATHER_CACHE,
    )
except ImportError:  # pragma: no cover
    from config import atomic_write, HTTP_TIMEOUT_SECONDS, PROCESSED_DIR, REQUEST_USER_AGENT, TARGET_METROS, TRENDS_CACHE, WEATHER_CACHE

TREND_COLUMNS = ["dental_interest", "medical_interest", "weather_shock_index", "data_source", "weather_source"]


def get_trends_status(metro: str) -> dict:
    """Most recent live request outcome; a cache read does not imply success."""
    try:
        return json.loads((TRENDS_CACHE / f"trends_status_{metro}.json").read_text())
    except (OSError, ValueError):
        return {}


def _rate_limit_deadline() -> datetime | None:
    """Share rate-limit cooldown across metros, including older diagnostics."""
    deadlines = []
    for metro in TARGET_METROS:
        status = get_trends_status(metro)
        if status.get("http_status") == 429:
            try:
                deadline = (datetime.fromisoformat(status["retry_at"]) if status.get("retry_at")
                            else datetime.fromisoformat(status["checked_at"]) + timedelta(hours=1))
                if deadline.tzinfo is not None:
                    deadlines.append(deadline)
            except (ValueError, KeyError, TypeError):
                pass
    return max(deadlines, default=None)


def _imported_trends(metro: str) -> pd.DataFrame | None:
    try:
        payload = json.loads((TRENDS_CACHE / f"trends_import_{metro}.json").read_text())
        curves = [parse_google_export(payload[cluster], metro, cluster) for cluster in KEYWORD_GROUPS]
        return _daily_interest(pd.concat(curves, axis=1), _dates())
    except (OSError, ValueError, KeyError, TypeError):
        return None


def import_google_csv(metro: str, dental: bytes | str, medical: bytes | str) -> pd.DataFrame:
    """Validate both exports before atomically replacing the imported snapshot."""
    metro = metro.upper()
    if metro not in TARGET_METROS:
        raise ValueError("Choose SF or SLC before importing.")
    inputs = {"dental": dental, "medical": medical}
    curves = [parse_google_export(inputs[cluster], metro, cluster) for cluster in KEYWORD_GROUPS]
    frame = _daily_interest(pd.concat(curves, axis=1), _dates())
    payload = {cluster: value.decode("utf-8-sig") if isinstance(value, bytes) else value
               for cluster, value in inputs.items()}
    payload.update(metro=metro, imported_at=datetime.now(timezone.utc).isoformat())
    atomic_write(TRENDS_CACHE / f"trends_import_{metro}.json", json.dumps(payload))
    return frame


def _daily_interest(frame: pd.DataFrame, index: pd.DatetimeIndex) -> pd.DataFrame:
    """Preserve off-grid observations while resampling daily or weekly data."""
    frame = frame.copy()
    frame.index = pd.to_datetime(frame.index).tz_localize(None).normalize()
    frame = frame.apply(pd.to_numeric, errors="coerce").replace([float("inf"), -float("inf")], float("nan"))
    frame = frame.groupby(level=0).mean().sort_index()
    if frame.empty or frame.isna().all().any():
        raise ValueError("Google returned no usable numeric observations")
    daily = frame.reindex(frame.index.union(index)).interpolate(method="time").ffill().bfill().reindex(index)
    if daily.isna().any().any():
        raise ValueError("Google returned incomplete interest observations")
    return daily.clip(0, 100)


def _stable_fraction(text: str) -> float:
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:12], 16) / float(0xFFFFFFFFFFFF)


def _dates(days: int = 90) -> pd.DatetimeIndex:
    end = pd.Timestamp(date.today())
    return pd.date_range(end=end, periods=days, freq="D", name="date")


def _synthetic_trends(metro: str, index: pd.DatetimeIndex) -> pd.DataFrame:
    """Stable regional interest curves with weekly, pay-cycle, and Q4 signals."""
    regional = 0.0 if metro == "SF" else 0.62
    rows = []
    for day in index:
        day_of_week = day.dayofweek
        # Acute searches peak early in the week and around paydays.
        weekly_d = [11., 10., 3., 0., -3., -8., -13.][day_of_week]
        pay_d = 8.0 if day.day in range(1, 4) or day.day in range(14, 17) else 0.0
        q4 = (8 + (day - pd.Timestamp(day.year, 11, 1)).days * .22) if day.month in (11, 12) else 0.0
        q4 *= 1.25 if metro == "SF" else .65
        dental = 48 + regional * 4 + weekly_d + pay_d + q4 + 5 * math.sin(2 * math.pi * day.dayofyear / 14)

        # Medical interest is less tied to deductibles, with a broader weekly rhythm.
        weekly_m = [9., 8., 2., 0., -2., -6., -11.][day_of_week]
        pay_m = 3.0 if day.day in (1, 2, 15, 16) else 0.0
        medical = 53 - regional * 3 + weekly_m + pay_m + (8.0 if metro == "SLC" and day.month in (12, 1, 2) else 0.0) + 3.0 * math.sin(2 * math.pi * day.dayofyear / 14)

        # Reproducible weather proxy pulses; these are synthetic and never imply
        # that NWS reported an event on the date.
        weather_seed = _stable_fraction(f"{metro}-{day.date()}-weather")
        weather = min(1.0, max(0.0, (weather_seed - 0.87) * 5.0))
        rows.append((max(0.0, min(100.0, dental)), max(0.0, min(100.0, medical)), weather))
    return pd.DataFrame(rows, index=index, columns=["dental_interest", "medical_interest", "weather_shock_index"])


def _google_trends(metro: str) -> pd.DataFrame | None:
    """Fetch daily 90-day Trends interest when pytrends is already installed."""
    deadline = _rate_limit_deadline()
    if deadline is not None and deadline > datetime.now(timezone.utc):
        # Preserve the original error and its timestamp; refresh does not bypass
        # a server's Retry-After instruction or keep extending the cooldown.
        return None
    status = {"metro": metro, "checked_at": datetime.now(timezone.utc).isoformat(), "ok": False, "stage": "import"}
    try:
        from pytrends.request import TrendReq

        state = TARGET_METROS[metro]["state"]
        dma = TARGET_METROS[metro]["dma_code"]
        status["stage"] = "session"
        local_zone = ZoneInfo("America/Los_Angeles" if metro == "SF" else "America/Denver")
        google_tz = int(-datetime.now(local_zone).utcoffset().total_seconds() / 60)
        client = TrendReq(hl="en-US", tz=google_tz, timeout=(HTTP_TIMEOUT_SECONDS, HTTP_TIMEOUT_SECONDS), retries=0, backoff_factor=0)
        curves = []
        for query in KEYWORD_GROUPS.values():
            status["cluster"] = "dental" if not curves else "medical"
            status["stage"] = "explore"
            client.build_payload(query, timeframe="today 3-m", geo=f"US-{state}-{dma}")
            status["stage"] = "interest_over_time"
            interest = client.interest_over_time()
            if interest is None or interest.empty:
                raise ValueError("Google returned no interest-over-time observations")
            values = interest.drop(columns=["isPartial"], errors="ignore").mean(axis=1)
            values.index = pd.to_datetime(values.index).tz_localize(None)
            curves.append(values)
        frame = pd.concat(curves, axis=1)
        frame.columns = ["dental_interest", "medical_interest"]
        frame.index.name = "date"
        # Google can return weekly points around a 90-day boundary. Normalize to
        # the requested daily index without inventing a new source label.
        status["stage"] = "normalize"
        if frame.index.max() < _dates()[0]:
            raise ValueError("Google returned no observations within the requested dates")
        daily = _daily_interest(frame, _dates())
        status.update(ok=True, stage="complete", rows=len(daily), observed_rows=len(frame),
                      observed_start=str(frame.index.min().date()), observed_end=str(frame.index.max().date()))
        return daily.clip(0, 100)
    except Exception as exc:
        response = getattr(exc, "response", None)
        status.update(error_type=type(exc).__name__, error=str(exc)[:1000], http_status=getattr(response, "status_code", None))
        if status["http_status"] == 429:
            retry_at = datetime.now(timezone.utc) + timedelta(hours=1)
            retry_after = response.headers.get("Retry-After", "")
            try:
                specified = datetime.now(timezone.utc) + timedelta(seconds=int(retry_after))
            except ValueError:
                try:
                    specified = parsedate_to_datetime(retry_after)
                except (ValueError, TypeError):
                    specified = retry_at
            if specified.tzinfo is None:
                specified = specified.replace(tzinfo=timezone.utc)
            status["retry_at"] = max(retry_at, specified).isoformat()
        return None
    finally:
        atomic_write(TRENDS_CACHE / f"trends_status_{metro}.json", json.dumps(status, indent=2))


def _weather_cache_path(metro: str) -> Path:
    return WEATHER_CACHE / f"nws_alerts_{metro}.json"


def _get_weather(metro: str, *, refresh: bool = False, offline: bool = False) -> tuple[float, str]:
    """Read active NWS alert severity with raw cache and bounded HTTP timeout.

    NWS only provides active alert context here, not a 90-day historical series;
    an active alert therefore annotates today's observation only.
    """
    if offline:
        return 0.0, "synthetic_weather_offline"
    path = _weather_cache_path(metro)
    if not refresh:
        try:
            cache = json.loads(path.read_text(encoding="utf-8"))
            fetched = datetime.fromisoformat(cache.get("fetched_at", "1970-01-01T00:00:00+00:00"))
            fresh = (datetime.now(timezone.utc) - fetched).total_seconds() < 6 * 60 * 60
            if fresh:
                return float(cache.get("shock_index", 0.0)), "nws_cached" if cache.get("ok") else "nws_unavailable_cached"
        except (OSError, ValueError, TypeError):
            pass
    info = TARGET_METROS[metro]
    params = urllib.parse.urlencode({"area": info["state"]})
    req = urllib.request.Request(
        f"https://api.weather.gov/alerts/active?{params}",
        headers={"User-Agent": REQUEST_USER_AGENT, "Accept": "application/geo+json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_SECONDS) as response:
            payload = json.loads(response.read(4_000_000).decode("utf-8"))
        features = payload.get("features", [])
        severity = {"Minor": 0.20, "Moderate": 0.45, "Severe": 0.75, "Extreme": 1.0}
        shock = max((severity.get(item.get("properties", {}).get("severity"), 0.0) for item in features), default=0.0)
        cache = {"ok": True, "shock_index": shock, "fetched_at": datetime.now(timezone.utc).isoformat(), "payload": payload}
        path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(path, json.dumps(cache))
        return shock, "nws_alerts"
    except Exception as exc:
        cache = {"ok": False, "shock_index": 0.0, "fetched_at": datetime.now(timezone.utc).isoformat(), "status": f"unavailable:{type(exc).__name__}"}
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            atomic_write(path, json.dumps(cache))
        except OSError:
            pass
        return 0.0, "nws_unavailable"


def load_trends(metro: str, refresh: bool = False, offline: bool = False) -> pd.DataFrame:
    """Return 90 daily observations indexed by date for ``SF`` or ``SLC``.

    ``data_source`` distinguishes Trends from generated values. ``weather_source``
    explicitly records NWS success, cache, or unavailability because current NWS
    active alerts do not form historical daily coverage.
    """
    metro = metro.upper()
    if metro not in TARGET_METROS:
        raise ValueError(f"Unknown metro {metro!r}; choose from {sorted(TARGET_METROS)}")
    cache_path = TRENDS_CACHE / f"trends_{metro}.csv"
    imported = None if offline else _imported_trends(metro)
    # Keep genuine source observations separately: failed refreshes and explicit
    # offline demos must never destroy the last successful Google snapshot.
    google_cache_path = TRENDS_CACHE / f"trends_google_{metro}.csv"
    if cache_path.exists():
        try:
            existing = pd.read_csv(cache_path, parse_dates=["date"], index_col="date")
            if not existing.empty and existing["data_source"].eq("google_trends").all():
                atomic_write(google_cache_path, existing.to_csv(index_label="date"))
        except (OSError, ValueError, KeyError):
            pass
    if not refresh and not offline and imported is None and cache_path.exists():
        try:
            fresh = (pd.Timestamp.now(tz="UTC") - pd.Timestamp(cache_path.stat().st_mtime, unit="s", tz="UTC")).total_seconds() < 24 * 60 * 60
            cached = pd.read_csv(cache_path, parse_dates=["date"], index_col="date")
            if fresh and len(cached) == 90 and cached.index[-1].date() == date.today() and not cached.data_source.eq("google_trends_csv").any():
                cached.index.name = "date"
                shock, weather_status = _get_weather(metro)
                if weather_status in ("nws_alerts", "nws_cached"):
                    cached.loc[cached.index[-1], "weather_shock_index"] = shock
                cached["weather_source"] = weather_status
                cached.attrs["metro"] = metro
                cached.attrs["data_status"] = str(cached["data_source"].iloc[-1])
                cached.attrs["weather_status"] = str(cached["weather_source"].iloc[-1])
                return cached[ TREND_COLUMNS ]
        except (OSError, ValueError, KeyError):
            pass

    index = _dates()
    # A validated import is the selected search source for its usable lifetime;
    # refreshing weather/clinics must not temporarily switch it back to Google.
    trend = None if offline or imported is not None else _google_trends(metro)
    if trend is None:
        if imported is not None:
            trend = imported
            data_source = "google_trends_csv"
        if trend is None and not offline and google_cache_path.exists():
            try:
                previous = pd.read_csv(google_cache_path, parse_dates=["date"], index_col="date")
                # Stale real data remains explicitly labeled. Do not extrapolate
                # a months-old snapshot into a supposedly current demand signal.
                if index[-1] - previous.index.max() <= pd.Timedelta(days=7):
                    trend = _daily_interest(previous[["dental_interest", "medical_interest"]], index)
                    data_source = "google_trends_cached_stale"
            except (OSError, ValueError, KeyError):
                pass
        if trend is None:
            trend = _synthetic_trends(metro, index)
            data_source = "synthetic_offline" if offline else "synthetic_trends_unavailable"
    else:
        data_source = "google_trends"
    trend = trend.reindex(index).interpolate(method="time").ffill().bfill()

    shock, weather_source = _get_weather(metro, refresh=refresh, offline=offline)
    trend["weather_shock_index"] = 0.0
    if weather_source in ("nws_alerts", "nws_cached"):
        trend.loc[index[-1], "weather_shock_index"] = shock
    elif data_source.startswith("synthetic"):
        synthetic = _synthetic_trends(metro, index)
        trend["weather_shock_index"] = synthetic["weather_shock_index"]
    trend["data_source"] = data_source
    trend["weather_source"] = weather_source
    trend = trend[TREND_COLUMNS]
    trend.index.name = "date"
    trend.attrs["metro"] = metro
    trend.attrs["data_status"] = data_source
    trend.attrs["weather_status"] = weather_source

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    saved = trend.reset_index()
    atomic_write(cache_path, saved.to_csv(index=False))
    if data_source == "google_trends":
        atomic_write(google_cache_path, saved.to_csv(index=False))
    output_path = PROCESSED_DIR / f"trends_{metro}.csv"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(output_path, saved.to_csv(index=False))
    return trend


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest Google Trends and NWS alert context.")
    parser.add_argument("--metro", choices=sorted(TARGET_METROS), help="Defaults to both target metros.")
    parser.add_argument("--refresh", action="store_true", help="Refresh source caches.")
    parser.add_argument("--offline", action="store_true", help="Use deterministic synthetic data only.")
    args = parser.parse_args()
    metros = [args.metro] if args.metro else list(TARGET_METROS)
    for metro in metros:
        frame = load_trends(metro, refresh=args.refresh, offline=args.offline)
        from .features import build_features
        build_features(frame).to_csv(PROCESSED_DIR / f"features_{metro}.csv")
        print(f"Wrote {len(frame)} daily rows for {metro}; trends={frame.data_source.iloc[0]}, weather={frame.weather_source.iloc[-1]}")
        status_path = TRENDS_CACHE / f"trends_status_{metro}.json"
        if not args.offline and status_path.exists():
            print(status_path.read_text())


if __name__ == "__main__":
    main()
