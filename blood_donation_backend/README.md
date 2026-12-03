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

Signed-in members can use `/chat` for the shared Community room and private one-to-one conversations. Members can also open one ongoing private support conversation; they can reopen it after an administrator resolves it. Administrators get a support inbox in `/admin`, can reply from the chat page, and can resolve or reopen support conversations. Ably provides primary realtime message-update delivery. The website requests short-lived Ably tokens from the authenticated API; a member token can subscribe only to that member's private update channel and the shared Community channel, while allowlisted administrators can also subscribe to the support-inbox channel. Ably events contain conversation IDs only; message content and history remain in PostgreSQL and are fetched through authenticated API routes. On Vercel, SSE is disabled because long-lived serverless connections time out; if Ably is unavailable, the website uses five-second polling. Other deployments can use SSE, with polling as a safety net. Polling pauses while the tab is hidden and refreshes immediately when it becomes visible. Configure `ABLY_API_KEY` on the API service; without it, updates arrive through polling rather than instant push. Message receipts advance from sent to delivered to read; community receipt totals reflect all recipients snapshotted when the message was sent. Members can upload private profile photos, post text/image/video statuses that expire after 24 hours, and permanently delete their own messages for everyone. Chat supports searchable standard Unicode emojis, JPEG/PNG/WebP images, MP4/WebM video, and browser-recorded voice notes; uploads are limited to 3 MB. Private media is only accessible to authenticated chat members through short-lived signed URLs. Members may report messages or accounts and block or unblock other members. Administrators can review chat reports, hide reported messages, or suspend reported accounts. Chat and support are not emergency or medical services; members are advised not to post contact details, addresses, or private medical information.

## Vercel API

Set the Vercel project root to `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS`, `ADMIN_EMAILS`, and `ABLY_API_KEY` as server-side project environment variables. Create the Ably key with `subscribe` and `publish` capabilities for `chat:user:*`, `chat:community`, and `chat:admins`; never expose the key in the website project. Issued client tokens only receive the subscribe channels authorized for that account. `vercel.json` routes API paths through one dispatcher so nested Express endpoints work without exceeding Vercel's serverless-function limit. Health check: `/api/health`.

Chat image, video, voice-note, profile-photo, and status uploads require a dedicated private S3-compatible bucket. Cloudflare R2 is supported: create a bucket with public access disabled, then create an R2 API token limited to object read/write access for that bucket. Configure these variables on the API's Vercel project:

- `CHAT_MEDIA_BUCKET_NAME`: the R2 bucket name.
- `AWS_REGION`: `auto`.
- `CHAT_MEDIA_S3_ENDPOINT`: `https://<account-id>.r2.cloudflarestorage.com`.
- `CHAT_MEDIA_S3_FORCE_PATH_STYLE`: `false`.
- `CHAT_MEDIA_ACCESS_KEY_ID` and `CHAT_MEDIA_SECRET_ACCESS_KEY`: the R2 token credentials, stored as Vercel secrets and never committed.

The same service also works with AWS S3 or another S3-compatible provider. For AWS, use the bucket's region and an IAM role or bucket-scoped server-side credentials; leave the endpoint unset when using AWS S3. Keep the bucket private and do not reuse the public profile-image upload path. The API optimizes supported JPEG/PNG/WebP images to WebP, accepts MP4/WebM video and voice-note formats supported by the browser recorder, and enforces a 3 MB attachment limit.

Startup applies additive schema changes for availability confirmation, request expiry, donor responses, safety reports, and chat. Deploy the API when shipping website changes that depend on these fields and routes.
