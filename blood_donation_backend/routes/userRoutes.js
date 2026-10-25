import express from "express";
import { uploadProfile } from "../controllers/authController.js";
import {
  createBloodRequest,
  getDonors,
  getMatchingRequests,
  getMyRequests,
  getNotifications,
  markNotificationRead,
  setAvailability,
} from "../controllers/homeContrller.js";
import { requireAuth } from "../middleware/authenticate.js";
import { uploadFile } from "../utils/s3Client.util.js";

const router = express.Router();

router.post(
  "/uploadProfile",
  requireAuth,
  uploadFile.single("profilePicture"),
  uploadProfile,
);
router.post("/default-donors", getDonors);
router.post("/blood-requests", requireAuth, createBloodRequest);
router.get("/blood-requests", requireAuth, getMyRequests);
router.get("/matching-requests", requireAuth, getMatchingRequests);
router.patch("/availability", requireAuth, setAvailability);
router.get("/notifications", requireAuth, getNotifications);
router.patch(
  "/notifications/:notificationId/read",
  requireAuth,
  markNotificationRead,
);

export default router;
