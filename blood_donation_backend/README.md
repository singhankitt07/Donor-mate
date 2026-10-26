# Donor Mate API

The Express API uses Neon PostgreSQL and is deployed separately from the Next.js website. It provides account sessions, donor search, blood requests, in-app notifications, and administrator review endpoints.

## Local development

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to a Neon PostgreSQL connection string.
3. Replace `SESSION_SECRET` with a unique random secret of at least 32 characters.
4. Set `WEB_ORIGINS=http://localhost:3001` and configure `ADMIN_EMAILS` as a comma-separated allowlist.
5. From the repository root run `npm install`, then `npm run api`.
6. Check `GET http://localhost:3000/health`.

The API creates the required schema and applies additive changes at startup. Do not commit `.env`, database credentials, or session secrets.

For a separate local PostgreSQL instance that does not touch `.env` or a remote database, run `npm run db:local:setup` from the repository root. Then use `npm run db:local:start`, `npm run api:local`, and `npm run db:local:stop`. Local credentials are generated into the ignored `.env.pg.local` file.

With the local API and database configuration in place, `npm run test:api:local` runs the database-backed request lifecycle workflow and removes its test accounts afterward.

## Website integration

The Next.js website proxies API calls server-side so session cookies remain first-party. Configure the exact deployed website origin in `WEB_ORIGINS`; do not use `*` for credentialed access. For Vercel preview deployments, explicitly add each origin that should be allowed.

Admin access is granted only to emails listed in `ADMIN_EMAILS`. The administrator dashboard shows account totals by type, successful sign-ins, and a limited account directory; it does not expose passwords, medical reports, street addresses, or precise location coordinates. Successful sign-ins and each account's most recent sign-in are recorded from the deployment that adds those fields onward.

Donor and organization accounts require administrator approval before they can appear in searches. Donors must also explicitly enable availability and approximate-location sharing.

Donor availability must be reconfirmed every 30 days. Open requests expire automatically at their requested date and time in India. Donors can express interest without seeing the requester's phone number; requesters can accept or decline responses, and donor phone numbers are only returned to the requester after acceptance. Request owners can mark requests fulfilled or cancelled. Users can submit a safety report for administrator review.

The public `/api/home/impact` endpoint returns aggregate counts only. Email, SMS, and WhatsApp providers and a verified blood-bank directory are not configured.

## Community chat

Signed-in members can use `/chat` for the shared Community room and private one-to-one conversations. The API refreshes messages through polling and exposes member-name search without email or phone details. Members may report messages or accounts and block or unblock other members. Administrators can review chat reports, hide reported messages, or suspend reported accounts. Chat is not an emergency service; members are advised not to post contact details, addresses, or private medical information.

## Vercel API

Set the Vercel project root to `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS`, and `ADMIN_EMAILS` as server-side project environment variables. `vercel.json` routes API paths through one dispatcher so nested Express endpoints work without exceeding Vercel's serverless-function limit. Health check: `/api/health`.

Startup applies additive schema changes for availability confirmation, request expiry, donor responses, safety reports, and chat. Deploy the API when shipping website changes that depend on these fields and routes.
