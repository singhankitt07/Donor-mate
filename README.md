# Donor Mate

Donor Mate is an India-focused blood donation platform that helps people find willing donors, share blood requests, and connect with their community. It combines a responsive Next.js and TypeScript website with a Node.js/Express API and PostgreSQL.

**Production website:** [donor-mate-web.vercel.app](https://donor-mate-web.vercel.app)

## Homepage

![Donor Mate public homepage](docs/images/homepage.png)

## Features

- **Donor discovery:** Find available, approved donors by blood group and location. Matching considers blood-group compatibility and consented approximate location; searches using a state are limited to that state. Donors reconfirm availability every 30 days, and stale profiles are excluded.
- **Blood requests:** Create requests that expire at the requested date and time (India time), receive in-app notifications, and privately review donor expressions of interest. Requesters can accept or decline responses, mark their requests fulfilled or cancelled, and report a request. A donor’s phone number is shared only after their response is accepted.
- **Community chat:** Join shared communities, create public communities or member-selected private groups, and start direct conversations. Chat includes the latest 50 messages with cursor-based history, reactions, presence and typing indicators, configurable delivery/read receipts, a searchable emoji picker, and account-level privacy, appearance, chat, data, and notification settings. Users can export the messages currently loaded, delete their messages for everyone, or delete their account after password and typed confirmation; owned requests, chat data, and media are removed.
- **Realtime updates:** Ably Pub/Sub is the primary chat transport. Server-sent events backed by PostgreSQL `LISTEN`/`NOTIFY`, with polling as a fallback, keep updates available when Ably cannot connect.
- **Privacy and safety:** Users can manage availability and chat privacy settings, report requests, messages, or accounts, and block other members. Administrators can review reports, hide messages, and suspend accounts.
- **Private media and statuses:** Members can add profile photos and share text, image, or video statuses that expire after 24 hours. JPEG, PNG, and WebP images are resized and converted to WebP; MP4/WebM videos and browser-recorded voice notes are supported. Media is stored in a private S3-compatible bucket and served through short-lived signed URLs. Attachments are limited to 3 MB; voice recordings are limited to 60 seconds.
- **Installable website:** A responsive progressive web app (PWA) with a service worker and install support in compatible browsers.
- **Community impact:** The public homepage shows aggregate counts of approved donors, fulfilled requests, and approved organizations without exposing personal information.

## Architecture

```mermaid
flowchart LR
  Browser["Member browser / PWA"]
  Website["Next.js App Router<br/>website/ · Vercel"]
  Proxy["Same-origin /api proxy<br/>API_BASE_URL"]
  API["Express API<br/>blood_donation_backend/ · Vercel"]
  DB[("Neon PostgreSQL")]
  Ably["Ably Pub/Sub"]
  Media["Private S3-compatible storage<br/>Cloudflare R2 / AWS S3"]
  CI["GitHub Actions<br/>Node 24 checks"]

  Browser --> Website
  Website --> Proxy
  Proxy -->|"Server-side API requests and session cookies"| API
  API <--> DB
  API -->|"Scoped token requests and event publishing"| Ably
  Browser -->|"Token-authenticated subscriptions"| Ably
  DB -->|"LISTEN / NOTIFY"| API
  API -->|"SSE fallback; polling if needed"| Browser
  API -->|"Membership checks and signed media URLs"| Media
  CI -.-> Website
  CI -.-> API
```

The website and API are deployed as separate Vercel projects. The website’s same-origin API route forwards requests to the API, keeping session cookies first-party. The API owns authentication, authorization, donor and request workflows, chat operations, and database access. Ably delivers primary realtime chat updates; PostgreSQL notifications feed the SSE fallback. Chat files remain private in object storage.

## Repository layout

```text
.
├── .github/workflows/ci.yml       # CI checks
├── blood_donation_backend/
│   ├── config/                    # PostgreSQL connection and schema setup
│   ├── routes/                    # Auth, user, chat, and admin API routes
│   └── services/                  # Chat realtime, events, and media services
├── website/
│   ├── app/                       # Next.js pages and same-origin API proxy
│   ├── lib/                       # Shared frontend API helpers
│   └── public/                    # PWA manifest, icons, and service worker
└── docs/images/homepage.png       # Public homepage screenshot
```

## Run locally

Use **Node.js 24.x**. Install dependencies from the repository root:

```powershell
npm install
Copy-Item blood_donation_backend\.env.example blood_donation_backend\.env
Copy-Item website\.env.example website\.env.local
```

Configure `blood_donation_backend/.env` with a PostgreSQL `DATABASE_URL`, a unique `SESSION_SECRET` of at least 32 characters, `WEB_ORIGINS=http://localhost:3001`, and the administrator addresses in `ADMIN_EMAILS`. Set `API_BASE_URL=http://localhost:3000` in `website/.env.local`. See [Environment variables](#environment-variables) for chat and media options.

Start the API and website in separate terminals:

```powershell
npm run api
```

```powershell
npm run dev
```

Open [http://localhost:3001](http://localhost:3001). The API listens on [http://localhost:3000](http://localhost:3000) and applies additive database schema changes at startup.

### Local database-backed verification

On Windows, an isolated PostgreSQL 17 instance can be set up without administrator privileges:

```powershell
npm run db:local:setup
npm run db:local:start
npm run api:local
```

In another terminal, run the database-backed API workflow tests:

```powershell
npm run test:api:local
```

These tests exercise donor interest and acceptance, contact privacy, stale availability, request expiry, reporting, aggregate impact, chat preferences and receipts, private groups and communities, account deletion, and chat moderation. Test accounts are cleaned up afterward. Stop the local database with `npm run db:local:stop`.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | API | PostgreSQL connection string. |
| `SESSION_SECRET` | API | Secret used to sign session cookies; use a unique value of at least 32 characters. |
| `WEB_ORIGINS` | API | Comma-separated website origins allowed by CORS, including the exact production website origin. |
| `ADMIN_EMAILS` | API | Comma-separated administrator email addresses. |
| `ABLY_API_KEY` | API | Server-side Ably key for scoped chat tokens and event publishing. Never expose it in the website or commit it. |
| `API_BASE_URL` | Website | Origin of the Express API; defaults to `http://localhost:3000` for local development. |
| `CHAT_MEDIA_BUCKET_NAME` | API, optional | Private S3-compatible bucket for chat media. |
| `AWS_REGION` | API, optional | Storage region; use `auto` for Cloudflare R2. |
| `CHAT_MEDIA_S3_ENDPOINT` | API, optional | Custom S3 endpoint, such as a Cloudflare R2 endpoint. |
| `CHAT_MEDIA_S3_FORCE_PATH_STYLE` | API, optional | Set according to the S3-compatible provider configuration. |
| `CHAT_MEDIA_ACCESS_KEY_ID` / `CHAT_MEDIA_SECRET_ACCESS_KEY` | API, optional | Bucket-scoped credentials when the provider does not use an AWS IAM role. |
| `MONGO_URL` | API, migration only | Only needed for the one-time legacy MongoDB-to-PostgreSQL migration. |

Keep the media bucket private. The API checks chat access and issues short-lived signed URLs for media. For local chat development without Ably, the SSE and polling fallbacks can be used; configure `ABLY_API_KEY` to test the primary realtime transport.

## Tests and CI

Run the API unit tests, website type-check, website unit tests, and production build with:

```powershell
npm run test:api
npm --workspace website run lint
npm --workspace website run test
npm run build
```

The optional Playwright browser suite is available with `npm --workspace website run test:e2e`. GitHub Actions runs the API tests, website type-check and unit tests, and production build on Node 24 for pushes and pull requests.

## Deploy on Vercel

Create two Vercel projects from the same GitHub repository:

1. **Website:** Set the project root to `website/`. Configure `API_BASE_URL` with the deployed API origin.
2. **API:** Set the project root to `blood_donation_backend/`. Configure `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGINS`, `ADMIN_EMAILS`, and `ABLY_API_KEY` in the project’s environment settings. Add the optional private-media storage variables if chat attachments are enabled.

Use Node.js 24.x for both projects. Set `WEB_ORIGINS` to the exact production website origin, and keep secrets only in the API project’s environment. Cloudflare R2 is supported with `AWS_REGION=auto`, an R2 `CHAT_MEDIA_S3_ENDPOINT`, and bucket-scoped credentials; AWS S3 and other S3-compatible providers are also supported.

The API health endpoint is `/api/health`. After deployment, verify the website and API together, including sign-in, donor availability, request creation and responses, chat realtime status, private media access, and CORS. Deploy the API when changing backend code or database schema; deploy the website for frontend changes.

## Privacy and limitations

Location is shared only with donor consent, rounded before storage, and cleared when a donor pauses availability. Donors must reconfirm availability every 30 days; stale profiles are excluded from searches. Search results do not expose email addresses or phone numbers. Avoid sharing addresses or private medical information in chat.

Donor Mate does not determine medical eligibility or replace a hospital, blood bank, or emergency service. Email, SMS, and WhatsApp delivery are not configured. There is no connected blood-bank directory or translated interface yet; these require a trusted data source and reviewed translations. For emergencies, contact local emergency services or a hospital.
