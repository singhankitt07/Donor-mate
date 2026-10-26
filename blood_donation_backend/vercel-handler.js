import app from "./app.js";
import { connectDB } from "./config/db.js";
import { startChatEventListener } from "./services/chatEvents.js";

let databaseReady;

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    const allowedOrigins = (process.env.WEB_ORIGINS ?? "http://localhost:3001")
      .split(",")
      .map((origin) => origin.trim());
    const requestOrigin = req.headers.origin;
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", requestOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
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
  void startChatEventListener();
  return app(req, res);
}
