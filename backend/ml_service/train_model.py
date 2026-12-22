"""
FreshTrack Shelf-Life Prediction Model Trainer
Generates a realistic synthetic food spoilage dataset CSV in ml_service/data/
and trains a Scikit-learn RandomForestRegressor pipeline.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MODELS_DIR = BASE_DIR / "models"
DATASET_PATH = DATA_DIR / "shelf_life_dataset.csv"
MODEL_PATH = MODELS_DIR / "shelf_life_rf.joblib"
METRICS_PATH = MODELS_DIR / "metrics.json"

MODEL_VERSION = "rf-v1.0.0"

# Domain-calibrated parameters aligned with backend/src/config/foodThresholds.js
FOOD_PROFILES: Dict[str, Dict[str, Any]] = {
    "leafy_greens": {
        "min_temp": 0.0,
        "max_temp": 4.0,
        "ideal_temp": 2.0,
        "ideal_humidity": 95.0,
        "base_hours": 168.0,
        "q10": 2.3,
        "chill_sensitive": False,
    },
    "berries": {
        "min_temp": 0.0,
        "max_temp": 3.0,
        "ideal_temp": 1.5,
        "ideal_humidity": 92.0,
        "base_hours": 120.0,
        "q10": 2.4,
        "chill_sensitive": False,
    },
    "fish_seafood": {
        "min_temp": -1.0,
        "max_temp": 2.0,
        "ideal_temp": 0.5,
        "ideal_humidity": 90.0,
        "base_hours": 96.0,
        "q10": 2.6,
        "chill_sensitive": False,
    },
    "poultry_meat": {
        "min_temp": 0.0,
        "max_temp": 4.0,
        "ideal_temp": 2.0,
        "ideal_humidity": 88.0,
        "base_hours": 120.0,
        "q10": 2.5,
        "chill_sensitive": False,
    },
    "milk_dairy": {
        "min_temp": 1.0,
        "max_temp": 4.0,
        "ideal_temp": 2.5,
        "ideal_humidity": 80.0,
        "base_hours": 240.0,
        "q10": 2.3,
        "chill_sensitive": False,
    },
    "tomatoes": {
        "min_temp": 10.0,
        "max_temp": 15.0,
        "ideal_temp": 12.5,
        "ideal_humidity": 88.0,
        "base_hours": 336.0,
        "q10": 2.0,
        "chill_sensitive": True,
    },
    "bananas": {
        "min_temp": 13.0,
        "max_temp": 15.0,
        "ideal_temp": 14.0,
        "ideal_humidity": 90.0,
        "base_hours": 336.0,
        "q10": 2.1,
        "chill_sensitive": True,
    },
    "apples": {
        "min_temp": 0.0,
        "max_temp": 4.0,
        "ideal_temp": 2.0,
        "ideal_humidity": 90.0,
        "base_hours": 1080.0,
        "q10": 1.9,
        "chill_sensitive": False,
    },
    "potatoes": {
        "min_temp": 4.0,
        "max_temp": 10.0,
        "ideal_temp": 7.0,
        "ideal_humidity": 90.0,
        "base_hours": 1440.0,
        "q10": 1.8,
        "chill_sensitive": False,
    },
    "rice_grains": {
        "min_temp": 10.0,
        "max_temp": 25.0,
        "ideal_temp": 18.0,
        "ideal_humidity": 60.0,
        "base_hours": 4320.0,
        "q10": 1.5,
        "chill_sensitive": False,
    },
}


def compute_realistic_remaining_hours(
    food_type: str,
    temperature: float,
    transportation_time: float,
    humidity: float,
    hours_since_harvest: float,
) -> float:
    profile = FOOD_PROFILES[food_type]
    ideal_temp = profile["ideal_temp"]
    min_temp = profile["min_temp"]
    q10 = profile["q10"]
    base_hours = profile["base_hours"]

    # Temperature acceleration (Q10 biological spoilage model above ideal storage temp)
    warm_delta = max(0.0, temperature - ideal_temp)
    heat_multiplier = q10 ** (warm_delta / 10.0)

    # Cold/chilling injury or freeze damage below minimum safe threshold
    cold_delta = max(0.0, min_temp - temperature)
    chill_multiplier = 1.0 + cold_delta * (0.18 if profile["chill_sensitive"] else 0.08)

    # Humidity mismatch penalty (dehydration if too dry, mold growth if overly humid)
    hum_diff = max(0.0, abs(humidity - profile["ideal_humidity"]) - 8.0)
    humidity_multiplier = 1.0 + hum_diff * 0.008

    # Transit stress accelerates quality loss compared to stationary cold storage
    transit_stress_multiplier = 1.0 + min(1.5, transportation_time / 120.0) * 0.25

    effective_total_hours = base_hours / (
        heat_multiplier * chill_multiplier * humidity_multiplier * transit_stress_multiplier
    )
    elapsed_equivalent = hours_since_harvest + (transportation_time * 0.35)
    remaining = max(0.0, effective_total_hours - elapsed_equivalent)
    return remaining


def generate_synthetic_dataset(n_samples: int = 5000, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    food_types = list(FOOD_PROFILES.keys())
    rows = []

    for _ in range(n_samples):
        food_type = rng.choice(food_types)
        profile = FOOD_PROFILES[food_type]

        # Mix optimal cold-chain readings (65%) and stressed/ambient excursion conditions (35%)
        if rng.random() < 0.65:
            temperature = float(
                rng.normal(loc=profile["ideal_temp"], scale=2.2)
            )
        else:
            temperature = float(rng.uniform(-2.0, 36.0))
        temperature = float(np.clip(temperature, -5.0, 40.0))

        transportation_time = float(np.round(rng.exponential(scale=18.0), 2))
        transportation_time = float(np.clip(transportation_time, 0.0, 120.0))

        humidity = float(
            np.clip(rng.normal(loc=profile["ideal_humidity"], scale=12.0), 30.0, 99.0)
        )

        max_age = min(profile["base_hours"] * 0.75, 480.0)
        hours_since_harvest = float(np.round(rng.uniform(0.0, max_age), 2))

        base_remaining = compute_realistic_remaining_hours(
            food_type=food_type,
            temperature=temperature,
            transportation_time=transportation_time,
            humidity=humidity,
            hours_since_harvest=hours_since_harvest,
        )

        # Realistic measurement noise proportional to remaining shelf life
        noise_std = max(1.5, base_remaining * 0.03)
        noisy_remaining = max(0.0, base_remaining + float(rng.normal(0.0, noise_std)))

        rows.append(
            {
                "food_type": food_type,
                "temperature": round(temperature, 2),
                "transportation_time": round(transportation_time, 2),
                "humidity": round(humidity, 2),
                "hours_since_harvest": round(hours_since_harvest, 2),
                "remaining_shelf_life_hours": round(noisy_remaining, 2),
            }
        )

    return pd.DataFrame(rows)


def train_and_save() -> Dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    df = generate_synthetic_dataset(n_samples=5000, seed=42)
    df.to_csv(DATASET_PATH, index=False)

    feature_cols = [
        "food_type",
        "temperature",
        "transportation_time",
        "humidity",
        "hours_since_harvest",
    ]
    target_col = "remaining_shelf_life_hours"

    X = df[feature_cols]
    y = df[target_col]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    preprocessor = ColumnTransformer(
        transformers=[
            ("food", OneHotEncoder(handle_unknown="ignore"), ["food_type"]),
            (
                "numeric",
                "passthrough",
                ["temperature", "transportation_time", "humidity", "hours_since_harvest"],
            ),
        ]
    )

    pipeline = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            (
                "regressor",
                RandomForestRegressor(
                    n_estimators=150,
                    max_depth=18,
                    min_samples_leaf=2,
                    random_state=42,
                    n_jobs=-1,
                ),
            ),
        ]
    )

    pipeline.fit(X_train, y_train)

    train_preds = np.clip(pipeline.predict(X_train), 0.0, None)
    test_preds = np.clip(pipeline.predict(X_test), 0.0, None)

    train_mae = float(mean_absolute_error(y_train, train_preds))
    train_rmse = float(np.sqrt(mean_squared_error(y_train, train_preds)))
    train_r2 = float(r2_score(y_train, train_preds))

    test_mae = float(mean_absolute_error(y_test, test_preds))
    test_rmse = float(np.sqrt(mean_squared_error(y_test, test_preds)))
    test_r2 = float(r2_score(y_test, test_preds))

    print(f"Dataset saved to: {DATASET_PATH} ({len(df)} rows)")
    print(f"Train Metrics -> MAE: {train_mae:.2f}h | RMSE: {train_rmse:.2f}h | R2: {train_r2:.4f}")
    print(f"Test  Metrics -> MAE: {test_mae:.2f}h | RMSE: {test_rmse:.2f}h | R2: {test_r2:.4f}")

    joblib.dump(pipeline, MODEL_PATH)

    metrics_payload: Dict[str, Any] = {
        "model_version": MODEL_VERSION,
        "algorithm": "RandomForestRegressor",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_rows": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "features": feature_cols,
        "supported_food_types": list(FOOD_PROFILES.keys()),
        "food_profiles": FOOD_PROFILES,
        "metrics": {
            "train": {
                "mae_hours": round(train_mae, 4),
                "rmse_hours": round(train_rmse, 4),
                "r2": round(train_r2, 4),
            },
            "test": {
                "mae_hours": round(test_mae, 4),
                "rmse_hours": round(test_rmse, 4),
                "r2": round(test_r2, 4),
            },
        },
    }

    with open(METRICS_PATH, "w", encoding="utf-8") as f:
        json.dump(metrics_payload, f, indent=2)

    print(f"Model saved to:   {MODEL_PATH}")
    print(f"Metrics saved to: {METRICS_PATH}")
    return metrics_payload


if __name__ == "__main__":
    train_and_save()
