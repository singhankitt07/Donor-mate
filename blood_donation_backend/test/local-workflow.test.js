import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import app from "../app.js";
import { connectDB, getPool } from "../config/db.js";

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
    assert.equal(typeof requesterId, "string");
  });
}
