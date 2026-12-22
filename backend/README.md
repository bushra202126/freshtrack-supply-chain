# FreshTrack Supply Chain — Backend

Node.js (Express 5) + PostgreSQL backend and FastAPI + Scikit-learn Random Forest ML shelf-life prediction service for **FreshTrack Smart Food Supply Chain**.

## Architecture & Stack

- **REST API:** Node.js + Express 5 + `pg` (parameterized SQL) + JWT (`jsonwebtoken`) + `bcryptjs` + `zod` + `qrcode` + `node-cron`
- **Database:** PostgreSQL (local PostgreSQL or Neon Serverless via `DATABASE_URL` and `DB_SSL`)
- **ML Microservice:** Python + FastAPI + `uvicorn` + `pydantic` + `scikit-learn` (`RandomForestRegressor`) + `pandas` + `numpy` + `joblib`
- **API Testing:** Postman collection in `postman/FreshTrack.postman_collection.json`

## Folder Structure

```text
backend/
├── src/
│   ├── config/          # env, db.js, cors.js, foodThresholds.js
│   ├── middleware/      # auth, rbac, validate, errorHandler
│   ├── routes/          # auth, users, batches, tracking, shipments, temperature, qr, predictions, alerts, dashboard
│   ├── controllers/
│   ├── services/        # qrService, mlService, alertService
│   ├── jobs/            # alertCron.js
│   ├── utils/           # batchCode, jwt, apiError
│   ├── app.js
│   └── server.js
├── sql/
│   ├── schema.sql
│   └── seed.sql
├── scripts/
│   └── initDb.js
├── ml_service/
│   ├── main.py
│   ├── train_model.py
│   ├── data/
│   ├── models/          # gitignored .joblib + metrics.json
│   ├── requirements.txt
│   └── README.md
├── postman/
│   └── FreshTrack.postman_collection.json
├── tests/
├── .env.example
├── .gitignore
└── package.json
```

## Quick Start

### 1. Configure Environment Variables

```bash
cd backend
cp .env.example .env
```

Update `DATABASE_URL` (local PostgreSQL or Neon connection string), `DB_SSL` (`true` for Neon, `false` for local), and `JWT_SECRET`.

### 2. Initialize & Seed PostgreSQL

```bash
npm install
npm run db:seed
```

- `npm run db:init` applies `sql/schema.sql`.
- `npm run db:seed` applies `sql/schema.sql`, seeds demo data (`sql/seed.sql`), and generates scannable QR data URLs.

**Demo Accounts (password for all: `FreshTrack@123`):**
- `admin@freshtrack.com` (`admin`)
- `farmer@freshtrack.com` (`farmer`)
- `transporter@freshtrack.com` (`transporter`)
- `warehouse@freshtrack.com` (`warehouse_manager`)
- `shop@freshtrack.com` (`shop_owner`)

### 3. Train & Start the FastAPI ML Service

```bash
cd ml_service
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1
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

API runs on `http://localhost:5000` (health check: `GET /api/health`).

## API Endpoints Overview

- **Auth & Users (RBAC):** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id/status`
- **Batches & QR:** `POST /api/batches`, `GET /api/batches`, `GET /api/batches/:id`, `PATCH /api/batches/:id/status`, `GET /api/batches/:id/qr` (`?format=png` or `?format=json`)
- **Tracking:** `GET /api/tracking/:batchId`, `POST /api/tracking/:batchId/events`
- **Shipments & Temperature:** `POST /api/shipments`, `GET /api/shipments`, `GET /api/shipments/:id`, `PATCH /api/shipments/:id`, `POST /api/temperature-logs`, `GET /api/batches/:id/temperature-logs`
- **Public QR Scan:** `GET /api/qr/:code` (no authentication required)
- **ML Predictions:** `POST /api/predictions/estimate`, `POST /api/predictions/batch/:batchId`, `GET /api/predictions/batch/:batchId`
- **Alerts & Dashboard:** `GET /api/alerts`, `PATCH /api/alerts/:id/read`, `PATCH /api/alerts/:id/resolve`, `POST /api/alerts/run-checks`, `GET /api/dashboard/summary`

## Running Tests

```bash
cd backend
npm test
```
