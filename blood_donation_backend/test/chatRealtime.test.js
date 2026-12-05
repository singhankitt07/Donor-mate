import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ChatRealtimeConfigurationError,
  createChatRealtimeTokenRequest,
} from "../services/chatRealtime.js";

test("Ably token requests are limited to the member's update channel and community", async () => {
  const previousKey = process.env.ABLY_API_KEY;
  process.env.ABLY_API_KEY = "testApp.key:secret";
  try {
    const request = await createChatRealtimeTokenRequest("member-123");
    assert.equal(request.clientId, "member-123");
    assert.deepEqual(JSON.parse(request.capability), {
      "chat:user:member-123": ["subscribe"],
      "chat:community": ["subscribe"],
    });
  } finally {
    if (previousKey === undefined) delete process.env.ABLY_API_KEY;
    else process.env.ABLY_API_KEY = previousKey;
  }
});

test("administrator Ably tokens can also subscribe to the support inbox channel", async () => {
  const previousKey = process.env.ABLY_API_KEY;
  process.env.ABLY_API_KEY = "testApp.key:secret";
  try {
    const request = await createChatRealtimeTokenRequest("admin-123", true);
    assert.deepEqual(JSON.parse(request.capability), {
      "chat:user:admin-123": ["subscribe"],
      "chat:community": ["subscribe"],
      "chat:admins": ["subscribe"],
    });
  } finally {
    if (previousKey === undefined) delete process.env.ABLY_API_KEY;
    else process.env.ABLY_API_KEY = previousKey;
  }
});

test("Ably token requests fail explicitly when the API key is missing", async () => {
  const previousKey = process.env.ABLY_API_KEY;
  delete process.env.ABLY_API_KEY;
  try {
    await assert.rejects(
      createChatRealtimeTokenRequest("member-123"),
      ChatRealtimeConfigurationError,
    );
  } finally {
    if (previousKey !== undefined) process.env.ABLY_API_KEY = previousKey;
  }
});
