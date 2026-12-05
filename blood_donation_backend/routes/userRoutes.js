import express from "express";
import { uploadProfile } from "../controllers/authController.js";
import {
  createBloodRequest,
  getDonors,
  getImpactStats,
  getMatchingRequests,
  getMyRequests,
  getMyRequestResponses,
  getNotifications,
  markNotificationRead,
  reportBloodRequest,
  respondToBloodRequest,
  setAvailability,
  updateBloodRequestResponse,
  updateMyBloodRequestStatus,
} from "../controllers/homeContrller.js";
import { requireAuth } from "../middleware/authenticate.js";
import { uploadFile } from "../utils/s3Client.util.js";
import { writeLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post(
  "/uploadProfile",
  requireAuth,
  uploadFile.single("profilePicture"),
  uploadProfile,
);
router.post("/default-donors", getDonors);
router.get("/impact", getImpactStats);
router.post("/blood-requests", requireAuth, writeLimiter, createBloodRequest);
router.get("/blood-requests", requireAuth, getMyRequests);
router.get("/blood-requests/responses", requireAuth, getMyRequestResponses);
router.patch("/blood-requests/:requestId/status", requireAuth, writeLimiter, updateMyBloodRequestStatus);
router.post("/blood-requests/:requestId/report", requireAuth, writeLimiter, reportBloodRequest);
router.post("/blood-requests/:requestId/responses", requireAuth, writeLimiter, respondToBloodRequest);
router.patch(
  "/blood-requests/:requestId/responses/:responseId",
  requireAuth,
  writeLimiter,
  updateBloodRequestResponse,
);
router.get("/matching-requests", requireAuth, getMatchingRequests);
router.patch("/availability", requireAuth, setAvailability);
router.get("/notifications", requireAuth, getNotifications);
router.patch(
  "/notifications/:notificationId/read",
  requireAuth,
  markNotificationRead,
);

export default router;
