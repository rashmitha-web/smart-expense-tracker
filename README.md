# Smart Expense Tracker

React + Tailwind + Chart.js front end, Node + Express REST API, MySQL database, JWT + bcrypt auth.

## Run it
You need Node.js 20+ and MySQL 8 (or MariaDB).

1. `npm run setup`
2. Copy `server/.env.example` to `server/.env`; set your MySQL password, a long `JWT_SECRET`, and an admin email and password.
3. For Gmail password recovery, enable 2-Step Verification and create a Google App Password. Put it in `SMTP_PASSWORD` in `server/.env`, and set `SMTP_USER` and `SMTP_FROM` to your Gmail address. Keep the app password private. Set `APP_URL` to the URL users will open from the reset email.
4. `npm run db:init` (creates the database, tables, default categories and admin; rerun after schema updates)
5. `npm run build`
6. `npm start`, then open http://localhost:4000

While editing the UI: keep `npm start` running and run `npm run dev --prefix client` (http://localhost:5173).

## Tests
`npm test` runs unit tests. After `db:init`, `TEST_DB=1 npm test` also runs the API test
(PowerShell: `$env:TEST_DB=1; npm test`).

## Features
- Register and log in; passwords hashed with bcrypt (bcryptjs library)
- Add, edit, delete income and expenses; keyword-based auto-categorisation
- Search and filter monthly transactions, with pagination for longer lists
- Add editable example transactions from an empty monthly view
- Weekly and monthly recurring transactions, posted when the app is next used on or after the due date
- Editable category budgets with remaining totals and alerts at 80% and 100%
- Reports for up to 24 months; doughnut and income-vs-expense charts; CSV export and validated CSV import
- User preferences for currency and date display; change-password flow
- Email password recovery with single-use, hashed tokens that expire after 30 minutes and revoke existing sessions (requires SMTP configuration)
- User-scoped JSON backup and non-destructive restore; matching transactions are skipped
- Admin: manage users and categories, view server logs, download a full database backup
- Daily JSON backup in `server/backups/` (last 7 kept; contains password hashes, so keep it private)

## Differences from the slides
- Schema adds `users.role`, `categories.keywords`, `transactions.note`, `budgets.month`, `alerts.level`, `alerts.sent_at`, `user_settings` and `recurring_transactions`.
- "Auto-tag" is keyword matching, not machine learning.
- Run locally it uses HTTP; HTTPS needs a deployment with a certificate.
- OCR, AI forecasting and bank sync are future scope and are not built.
