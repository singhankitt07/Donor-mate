import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import { generalApiLimiter } from "./middleware/rateLimit.js";
import { getPool } from "./config/db.js";
import adminRoutes from "./routes/adminRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import userRoutes from "./routes/userRoutes.js";

const app = express();

// Middleware
app.use(compression());
app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use("/api", generalApiLimiter);
app.use(
  cors({
    origin(origin, callback) {
      const allowedOrigins = new Set(
        (process.env.WEB_ORIGINS ?? "http://localhost:3001")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      );
      callback(null, origin && allowedOrigins.has(origin) ? origin : false);
    },
    credentials: true,
  }),
);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/home", userRoutes);
app.use("/api/admin", adminRoutes);

app.get("/api/openapi.json", (_req, res) => {
  res.status(200).json({
    openapi: "3.1.0",
    info: {
      title: "Donor Mate API",
      version: "1.0.0",
      description: "India-focused blood request, donor matching, notification, and community chat API.",
    },
    servers: [{ url: "/api" }],
    paths: {
      "/auth/signup": { post: { summary: "Register an account", security: [] } },
      "/auth/login": { post: { summary: "Create a session", security: [] } },
      "/auth/me": { get: { summary: "Get the current user", security: [{ sessionCookie: [] }] } },
      "/home/default-donors": { post: { summary: "Search compatible available donors", security: [] } },
      "/home/blood-requests": {
        get: { summary: "List my blood requests", security: [{ sessionCookie: [] }] },
        post: { summary: "Create a blood request", security: [{ sessionCookie: [] }] },
      },
      "/home/matching-requests": { get: { summary: "List matching requests for a donor", security: [{ sessionCookie: [] }] } },
      "/chat/conversations": { get: { summary: "List chat conversations", security: [{ sessionCookie: [] }] } },
      "/chat/events": { get: { summary: "Subscribe to server-sent chat events", security: [{ sessionCookie: [] }] } },
      "/health": { get: { summary: "Check database health", security: [] } },
    },
    components: {
      securitySchemes: {
        sessionCookie: { type: "apiKey", in: "cookie", name: "dm_session" },
      },
    },
  });
});

app.get(["/", "/api"], (req, res) => {
  res.send("API is running...");
});

app.get(["/health", "/api/health"], async (req, res) => {
  try {
    await getPool().query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

export default app;
