"""
FreshTrack FastAPI ML Microservice
Serves RandomForestRegressor shelf-life predictions for perishable food batches.
"""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Optional

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from train_model import (
    FOOD_PROFILES,
    METRICS_PATH,
    MODEL_PATH,
    MODEL_VERSION,
    train_and_save,
)

FOOD_ALIASES: Dict[str, str] = {
    "leafy": "leafy_greens",
    "greens": "leafy_greens",
    "spinach": "leafy_greens",
    "lettuce": "leafy_greens",
    "berry": "berries",
    "strawberry": "berries",
    "strawberries": "berries",
    "fish": "fish_seafood",
    "seafood": "fish_seafood",
    "meat": "poultry_meat",
    "poultry": "poultry_meat",
    "chicken": "poultry_meat",
    "beef": "poultry_meat",
    "milk": "milk_dairy",
    "dairy": "milk_dairy",
    "cheese": "milk_dairy",
    "yogurt": "milk_dairy",
    "tomato": "tomatoes",
    "tomatoes": "tomatoes",
    "banana": "bananas",
    "bananas": "bananas",
    "apple": "apples",
    "apples": "apples",
    "potato": "potatoes",
    "potatoes": "potatoes",
    "rice": "rice_grains",
    "grain": "rice_grains",
    "grains": "rice_grains",
}

state: Dict[str, Any] = {
    "model": None,
    "metrics": None,
}


def normalize_food_type(raw_food_type: str) -> str:
    cleaned = raw_food_type.strip().lower().replace(" ", "_").replace("-", "_")
    if cleaned in FOOD_PROFILES:
        return cleaned
    if cleaned in FOOD_ALIASES:
        return FOOD_ALIASES[cleaned]
    for alias, canonical in FOOD_ALIASES.items():
        if alias in cleaned:
            return canonical
    return cleaned


def load_artifacts() -> None:
    if not MODEL_PATH.exists() or not METRICS_PATH.exists():
        train_and_save()

    state["model"] = joblib.load(MODEL_PATH)
    with open(METRICS_PATH, "r", encoding="utf-8") as f:
        state["metrics"] = json.load(f)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_artifacts()
    yield
    state["model"] = None


app = FastAPI(
    title="FreshTrack Shelf-Life ML Service",
    version="1.0.0",
    description="Random Forest Regression microservice predicting remaining food shelf life.",
    lifespan=lifespan,
)


class PredictionRequest(BaseModel):
    food_type: str = Field(..., min_length=2, max_length=80, examples=["tomatoes"])
    temperature: float = Field(..., ge=-50.0, le=80.0, description="Storage/transit temperature in °C")
    transportation_time: float = Field(
        default=0.0,
        ge=0.0,
        le=2000.0,
        description="Total transportation duration in hours",
    )
    humidity: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=100.0,
        description="Relative humidity percentage",
    )
    hours_since_harvest: float = Field(
        default=12.0,
        ge=0.0,
        le=5000.0,
        description="Elapsed hours since harvest",
    )


class PredictionResponse(BaseModel):
    food_type: str
    predicted_remaining_hours: float
    predicted_remaining_days: float
    predicted_expiry_at: str
    freshness_score: float
    freshness_status: str
    model_version: str
    input_features: Dict[str, Any]


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok" if state["model"] is not None else "degraded",
        "model_loaded": state["model"] is not None,
        "model_version": (state["metrics"] or {}).get("model_version", MODEL_VERSION),
    }


@app.get("/model-info")
def model_info() -> Dict[str, Any]:
    if state["metrics"] is None:
        raise HTTPException(status_code=503, detail="Model metrics are not loaded yet.")
    return state["metrics"]


@app.post("/predict-shelf-life", response_model=PredictionResponse)
def predict_shelf_life(payload: PredictionRequest) -> PredictionResponse:
    if state["model"] is None:
        raise HTTPException(status_code=503, detail="ML model is not loaded.")

    normalized_food = normalize_food_type(payload.food_type)
    profile = FOOD_PROFILES.get(
        normalized_food,
        {
            "min_temp": 2.0,
            "max_temp": 8.0,
            "ideal_temp": 4.0,
            "ideal_humidity": 85.0,
            "base_hours": 168.0,
        },
    )

    humidity_val = (
        float(payload.humidity)
        if payload.humidity is not None
        else float(profile["ideal_humidity"])
    )

    features_df = pd.DataFrame(
        [
            {
                "food_type": normalized_food,
                "temperature": float(payload.temperature),
                "transportation_time": float(payload.transportation_time),
                "humidity": humidity_val,
                "hours_since_harvest": float(payload.hours_since_harvest),
            }
        ]
    )

    raw_pred = float(state["model"].predict(features_df)[0])
    remaining_hours = round(max(0.0, raw_pred), 2)
    remaining_days = round(remaining_hours / 24.0, 2)

    predicted_expiry = (
        datetime.now(timezone.utc) + timedelta(hours=remaining_hours)
    ).isoformat()

    # Freshness score combines remaining fraction of baseline shelf life and temperature safety penalty
    base_hours = float(profile["base_hours"])
    ratio = min(1.0, remaining_hours / max(1.0, base_hours))

    min_t = float(profile["min_temp"])
    max_t = float(profile["max_temp"])
    temp_penalty = 0.0
    if payload.temperature < min_t:
        temp_penalty = (min_t - payload.temperature) * 4.0
    elif payload.temperature > max_t:
        temp_penalty = (payload.temperature - max_t) * 4.5

    freshness_score = round(max(0.0, min(100.0, ratio * 100.0 - temp_penalty)), 2)

    if remaining_hours <= 0.0 or freshness_score < 15.0:
        freshness_status = "expired"
    elif freshness_score < 45.0 or remaining_hours <= 24.0:
        freshness_status = "at_risk"
    elif freshness_score < 75.0 or remaining_hours <= 72.0:
        freshness_status = "consume_soon"
    else:
        freshness_status = "fresh"

    return PredictionResponse(
        food_type=normalized_food,
        predicted_remaining_hours=remaining_hours,
        predicted_remaining_days=remaining_days,
        predicted_expiry_at=predicted_expiry,
        freshness_score=freshness_score,
        freshness_status=freshness_status,
        model_version=(state["metrics"] or {}).get("model_version", MODEL_VERSION),
        input_features={
            "food_type": normalized_food,
            "temperature": float(payload.temperature),
            "transportation_time": float(payload.transportation_time),
            "humidity": humidity_val,
            "hours_since_harvest": float(payload.hours_since_harvest),
        },
    )
