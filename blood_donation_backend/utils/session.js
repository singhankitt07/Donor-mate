import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "donor_mate_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

const getSecret = () => {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  return secret;
};

export const isSessionConfigured = () => {
  const secret = process.env.SESSION_SECRET;
  return typeof secret === "string" && secret.length >= 32;
};

const sign = (value) =>
  createHmac("sha256", getSecret()).update(value).digest("base64url");

export const createSession = (user) => {
  const payload = Buffer.from(
    JSON.stringify({
      id: user._id,
      email: user.email,
      userType: user.userType,
      exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
    }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
};

export const readSession = (token) => {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (
      typeof session.id !== "string" ||
      typeof session.email !== "string" ||
      !Number.isInteger(session.exp) ||
      session.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
};

export const sessionCookie = (token, secure = process.env.NODE_ENV === "production") =>
  `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=${secure ? "None" : "Lax"}; Max-Age=${SESSION_SECONDS}${secure ? "; Secure" : ""}`;

export const expiredSessionCookie = (secure = process.env.NODE_ENV === "production") =>
  `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=${secure ? "None" : "Lax"}; Max-Age=0${secure ? "; Secure" : ""}`;

export const isAdminEmail = (email) =>
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
