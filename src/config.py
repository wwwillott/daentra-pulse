"""Shared configuration for the Daentra Pulse data pipeline.

All figures in this module are deliberately transparent proxies. In particular,
the pressure/shortage inputs are not a clinical capacity or access measure.
"""
from pathlib import Path
import os
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"

TARGET_METROS = {
    "SF": {
        "name": "San Francisco Bay Area, CA",
        "cities": ("San Francisco", "Daly City", "South San Francisco", "Oakland", "Berkeley"),
        "state": "CA",
        "dma_code": "807",
        "center_lat": 37.7749,
        "center_lon": -122.4194,
        "zoom": 10.5,
        "base_shortage_index": 0.58,
    },
    "SLC": {
        "name": "Salt Lake City & Provo, UT",
        "cities": ("Salt Lake City", "West Valley City", "Sandy", "Lehi", "Orem", "Provo"),
        "state": "UT",
        "dma_code": "770",
        "center_lat": 40.5247,
        "center_lon": -111.8638,
        "zoom": 9.5,
        "base_shortage_index": 0.74,
    },
}

# NPI taxonomy codes commonly used for dentists and medical primary-care
# providers. Results are deduplicated by NPI at normalized facility addresses.
TAXONOMIES = {
    "dental": {
        "122300000X": "General Dentistry",
        "1223G0001X": "Dental Group",
        "1223S0112X": "Oral Surgery",
    },
    "medical": {
        "261QU0200X": "Urgent Care",
        "261QM1300X": "Multi-Specialty Clinic",
    },
}

# Demo/economic parameters from the product brief. Dollar figures are scenario
# assumptions, not observed prices or reimbursement rates.
GPU_UNITS_PER_OPERATORY = 0.5
GPU_HOURLY_COST_USD = 1.15
STATIC_PEAK_MULTIPLIER = 1.85
INFRA_CONSTANTS = {
    "GPU_UNITS_PER_OPERATORY": GPU_UNITS_PER_OPERATORY,
    "GPU_HOURLY_COST_USD": GPU_HOURLY_COST_USD,
    "STATIC_PEAK_MULTIPLIER": STATIC_PEAK_MULTIPLIER,
}

NPI_ENDPOINT = "https://npiregistry.cms.hhs.gov/api/"
NPI_API_VERSION = "2.1"
NPI_TIMEOUT_SECONDS = 7
HTTP_TIMEOUT_SECONDS = 7
REQUEST_USER_AGENT = "DaentraPulse/0.1 (public-data demonstration)"

TRENDS_CACHE = RAW_DIR
NPI_CACHE = RAW_DIR / "npi"
WEATHER_CACHE = RAW_DIR / "weather"
CLINICS_CSV = PROCESSED_DIR / "clinics.csv"

for directory in (DATA_DIR, RAW_DIR, PROCESSED_DIR, TRENDS_CACHE, NPI_CACHE, WEATHER_CACHE):
    directory.mkdir(parents=True, exist_ok=True)


def atomic_write(path, content):
    """Replace a data snapshot only after the complete new file is written."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w") as handle:
            handle.write(content)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)
