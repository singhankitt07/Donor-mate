import express from "express";
import {
  getAdminOverview,
  updateAccountStatus,
  updateRequestStatus,
} from "../controllers/adminController.js";
import { requireAdmin } from "../middleware/authenticate.js";

const router = express.Router();

router.use(requireAdmin);
router.get("/overview", getAdminOverview);
router.patch("/users/:userId/status", updateAccountStatus);
router.patch("/requests/:requestId/status", updateRequestStatus);

export default router;
