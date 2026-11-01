import express from "express";
import {
  getAdminOverview,
  updateAccountStatus,
  updateChatPin,
  updateChatReport,
  updateRequestStatus,
  updateSafetyReportStatus,
} from "../controllers/adminController.js";
import { requireAdmin } from "../middleware/authenticate.js";

const router = express.Router();

router.use(requireAdmin);
router.get("/overview", getAdminOverview);
router.patch("/users/:userId/status", updateAccountStatus);
router.patch("/requests/:requestId/status", updateRequestStatus);
router.patch("/reports/:reportId/status", updateSafetyReportStatus);
router.patch("/chat-reports/:reportId", updateChatReport);
router.patch("/chat-messages/:messageId/pin", updateChatPin);

export default router;
