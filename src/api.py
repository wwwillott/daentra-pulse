"""Stateless REST entry points for the local demonstration engine."""
from enum import Enum
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field, ConfigDict

from src.allocator import allocate
from src.features import apply_scenario, build_features
from src.ingest_clinics import load_clinics
from src.ingest_trends import load_trends
from src.model import predict

app = FastAPI(title="Daentra Pulse", version="1.0.0", description="Demonstration forecasts trained on semi-synthetic targets.")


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
