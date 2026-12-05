import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import app from "../app.js";

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(() => server.close());

test("account and donor endpoints require a session", async () => {
  const endpoints = [
    ["/api/auth/me", "GET"],
    ["/api/auth/me/profile", "PATCH"],
    ["/api/home/blood-requests", "POST"],
    ["/api/home/blood-requests/responses", "GET"],
    ["/api/home/blood-requests/request-1/responses", "POST"],
    ["/api/home/blood-requests/request-1/responses/response-1", "PATCH"],
    ["/api/home/blood-requests/request-1/status", "PATCH"],
    ["/api/home/blood-requests/request-1/report", "POST"],
    ["/api/home/availability", "PATCH"],
    ["/api/admin/overview", "GET"],
    ["/api/admin/reports/report-1/status", "PATCH"],
    ["/api/admin/chat-reports/report-1", "PATCH"],
    ["/api/admin/support/conversation-1", "PATCH"],
    ["/api/chat/users?q=local", "GET"],
    ["/api/chat/users/user-1/report", "POST"],
    ["/api/chat/profile", "GET"],
    ["/api/chat/profile/avatar", "POST"],
    ["/api/chat/users/user-1/avatar", "GET"],
    ["/api/chat/statuses", "GET"],
    ["/api/chat/statuses", "POST"],
    ["/api/chat/statuses/status-1/media", "GET"],
    ["/api/chat/statuses/status-1", "DELETE"],
    ["/api/chat/blocks", "GET"],
    ["/api/chat/blocks", "POST"],
    ["/api/chat/blocks/user-1", "DELETE"],
    ["/api/chat/conversations", "GET"],
    ["/api/chat/conversations", "POST"],
    ["/api/chat/support", "POST"],
    ["/api/chat/realtime-token", "GET"],
    ["/api/chat/realtime/connections", "POST"],
    ["/api/chat/realtime/connections/connection-1", "PATCH"],
    ["/api/chat/realtime/connections/connection-1", "DELETE"],
    ["/api/chat/conversations/community/messages", "GET"],
    ["/api/chat/conversations/community/messages", "POST"],
    ["/api/chat/messages/receipts/read", "POST"],
    ["/api/chat/messages/message-1", "DELETE"],
    ["/api/chat/messages/message-1/report", "POST"],
  ];
  for (const [path, method] of endpoints) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
      },
      body: method === "GET" ? undefined : "{}",
    });
    assert.equal(response.status, 401, `${method} ${path} should require a session`);
  }
});

test("donor search rejects invalid blood groups before querying the database", async () => {
  const response = await fetch(`${baseUrl}/api/home/default-donors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bloodGroup: "not-a-group" }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { message: "Choose a valid blood group." });
});

test("donor search rejects coordinates outside India", async () => {
  const response = await fetch(`${baseUrl}/api/home/default-donors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bloodGroup: "O+", lat: 40, lng: -74, distance: 25 }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { message: "Search location must be within India." });
});

test("donor search requires an Indian state even when location is shared", async () => {
  const response = await fetch(`${baseUrl}/api/home/default-donors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bloodGroup: "O+", lat: 19.07, lng: 72.87, distance: 25 }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    message: "Choose a valid Indian state or union territory.",
  });
});

test("registration rejects accounts outside the supported India region", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3001",
    },
    body: JSON.stringify({
      name: "Example User",
      email: "person@example.com",
      phone: "9876543210",
      password: "correct-horse-battery",
      userType: "Patient",
      city: "Toronto",
      state: "Ontario",
      postalCode: "123456",
      country: "Canada",
      termsCondations: true,
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /India-based/);
});

test("donor registration requires valid opt-in coordinates", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3001",
    },
    body: JSON.stringify({
      name: "Example Donor",
      email: "donor@example.in",
      phone: "9876543210",
      password: "correct-horse-battery",
      userType: "Donor",
      bloodGroup: "O+",
      city: "Mumbai",
      state: "Maharashtra",
      postalCode: "400001",
      country: "India",
      termsCondations: true,
      locationShared: true,
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /India-based/);
});

test("login rejects untrusted browser origins", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://untrusted.example",
    },
    body: JSON.stringify({ email: "person@example.in", password: "password" }),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { message: "Request origin is not allowed." });
});

test("login rejects missing credentials before accessing the database", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3001",
    },
    body: JSON.stringify({ email: "", password: "" }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { message: "Email and password are required" });
});
