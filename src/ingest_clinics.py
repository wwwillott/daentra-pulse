"""NPI Registry ingestion and deterministic offline facility fallback."""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from functools import lru_cache
import urllib.parse
import urllib.request

import pandas as pd

try:
    from .config import atomic_write, CLINICS_CSV, NPI_API_VERSION, NPI_ENDPOINT, NPI_TIMEOUT_SECONDS, NPI_CACHE, REQUEST_USER_AGENT, TARGET_METROS, TAXONOMIES
except ImportError:  # pragma: no cover
    from config import atomic_write, CLINICS_CSV, NPI_API_VERSION, NPI_ENDPOINT, NPI_TIMEOUT_SECONDS, NPI_CACHE, REQUEST_USER_AGENT, TARGET_METROS, TAXONOMIES

CLINIC_COLUMNS = [
    "metro", "name", "specialty", "street_1", "city", "state", "zip",
    "lat", "lon", "provider_count", "estimated_operatories", "shortage_index", "data_source",
]
CITY_CENTERS = {
    "San Francisco": (37.7749, -122.4194), "Daly City": (37.6879, -122.4702),
    "South San Francisco": (37.6547, -122.4077), "Oakland": (37.8044, -122.2712),
    "Berkeley": (37.8715, -122.2730), "Salt Lake City": (40.7608, -111.8910),
    "West Valley City": (40.6916, -112.0011), "Sandy": (40.5649, -111.8389),
    "Lehi": (40.3916, -111.8508), "Orem": (40.2969, -111.6946), "Provo": (40.2338, -111.6585),
}
SPECIALTIES = {**TAXONOMIES["dental"], **TAXONOMIES["medical"]}


def _seed(text: str) -> int:
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:16], 16)


def _npi_query(metro: str, city: str, specialty: str, *, refresh: bool, offline: bool) -> tuple[dict | None, str]:
    if offline:
        return None, "offline"
    code = next(code for code, label in SPECIALTIES.items() if label == specialty)
    cache_path = NPI_CACHE / f"{metro}_{_seed(city):x}_{code}.json"
    if not refresh and cache_path.exists():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8")), "npi_registry_cached"
        except (OSError, ValueError):
            pass
    params = {
        "version": NPI_API_VERSION, "city": city, "state": TARGET_METROS[metro]["state"],
        "taxonomy_description": "Dentist" if code.startswith("1223") else ("Multi-Specialty" if code == "261QM1300X" else "Urgent Care"), "limit": 200, "skip": 0,
    }
    url = NPI_ENDPOINT + "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(url, headers={"User-Agent": REQUEST_USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=NPI_TIMEOUT_SECONDS) as response:
            payload = json.loads(response.read(8_000_000).decode("utf-8"))
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        if "Errors" in payload:
            return None, "npi_unavailable:invalid_query"
        atomic_write(cache_path, json.dumps(payload))
        return payload, "npi_registry"
    except Exception as exc:
        return None, f"npi_unavailable:{type(exc).__name__}"


@lru_cache(maxsize=1)
def _geocoder():
    try:
        import pgeocode
        return pgeocode.Nominatim("us")
    except Exception:
        return None


def _location(zip_code: str, address: str, city: str, metro: str, use_geocoder: bool = True) -> tuple[float, float]:
    lat, lon = CITY_CENTERS.get(city, (TARGET_METROS[metro]["center_lat"], TARGET_METROS[metro]["center_lon"]))
    try:
        geocoder = _geocoder() if use_geocoder else None
        if geocoder is None:
            raise ValueError("ZIP gazetteer unavailable")
        geo = geocoder.query_postal_code(zip_code)
        if pd.notna(geo.latitude) and pd.notna(geo.longitude):
            lat, lon = float(geo.latitude), float(geo.longitude)
    except Exception:
        pass
    # Unique per normalized address, so practices sharing a ZIP remain visible.
    jitter = _seed(address) / 0xFFFFFFFFFFFFFFFF
    lat += (jitter - 0.5) * 0.016
    lon += ((_seed(address + "lon") / 0xFFFFFFFFFFFFFFFF) - 0.5) * 0.016
    return round(lat, 6), round(lon, 6)


