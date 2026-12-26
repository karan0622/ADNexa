# ADNEXA Studio OS — Complete Agency Management Platform

**ADNEXA®** — *Creative & Advertising Studio* — *"Turning Ideas Into Impactful Ads."*

ADNEXA Studio OS is a full-stack internal business & financial operating system built for creative and advertising studios. It features real relational persistence, agency-scoped authentication, atomic financial accounting, sequential commercial invoicing with vector PDF exports, Indian Financial Year (April–March) analytics.

---

## Core Architecture

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, jsPDF + AutoTable (vector PDF invoices), SheetJS (`xlsx` CSV & Excel exports).
- **API:** Node.js + Express over Postgres. Production uses Supabase (`DATABASE_URL` or `POSTGRES_URL`); development and tests use PGlite, an embedded Postgres, so nothing needs installing. The schema is in `server/schema.js`.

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

---

## Going live on Vercel with Supabase

The front end and the API both run on Vercel (`vercel.json`, `api/index.js`). All records and uploaded files are stored in Supabase.

1. In the Vercel project, open **Storage**, create a **Supabase** database (Mumbai region is closest to the function region) and connect it to this project. That sets `POSTGRES_URL`.
2. Under **Settings > Environment Variables**, add `ADNEXA_ADMIN_PASSWORD` (12 characters or more). The username is `adnexa.studio`.
3. Redeploy and sign in. Tables are created on the first request.

If either setting is missing, the API answers with a message that says which one.
Changing the password later signs out every device.

Every table has row level security on with no policies, so Supabase's public API cannot read them; only this server can.
A daily job calls `/api/health` so that a free Supabase project is not paused for inactivity.

### Backups

**Settings > Download backup** saves all records as JSON (uploaded files are not included). To restore into the database in `DATABASE_URL`, replacing what is there:

```bash
npm run db:restore -- adnexa-backup.json --replace-everything
```
