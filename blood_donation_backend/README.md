# Donor Mate API

This Express API uses Neon PostgreSQL. Configure `DATABASE_URL` with the Neon connection string (including TLS) in the deployment environment. The server creates the required tables at startup and exposes `GET /health` to report API/database readiness. Never commit database credentials or add them to source files.

## Local development

1. Create a PostgreSQL database and set `DATABASE_URL` in a local `.env` file.
2. Run `npm install`.
3. Start the API with `npm start`.
4. Verify `GET http://localhost:3000/health` returns HTTP 200 and `"database": "connected"`.

Build the Flutter web app for a deployment with:

```text
flutter build web --release --dart-define=API_BASE_URL=https://your-api-host
```

The static site output is `blood_donation/build/web`. Configure Vercel to publish that output; the API host must be deployed separately with its own `DATABASE_URL`.

## Migrating existing MongoDB data

The one-time migration copies the `users`, `bloodrequests`, and `donationreqs` collections from the legacy `bloodDb` database. It preserves MongoDB document IDs, password hashes, and timestamps. It only inserts IDs not already in Neon, so rerunning it does not overwrite records already migrated.

1. Rotate the MongoDB credential previously used by the backend before using the source database again.
2. Set `MONGO_URL` to the rotated MongoDB connection string and `DATABASE_URL` to the Neon connection string in a private local `.env` file. Do not commit that file or paste credentials into chat.
3. Run `npm run migrate:mongo-to-neon` and check the per-collection inserted/skipped counts.
4. Verify the destination data and the deployed API before switching clients away from the old backend.
5. Keep the old database intact until the Neon deployment and migrated records have been verified.

`MONGO_URL` is only used by the migration script; the running API requires only `DATABASE_URL`.

## Deployment

Set `DATABASE_URL` as a server-side environment variable for the API deployment. Do not bundle it into the Flutter app. The Flutter web app and this API are separate deployments; configure the app to use the deployed API URL and configure the API host for the app's allowed origins before release.

### Vercel API

The Vercel project root is `blood_donation_backend/`. The `api/[...path].js` function initializes the database before forwarding requests to Express. Health check: `/api/health`. Keep deployment protection enabled until the data migration and client cutover are verified; production deployment secrets must include `DATABASE_URL`.
