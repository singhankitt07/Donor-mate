import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import app from "../app.js";
import { connectDB, getPool } from "../config/db.js";
import { startChatEventListener, stopChatEventListener } from "../services/chatEvents.js";

const enabled = process.env.RUN_DB_WORKFLOW_TESTS === "true";

if (!enabled) {
  test("database-backed workflow (enable with RUN_DB_WORKFLOW_TESTS=true)", {
    skip: "Set RUN_DB_WORKFLOW_TESTS=true when using the isolated local PostgreSQL database.",
  }, () => {});
} else {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const patientEmail = `patient-${suffix}@example.in`;
  const donorEmail = `donor-${suffix}@example.in`;
  const adminEmail = "local-admin@example.in";
  const accountIds = [];
  const requestIds = [];
  let server;
  let baseUrl;
  let adminId;

  const call = async (path, { method = "GET", body, cookie } = {}) => {
    const headers = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") headers.origin = "http://localhost:3001";
    if (cookie) headers.cookie = cookie;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { response, data: await response.json() };
  };

  const register = async (name, email, phone, userType, bloodGroup) => {
    const { response, data } = await call("/api/auth/signup", {
      method: "POST",
      body: {
        name,
        email,
        phone,
        password: "local-workflow-password",
        userType,
        bloodGroup,
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "400001",
        country: "India",
        termsCondations: true,
      },
    });
    assert.equal(response.status, 201, JSON.stringify(data));
    accountIds.push(data.user._id);
    return data.user._id;
  };

  const login = async (email) => {
    const { response, data } = await call("/api/auth/login", {
      method: "POST",
      body: { email, password: "local-workflow-password" },
    });
    assert.equal(response.status, 200, JSON.stringify(data));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie, "login should set a session cookie");
    return cookie;
  };

  const futureIndiaDateTime = () => {
    const future = new Date(Date.now() + 15 * 60 * 1000);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(future);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return {
      date: `${values.year}-${values.month}-${values.day}`,
      time: `${values.hour}:${values.minute}`,
    };
  };

  before(async () => {
    assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1",
      "database workflow tests must only run against local PostgreSQL");
    await connectDB();
    await startChatEventListener();
    await getPool().query("DELETE FROM users WHERE email = $1", [adminEmail]);
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await stopChatEventListener();
    if (requestIds.length) {
      await getPool().query("DELETE FROM blood_requests WHERE id = ANY($1::text[])", [requestIds]);
    }
    if (accountIds.length) {
      await getPool().query("DELETE FROM users WHERE id = ANY($1::text[])", [accountIds]);
    }
    if (adminId) await getPool().query("DELETE FROM users WHERE id = $1", [adminId]);
    await getPool().end();
  });

  test("request, donor response, private contact, expiry, and safety review", async () => {
    const requesterId = await register("Local Patient", patientEmail, "9876543211", "Patient");
    const donorId = await register("Local Donor", donorEmail, "9876543210", "Donor", "O-");
    adminId = await register("Local Admin", adminEmail, "9876543212", "Patient");

    await getPool().query(
      "UPDATE users SET status = 'active' WHERE id = $1",
      [donorId],
    );
    const requesterCookie = await login(patientEmail);
    const donorCookie = await login(donorEmail);
    const adminCookie = await login(adminEmail);

    const availability = await call("/api/home/availability", {
      method: "PATCH",
      cookie: donorCookie,
      body: {
        available: true,
        locationShared: true,
        lat: 19.07,
        lng: 72.87,
      },
    });
    assert.equal(availability.response.status, 200, JSON.stringify(availability.data));

    const requestedAt = futureIndiaDateTime();
    const requestBody = {
      patientName: "Local Patient",
      phone: "9876543211",
      units: 1,
      ...requestedAt,
      bloodGroup: "O-",
      city: "Mumbai",
      state: "Maharashtra",
      postalCode: "400001",
      shareContact: true,
    };
    const created = await call("/api/home/blood-requests", {
      method: "POST",
      cookie: requesterCookie,
      body: requestBody,
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.data));
    const requestId = created.data.request.id;
    requestIds.push(requestId);

    const matches = await call("/api/home/matching-requests", { cookie: donorCookie });
    assert.equal(matches.response.status, 200, JSON.stringify(matches.data));
    const donorView = matches.data.requests.find((request) => request.id === requestId);
    assert.ok(donorView, "compatible request should appear for an available donor");
    assert.equal("phone" in donorView, false);
    assert.equal("postalCode" in donorView, false);
    assert.equal(donorView.patientName, "Local");

    const responseAdded = await call(`/api/home/blood-requests/${requestId}/responses`, {
      method: "POST",
      cookie: donorCookie,
    });
    assert.equal(responseAdded.response.status, 201, JSON.stringify(responseAdded.data));

    const pendingResponses = await call("/api/home/blood-requests/responses", {
      cookie: requesterCookie,
    });
    const pendingResponse = pendingResponses.data.responses.find((response) => response.requestId === requestId);
    assert.equal(pendingResponse.status, "interested");
    assert.equal(pendingResponse.donorPhone, null);

    const accepted = await call(
      `/api/home/blood-requests/${requestId}/responses/${pendingResponse.id}`,
      { method: "PATCH", cookie: requesterCookie, body: { status: "accepted" } },
    );
    assert.equal(accepted.response.status, 200, JSON.stringify(accepted.data));
    const acceptedResponses = await call("/api/home/blood-requests/responses", {
      cookie: requesterCookie,
    });
    assert.equal(
      acceptedResponses.data.responses.find((response) => response.requestId === requestId).donorPhone,
      "9876543210",
    );

    await getPool().query(
      "UPDATE users SET availability_confirmed_at = NOW() - INTERVAL '31 days' WHERE id = $1",
      [donorId],
    );
    const staleMatches = await call("/api/home/matching-requests", { cookie: donorCookie });
    assert.deepEqual(staleMatches.data.requests, []);

    const fulfilled = await call(`/api/home/blood-requests/${requestId}/status`, {
      method: "PATCH",
      cookie: requesterCookie,
      body: { status: "fulfilled" },
    });
    assert.equal(fulfilled.response.status, 200, JSON.stringify(fulfilled.data));

    const secondRequest = await call("/api/home/blood-requests", {
      method: "POST",
      cookie: requesterCookie,
      body: requestBody,
    });
    assert.equal(secondRequest.response.status, 201, JSON.stringify(secondRequest.data));
    const expiredId = secondRequest.data.request.id;
    requestIds.push(expiredId);
    await getPool().query(
      `UPDATE blood_requests
       SET expires_at = NOW() AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 minute'
       WHERE id = $1`,
      [expiredId],
    );
    const ownRequests = await call("/api/home/blood-requests", { cookie: requesterCookie });
    assert.equal(ownRequests.data.requests.find((request) => request.id === expiredId).status, "expired");

    const report = await call(`/api/home/blood-requests/${expiredId}/report`, {
      method: "POST",
      cookie: donorCookie,
      body: { details: "Please review this local test report." },
    });
    assert.equal(report.response.status, 201, JSON.stringify(report.data));
    const reports = await call("/api/admin/overview", { cookie: adminCookie });
    const pendingReport = reports.data.safetyReports.find((item) => item.request_id === expiredId);
    assert.ok(pendingReport, "administrator should see the submitted safety report");
    const reviewed = await call(`/api/admin/reports/${pendingReport.id}/status`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "reviewed" },
    });
    assert.equal(reviewed.response.status, 200, JSON.stringify(reviewed.data));

    const impact = await call("/api/home/impact");
    assert.equal(impact.response.status, 200);
    assert.ok(impact.data.impact.fulfilled_requests > 0);
    const donorNotifications = await call("/api/home/notifications", { cookie: donorCookie });
    assert.ok(donorNotifications.data.notifications.some((item) => item.title === "Blood request closed"));

    const conversationList = await call("/api/chat/conversations", { cookie: requesterCookie });
    assert.equal(conversationList.response.status, 200, JSON.stringify(conversationList.data));
    assert.ok(conversationList.data.conversations.some((item) => item.id === "community"));
    const supportStart = await call("/api/chat/support", {
      method: "POST",
      cookie: requesterCookie,
    });
    assert.equal(supportStart.response.status, 200, JSON.stringify(supportStart.data));
    const supportRepeat = await call("/api/chat/support", {
      method: "POST",
      cookie: requesterCookie,
    });
    assert.equal(supportRepeat.data.conversationId, supportStart.data.conversationId);
    const donorSupport = await call("/api/chat/support", {
      method: "POST",
      cookie: donorCookie,
    });
    assert.equal(donorSupport.response.status, 200, JSON.stringify(donorSupport.data));
    assert.notEqual(donorSupport.data.conversationId, supportStart.data.conversationId);
    const nonAdminResolve = await call(
      `/api/admin/support/${supportStart.data.conversationId}`,
      { method: "PATCH", cookie: donorCookie, body: { status: "resolved" } },
    );
    assert.equal(nonAdminResolve.response.status, 403);
    const privateSupport = await call(
      `/api/chat/conversations/${supportStart.data.conversationId}/messages`,
      { cookie: donorCookie },
    );
    assert.equal(privateSupport.response.status, 404);
    const adminSupportConversations = await call("/api/chat/conversations", {
      cookie: adminCookie,
    });
    assert.ok(adminSupportConversations.data.conversations.some(
      (item) => item.id === supportStart.data.conversationId,
    ));
    const requesterSupportConversations = await call("/api/chat/conversations", {
      cookie: requesterCookie,
    });
    assert.ok(requesterSupportConversations.data.conversations.some(
      (item) => item.id === supportStart.data.conversationId,
    ));
    assert.ok(!requesterSupportConversations.data.conversations.some(
      (item) => item.id === donorSupport.data.conversationId,
    ));
    const supportMessage = await call(
      `/api/chat/conversations/${supportStart.data.conversationId}/messages`,
      { method: "POST", cookie: requesterCookie, body: { body: "I need help with my account." } },
    );
    assert.equal(supportMessage.response.status, 201, JSON.stringify(supportMessage.data));
    const adminSupportReply = await call(
      `/api/chat/conversations/${supportStart.data.conversationId}/messages`,
      { method: "POST", cookie: adminCookie, body: { body: "We can help with that." } },
    );
    assert.equal(adminSupportReply.response.status, 201, JSON.stringify(adminSupportReply.data));
    assert.equal(adminSupportReply.data.message.recipient_count, 1);
    const supportQueue = await call("/api/admin/overview", { cookie: adminCookie });
    assert.ok(supportQueue.data.supportThreads.some(
      (item) => item.id === supportStart.data.conversationId,
    ));
    const resolvedSupport = await call(
      `/api/admin/support/${supportStart.data.conversationId}`,
      { method: "PATCH", cookie: adminCookie, body: { status: "resolved" } },
    );
    assert.equal(resolvedSupport.response.status, 200, JSON.stringify(resolvedSupport.data));
    const invalidSupportStatus = await call(
      `/api/admin/support/${supportStart.data.conversationId}`,
      { method: "PATCH", cookie: adminCookie, body: { status: "closed" } },
    );
    assert.equal(invalidSupportStatus.response.status, 400);
    const rejectedResolvedMessage = await call(
      `/api/chat/conversations/${supportStart.data.conversationId}/messages`,
      { method: "POST", cookie: requesterCookie, body: { body: "Follow-up after resolution." } },
    );
    assert.equal(rejectedResolvedMessage.response.status, 409);
    const reopenedSupport = await call("/api/chat/support", {
      method: "POST",
      cookie: requesterCookie,
    });
    assert.equal(reopenedSupport.data.conversationId, supportStart.data.conversationId);
    assert.equal(reopenedSupport.data.supportStatus, "open");
    const defaultChatPreferences = await call("/api/chat/preferences", { cookie: requesterCookie });
    assert.equal(defaultChatPreferences.data.theme, "rose");
    assert.equal(defaultChatPreferences.data.readReceiptsEnabled, true);
    assert.equal(defaultChatPreferences.data.appearanceMode, "system");
    assert.equal(defaultChatPreferences.data.showOnline, true);
    const storageUsage = await call("/api/chat/storage", { cookie: requesterCookie });
    assert.equal(storageUsage.response.status, 200, JSON.stringify(storageUsage.data));
    assert.equal(typeof storageUsage.data.storageBytes, "number");
    const updatedChatTheme = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { theme: "ocean" },
    });
    assert.equal(updatedChatTheme.response.status, 200, JSON.stringify(updatedChatTheme.data));
    const persistedChatTheme = await call("/api/chat/preferences", { cookie: requesterCookie });
    assert.equal(persistedChatTheme.data.theme, "ocean");
    const savedAppearance = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { appearanceMode: "dark", readReceiptsEnabled: false },
    });
    assert.equal(savedAppearance.response.status, 200);
    const persistedAppearance = await call("/api/chat/preferences", { cookie: requesterCookie });
    assert.equal(persistedAppearance.data.appearanceMode, "dark");
    assert.equal(persistedAppearance.data.readReceiptsEnabled, false);
    const restoredReadReceipts = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { readReceiptsEnabled: true },
    });
    assert.equal(restoredReadReceipts.response.status, 200);
    const invalidChatTheme = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { theme: "wallpaper-url" },
    });
    assert.equal(invalidChatTheme.response.status, 400);
    const savedChatSettings = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: {
        showOnline: false,
        settings: {
          about: "Local workflow member",
          fontSize: "large",
          enterIsSend: false,
        },
      },
    });
    assert.equal(savedChatSettings.response.status, 200);
    const persistedChatSettings = await call("/api/chat/preferences", { cookie: requesterCookie });
    assert.equal(persistedChatSettings.data.showOnline, false);
    assert.equal(persistedChatSettings.data.settings.about, "Local workflow member");
    assert.equal(persistedChatSettings.data.settings.fontSize, "large");
    assert.equal(persistedChatSettings.data.settings.enterIsSend, false);
    const invalidChatSettings = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { settings: { arbitraryKey: true } },
    });
    assert.equal(invalidChatSettings.response.status, 400);
    const restoredPresence = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: requesterCookie,
      body: { showOnline: true },
    });
    assert.equal(restoredPresence.response.status, 200);
    const memberSearch = await call("/api/chat/users?q=Local%20Donor", { cookie: requesterCookie });
    assert.equal(memberSearch.response.status, 200, JSON.stringify(memberSearch.data));
    assert.equal(memberSearch.data.users[0].id, donorId);
    assert.equal("email" in memberSearch.data.users[0], false);

    const direct = await call("/api/chat/conversations", {
      method: "POST",
      cookie: requesterCookie,
      body: { userId: donorId },
    });
    assert.equal(direct.response.status, 200, JSON.stringify(direct.data));
    const group = await call("/api/chat/groups", {
      method: "POST",
      cookie: requesterCookie,
      body: {
        name: "Local workflow group",
        description: "A private group for the test.",
        icon: "🩸",
        memberIds: [donorId],
      },
    });
    assert.equal(group.response.status, 201, JSON.stringify(group.data));
    const groupMembers = await call("/api/chat/conversations", { cookie: donorCookie });
    assert.ok(groupMembers.data.conversations.some((item) => item.id === group.data.conversationId));
    const nonMemberGroup = await call(
      `/api/chat/conversations/${group.data.conversationId}/messages`,
      { cookie: adminCookie },
    );
    assert.equal(nonMemberGroup.response.status, 404);
    const groupMessage = await call(
      `/api/chat/conversations/${group.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { body: "Private group message." },
      },
    );
    assert.equal(groupMessage.response.status, 201, JSON.stringify(groupMessage.data));
    assert.equal(groupMessage.data.message.recipient_count, 1);
    const community = await call("/api/chat/communities", {
      method: "POST",
      cookie: requesterCookie,
      body: { name: "Open community", description: "Visible to all members.", icon: "🌱" },
    });
    assert.equal(community.response.status, 201, JSON.stringify(community.data));
    const openCommunity = await call(
      `/api/chat/conversations/${community.data.conversationId}/messages`,
      { cookie: adminCookie },
    );
    assert.equal(openCommunity.response.status, 200, JSON.stringify(openCommunity.data));
    const requesterHeartbeat = await call("/api/chat/presence", {
      method: "POST",
      cookie: requesterCookie,
      body: {},
    });
    assert.equal(requesterHeartbeat.response.status, 200, JSON.stringify(requesterHeartbeat.data));
    const donorHeartbeat = await call("/api/chat/presence", {
      method: "POST",
      cookie: donorCookie,
      body: {},
    });
    assert.equal(donorHeartbeat.response.status, 200, JSON.stringify(donorHeartbeat.data));
    const directPresence = await call("/api/chat/presence", {
      method: "POST",
      cookie: requesterCookie,
      body: { conversationId: direct.data.conversationId, typing: false },
    });
    assert.equal(directPresence.response.status, 200, JSON.stringify(directPresence.data));
    assert.equal(directPresence.data.otherOnline, true);
    assert.ok(directPresence.data.otherLastSeenAt);
    assert.equal(typeof directPresence.data.onlineCount, "number");
    const invalidGlobalTyping = await call("/api/chat/presence", {
      method: "POST",
      cookie: requesterCookie,
      body: { typing: true },
    });
    assert.equal(invalidGlobalTyping.response.status, 400);
    const unsupportedAttachment = new FormData();
    unsupportedAttachment.set("body", "Invalid attachment test");
    unsupportedAttachment.set(
      "attachment",
      new Blob(["not an image"], { type: "text/plain" }),
      "notes.txt",
    );
    const unsupportedAttachmentResponse = await fetch(
      `${baseUrl}/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        headers: {
          cookie: requesterCookie,
          origin: "http://localhost:3001",
        },
        body: unsupportedAttachment,
      },
    );
    assert.equal(unsupportedAttachmentResponse.status, 415);

    const voiceNote = new FormData();
    voiceNote.set("body", "Voice note MIME type check");
    voiceNote.set(
      "attachment",
      new Blob(["voice note"], { type: "audio/webm;codecs=opus" }),
      "voice-note.webm",
    );
    const voiceNoteResponse = await fetch(
      `${baseUrl}/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        headers: {
          cookie: requesterCookie,
          origin: "http://localhost:3001",
        },
        body: voiceNote,
      },
    );
    assert.equal(voiceNoteResponse.status, 503);

    const liveResponse = await fetch(`${baseUrl}/api/chat/events`, {
      headers: { cookie: donorCookie },
    });
    assert.equal(liveResponse.status, 200);
    assert.match(liveResponse.headers.get("content-type") ?? "", /text\/event-stream/);
    const liveReader = liveResponse.body.getReader();
    const eventDecoder = new TextDecoder();
    let eventBuffer = "";
    const readLiveEvent = async () => {
      while (!eventBuffer.includes("\n\n")) {
        const { done, value } = await liveReader.read();
        assert.equal(done, false, "live stream should remain open");
        eventBuffer += eventDecoder.decode(value, { stream: true });
      }
      const delimiter = eventBuffer.indexOf("\n\n");
      const event = eventBuffer.slice(0, delimiter);
      eventBuffer = eventBuffer.slice(delimiter + 2);
      return event;
    };
    assert.match(await readLiveEvent(), /event: ready/);

    const directMessage = await call(`/api/chat/conversations/${direct.data.conversationId}/messages`, {
      method: "POST",
      cookie: requesterCookie,
      body: { body: "Hello from the private chat test." },
    });
    assert.equal(directMessage.response.status, 201, JSON.stringify(directMessage.data));
    assert.equal(directMessage.data.message.delivery_status, "delivered");
    assert.equal(directMessage.data.message.recipient_count, 1);
    assert.equal(directMessage.data.message.delivered_count, 1);
    assert.match(await readLiveEvent(), /event: message/);
    await liveReader.cancel();
    const previousVercel = process.env.VERCEL;
    process.env.VERCEL = "1";
    try {
      const serverlessEventsResponse = await fetch(`${baseUrl}/api/chat/events`, {
        headers: { cookie: donorCookie },
      });
      assert.equal(serverlessEventsResponse.status, 204);
    } finally {
      if (previousVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = previousVercel;
    }
    assert.equal(directMessage.data.message.sender_name, "Local Patient");
    const firstReaction = await call(
      `/api/chat/messages/${directMessage.data.message.id}/reactions`,
      { method: "POST", cookie: donorCookie, body: { emoji: "🙏" } },
    );
    assert.equal(firstReaction.response.status, 200, JSON.stringify(firstReaction.data));
    const reactedMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    assert.deepEqual(reactedMessages.data.messages[0].reactions, [
      { emoji: "🙏", count: 1, reactedByMe: false },
    ]);
    const invalidReaction = await call(
      `/api/chat/messages/${directMessage.data.message.id}/reactions`,
      { method: "POST", cookie: donorCookie, body: { emoji: "💀" } },
    );
    assert.equal(invalidReaction.response.status, 400);
    const removedReaction = await call(
      `/api/chat/messages/${directMessage.data.message.id}/reactions`,
      { method: "POST", cookie: donorCookie, body: { emoji: "🙏" } },
    );
    assert.equal(removedReaction.response.status, 200);
    const unreactedMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    assert.deepEqual(unreactedMessages.data.messages[0].reactions, []);
    const emptyIncrementalMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages?after=${encodeURIComponent(directMessage.data.message.id)}`,
      { cookie: requesterCookie },
    );
    assert.deepEqual(emptyIncrementalMessages.data.messages, []);
    assert.equal(emptyIncrementalMessages.data.latestMessageId, directMessage.data.message.id);
    const followUpMessage = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: donorCookie,
        body: { body: "Quick cursor follow-up." },
      },
    );
    assert.equal(followUpMessage.response.status, 201, JSON.stringify(followUpMessage.data));
    const incrementalMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages?after=${encodeURIComponent(directMessage.data.message.id)}`,
      { cookie: requesterCookie },
    );
    assert.deepEqual(
      incrementalMessages.data.messages.map((message) => message.id),
      [followUpMessage.data.message.id],
    );
    assert.equal(incrementalMessages.data.latestMessageId, followUpMessage.data.message.id);
    const olderMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages?before=${encodeURIComponent(followUpMessage.data.message.id)}`,
      { cookie: requesterCookie },
    );
    assert.deepEqual(
      olderMessages.data.messages.map((message) => message.id),
      [directMessage.data.message.id],
    );
    assert.equal(olderMessages.data.hasMore, false);
    const invalidCursorMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages?after=missing-message`,
      { cookie: requesterCookie },
    );
    assert.equal(invalidCursorMessages.response.status, 200);
    assert.equal(invalidCursorMessages.data.messages.length, 2);
    const donorUnread = await call("/api/chat/conversations", { cookie: donorCookie });
    assert.ok(
      donorUnread.data.conversations.find((item) => item.id === direct.data.conversationId).unreadCount > 0,
      "incoming messages should increase the unread count",
    );
    const donorDirectMessages = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: donorCookie },
    );
    assert.equal(donorDirectMessages.data.messages[0].body, "Hello from the private chat test.");
    const requesterReceipt = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    const unreadReceipt = requesterReceipt.data.messages.find(
      (message) => message.id === directMessage.data.message.id,
    );
    assert.equal(unreadReceipt.delivery_status, "delivered");
    assert.equal(unreadReceipt.read_count, 0, "fetching a conversation alone must not mark every message read");
    const senderEventsController = new AbortController();
    const senderEventsResponse = await fetch(`${baseUrl}/api/chat/events`, {
      headers: { cookie: requesterCookie },
      signal: senderEventsController.signal,
    });
    assert.equal(senderEventsResponse.status, 200);
    const senderEventsReader = senderEventsResponse.body.getReader();
    const senderEventsDecoder = new TextDecoder();
    let senderEventBuffer = "";
    const readSenderEvent = async () => {
      while (!senderEventBuffer.includes("\n\n")) {
        const { done, value } = await senderEventsReader.read();
        assert.equal(done, false, "sender live stream should remain open");
        senderEventBuffer += senderEventsDecoder.decode(value, { stream: true });
      }
      const delimiter = senderEventBuffer.indexOf("\n\n");
      const event = senderEventBuffer.slice(0, delimiter);
      senderEventBuffer = senderEventBuffer.slice(delimiter + 2);
      return event;
    };
    assert.match(await readSenderEvent(), /event: ready/);
    const senderReadUpdate = readSenderEvent();
    let readEventTimeout;
    const readEventWithinOneSecond = Promise.race([
      senderReadUpdate,
      new Promise((_, reject) => {
        readEventTimeout = setTimeout(
          () => reject(new Error("Read receipt SSE update exceeded 1 second.")),
          1000,
        );
      }),
    ]).finally(() => clearTimeout(readEventTimeout));
    const readStartedAt = Date.now();
    const readDirectMessages = await call("/api/chat/messages/receipts/read", {
      method: "POST",
      cookie: donorCookie,
      body: {
        messageIds: donorDirectMessages.data.messages
          .filter((message) => message.sender_id !== donorId)
          .map((message) => message.id),
      },
    });
    assert.equal(readDirectMessages.response.status, 200, JSON.stringify(readDirectMessages.data));
    const readEvent = await readEventWithinOneSecond;
    assert.ok(Date.now() - readStartedAt < 1000, "read receipt SSE update should arrive within one second");
    assert.match(readEvent, /event: message/);
    await senderEventsReader.cancel();
    senderEventsController.abort();
    const donorRead = await call("/api/chat/conversations", { cookie: donorCookie });
    const readMarker = await getPool().query(
      "SELECT last_read_at FROM chat_conversation_reads WHERE conversation_id = $1 AND user_id = $2",
      [direct.data.conversationId, donorId],
    );
    const unreadDirect = donorRead.data.conversations.find(
      (item) => item.id === direct.data.conversationId,
    );
    assert.equal(
      unreadDirect.unreadCount,
      0,
      JSON.stringify({ unread: unreadDirect, readAt: readMarker.rows[0]?.last_read_at }),
    );
    const requesterReadReceipt = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    assert.equal(
      requesterReadReceipt.data.messages.find((message) => message.id === directMessage.data.message.id).read_count,
      1,
      "the sender should see a read receipt after the recipient marks a visible message read",
    );
    assert.equal(
      requesterReadReceipt.data.messages.find((message) => message.id === directMessage.data.message.id).delivery_status,
      "read",
    );
    const disabledReadReceipts = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: donorCookie,
      body: { readReceiptsEnabled: false },
    });
    assert.equal(disabledReadReceipts.response.status, 200);
    const hiddenHistoricalReceipt = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    const hiddenHistoricalMessage = hiddenHistoricalReceipt.data.messages.find(
      (message) => message.id === directMessage.data.message.id,
    );
    assert.equal(hiddenHistoricalMessage.read_count, 0);
    assert.equal(hiddenHistoricalMessage.delivery_status, "delivered");
    const privacyMessage = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { body: "This message should not show a read receipt." },
      },
    );
    assert.equal(privacyMessage.response.status, 201);
    const privacyReadAttempt = await call("/api/chat/messages/receipts/read", {
      method: "POST",
      cookie: donorCookie,
      body: { messageIds: [privacyMessage.data.message.id] },
    });
    assert.equal(privacyReadAttempt.data.updatedCount, 0);
    const privacyReceipt = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    assert.equal(
      privacyReceipt.data.messages.find((message) => message.id === privacyMessage.data.message.id).read_count,
      0,
    );
    const enabledReadReceipts = await call("/api/chat/preferences", {
      method: "PATCH",
      cookie: donorCookie,
      body: { readReceiptsEnabled: true },
    });
    assert.equal(enabledReadReceipts.response.status, 200);

    const offlineMessage = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { body: "This message waits until the recipient reconnects." },
      },
    );
    assert.equal(offlineMessage.response.status, 201, JSON.stringify(offlineMessage.data));
    assert.equal(offlineMessage.data.message.delivery_status, "sent");
    const reconnectResponse = await fetch(`${baseUrl}/api/chat/events`, {
      headers: { cookie: donorCookie },
    });
    assert.equal(reconnectResponse.status, 200);
    const reconnectReader = reconnectResponse.body.getReader();
    const reconnectDecoder = new TextDecoder();
    let reconnectBuffer = "";
    while (!reconnectBuffer.includes("\n\n")) {
      const { done, value } = await reconnectReader.read();
      assert.equal(done, false, "the receiver event stream should stay connected");
      reconnectBuffer += reconnectDecoder.decode(value, { stream: true });
    }
    assert.match(reconnectBuffer, /event: ready/);
    const deliveredAfterReconnect = await getPool().query(
      "SELECT delivery_status FROM chat_messages WHERE id = $1",
      [offlineMessage.data.message.id],
    );
    assert.equal(deliveredAfterReconnect.rows[0].delivery_status, "delivered");
    await reconnectReader.cancel();

    const ablyDeliveredMessage = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { body: "This message is delivered through the realtime connection heartbeat." },
      },
    );
    assert.equal(ablyDeliveredMessage.response.status, 201);
    const realtimeConnection = await call("/api/chat/realtime/connections", {
      method: "POST",
      cookie: donorCookie,
    });
    assert.equal(realtimeConnection.response.status, 201, JSON.stringify(realtimeConnection.data));
    const deliveredByRealtime = await getPool().query(
      "SELECT delivery_status FROM chat_messages WHERE id = $1",
      [ablyDeliveredMessage.data.message.id],
    );
    assert.equal(deliveredByRealtime.rows[0].delivery_status, "delivered");
    const refreshedRealtimeConnection = await call(
      `/api/chat/realtime/connections/${realtimeConnection.data.connectionId}`,
      { method: "PATCH", cookie: donorCookie },
    );
    assert.equal(refreshedRealtimeConnection.response.status, 200);
    const otherMemberCannotRefreshRealtimeConnection = await call(
      `/api/chat/realtime/connections/${realtimeConnection.data.connectionId}`,
      { method: "PATCH", cookie: requesterCookie },
    );
    assert.equal(otherMemberCannotRefreshRealtimeConnection.response.status, 404);
    const closedRealtimeConnection = await call(
      `/api/chat/realtime/connections/${realtimeConnection.data.connectionId}`,
      { method: "DELETE", cookie: donorCookie },
    );
    assert.equal(closedRealtimeConnection.response.status, 200);

    const deletableMessage = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { body: "This message should be deleted for everyone." },
      },
    );
    assert.equal(deletableMessage.response.status, 201);
    const cannotDeleteAnotherUsersMessage = await call(
      `/api/chat/messages/${deletableMessage.data.message.id}`,
      { method: "DELETE", cookie: donorCookie },
    );
    assert.equal(cannotDeleteAnotherUsersMessage.response.status, 404);
    const deletedMessage = await call(
      `/api/chat/messages/${deletableMessage.data.message.id}`,
      { method: "DELETE", cookie: requesterCookie },
    );
    assert.equal(deletedMessage.response.status, 200, JSON.stringify(deletedMessage.data));
    const messagesAfterDeletion = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: donorCookie },
    );
    assert.ok(!messagesAfterDeletion.data.messages.some(
      (message) => message.id === deletableMessage.data.message.id,
    ));

    const profile = await call("/api/chat/profile", { cookie: requesterCookie });
    assert.equal(profile.response.status, 200, JSON.stringify(profile.data));
    assert.equal(profile.data.avatarUrl, null);
    const emptyStatus = await call("/api/chat/statuses", {
      method: "POST",
      cookie: requesterCookie,
      body: { body: "  " },
    });
    assert.equal(emptyStatus.response.status, 400);
    const createdStatus = await call("/api/chat/statuses", {
      method: "POST",
      cookie: requesterCookie,
      body: { body: "A status visible to signed-in members." },
    });
    assert.equal(createdStatus.response.status, 201, JSON.stringify(createdStatus.data));
    assert.ok(new Date(createdStatus.data.status.expires_at) > new Date(createdStatus.data.status.created_at));
    const visibleStatuses = await call("/api/chat/statuses", { cookie: donorCookie });
    assert.ok(visibleStatuses.data.statuses.some(
      (status) => status.id === createdStatus.data.status.id,
    ));
    const cannotDeleteAnotherUsersStatus = await call(
      `/api/chat/statuses/${createdStatus.data.status.id}`,
      { method: "DELETE", cookie: donorCookie },
    );
    assert.equal(cannotDeleteAnotherUsersStatus.response.status, 404);
    const deletedStatus = await call(
      `/api/chat/statuses/${createdStatus.data.status.id}`,
      { method: "DELETE", cookie: requesterCookie },
    );
    assert.equal(deletedStatus.response.status, 200, JSON.stringify(deletedStatus.data));
    const hiddenStatus = await call("/api/chat/statuses", { cookie: donorCookie });
    assert.ok(!hiddenStatus.data.statuses.some(
      (status) => status.id === createdStatus.data.status.id,
    ));

    const expiredStatus = await call("/api/chat/statuses", {
      method: "POST",
      cookie: requesterCookie,
      body: { body: "This status will expire in the test." },
    });
    assert.equal(expiredStatus.response.status, 201);
    await getPool().query(
      "UPDATE chat_statuses SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
      [expiredStatus.data.status.id],
    );
    const statusesAfterExpiry = await call("/api/chat/statuses", { cookie: donorCookie });
    assert.ok(!statusesAfterExpiry.data.statuses.some(
      (status) => status.id === expiredStatus.data.status.id,
    ));

    const blocked = await call("/api/chat/blocks", {
      method: "POST",
      cookie: donorCookie,
      body: { userId: requesterId },
    });
    assert.equal(blocked.response.status, 200, JSON.stringify(blocked.data));
    const blockedConversation = await call(
      `/api/chat/conversations/${direct.data.conversationId}/messages`,
      { cookie: requesterCookie },
    );
    assert.equal(blockedConversation.response.status, 404);
    const blockedSend = await call(`/api/chat/conversations/${direct.data.conversationId}/messages`, {
      method: "POST",
      cookie: requesterCookie,
      body: { body: "This message must not get through." },
    });
    assert.equal(blockedSend.response.status, 404);
    const unblocked = await call(`/api/chat/blocks/${requesterId}`, {
      method: "DELETE",
      cookie: donorCookie,
    });
    assert.equal(unblocked.response.status, 200, JSON.stringify(unblocked.data));

    const communityMessage = await call("/api/chat/conversations/community/messages", {
      method: "POST",
      cookie: donorCookie,
      body: { body: "A community message for moderator review." },
    });
    assert.equal(communityMessage.response.status, 201, JSON.stringify(communityMessage.data));
    assert.equal(communityMessage.data.message.delivery_status, "sent");
    const communityRecipients = await getPool().query(
      `SELECT user_id FROM chat_message_receipts WHERE message_id = $1 ORDER BY user_id`,
      [communityMessage.data.message.id],
    );
    assert.equal(communityRecipients.rows.length, 2, "community receipts should include each other active member");
    const memberCookies = new Map([
      [requesterId, requesterCookie],
      [adminId, adminCookie],
    ]);
    const firstCommunityReceipt = communityRecipients.rows[0];
    const firstCommunityRead = await call("/api/chat/messages/receipts/read", {
      method: "POST",
      cookie: memberCookies.get(firstCommunityReceipt.user_id),
      body: { messageIds: [communityMessage.data.message.id] },
    });
    assert.equal(firstCommunityRead.response.status, 200);
    assert.equal(firstCommunityRead.data.updatedCount, 1, JSON.stringify({
      receiptUserId: firstCommunityReceipt.user_id,
      readResult: firstCommunityRead.data,
    }));
    const partiallyReadCommunity = await call(
      "/api/chat/conversations/community/messages",
      { cookie: donorCookie },
    );
    const partialCommunityReceipt = partiallyReadCommunity.data.messages.find(
      (message) => message.id === communityMessage.data.message.id,
    );
    assert.equal(partialCommunityReceipt.delivery_status, "sent");
    assert.equal(partialCommunityReceipt.read_count, 1);
    const remainingCommunityReceipts = communityRecipients.rows.slice(1);
    for (const receipt of remainingCommunityReceipts) {
      const readPreference = await getPool().query(
        "SELECT read_receipts_enabled FROM chat_user_preferences WHERE user_id = $1",
        [receipt.user_id],
      );
      assert.notEqual(readPreference.rows[0]?.read_receipts_enabled, false, JSON.stringify({
        receiptUserId: receipt.user_id,
        requesterId,
        adminId,
      }));
      const markedRead = await call("/api/chat/messages/receipts/read", {
        method: "POST",
        cookie: memberCookies.get(receipt.user_id),
        body: { messageIds: [communityMessage.data.message.id] },
      });
      assert.equal(markedRead.response.status, 200);
      assert.equal(markedRead.data.updatedCount, 1, JSON.stringify({
        receiptUserId: receipt.user_id,
        readResult: markedRead.data,
      }));
    }
    const fullyReadCommunity = await call(
      "/api/chat/conversations/community/messages",
      { cookie: donorCookie },
    );
    const allCommunityReceipts = fullyReadCommunity.data.messages.find(
      (message) => message.id === communityMessage.data.message.id,
    );
    assert.equal(allCommunityReceipts.delivery_status, "read");
    assert.equal(allCommunityReceipts.read_count, allCommunityReceipts.recipient_count);
    const messageReport = await call(
      `/api/chat/messages/${communityMessage.data.message.id}/report`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { details: "Please review this chat message for the test." },
      },
    );
    assert.equal(messageReport.response.status, 201, JSON.stringify(messageReport.data));
    const duplicateMessageReport = await call(
      `/api/chat/messages/${communityMessage.data.message.id}/report`,
      {
        method: "POST",
        cookie: requesterCookie,
        body: { details: "A duplicate report should not be accepted." },
      },
    );
    assert.equal(duplicateMessageReport.response.status, 409);
    const userReport = await call(`/api/chat/users/${donorId}/report`, {
      method: "POST",
      cookie: requesterCookie,
      body: { details: "Please review this member report for the test." },
    });
    assert.equal(userReport.response.status, 201, JSON.stringify(userReport.data));
    const donorLogout = await call("/api/auth/logout", {
      method: "POST",
      cookie: donorCookie,
    });
    assert.equal(donorLogout.response.status, 200, JSON.stringify(donorLogout.data));
    const offlinePresence = await call("/api/chat/presence", {
      method: "POST",
      cookie: requesterCookie,
      body: { conversationId: direct.data.conversationId, typing: false },
    });
    assert.equal(offlinePresence.data.otherOnline, false);
    assert.ok(offlinePresence.data.otherLastSeenAt);

    const chatReports = await call("/api/admin/overview", { cookie: adminCookie });
    const reportedMessage = chatReports.data.chatReports.find(
      (item) => item.message_id === communityMessage.data.message.id,
    );
    const reportedUser = chatReports.data.chatReports.find((item) => item.reported_user_id === donorId);
    assert.ok(reportedMessage, "administrator should see the message report");
    assert.ok(reportedUser, "administrator should see the member report");
    const hidden = await call(`/api/admin/chat-reports/${reportedMessage.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "reviewed", action: "hide_message" },
    });
    assert.equal(hidden.response.status, 200, JSON.stringify(hidden.data));
    const suspended = await call(`/api/admin/chat-reports/${reportedUser.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "reviewed", action: "suspend_user" },
    });
    assert.equal(suspended.response.status, 200, JSON.stringify(suspended.data));
    const communityAfterModeration = await call(
      "/api/chat/conversations/community/messages",
      { cookie: requesterCookie },
    );
    assert.ok(!communityAfterModeration.data.messages.some(
      (item) => item.id === communityMessage.data.message.id,
    ));
    const suspendedDonor = await getPool().query(
      "SELECT status FROM users WHERE id = $1",
      [donorId],
    );
    assert.equal(suspendedDonor.rows[0].status, "suspended");
    const unconfirmedDelete = await call("/api/auth/me", {
      method: "DELETE",
      cookie: requesterCookie,
      body: { password: "local-workflow-password" },
    });
    assert.equal(unconfirmedDelete.response.status, 400);
    const wrongPasswordDelete = await call("/api/auth/me", {
      method: "DELETE",
      cookie: requesterCookie,
      body: { password: "incorrect-password", confirmation: "DELETE" },
    });
    assert.equal(wrongPasswordDelete.response.status, 403);
    const deletedAccount = await call("/api/auth/me", {
      method: "DELETE",
      cookie: requesterCookie,
      body: { password: "local-workflow-password", confirmation: "DELETE" },
    });
    assert.equal(deletedAccount.response.status, 200, JSON.stringify(deletedAccount.data));
    const accountAfterDeletion = await getPool().query(
      "SELECT id FROM users WHERE id = $1",
      [requesterId],
    );
    assert.equal(accountAfterDeletion.rowCount, 0);
    const ownedRequestsAfterDeletion = await getPool().query(
      "SELECT id FROM blood_requests WHERE requested_by = $1",
      [requesterId],
    );
    assert.equal(ownedRequestsAfterDeletion.rowCount, 0);
  });
}
