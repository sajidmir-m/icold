# Order Workflow – Quotation to Installation (Phase 1)

Node/Express + React (Vite) + Postgres implementation of the SRD: quotations → order award → site/drawing → production →
warehouse/dispatch → installation tracker → supply/service invoices, customer payments, vendor bills, dashboards, and
automatic Accounts emails.

## Run
```
npm run install:all
# Postgres: either  docker compose up -d   OR (no Docker)  npm run db:local   (keep that terminal open)
npm run dev          # API :4000, web :5173
```
Open http://localhost:5173. Demo logins (password `password123`): admin@, ops@, sales@, install@, accounts@example.com.
Production: `npm run build && npm start` serves the UI from the API on :4000.

Config is in `server/.env` (copy of `.env.example`). Without `SMTP_HOST`, emails are recorded in **Email Log** (status
"logged") instead of being sent. Set the Accounts address under **Users & Settings**.

Tests: `npm --prefix server test` walks the entire workflow against a separate `icold_test` database.

## Roles
admin (all) · operations (quotations, production, warehouse, dispatch) · sales (review/award, site details, drawings, payments)
· installation (tracker, vendors, completion) · accounts (invoices, payments, vendor bills).

## Behaviour worth knowing
- Awarding a quotation creates the order and copies the customer's payment terms onto it.
- "Advance" and "Before dispatch" milestones must be fully paid before dispatch; material stays on **Material Hold**
  until then (admin can override).
- Dispatch auto-creates the installation record (brand from customer). On Hold requires a reason; history is kept.
- Marking an installation Complete requires PO, Job Sheet and Service Report; it emails Accounts with details,
  attachments and download links, and (one email covers both "installation completed" and "service documents submitted").
- Supply and service payments are separate histories (`kind`). Phase 2 (cost vs charge) is not implemented.
