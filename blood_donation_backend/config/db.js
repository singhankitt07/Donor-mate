import pg from "pg";

const { Pool } = pg;

let pool;
let schemaPromise;

export const getPool = () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set to connect to Neon PostgreSQL.");
  }

  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: true },
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    pool.on("error", (error) => {
      console.error("Unexpected PostgreSQL pool error:", error.message);
    });
  }

  return pool;
};

export const connectDB = async () => {
  if (!schemaPromise) {
    schemaPromise = getPool()
      .query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          age INTEGER,
          blood_group TEXT,
          gender TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other')),
          phone TEXT,
          password TEXT NOT NULL,
          terms_condations BOOLEAN,
          profile_picture TEXT DEFAULT 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQIf4R5qPKHPNMyAqV-FjS_OTBB8pfUV29Phg&s',
          medical_report TEXT,
          user_type TEXT NOT NULL CHECK (user_type IN ('Donor', 'Hospital', 'Patient', 'Organization', 'Other')),
          city TEXT NOT NULL,
          address TEXT NOT NULL,
          state TEXT,
          postal_code TEXT,
          country TEXT NOT NULL DEFAULT 'India',
          available BOOLEAN NOT NULL DEFAULT false,
          location_shared BOOLEAN NOT NULL DEFAULT false,
          availability_confirmed_at TIMESTAMPTZ,
          latitude TEXT,
          longitude TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE users ADD COLUMN IF NOT EXISTS state TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS postal_code TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS available BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS location_shared BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS availability_confirmed_at TIMESTAMPTZ;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
        ALTER TABLE users ALTER COLUMN latitude DROP DEFAULT;
        ALTER TABLE users ALTER COLUMN longitude DROP DEFAULT;
        ALTER TABLE users ALTER COLUMN latitude DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN longitude DROP NOT NULL;

        CREATE TABLE IF NOT EXISTS blood_requests (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          patient_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          unit TEXT NOT NULL,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          blood_group TEXT NOT NULL,
          location TEXT NOT NULL,
          state TEXT,
          postal_code TEXT,
          note TEXT,
          requested_by TEXT,
          contact_shared BOOLEAN NOT NULL DEFAULT false,
          expires_at TIMESTAMP,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS state TEXT;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS postal_code TEXT;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS contact_shared BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
        UPDATE blood_requests
        SET expires_at = (date || ' ' || time)::timestamp
        WHERE expires_at IS NULL
          AND date ~ '^\\d{4}-\\d{2}-\\d{2}$'
          AND time ~ '^(?:[01]\\d|2[0-3]):[0-5]\\d$'
          AND pg_input_is_valid(date || ' ' || time, 'timestamp');
        UPDATE blood_requests
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'open' AND expires_at IS NULL;
        UPDATE blood_requests
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'open'
          AND expires_at <= (NOW() AT TIME ZONE 'Asia/Kolkata');

        CREATE TABLE IF NOT EXISTS blood_request_responses (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          request_id TEXT NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
          donor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'interested'
            CHECK (status IN ('interested', 'accepted', 'declined')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (request_id, donor_id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS blood_request_one_accepted_response_idx
          ON blood_request_responses (request_id)
          WHERE status = 'accepted';

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          request_id TEXT REFERENCES blood_requests(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS safety_reports (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          request_id TEXT NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
          reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          details TEXT NOT NULL CHECK (length(details) BETWEEN 10 AND 1000),
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'reviewed', 'dismissed')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (request_id, reporter_id)
        );

        CREATE INDEX IF NOT EXISTS users_donor_search_idx
          ON users (state, blood_group)
          WHERE user_type = 'Donor' AND available = true AND location_shared = true AND status = 'active';
        CREATE INDEX IF NOT EXISTS users_donor_group_search_idx
          ON users (blood_group)
          WHERE user_type = 'Donor' AND available = true AND location_shared = true AND status = 'active';
        CREATE INDEX IF NOT EXISTS blood_requests_status_created_idx
          ON blood_requests (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS blood_request_responses_donor_idx
          ON blood_request_responses (donor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS blood_requests_state_group_idx
          ON blood_requests (state, blood_group, created_at DESC)
          WHERE status = 'open' AND contact_shared = true;
        CREATE INDEX IF NOT EXISTS notifications_user_created_idx
          ON notifications (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS safety_reports_status_created_idx
          ON safety_reports (status, created_at DESC);
      `)
      .then(() => {
        console.log("PostgreSQL schema is ready.");
      })
      .catch((error) => {
        schemaPromise = undefined;
        throw error;
      });
  }

  await schemaPromise;
  await getPool().query("SELECT 1");
};
