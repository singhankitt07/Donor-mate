import dotenv from "dotenv";
import { MongoClient } from "mongodb";
import { pathToFileURL } from "node:url";
import { connectDB, getPool } from "../config/db.js";

dotenv.config();

const asText = (value) => (value == null ? null : String(value));
const asDate = (value) => (value ? new Date(value).toISOString() : new Date().toISOString());

const collections = [
  {
    source: "users",
    table: "users",
    columns: [
      "id", "name", "email", "age", "blood_group", "gender", "phone", "password",
      "terms_condations", "profile_picture", "medical_report", "user_type", "city",
      "address", "latitude", "longitude", "status", "created_at", "updated_at",
    ],
    values: (doc) => [
      doc._id.toString(),
      doc.name,
      doc.email,
      doc.age ?? null,
      doc.bloodGroup ?? null,
      doc.gender ?? null,
      asText(doc.phone),
      doc.password,
      doc.termsCondations ?? null,
      doc.profilePicture ?? null,
      doc.medicalReport ?? null,
      doc.userType,
      doc.city,
      doc.address,
      asText(doc.latitude ?? "12.971656789"),
      asText(doc.longitude ?? "77.59456789"),
      doc.status ?? "active",
      asDate(doc.createdAt),
      asDate(doc.updatedAt),
    ],
  },
  {
    source: "bloodrequests",
    table: "blood_requests",
    columns: [
      "id", "patient_name", "phone", "unit", "date", "time", "blood_group",
      "location", "note", "requested_by", "created_at", "updated_at",
    ],
    values: (doc) => [
      doc._id.toString(),
      doc.patient_name,
      asText(doc.phone),
      asText(doc.unit),
      doc.date,
      doc.time,
      doc.blood_group,
      doc.location,
      doc.note ?? null,
      doc.requestedBy?.toString() ?? null,
      asDate(doc.createdAt),
      asDate(doc.updatedAt),
    ],
  },
  {
    source: "donationreqs",
    table: "donation_requests",
    columns: [
      "id", "name", "location", "phone", "blood_type", "donation_date",
      "donation_time", "note", "created_at", "updated_at",
    ],
    values: (doc) => [
      doc._id.toString(),
      doc.name,
      doc.location,
      asText(doc.phone),
      doc.bloodType,
      doc.donationDate,
      doc.donationTime,
      doc.note ?? null,
      asDate(doc.createdAt),
      asDate(doc.updatedAt),
    ],
  },
];

async function migrateCollection(sourceDb, pool, migration, sourceCount) {
  const source = sourceDb.collection(migration.source);
  const cursor = source.find({}, { batchSize: 250 });
  let batch = [];
  let inserted = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    const parameters = [];
    const placeholders = batch.map((doc, rowIndex) => {
      const values = migration.values(doc);
      const rowPlaceholders = values.map((value, columnIndex) => {
        parameters.push(value);
        return `$${rowIndex * migration.columns.length + columnIndex + 1}`;
      });
      return `(${rowPlaceholders.join(", ")})`;
    });

    const result = await pool.query(
      `INSERT INTO ${migration.table} (${migration.columns.join(", ")})
       VALUES ${placeholders.join(", ")}
       ON CONFLICT (id) DO NOTHING`,
      parameters,
    );
    inserted += result.rowCount;
    batch = [];
  };

  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length === 250) await flush();
  }
  await flush();

  return { source: migration.source, sourceCount, inserted, skipped: sourceCount - inserted };
}

export async function migrateMongoToNeon() {
  if (!process.env.MONGO_URL) {
    throw new Error("MONGO_URL must contain the rotated source MongoDB connection string.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must contain the Neon PostgreSQL connection string.");
  }

  const mongoClient = new MongoClient(process.env.MONGO_URL);
  try {
    await connectDB();
    await mongoClient.connect();
    const sourceDb = mongoClient.db("bloodDb");
    const pool = getPool();
    const sourceCounts = await Promise.all(
      collections.map(async (migration) => ({
        migration,
        count: await sourceDb.collection(migration.source).countDocuments(),
      })),
    );
    const userCount = sourceCounts.find(
      ({ migration }) => migration.source === "users",
    )?.count;
    if (!userCount) {
      throw new Error(
        "The MongoDB bloodDb.users collection is empty; refusing to migrate from an unverified source database.",
      );
    }

    const results = [];

    for (const { migration, count } of sourceCounts) {
      results.push(await migrateCollection(sourceDb, pool, migration, count));
    }

    for (const result of results) {
      console.log(
        `${result.source}: ${result.inserted} inserted, ${result.skipped} already present (${result.sourceCount} source records).`,
      );
    }
  } finally {
    await mongoClient.close();
    await getPool().end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  migrateMongoToNeon().catch((error) => {
    console.error("MongoDB to Neon migration failed:", error.message);
    process.exitCode = 1;
  });
}
