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

const router = express.Router();

router.post("/signup", requireAllowedOrigin, signup);
router.post("/login", requireAllowedOrigin, login);
router.post("/logout", requireAuth, logout);
router.get("/me", requireAuth, getCurrentUser);
router.patch("/me/profile", requireAuth, updateProfile);
router.delete("/me", requireAuth, deleteAccount);
router.get("/getuser/:userId", requireAuth, getUserById);

export default router;
