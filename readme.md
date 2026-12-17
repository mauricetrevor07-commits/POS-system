Autopak POS System

Project Overview

This is a Multi-Branch Point of Sale (POS) system for Autopak.

It is deployed on Render (Backend + Frontend served from the same Express origin) and uses Neon PostgreSQL.

Tech Stack

Frontend: Vanilla JavaScript, HTML, CSS (No React, No Next.js, No Vite).

Backend: Node.js, Express.js.

Database: Neon PostgreSQL (via pg pool).

Auth & Terminal Security:

User Auth: JWT tokens stored in localStorage (X-Auth-Token header).

Terminal Gate: HttpOnly; SameSite=Strict device cookie (autopak_device) validated against SHA-256 token hashes in Neon.

Architecture & Folder Structure

POS-system/
├── renderer/                     # FRONTEND
│   ├── index.html                # Main shell (loads all JS; utils.js before print.js, app.js last)
│   ├── enroll.html               # Standalone terminal authorization & admin override screen
│   ├── css/
│   ├── js/
│   │   ├── app.js                # App routing, sidebar badges & notification polling (MUST load last)
│   │   ├── database.js           # Contains DB._fetch() wrapper
│   │   ├── utils.js              # Core UI helpers (company info, toast, showModal, escapeHtml, formatCurrency)
│   │   ├── print.js              # PrintDocs module (Tax Invoices, Delivery Notes, Transfer Vouchers, PDF Preview)
│   │   └── modules/              # Individual page logic (pos.js, products.js, customers.js, transfers.js, sales.js, reports.js, settings.js, etc.)
│   └── templates/                # HTML templates fetched dynamically (products.html, customers.html, settings.html, etc.)
│
└── backend/                      # BACKEND
    ├── server.js                 # Express entry point, device gate & static serving
    ├── database.js               # Neon DB pool, table migrations & partial unique indexes
    ├── middleware/
    │   ├── auth.js               # authMiddleware, adminOnly, deviceGate, getAuthorizedDevice, getClientIp
    │   └── errorHandler.js
    └── routes/                   # Modular API routes (authRoutes, deviceRoutes, branchRoutes, productRoutes, customerRoutes, transferRoutes, notificationRoutes, settingsRoutes, salesRoutes, etc.)


Key Features & Architecture

1. Terminal Enrollment & Access Control

To prevent unauthorized access from public browsers or personal phones on branch Wi-Fi at zero extra subscription cost:

