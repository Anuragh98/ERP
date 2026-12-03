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

MySQL 8.0 InnoDB (`ERP_BILLING` database and `ERP_BILLING` user) is required:
```powershell
$env:DB_PASSWORD = "your_erp_billing_password"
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
- Starts **MySQL 8.0 InnoDB** (`db`), **Django + Gunicorn** (`backend`), and **Nginx serving the React build + `/api/` proxy** (`frontend` on `POS_PORT` `80` and HTTPS `POS_HTTPS_PORT` `443`).
- For live phone/webcam scanning (`F3`) and USB/Serial scale (`Scale`) on a deployed server, open **`https://<your-server-ip>`** (browser requires HTTPS for live `getUserMedia` camera access). Over plain `http://`, use the **Photo** button inside the scanner to capture a barcode shot.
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
