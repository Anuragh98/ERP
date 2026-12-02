# Mega-Retail POS & Billing System

High-throughput, keyboard-first Point of Sale (POS) and GST billing application built for multi-department Indian retail stores (textiles/silks, readymade garments, groceries, utensils, and electronics).

## Quick Start

### 1. Backend (Django 5 + DRF + MySQL 8.0 InnoDB)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

SQLite is configured as the default for local zero-config testing (to switch to MySQL 8.0 InnoDB, set `$env:DB_ENGINE = "mysql"`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`):
```powershell
python manage.py migrate
python manage.py seed_pos
python manage.py runserver 8000
```

### 2. Frontend (React 18 + TypeScript + Vite + Tailwind + Zustand)
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

## Docker Deployment (Recommended for Servers)
```bash
git clone <your-repo-url>
cd mega-retail-pos
cp .env.example .env    # update DJANGO_SECRET_KEY, DB_PASSWORD, and store details
docker compose up -d --build
```
- Starts **MySQL 8.0 InnoDB** (`db`), **Django + Gunicorn** (`backend`), and **Nginx serving the React build + `/api/` proxy** (`frontend` on `POS_PORT`, default `80`).
- Runs database migrations, `collectstatic`, and optional initial `seed_pos` automatically on boot.

## Keyboard Shortcuts
- `F1`: Focus manual barcode input
- `F2`: Search product by name / SKU / PLU / HSN
- `F3`: Toggle `@zxing/browser` webcam barcode scanner
- `F4`: Apply item % or bill-level ₹ discount
- `F6`: Hold current bill
- `F7`: Recall held bill
- `F8`: Return / Exchange lookup by receipt barcode (issues `CreditNote`)
- `F12`: Open Split-Payment & Checkout modal (`CASH`, `UPI`, `CARD`, `CREDIT_NOTE`)
- `Up` / `Down`, `+` / `-`, `Delete`: Navigate cart rows and adjust quantities
