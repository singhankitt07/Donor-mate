import express from "express";
import cors from "cors";
import compression from "compression";
import { getPool } from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";

const app = express();

// Middleware
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/home",userRoutes);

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
