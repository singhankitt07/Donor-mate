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
          latitude TEXT NOT NULL DEFAULT '12.971656789',
          longitude TEXT NOT NULL DEFAULT '77.59456789',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS blood_requests (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          patient_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          unit TEXT NOT NULL,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          blood_group TEXT NOT NULL,
          location TEXT NOT NULL,
          note TEXT,
          requested_by TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS donation_requests (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          name TEXT NOT NULL,
          location TEXT NOT NULL,
          phone TEXT NOT NULL,
          blood_type TEXT NOT NULL,
          donation_date TEXT NOT NULL,
          donation_time TEXT NOT NULL,
          note TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `)
      .then(() => {
        console.log("Neon PostgreSQL schema is ready.");
      })
      .catch((error) => {
        schemaPromise = undefined;
        throw error;
      });
  }

  await schemaPromise;
  await getPool().query("SELECT 1");
};