def _address_record(result: dict, metro: str, specialty: str) -> dict | None:
    addresses = result.get("addresses", [])
    addr = next((a for a in addresses if a.get("address_purpose") == "LOCATION"), None)
    if not addr:
        addr = next(iter(addresses), None)
    if not addr:
        return None
    street = " ".join(str(addr.get("address_1", "")).split()).upper()
    zip_code = str(addr.get("postal_code", ""))[:5]
    city = " ".join(str(addr.get("city", "")).split()).title()
    state = str(addr.get("state", TARGET_METROS[metro]["state"])).upper()
    if not street or not zip_code.isdigit() or len(zip_code) != 5 or not city:
        return None
    address_key = f"{street}|{zip_code}"
    organization = result.get("basic", {}).get("organization_name") or result.get("basic", {}).get("name")
    name = " ".join(str(organization or f"{specialty} — {city}").split()).title()
    lat, lon = _location(zip_code, address_key, city, metro)
    return {
        "metro": metro, "name": name, "specialty": specialty, "street_1": street,
        "city": city, "state": state, "zip": zip_code, "lat": lat, "lon": lon,
        "npi": str(result.get("number", "")), "address_key": address_key,
    }


def _npi_rows(metro: str, *, refresh: bool, offline: bool) -> tuple[list[dict], str]:
    grouped = {}
    statuses = []
    unavailable = False
    dental_codes = set(TAXONOMIES["dental"])
    allowed = dental_codes | set(TAXONOMIES["medical"])
    if offline:
        return [], "offline"
    for city in TARGET_METROS[metro]["cities"]:
        for specialty in SPECIALTIES.values():
            payload, source = _npi_query(metro, city, specialty, refresh=refresh, offline=False)
            statuses.append(source)
            if payload is None:
                unavailable = True
                break
            for record in payload.get("results", []):
                codes = {entry.get("code") for entry in record.get("taxonomies", [])}
                if not codes.intersection(allowed):
                    continue
                group = "Dental" if codes.intersection(dental_codes) else "Urgent Care / Medical"
                row = _address_record(record, metro, group)
                if not row or row["state"] != TARGET_METROS[metro]["state"] or row["city"].casefold() not in {c.casefold() for c in TARGET_METROS[metro]["cities"]}:
                    continue
                item = grouped.setdefault(row["address_key"], {**row, "_npis": set()})
                if row["npi"]:
                    item["_npis"].add(row["npi"])
                if record.get("enumeration_type") == "NPI-2":
                    item["name"] = row["name"]
                if group == "Dental":
                    item["specialty"] = group
        if unavailable:
            break
    rows = list(grouped.values())
    zip_counts = {}
    for row in rows:
        row["provider_count"] = len(row["_npis"])
        zip_counts.setdefault(row["zip"], set()).update(row["_npis"])
        factor, minimum = (1.6, 2) if row["specialty"] == "Dental" else (2.2, 3)
        row["estimated_operatories"] = max(minimum, round(row["provider_count"] * factor))
    peak = max((len(v) for v in zip_counts.values()), default=1)
    for row in rows:
        inverse_density = 1-len(zip_counts[row["zip"]])/peak
        row["shortage_index"] = round(min(.98, max(.25, TARGET_METROS[metro]["base_shortage_index"] + .2*inverse_density)), 3)
        row["data_source"] = "npi_partial" if unavailable else ("npi_registry_cached" if "npi_registry_cached" in statuses else "npi_registry")
    return rows, "npi_unavailable" if unavailable else "npi_registry"


