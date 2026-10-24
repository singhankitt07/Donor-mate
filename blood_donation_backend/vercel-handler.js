import app from "./app.js";
import { connectDB } from "./config/db.js";

let databaseReady;

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      req.headers["access-control-request-headers"] ??
        "Content-Type, Authorization",
    );
    res.statusCode = 204;
    return res.end();
  }

  if (!databaseReady) {
    databaseReady = connectDB().catch((error) => {
      databaseReady = undefined;
      throw error;
    });
  }

  await databaseReady;
  return app(req, res);
}
