# Donor Mate

This repository contains the Donor Mate Flutter app, its Express API, and the standalone blood-donation matching utility.

## Projects

- `blood_donation/` — Flutter mobile and web application.
- `blood_donation_backend/` — Express API backed by Neon PostgreSQL.
- `Blood-donation-match/` — Python donor matching prototype and sample data.

## Run locally

### API

1. Copy `blood_donation_backend/.env.example` to `blood_donation_backend/.env`, then set `DATABASE_URL` to your Neon PostgreSQL connection string. Keep `.env` private; it is ignored by Git.
2. From this repository root, run `npm install` and `npm run api`.
3. Check `http://localhost:3000/health` for database readiness.

Run backend tests with `npm run test:api`. See [backend setup](./blood_donation_backend/README.md) for the one-time MongoDB-to-Neon data migration. Rotate the old MongoDB credential before connecting to the legacy database.

### Flutter app

Install Flutter, then run the following from `blood_donation/`:

```text
flutter pub get
flutter run
```

To configure the API origin for a build:

```text
flutter build web --release --dart-define=API_BASE_URL=https://your-api-host
```

### Matching utility

Use Python 3 and run `python main.py` from `Blood-donation-match/`.

## Production

The Neon database and Vercel API project are provisioned. The API's production `DATABASE_URL` is configured as a Vercel secret; never put database credentials in Flutter build arguments or client code. The Vercel API health route is `/api/health`. Before changing the Flutter app's `API_BASE_URL` to the Vercel endpoint, migrate the existing MongoDB data and verify authentication and request flows. Keep the current client pointed at the existing API until this cutover is verified.
