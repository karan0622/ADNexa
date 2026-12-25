<<<<<<< HEAD
# ADNEXA Studio OS — Complete Agency Management Platform

**ADNEXA®** — *Creative & Advertising Studio* — *"Turning Ideas Into Impactful Ads."*

ADNEXA Studio OS is a full-stack internal business & financial operating system built for creative and advertising studios. It features real relational persistence, agency-scoped authentication, atomic financial accounting, sequential commercial invoicing with vector PDF exports, Indian Financial Year (April–March) analytics, and a premium Stripe/Linear-inspired dark UI.

---

## Core Architecture

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, jsPDF + AutoTable (vector PDF invoices), SheetJS (`xlsx` CSV & Excel exports).
- **Backend API & Local Relational DB:** Node.js + Express + built-in ACID SQLite (`node:sqlite` with `PRAGMA foreign_keys = ON` and WAL mode) with 9 normalized relational tables (`profiles`, `business_settings`, `clients`, `projects`, `invoices`, `invoice_items`, `payments`, `expenses`, `activity_logs`).
- **Production Supabase Schema Included:** Complete PostgreSQL migration in `supabase/migrations/001_initial_schema.sql` with all 9 tables, foreign keys, indexes, atomic PostgreSQL RPC transactions (`record_payment_tx`), Row Level Security (RLS), and Storage bucket policies (`adnexa-assets`).

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Run both API server (port 4000) and Vite frontend (port 5173)
npm run dev

# 3. Build production bundle
npm run build

# 4. Run production server (serves API + built frontend on port 4000)
npm start

# 5. Run automated end-to-end accounting & workflow verification
npm run test:e2e
```

Open **http://localhost:5173** in development (or **http://localhost:4000** in production).

---

## Financial Accounting Rules Enforced

- **Total Billed:** Sum of finalized non-cancelled invoices (`Sent`, `Partially Paid`, `Paid`, `Overdue`).
- **Total Collected Revenue:** Sum of actual recorded payments only.
- **Outstanding Revenue:** Sum of remaining balances on finalized non-cancelled invoices.
- **Net Cash Profit:** `Total Collected Revenue - Total Expenses`.
- **Sequential Locking:** Invoice numbers (e.g. `ADNEXA/2026-27/001`) are atomically allocated upon finalization, permanently locked, and never reused even if cancelled.
- **Optional Indian GST:** Tax is never auto-applied unless GST registration is configured in Settings. Automatically splits **CGST + SGST** (intra-state) or **IGST** (inter-state).
- **Historical Snapshots:** Finalized invoices snapshot client and studio billing details so future edits never alter historical invoices.
- **No Hidden Demo Data:** Workspaces start clean; optional clearly-labelled `[Sample]` records can be loaded and removed with one click in Settings.
=======
# ADNexa
>>>>>>> da7cf4f837e4ce0f4b84382d541708c6e2bcdc96
