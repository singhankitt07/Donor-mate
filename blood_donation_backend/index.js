import dotenv from "dotenv";
import app from "./app.js";
import { connectDB } from "./config/db.js";
import { startChatEventListener } from "./services/chatEvents.js";

dotenv.config();

const port = process.env.PORT || 3000;

try {
  await connectDB();
  void startChatEventListener();
  app.listen(port, () => {
    console.log(`[server]: Server is listening on port ${port}`);
  });
} catch (error) {
  console.error("Unable to start server:", error.message);
  process.exitCode = 1;
}
