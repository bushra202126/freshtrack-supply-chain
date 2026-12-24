# FreshTrack Supply Chain — Backend

Node.js (**Express 5**) + **PostgreSQL** REST API and **Python FastAPI + Scikit-learn Random Forest** ML shelf-life prediction service for the **FreshTrack Smart Food Supply Chain** platform.

---

## Faculty Review Map (Requirements → Code → Endpoints)

| # | Project Scope | Route & Controller | Services / ML / SQL | Key Endpoints |
|---|---|---|---|---|
| 1 | **User Registration & RBAC** (`farmer`, `transporter`, `warehouse_manager`, `shop_owner`, `admin`) | [auth.routes.js](src/routes/auth.routes.js), [users.routes.js](src/routes/users.routes.js), [auth.controller.js](src/controllers/auth.controller.js), [users.controller.js](src/controllers/users.controller.js) | [auth.js](src/middleware/auth.js), [rbac.js](src/middleware/rbac.js), `users` table | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id/status` |
| 2 | **Food Batch Registration & QR Code Generation** | [batches.routes.js](src/routes/batches.routes.js), [batches.controller.js](src/controllers/batches.controller.js) | [qrService.js](src/services/qrService.js), [batchCode.js](src/utils/batchCode.js), `food_batches` table | `POST /api/batches`, `GET /api/batches`, `GET /api/batches/:id`, `PATCH /api/batches/:id/status`, `GET /api/batches/:id/qr` |
| 3 | **End-to-End Food Tracking** (Farm → Retail → Sold) | [tracking.routes.js](src/routes/tracking.routes.js), [tracking.controller.js](src/controllers/tracking.controller.js) | `tracking_events` table | `GET /api/tracking/:batchId`, `POST /api/tracking/:batchId/events` |
| 4 | **Shipments & Storage Temperature Monitoring** | [shipments.routes.js](src/routes/shipments.routes.js), [temperature.routes.js](src/routes/temperature.routes.js), [shipments.controller.js](src/controllers/shipments.controller.js), [temperature.controller.js](src/controllers/temperature.controller.js) | [foodThresholds.js](src/config/foodThresholds.js), `shipments` & `temperature_logs` tables | `POST /api/shipments`, `GET /api/shipments`, `GET /api/shipments/:id`, `PATCH /api/shipments/:id`, `POST /api/temperature-logs`, `GET /api/batches/:id/temperature-logs` |
| 5 | **Public QR Code Scanning** (Read-Only, Safe Origin View) | [qr.routes.js](src/routes/qr.routes.js), [qr.controller.js](src/controllers/qr.controller.js) | `food_batches`, `tracking_events`, `temperature_logs`, `shelf_life_predictions` | `GET /api/qr/:code` (no login required) |
| 6 | **ML Shelf-Life Prediction** (FastAPI + Random Forest) | [predictions.routes.js](src/routes/predictions.routes.js), [predictions.controller.js](src/controllers/predictions.controller.js) | [mlService.js](src/services/mlService.js), [train_model.py](ml_service/train_model.py), [main.py](ml_service/main.py), `shelf_life_predictions` | `POST /api/predictions/estimate`, `POST /api/predictions/batch/:batchId`, `GET /api/predictions/batch/:batchId` |
| 7 | **Automated Alerts & Dashboard Summary** | [alerts.routes.js](src/routes/alerts.routes.js), [dashboard.routes.js](src/routes/dashboard.routes.js), [alerts.controller.js](src/controllers/alerts.controller.js), [dashboard.controller.js](src/controllers/dashboard.controller.js) | [alertService.js](src/services/alertService.js), [alertCron.js](src/jobs/alertCron.js), `alerts` table | `GET /api/alerts`, `PATCH /api/alerts/:id/read`, `PATCH /api/alerts/:id/resolve`, `POST /api/alerts/run-checks`, `GET /api/dashboard/summary` |

---

## Tech Stack

- **REST API:** Node.js (LTS) + Express 5 + `pg` (parameterized SQL) + `jsonwebtoken` + `bcryptjs` + `zod` + `qrcode` + `node-cron` + `cors` + `helmet` + `morgan`
- **Database:** PostgreSQL (supports both local PostgreSQL and Neon via `DATABASE_URL` & `DB_SSL`)
- **ML Microservice:** Python + FastAPI + `uvicorn` + `pydantic` + `scikit-learn` (`RandomForestRegressor`) + `pandas` + `numpy` + `joblib`
- **Testing & Inspection:** Node built-in test runner (`tests/api.test.js`) + Postman collection (`postman/FreshTrack.postman_collection.json`)

---

## Project Folder Structure

```text
backend/
├── src/
│   ├── config/          # Environment loader, PostgreSQL pool, CORS, food temperature thresholds
│   ├── middleware/      # JWT auth, RBAC role authorization, Zod validation, Express 5 error handler
│   ├── routes/          # 10 modular route files (one per domain module)
│   ├── controllers/     # 10 request handlers with parameterized SQL & transactions
│   ├── services/        # QR generator, FastAPI ML integration, automated alert engine
│   ├── jobs/            # Periodic node-cron alert checks (every 15 minutes)
│   ├── utils/           # Batch code & QR token generator, JWT helper, ApiError class
│   ├── app.js           # Express 5 app setup, /api/health, route mounting, 404 handler
│   └── server.js        # HTTP server bootstrap & graceful shutdown
├── sql/
│   ├── schema.sql       # 7 normalized PostgreSQL tables, indexes, triggers
│   └── seed.sql         # Demo users (all 5 roles), batches, shipments, temp logs, predictions, alerts
├── scripts/
│   └── initDb.js        # Applies schema.sql, optional seed.sql, and generates batch QR data URLs
├── ml_service/
│   ├── main.py          # FastAPI endpoints: /health, /model-info, /predict-shelf-life
│   ├── train_model.py   # Synthetic dataset generator + RandomForestRegressor training & metrics
│   ├── data/            # Generated shelf_life_dataset.csv (5,000 samples)
│   ├── requirements.txt # Python ML service dependencies
│   └── README.md        # ML microservice setup & API guide
├── postman/
│   └── FreshTrack.postman_collection.json
├── tests/
│   └── api.test.js      # Unit & Express 5 API integration tests
├── .env.example
├── .gitignore
└── package.json
```

*(Running `train_model.py` automatically creates `ml_service/models/shelf_life_rf.joblib` and `ml_service/models/metrics.json`, which are excluded from Git via `.gitignore`.)*

---

## Database Schema ([sql/schema.sql](sql/schema.sql))

1. **`users`** — User accounts, hashed passwords, RBAC `role`, active status (`is_active`).
2. **`food_batches`** — Harvested food batches, unique `batch_code` / `qr_token`, lifecycle stage, latest location & temperature, QR payload & data URL.
3. **`shipments`** — Carrier/vehicle assignments, origin/destination, GPS coordinates, expected vs actual arrival timestamps.
4. **`tracking_events`** — Chronological farm-to-shop audit trail of every custody handoff, status change, and temperature reading.
5. **`temperature_logs`** — Storage/transit temperature and humidity readings with `is_within_safe_range` flags.
6. **`shelf_life_predictions`** — ML predictions (`ml_random_forest` or `fallback_rule`), remaining hours/days, predicted expiry, freshness score (`0–100`), and freshness status.
7. **`alerts`** — Deduplicated active alerts (`delayed_shipment`, `approaching_expiry`, `temperature_excursion`, `low_freshness`) with read/resolve workflow.

---

## ML Shelf-Life Model ([ml_service/train_model.py](ml_service/train_model.py))

- **Algorithm:** `RandomForestRegressor` pipeline (`150` trees) with `OneHotEncoder(handle_unknown="ignore")` over `food_type`, `temperature`, `transportation_time`, `humidity`, and `hours_since_harvest`.
- **Dataset:** 5,000-row realistic spoilage dataset across 10 food categories saved at `ml_service/data/shelf_life_dataset.csv`.
- **Evaluation Metrics:**
  - **Train:** MAE `12.18h` | RMSE `28.09h` | R² `0.9993`
  - **Test:** MAE `27.42h` | RMSE `58.75h` | R² `0.9970`

---

## Quick Start

### 1. Environment Setup

```bash
cd backend
cp .env.example .env
```

Set `DATABASE_URL` (local PostgreSQL or Neon connection string), `DB_SSL` (`true` for Neon, `false` for local), and `JWT_SECRET`.

### 2. Initialize & Seed PostgreSQL

```bash
npm install
npm run db:seed
```

**Seeded Demo Accounts (password for all: `FreshTrack@123`):**
- `admin@freshtrack.com` (`admin`)
- `farmer@freshtrack.com` (`farmer`)
- `transporter@freshtrack.com` (`transporter`)
- `warehouse@freshtrack.com` (`warehouse_manager`)
- `shop@freshtrack.com` (`shop_owner`)

### 3. Train & Run the FastAPI ML Service

```bash
cd ml_service
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python train_model.py
uvicorn main:app --host 127.0.0.1 --port 8000
```

### 4. Start the Express API Server

```bash
cd backend
npm run dev
```

- Express API: `http://localhost:5000` (`GET /api/health`)
- FastAPI ML Service: `http://127.0.0.1:8000` (`GET /health`, `GET /model-info`)

---

## Verification & Testing

- **Automated Node Tests (Unit + Express 5 Integration):**
  ```bash
  cd backend
  npm test
  ```
- **Postman Collection:** Import [postman/FreshTrack.postman_collection.json](postman/FreshTrack.postman_collection.json) to test every endpoint end-to-end with automatic JWT token and ID capture.