Closed Gate (deviceGate + enroll.html): Un-enrolled browsers visiting the Render URL are served renderer/enroll.html instead of index.html, and all /api/* routes (except /api/devices/enroll and /api/devices/admin-override) require a valid autopak_device cookie checked against authorized_devices (is_active = true).

Admin Self-Service (Settings > Authorized Terminals): Admins can generate 15-minute, single-use enrollment codes (POS-XXXXXX) scoped to a branch and terminal label (password-confirmed) and revoke terminals in one click.

Admin Universal Override: Admins can unlock any browser via POST /api/devices/admin-override using their admin username, password, and the ADMIN_MASTER_KEY Render environment variable (with an optional 4-hour temporary session).

First-Time Bootstrap: To enroll the very first admin terminal on a fresh database, insert a one-time code directly in Neon's SQL Editor:

INSERT INTO device_enrollment_codes (code, branch_id, device_label, expires_at)
VALUES ('BOOT-1001', 1, 'Admin Master Laptop', NOW() + INTERVAL '2 hours')
ON CONFLICT (code) DO UPDATE
SET used_at = NULL, expires_at = NOW() + INTERVAL '2 hours';


2. Multi-Branch Stock Transfers & Admin Notifications

Receiving Branch Permissions: Both the sending branch (from_branch_id) and receiving branch (to_branch_id)—as well as admins—can receive or cancel pending transfers.

Admin Arrival Alerts: GET /api/notifications/pending-count returns both pending credit approvals (count) and unseen transfer arrivals/cancellations (transfer_count). app.js displays #transferAlertBadge on Stock Transfers and clears it via PUT /api/transfers/mark-seen when the admin opens the page.

3. Dynamic Product Categories & Flexible Parameters

Zero Hardcoding: product_categories stores per-category attributes_schema (JSONB), and products.attributes (JSONB) stores each product's parameter values (e.g., Pipes with Outer Diameter (mm), Nominal Size (in), PN Category, SDR Category).

Admin Management: From Products > Categories, admins can create, edit, and delete categories and their custom parameters; deleting a category leaves existing products and sales history intact.

Dynamic UI: Category filters, the Add/Edit Product modal, Inventory search, and the Price Matrix tab all render dynamically from product_categories.

4. Printables & PDF Generation (print.js)

Separated Print Module: Document generation (generateInvoiceHTML, generateDeliveryNoteHTML, generateTransferNoteHTML), popup printing (printHTML), and html2pdf preview/download live in renderer/js/print.js and attach to Utils for backward compatibility.

Branch-Aware Headers & Shared Styles: PrintDocs.getCompanyHeaderHTML() pulls active branch address/phone from window.currentBranch, and shared printStyles ensure popup prints and PDF previews render identically.

5. Duplicate Transaction Code Blocking

Checkout Validation (POST /api/sales): Normalizes payment_reference (UPPER(TRIM(...))) and blocks duplicate transaction codes across non-rejected, non-cancelled sales (409 Conflict), while allowing CASH, N/A, and NONE.

Database Enforcement: Protected at the PostgreSQL layer via the idx_unique_payment_reference partial unique index in backend/database.js.

Recent Fixes Applied

backend/middleware/auth.js: Fixed Authorization header parsing (split(' ')), added deviceGate and getAuthorizedDevice, and fixed the getAuthorizedDevice typo.

backend/server.js: Fixed express-rate-limit windowMs option, corrected the SPA fallback path to ../renderer/index.html, removed duplicate deviceRoutes mounting, and placed deviceGate and the HTML gate ahead of express.static.

backend/routes/deviceRoutes.js & renderer/enroll.html: Added /admin-override for universal admin access and fixed Content-Type: application/json and .checked in enroll.html.

backend/routes/branchRoutes.js: Exposed GET /api/branches, fixed req.json → res.json, fixed waSetting.rows[0].values → value, and removed the unused puppeteer-core import.

backend/routes/transferRoutes.js: Fixed POST / to_branch_id column and transfer_items comma syntax, fixed PUT /:id/cancel const transfer bug, added admin_seen tracking, and added PUT /mark-seen.

backend/routes/productRoutes.js: Added /categories CRUD endpoints and fixed attributes JSONB parameter binding in POST / and PUT /:id.

backend/routes/customerRoutes.js, customers.html, customers.js: Fixed POST / comma typo ($2,$3), <buttton> and no-print HTML typos, /api/customers/customer-prices paths, showForm() quote typo, managePrices() event parameter, and deleteCustomer() button ID / DB._fetch / error handling.

backend/routes/salesRoutes.js & backend/database.js: Added duplicate transaction reference validation (409) and idx_unique_payment_reference partial unique index.

renderer/js/app.js: Fixed boolean rendering on sidebar nav items (badgeHTML) and added #transferAlertBadge polling.

renderer/js/modules/settings.js: Removed stray Node.js require() code, fixed loadDevices() (branches, devData), and fixed Settings capitalization.

renderer/js/modules/products.js: Replaced hardcoded category filters/modals with dynamic product_categories & attributes support, added Edit/Delete category actions, and fixed openCategoryModal() quote/parenthesis typos and saveCategoricalPricesMatrix().

renderer/js/utils.js & renderer/js/print.js: Extracted print/PDF logic into print.js, fixed previewPDF() losing selected document type/copies, injected printStyles into PDF previews, and guarded printHTML() against blocked popups.