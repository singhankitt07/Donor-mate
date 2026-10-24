import dotenv from "dotenv";
import app from "./app.js";
import { connectDB } from "./config/db.js";

dotenv.config();

const port = process.env.PORT || 3000;

try {
  await connectDB();
  app.listen(port, () => {
    console.log(`[server]: Server is listening on port ${port}`);
  });
} catch (error) {
  console.error("Unable to start server:", error.message);
  process.exitCode = 1;
}
