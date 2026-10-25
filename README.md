# Donor Mate

Donor Mate is an India-focused blood donation website that connects people who need blood with willing donors and care organizations. It uses a responsive Next.js and TypeScript website, a Node.js/Express API, and Neon PostgreSQL.

## Project structure

- `website/` — Next.js App Router website (TypeScript).
- `blood_donation_backend/` — Express API deployed separately from the website.

## Run locally

1. Install Node.js 20 or newer.
2. From the repository root, install dependencies:

   ```text
   npm install
   ```

3. Copy `blood_donation_backend/.env.example` to `blood_donation_backend/.env`. Configure `DATABASE_URL`, generate a unique `SESSION_SECRET` of at least 32 characters, set `WEB_ORIGINS=http://localhost:3001`, and set `ADMIN_EMAILS` to the administrator email addresses.
4. Start the API in one terminal:

   ```text
   npm run api
   ```

   The API listens on `http://localhost:3000` and applies safe, additive database changes at startup.

5. Copy `website/.env.example` to `website/.env.local` and set `API_BASE_URL=http://localhost:3000`.
6. Start the website in another terminal:

   ```text
   npm run dev
   ```

   Open `http://localhost:3001`.

Run backend tests with `npm run test:api` and create a production website build with `npm run build`.

## Matching and privacy

Donor matching is rules-based: blood-group compatibility, donor availability, and consented approximate location. Location coordinates are rounded before storage and are cleared when a donor pauses availability. If a search uses a state rather than device location, results are limited to that state. Blood requests notify eligible, available donors in the requester's state through the in-app notification center.

Email and SMS delivery are not configured. Donor Mate does not determine medical eligibility or replace emergency services, hospitals, or blood banks.

## Deploy on Vercel

Deploy the website and API as separate Vercel projects from this repository:

- Website project root: `website/`. Set `API_BASE_URL` to the deployed API origin. The website proxies API calls so session cookies remain first-party.
- API project root: `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS` (the exact website origin), and `ADMIN_EMAILS` in the Vercel project environment. Keep secrets server-side.

The API health check is `/api/health`. After deployment, verify account registration, sign-in, donor availability, request creation, and CORS using the website origin.
