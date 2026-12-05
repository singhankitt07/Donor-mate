import { rateLimit } from "express-rate-limit";

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT ?? 300),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many requests. Please wait a moment and try again." },
});

export const authenticationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT ?? 20),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: "Too many sign-in attempts. Please wait before trying again." },
});

export const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.WRITE_RATE_LIMIT ?? 60),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many updates. Please wait a moment and try again." },
});
