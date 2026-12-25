# FreshTrack Supply Chain — Backend

Node.js (**Express 5**) + **PostgreSQL** REST API and **Python FastAPI + Scikit-learn Random Forest** ML shelf-life prediction service for the **FreshTrack Smart Food Supply Chain** platform.

---

## Fastest Way for Faculty to Run (1 Step)

Choose either **Option A** (Direct Run — double-click / 1 command) or **Option B** (Docker — zero local Postgres/Python setup).

### Option A — 1-Click / 1-Command Run (No Docker)

- **Windows:** Double-click **[start.bat](start.bat)** (inside `backend/`), or run in terminal:
  ```cmd
  cd backend
  start.bat
  ```
- **macOS / Linux:**
  ```bash
  cd backend
  chmod +x start.sh && ./start.sh
  ```
- *(Or run `node scripts/startAll.js` — add `--with-frontend` to also launch the React frontend.)*

**What `start.bat` / `start.sh` does automatically:**
1. Creates `backend/.env` from `.env.example` if missing *(set your PostgreSQL or Neon `DATABASE_URL` there if not using default local Postgres)*.
2. Installs Node packages (`node_modules/`) if missing.
3. Creates Python `.venv`, installs ML packages (`requirements.txt`), and trains the Random Forest model (`train_model.py`) if missing.
4. Applies `sql/schema.sql` + seeds demo data (`sql/seed.sql`) if PostgreSQL is reachable and empty.
5. Starts **both** the FastAPI ML service (`:8000`) and Express API (`:5000`) together in one terminal.

### Option B — Zero-Config Docker Compose (PostgreSQL + ML + API)

If Docker Desktop is installed, run **one command** inside `backend/` (no `.env`, no local PostgreSQL, no Python setup needed):

```bash
cd backend
docker compose up --build
```

### Once Running — Open in Browser

- **Live Evaluation Console:** http://localhost:5000 *(1-click login for all 5 roles, live QR scan + image preview, ML shelf-life estimator, dashboard & alerts)*
- **FastAPI ML Swagger Docs:** http://127.0.0.1:8000/docs
- **API Health Check:** http://localhost:5000/api/health
- **Postman Collection:** [postman/FreshTrack.postman_collection.json](postman/FreshTrack.postman_collection.json)

**Seeded Demo Accounts (password for all: `FreshTrack@123`):**
- `admin@freshtrack.com` (`admin`)
- `farmer@freshtrack.com` (`farmer`)
- `transporter@freshtrack.com` (`transporter`)
- `warehouse@freshtrack.com` (`warehouse_manager`)
- `shop@freshtrack.com` (`shop_owner`)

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
├── start.bat            # Windows 1-click launcher (starts ML + API + DB setup)
├── start.sh             # macOS/Linux 1-command launcher
├── docker-compose.yml   # Zero-config Postgres + FastAPI ML + Express API stack
├── Dockerfile           # Express API container
├── src/
│   ├── config/          # Environment loader, PostgreSQL pool, CORS, food temperature thresholds
│   ├── middleware/      # JWT auth, RBAC role authorization, Zod validation, Express 5 error handler
│   ├── routes/          # 10 modular route files (one per domain module)
│   ├── controllers/     # 10 request handlers with parameterized SQL & transactions
│   ├── services/        # QR generator, FastAPI ML integration, automated alert engine
│   ├── jobs/            # Periodic node-cron alert checks (every 15 minutes)
│   ├── utils/           # Batch code & QR token generator, JWT helper, ApiError class
│   ├── public/          # Faculty Live Evaluation Console served at http://localhost:5000
│   ├── app.js           # Express 5 app setup, /api/health, route mounting, 404 handler
│   └── server.js        # HTTP server bootstrap & graceful shutdown
├── sql/
│   ├── schema.sql       # 7 normalized PostgreSQL tables, indexes, triggers
│   └── seed.sql         # Demo users (all 5 roles), batches, shipments, temp logs, predictions, alerts
├── scripts/
│   ├── initDb.js        # Applies schema.sql, optional seed.sql, and generates batch QR data URLs
│   └── startAll.js      # Cross-platform launcher used by start.bat, start.sh, and npm run start:all
├── ml_service/
│   ├── Dockerfile       # FastAPI ML container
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

*(Running `train_model.py` generates `ml_service/models/shelf_life_rf.joblib` and `ml_service/models/metrics.json`, which are excluded from Git via `.gitignore`.)*

---

## Automated Tests

```bash
cd backend
npm test
```
*(In Windows PowerShell if `npm` script execution is restricted, use `npm.cmd test` or double-click `start.bat`.)*
