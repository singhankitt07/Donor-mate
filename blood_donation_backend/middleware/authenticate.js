import {
  isAdminEmail,
  isSessionConfigured,
  readSession,
  SESSION_COOKIE,
} from "../utils/session.js";
import { getPool } from "../config/db.js";

const cookieValue = (header = "", name) => {
  const prefix = `${name}=`;
  const cookie = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(prefix.length));
  } catch {
    return null;
  }
};

const isAllowedOrigin = (origin) =>
  (process.env.WEB_ORIGINS ?? "http://localhost:3001")
    .split(",")
    .map((value) => value.trim())
    .includes(origin);

export const requireAllowedOrigin = (req, res, next) => {
  if (
    !["POST", "PATCH", "PUT", "DELETE"].includes(req.method) ||
    (req.headers.origin && isAllowedOrigin(req.headers.origin))
  ) {
    return next();
  }
  return res.status(403).json({ message: "Request origin is not allowed." });
};

const authenticate = async (req, res, next) => {
  if (
    ["POST", "PATCH", "PUT", "DELETE"].includes(req.method) &&
    (!req.headers.origin || !isAllowedOrigin(req.headers.origin))
  ) {
    return res.status(403).json({ message: "Request origin is not allowed." });
  }
  const token = cookieValue(req.headers.cookie, SESSION_COOKIE);
  if (token && !isSessionConfigured()) {
    return res.status(503).json({ message: "Account sign-in is not configured yet." });
  }
  const session = readSession(token);
  if (!session) {
    return res.status(401).json({ message: "Please log in to continue." });
  }
  try {
    const { rows } = await getPool().query(
      "SELECT email, user_type, status FROM users WHERE id = $1",
      [session.id],
    );
    const user = rows[0];
    if (!user || user.status === "suspended") {
      return res.status(401).json({ message: "Please log in to continue." });
    }
    req.user = {
      ...session,
      email: user.email,
      userType: user.user_type,
      status: user.status,
      isAdmin: isAdminEmail(user.email),
    };
    return next();
  } catch (error) {
    console.error("Session verification failed:", error.message);
    return res.status(503).json({ message: "Account service is temporarily unavailable." });
  }
};

export const requireAuth = authenticate;

export const requireAdmin = (req, res, next) =>
  authenticate(req, res, () => {
    if (!isAdminEmail(req.user.email)) {
      return res.status(403).json({ message: "Administrator access is required." });
    }
    return next();
  });
