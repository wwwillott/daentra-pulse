"""Export precomputed oscilloscope payloads for static hosting."""
from __future__ import annotations

import json
from pathlib import Path

from .config import ROOT, atomic_write
from .pipeline_payload import build_oscilloscope_payload

DEFAULT_STATIC_DIR = ROOT / "frontend/deployment-cards/dist/data"
EXPORT_MATRIX = (
    ("SF", False, "pipeline-SF-live.json"),
    ("SF", True, "pipeline-SF-sim.json"),
    ("SLC", False, "pipeline-SLC-live.json"),
    ("SLC", True, "pipeline-SLC-sim.json"),
)


def export_static_payloads(out_dir: Path | None = None) -> list[Path]:
    """Write static JSON snapshots for every metro and live/sim mode."""
    target = Path(out_dir) if out_dir is not None else DEFAULT_STATIC_DIR
    target.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for metro, offline, filename in EXPORT_MATRIX:
        payload = build_oscilloscope_payload(metro=metro, offline=offline, refresh=False)
        dest = target / filename
        atomic_write(dest, json.dumps(payload, allow_nan=False, separators=(",", ":")))
        written.append(dest)
    return written


if __name__ == "__main__":
    for path in export_static_payloads():
        print(f"Exported {path} ({path.stat().st_size:,} bytes)")
