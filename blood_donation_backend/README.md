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

## Website integration

The Next.js website proxies API calls server-side so session cookies remain first-party. Configure the exact deployed website origin in `WEB_ORIGINS`; do not use `*` for credentialed access. For Vercel preview deployments, explicitly add each origin that should be allowed.

Admin access is granted only to emails listed in `ADMIN_EMAILS`. The administrator dashboard shows account totals by type, successful sign-ins, and a limited account directory; it does not expose passwords, medical reports, street addresses, or precise location coordinates. Successful sign-ins and each account's most recent sign-in are recorded from the deployment that adds those fields onward.

Donor and organization accounts require administrator approval before they can appear in searches. Donors must also explicitly enable availability and approximate-location sharing.

Notifications are in-app only. Email and SMS providers are not configured.

## Vercel API

Set the Vercel project root to `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS`, and `ADMIN_EMAILS` as server-side project environment variables. Health check: `/api/health`.
