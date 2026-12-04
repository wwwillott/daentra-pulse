"""Stateless REST entry points and oscilloscope SPA host for Daentra Pulse."""
from enum import Enum
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from src.allocator import allocate
from src.features import apply_scenario, build_features
from src.ingest_clinics import load_clinics
from src.ingest_trends import import_google_csv, load_trends
from src.model import predict
from src.pipeline_payload import build_oscilloscope_payload

app = FastAPI(title="Daentra Pulse", version="1.0.0", description="Demonstration forecasts trained on semi-synthetic targets.")

FRONTEND_DIST = Path(__file__).resolve().parents[1] / "frontend/deployment-cards/dist"


class Metro(str, Enum):
    SF = "SF"
    SLC = "SLC"


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    metro: Metro = Metro.SF
    scenario: Literal["baseline", "inversion", "q4", "storm"] = "baseline"


class AllocationRequest(PredictionRequest):
    specialty: Literal["All", "Dental", "Urgent Care / Medical"] = "All"
    w1: float = Field(default=1, ge=0, le=10, allow_inf_nan=False)
    w2: float = Field(default=1, ge=0, le=10, allow_inf_nan=False)
    w3: float = Field(default=1, ge=0, le=10, allow_inf_nan=False)
    alpha_scale: float = Field(default=1, ge=0, le=5, allow_inf_nan=False)
    gamma_buffer: float = Field(default=1, ge=0, le=20, allow_inf_nan=False)


class TrendsImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    metro: Metro = Metro.SF
    dental_csv: str = Field(min_length=1, max_length=2_000_000)
    medical_csv: str = Field(min_length=1, max_length=2_000_000)


def run_prediction(request: PredictionRequest) -> dict:
    trends = load_trends(request.metro.value)
    features = build_features(apply_scenario(trends, request.scenario))
    result = predict(features)
    result.update(metro=request.metro.value, scenario=request.scenario,
                  data_sources=trends["data_source"].unique().tolist(),
                  weather_sources=trends["weather_source"].unique().tolist(),
                  model_scope="Semi-synthetic 72-hour demand demonstration")
    return result


@app.get("/health")
def health():
    return {"status": "ok", "service": "Daentra Pulse"}


@app.get("/clinics/{metro}")
def clinics(metro: Metro):
    return load_clinics(metro.value).fillna("").to_dict(orient="records")


@app.post("/predict")
def prediction(request: PredictionRequest):
    return run_prediction(request)


@app.post("/allocate")
def allocation(request: AllocationRequest):
    prediction_result = run_prediction(request)
    facilities = load_clinics(request.metro.value)
    if request.specialty != "All":
        facilities = facilities[facilities["specialty"] == request.specialty]
    result = allocate(facilities, prediction_result["surge_multiplier"],
                      **request.model_dump(include={"w1", "w2", "w3", "alpha_scale", "gamma_buffer"}))
    result["prediction"] = prediction_result
    return result


@app.get("/api/pipeline")
def api_pipeline(metro: Metro = Metro.SF, offline: bool = False, refresh: bool = False):
    return build_oscilloscope_payload(metro=metro.value, offline=offline, refresh=refresh)


@app.post("/api/import-trends")
def api_import_trends(request: TrendsImportRequest):
    try:
        import_google_csv(request.metro.value, request.dental_csv, request.medical_csv)
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return build_oscilloscope_payload(
        metro=request.metro.value,
        offline=False,
        refresh=False,
        import_feedback={"ok": True, "message": f"{request.metro.value} CSV imported"},
    )


if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="oscilloscope_ui")
