import express from "express";
import {
  getAdminOverview,
  updateAccountStatus,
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

export default router;