def _synthetic_rows(metro: str) -> list[dict]:
    """Deterministic illustrative practices; no record represents a real clinic."""
    rows = []
    base = TARGET_METROS[metro]["base_shortage_index"]
    templates = {
        "SF": [
            ("San Francisco", "94102", "1200 MARKET ST", "Bay Dental Partners", "General Dentistry", 5),
            ("San Francisco", "94103", "575 MISSION ST", "Market Street Urgent Care", "Urgent Care", 3),
            ("Daly City", "94014", "355 GELLERT BLVD", "Peninsula Family Dental", "Dental Group", 4),
            ("South San Francisco", "94080", "301 GATEWAY BLVD", "Bay Specialty Clinic", "Multi-Specialty", 6),
            ("Oakland", "94612", "1901 BROADWAY", "Lake Merritt Dental", "General Dentistry", 4),
            ("Berkeley", "94704", "2100 UNIVERSITY AVE", "Berkeley Oral Surgery", "Oral Surgery", 2),
        ],
        "SLC": [
            ("Salt Lake City", "84101", "250 E 200 S", "Wasatch Dental Partners", "General Dentistry", 5),
            ("West Valley City", "84119", "3451 S 5600 W", "Valley Urgent Care", "Urgent Care", 3),
            ("Sandy", "84070", "10000 S CENTENNIAL PKWY", "Canyon Dental Group", "Dental Group", 4),
            ("Lehi", "84043", "3200 N 1200 W", "Lehi Family Clinic", "Multi-Specialty", 5),
            ("Orem", "84057", "700 E 800 N", "Orem Dental Studio", "General Dentistry", 3),
            ("Provo", "84601", "500 W 500 N", "Provo Oral Surgery", "Oral Surgery", 2),
        ],
    }
    for city, zip_code, street, name, specialty, count in templates[metro]:
        key = f"{street}|{zip_code}"
        lat, lon = _location(zip_code, key, city, metro, use_geocoder=False)
        density = count / 6.0
        rows.append({
            "metro": metro, "name": name, "specialty": "Dental" if specialty in TAXONOMIES["dental"].values() else "Urgent Care / Medical", "street_1": street,
            "city": city, "state": TARGET_METROS[metro]["state"], "zip": zip_code,
            "lat": lat, "lon": lon, "provider_count": count,
            "estimated_operatories": max(2, round(count * 1.6)) if specialty in TAXONOMIES["dental"].values() else max(3, round(count * 2.2)),
            "shortage_index": round(min(0.98, max(0.25, base + 0.18 * (1 - density))), 3),
            "data_source": "synthetic_offline",
        })
    return rows


def load_clinics(metro: str | None = None, refresh: bool = False, offline: bool = False) -> pd.DataFrame:
    """Aggregate unique NPI records by normalized street address and ZIP."""
    metros = [metro.upper()] if metro else list(TARGET_METROS)
    unknown = set(metros) - set(TARGET_METROS)
    if unknown:
        raise ValueError(f"Unknown metro(s) {sorted(unknown)}; choose from {sorted(TARGET_METROS)}")
    if not refresh and not offline and CLINICS_CSV.exists() and time.time()-CLINICS_CSV.stat().st_mtime < 86400:
        try:
            cached = pd.read_csv(CLINICS_CSV, dtype={"zip": str})
            if set(CLINIC_COLUMNS).issubset(cached.columns) and set(metros).issubset(cached.metro.unique()):
                return cached[cached.metro.isin(metros)].reset_index(drop=True)
        except (OSError, ValueError):
            pass
    frames = []
    for key in metros:
        rows, _ = _npi_rows(key, refresh=refresh, offline=offline)
        if not rows:
            rows = _synthetic_rows(key)
            if not offline:
                for row in rows:
                    row["data_source"] = "synthetic_fallback_npi_unavailable"
        frame = pd.DataFrame(rows)
        if not frame.empty:
            frame = frame.drop_duplicates(subset=["metro", "address_key", "specialty"] if "address_key" in frame else ["metro", "street_1", "zip", "specialty"])
        frames.append(frame)
    result = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
    if result.empty:
        result = pd.DataFrame(columns=CLINIC_COLUMNS)
    else:
        # Keep internal aggregation fields out of the app-facing dataset.
        result = result.reindex(columns=CLINIC_COLUMNS)
        result["clinic_id"] = result.apply(lambda row: f"{row.metro}-{_seed(row.street_1 + row.zip):x}", axis=1)
        result = result.sort_values(["metro", "city", "street_1", "specialty"]).reset_index(drop=True)
    if metro is None:
        CLINICS_CSV.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(CLINICS_CSV, result.to_csv(index=False))
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest NPI clinic/provider address aggregates.")
    parser.add_argument("--metro", choices=sorted(TARGET_METROS), help="Defaults to both target metros.")
    parser.add_argument("--refresh", action="store_true", help="Refresh cached NPI JSON responses.")
    parser.add_argument("--offline", action="store_true", help="Use deterministic labeled synthetic facilities.")
    args = parser.parse_args()
    frame = load_clinics(args.metro, refresh=args.refresh, offline=args.offline)
    print(f"Loaded {len(frame)} facilities; sources: {', '.join(sorted(frame.data_source.unique()))}")


if __name__ == "__main__":
    main()
