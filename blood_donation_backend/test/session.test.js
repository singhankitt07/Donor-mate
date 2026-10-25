import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSession,
  readSession,
  sessionCookie,
} from "../utils/session.js";

test("session tokens are signed, verifiable, and stored in HttpOnly cookies", () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "test-session-secret-that-is-at-least-32-characters";
  try {
    const token = createSession({
      _id: "user-123",
      email: "donor@example.in",
      userType: "Donor",
    });
    const session = readSession(token);
    assert.equal(session.id, "user-123");
    assert.equal(session.email, "donor@example.in");
    assert.equal(session.userType, "Donor");

    const [payload, signature] = token.split(".");
    const alteredSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    assert.equal(readSession(`${payload}.${alteredSignature}`), null);
    assert.match(sessionCookie(token, true), /HttpOnly/);
    assert.match(sessionCookie(token, true), /SameSite=None/);
    assert.match(sessionCookie(token, true), /Secure/);
  } finally {
    if (previousSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = previousSecret;
    }
  }
});
