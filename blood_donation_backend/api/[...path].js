import app from "../app.js";
import { connectDB } from "../config/db.js";

let databaseReady;

export default async function handler(req, res) {
  if (!databaseReady) {
    databaseReady = connectDB().catch((error) => {
      databaseReady = undefined;
      throw error;
    });
  }

  await databaseReady;
  return app(req, res);
}
