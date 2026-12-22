# FreshTrack ML Service (FastAPI + Scikit-learn)

Standalone Python microservice predicting remaining food shelf life using a **Random Forest Regressor** (`sklearn.ensemble.RandomForestRegressor`) with `OneHotEncoder(handle_unknown="ignore")` for food category encoding.

## Setup & Local Run

```bash
cd backend/ml_service
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux/macOS:
# source .venv/bin/activate

pip install -r requirements.txt
python train_model.py
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## Endpoints

- `GET /health` — Service and loaded model status
- `GET /model-info` — Supported food types, features, and train/test MAE, RMSE, and R² metrics
- `POST /predict-shelf-life` — Predicts `predicted_remaining_hours`, `predicted_remaining_days`, `predicted_expiry_at`, `freshness_score`, and `freshness_status`

### Example Request (`POST /predict-shelf-life`)

```json
{
  "food_type": "tomatoes",
  "temperature": 12.5,
  "transportation_time": 8.0,
  "humidity": 88.0,
  "hours_since_harvest": 18.0
}
```
