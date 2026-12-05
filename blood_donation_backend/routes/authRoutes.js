import express from "express";
import {
  getCurrentUser,
  getUserById,
  login,
  logout,
  deleteAccount,
  signup,
  updateProfile,
} from "../controllers/authController.js";
import {
  requireAllowedOrigin,
  requireAuth,
} from "../middleware/authenticate.js";
import { authenticationLimiter, writeLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post("/signup", requireAllowedOrigin, authenticationLimiter, signup);
router.post("/login", requireAllowedOrigin, authenticationLimiter, login);
router.post("/logout", requireAuth, writeLimiter, logout);
router.get("/me", requireAuth, getCurrentUser);
router.patch("/me/profile", requireAuth, writeLimiter, updateProfile);
router.delete("/me", requireAuth, writeLimiter, deleteAccount);
router.get("/getuser/:userId", requireAuth, getUserById);

export default router;
