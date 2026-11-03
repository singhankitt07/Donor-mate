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

Donor matching is rules-based: blood-group compatibility, donor availability, and consented approximate location. Location coordinates are rounded before storage and are cleared when a donor pauses availability. Donors must reconfirm availability every 30 days; stale profiles are excluded from searches until reconfirmed. If a search uses a state rather than device location, results are limited to that state.

Blood requests notify recently confirmed, eligible donors in the requester's state through the in-app notification center. Requests automatically expire at their requested date and time (India time). Donors can privately express interest without sharing a contact number; requesters can review interested donors and accept or decline a response. A donor's phone is shared with the requester only after acceptance. Requesters can mark their own request fulfilled or cancelled. Users can report a request for administrator review.

The public home page shows aggregate counts of approved donors, fulfilled requests, and approved organizations without exposing personal information. The website includes a PWA manifest and can be installed from supported mobile browsers.

## Community chat

Signed-in members can join shared communities, create public communities, create member-selected private groups, or start private one-to-one conversations. An authenticated, user-wide server-sent event stream backed by PostgreSQL notifications delivers message, reaction, and receipt updates; the client reconnects to this stream instead of polling message and conversation lists. Message history loads the latest 50 messages and supports cursor-based loading of older messages. Receipts advance from sent (one grey tick), to delivered (two grey ticks), to read (two blue ticks); read is recorded in batches only for visible messages while the tab is visible, and each user can disable read receipts in chat preferences. The responsive chat includes light/dark/system appearance and per-account profile, privacy, chat, data, and notification settings. Users can export the messages currently loaded in the conversation and can delete their account after password and typed confirmation; deletion removes owned blood requests and chat data/media. The composer includes a searchable standard Unicode emoji picker and supports image, video, and voice attachments. Senders can permanently delete their messages for everyone. Members can upload private chat profile photos and share text, image, or video statuses with all signed-in members; statuses expire after 24 hours. Attachments are limited to 3 MB and private media is served through short-lived signed URLs. Members can report messages or accounts, block and unblock members, and administrators can review reports, hide messages, or suspend accounts. Search results do not expose email addresses or phone numbers. Avoid sharing contact details, addresses, or private medical information in chat.

Email, SMS, and WhatsApp delivery are not configured. There is no connected blood-bank directory or translated interface yet; these require a trusted data source and reviewed translations. Donor Mate does not determine medical eligibility or replace emergency services, hospitals, or blood banks.

## Local verification

To use an isolated PostgreSQL 17 instance without administrator privileges, run `npm run db:local:setup` once. This downloads the official EDB Windows binary archive into your user-local application data folder, initializes a loopback-only database on port 5433, and creates `blood_donation_backend/.env.pg.local` with locally generated credentials. The setup refuses to overwrite that local environment file or the existing database configuration.

Use `npm run db:local:start` and `npm run api:local` to start the local API, and `npm run db:local:stop` when finished. The regular `npm run api` command and `.env` remain unchanged. For the database-backed end-to-end workflow test, start PostgreSQL and run `npm run test:api:local`; it exercises donor interest, acceptance/contact privacy, stale availability, request expiry, safety reporting, aggregate impact, chat preferences and receipt privacy, private groups, public communities, account deletion, and community chat moderation, then cleans up its test accounts.

Run the API unit tests with `npm run test:api`, type-check the website with `npm --workspace website run lint`, and create a production build with `npm run build`. Start the website locally with `npm run dev`.

## Deploy on Vercel

Deploy the website and API as separate Vercel projects from this repository:

- Website project root: `website/`. Set `API_BASE_URL` to the deployed API origin. The website proxies API calls so session cookies remain first-party.
- API project root: `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS` (the exact website origin), and `ADMIN_EMAILS` in the Vercel project environment. Keep secrets server-side.
- For private chat images, videos, voice notes, profile photos, and status media, Cloudflare R2 is supported using a separate private bucket, `AWS_REGION=auto`, `CHAT_MEDIA_S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, and bucket-scoped R2 credentials stored as Vercel secrets (`CHAT_MEDIA_ACCESS_KEY_ID` and `CHAT_MEDIA_SECRET_ACCESS_KEY`). Keep public access disabled. AWS S3 and other S3-compatible providers are also supported through the same API.

The API health check is `/api/health`. Chat supports account-saved accessible color themes, JPEG/PNG/WebP images (resized and converted to WebP), MP4/WebM video, browser-recorded voice notes, 24-hour statuses, profile photos, message deletion, and read receipts. Attachments are limited to 3 MB; voice recording stops at 60 seconds. Media access is checked against chat membership and served through short-lived signed URLs. After deployment, verify account registration, sign-in, donor availability confirmation, request creation and expiry, donor responses and acceptance, report moderation, chat conversations and live updates, private media access, and CORS using the website origin. Configure the website and API deployments together when adding database schema changes; the API applies additive migrations on startup.
