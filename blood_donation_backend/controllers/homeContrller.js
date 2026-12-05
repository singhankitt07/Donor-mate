import { getPool } from "../config/db.js";
import {
  BLOOD_GROUPS,
  compatibleDonorGroups,
  compatibleRecipientGroups,
} from "../utils/bloodCompatibility.js";
import { isIndianPostalCode, isIndianRegion } from "../utils/india.js";
import { writeAuditEvent } from "../utils/audit.js";
const isIndianCoordinate = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= 6.5 &&
  lat <= 37.5 &&
  lng >= 68 &&
  lng <= 98;

const toRequest = (row, includePhone = true) => ({
  id: row.id,
  patientName: row.patient_name,
  ...(includePhone ? { phone: row.phone, postalCode: row.postal_code } : {}),
  units: row.unit,
  date: row.date,
  time: row.time,
  bloodGroup: row.blood_group,
  location: row.location,
  state: row.state,
  note: row.note,
  status: row.status,
  expiresAt: row.expires_at,
  createdAt: row.created_at,
});

const expireOpenRequests = async (pool) => {
  await pool.query(
    `UPDATE blood_requests
     SET status = 'expired', updated_at = NOW()
     WHERE status = 'open'
       AND expires_at <= (NOW() AT TIME ZONE 'Asia/Kolkata')`,
  );
};

export const getDonors = async (req, res) => {
  const { bloodGroup, state, city, postalCode, lat, lng, distance = 50 } = req.body ?? {};
  const compatibleGroups = compatibleDonorGroups(bloodGroup);
  if (!compatibleGroups.length) {
    return res.status(400).json({ message: "Choose a valid blood group." });
  }

  const hasLatitude = lat !== undefined && lat !== null && lat !== "";
  const hasLongitude = lng !== undefined && lng !== null && lng !== "";
  if (hasLatitude !== hasLongitude) {
    return res.status(400).json({ message: "Both location coordinates are required." });
  }
  const searchLatitude = hasLatitude ? Number(lat) : null;
  const searchLongitude = hasLongitude ? Number(lng) : null;
  if (hasLatitude && !isIndianCoordinate(searchLatitude, searchLongitude)) {
    return res.status(400).json({ message: "Search location must be within India." });
  }
  if (!isIndianRegion(state)) {
    return res.status(400).json({ message: "Choose a valid Indian state or union territory." });
  }
  if (postalCode !== undefined && postalCode !== null && postalCode !== "" && !isIndianPostalCode(postalCode)) {
    return res.status(400).json({ message: "Choose a valid six-digit Indian PIN code." });
  }

  const maxDistance = Number(distance);
  if (!Number.isFinite(maxDistance) || maxDistance < 1 || maxDistance > 200) {
    return res.status(400).json({ message: "Search radius must be between 1 and 200 km." });
  }

  try {
    const { rows } = await getPool().query(
      `WITH candidates AS (
         SELECT name, blood_group, city, state, postal_code,
           CASE WHEN latitude ~ '^-?[0-9]+([.][0-9]+)?$'
             THEN latitude::double precision END AS donor_lat,
           CASE WHEN longitude ~ '^-?[0-9]+([.][0-9]+)?$'
             THEN longitude::double precision END AS donor_lng
         FROM users
         WHERE user_type = 'Donor'
           AND status = 'active'
           AND available = true
           AND location_shared = true
           AND availability_confirmed_at >= NOW() - INTERVAL '30 days'
           AND blood_group = ANY($3::text[])
       ), ranked AS (
         SELECT name, blood_group, city, state, postal_code,
           CASE WHEN $1::double precision IS NULL THEN NULL
             ELSE 6371 * 2 * ASIN(LEAST(1, SQRT(
               POWER(SIN(RADIANS(donor_lat - $1::double precision) / 2), 2) +
               COS(RADIANS($1::double precision)) * COS(RADIANS(donor_lat)) *
               POWER(SIN(RADIANS(donor_lng - $2::double precision) / 2), 2)
             ))) END AS distance_km
         FROM candidates
         WHERE donor_lat BETWEEN 6.5 AND 37.5 AND donor_lng BETWEEN 68 AND 98
       )
       SELECT name, blood_group, city, state, distance_km
       FROM ranked
       WHERE ($1::double precision IS NULL AND LOWER(state) = LOWER($4))
          OR ($1::double precision IS NOT NULL AND distance_km <= $5)
         AND ($6::text IS NULL OR LOWER(city) = LOWER($6))
         AND ($7::text IS NULL OR postal_code = $7)
       ORDER BY distance_km ASC NULLS LAST, blood_group, name
       LIMIT 30`,
      [
        searchLatitude,
        searchLongitude,
        compatibleGroups,
        state?.trim() ?? null,
        maxDistance,
        typeof city === "string" && city.trim() ? city.trim() : null,
        isIndianPostalCode(postalCode) ? String(postalCode) : null,
      ],
    );
    const donors = rows.map((row) => ({
      displayName: row.name.trim().split(/\s+/)[0],
      bloodGroup: row.blood_group,
      city: row.city,
      state: row.state,
      distanceKm:
        row.distance_km === null ? null : Number(Number(row.distance_km).toFixed(1)),
    }));
    return res.status(200).json({ donors });
  } catch (error) {
    console.error("Get Donors Error:", error.message);
    return res.status(500).json({ message: "Unable to search donors right now." });
  }
};

export const setAvailability = async (req, res) => {
  const { available, locationShared, lat, lng } = req.body ?? {};
  if (typeof available !== "boolean" || typeof locationShared !== "boolean") {
    return res.status(400).json({ message: "Availability and location consent are required." });
  }
  if (locationShared && !isIndianCoordinate(Number(lat), Number(lng))) {
    return res.status(400).json({ message: "Share a valid approximate location within India." });
  }
  if (available && !locationShared) {
    return res.status(400).json({ message: "Location consent is required while appearing in nearby searches." });
  }

  try {
    if (req.user.userType !== "Donor") {
      return res.status(403).json({ message: "Only donor accounts can update donor availability." });
    }
    if (req.user.status !== "active") {
      return res.status(403).json({ message: "Your donor profile must be approved before you can appear in searches." });
    }
    const { rows } = await getPool().query(
      `UPDATE users
       SET available = $1,
           location_shared = $2,
           latitude = CASE WHEN $2 THEN $3 ELSE NULL END,
           longitude = CASE WHEN $2 THEN $4 ELSE NULL END,
           availability_confirmed_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE id = $5 AND user_type = 'Donor'
       RETURNING available, location_shared`,
      [
        available,
        locationShared,
        locationShared ? String(Math.round(Number(lat) * 100) / 100) : null,
        locationShared ? String(Math.round(Number(lng) * 100) / 100) : null,
        req.user.id,
      ],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Donor profile not found." });
    }
    return res.status(200).json({
      available: rows[0].available,
      locationShared: rows[0].location_shared,
    });
  } catch (error) {
    console.error("Update Availability Error:", error.message);
    return res.status(500).json({ message: "Unable to update availability right now." });
  }
};

export const createBloodRequest = async (req, res) => {
  const {
    patientName,
    phone,
    units,
    date,
    time,
    bloodGroup,
    city,
    state,
    postalCode,
    note,
    shareContact,
  } = req.body ?? {};
  const normalizedPhone =
    typeof phone === "string" ? phone.replace(/[\s()-]/g, "") : "";
  const unitCount = Number(units);
  const validDate =
    /^\d{4}-\d{2}-\d{2}$/.test(String(date ?? "")) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  if (
    typeof patientName !== "string" ||
    !patientName.trim() ||
    !/^(?:\+91)?[6-9]\d{9}$/.test(normalizedPhone) ||
    !Number.isInteger(unitCount) ||
    unitCount < 1 ||
    unitCount > 20 ||
    !validDate ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(time ?? "")) ||
    !BLOOD_GROUPS.includes(bloodGroup) ||
    typeof city !== "string" ||
    !city.trim() ||
    typeof state !== "string" ||
    !state.trim() ||
    !isIndianRegion(state) ||
    !isIndianPostalCode(postalCode) ||
    (note != null && (typeof note !== "string" || note.length > 500)) ||
    shareContact !== true
  ) {
    return res.status(400).json({ message: "Please check the request details and consent to share your phone with eligible donors." });
  }

  try {
    if (!["Donor", "Patient", "Hospital", "Organization"].includes(req.user.userType)) {
      return res.status(403).json({ message: "This account type cannot create blood requests." });
    }
    if (req.user.status !== "active") {
      return res.status(403).json({ message: "This account must be approved before creating blood requests." });
    }
    const pool = getPool();
    const { rows: duplicateRows } = await pool.query(
      `SELECT id FROM blood_requests
       WHERE requested_by = $1
         AND blood_group = $2
         AND LOWER(state) = LOWER($3)
         AND status = 'open'
         AND expires_at > NOW()
         AND created_at >= NOW() - INTERVAL '2 hours'
       LIMIT 1`,
      [req.user.id, bloodGroup, state.trim()],
    );
    if (duplicateRows[0]) {
      return res.status(409).json({
        message: "A similar open blood request was created recently. Update or close that request before creating another.",
      });
    }
    const compatibleDonors = compatibleDonorGroups(bloodGroup);
    const { rows } = await pool.query(
      `WITH new_request AS (
         INSERT INTO blood_requests (
           patient_name, phone, unit, date, time, blood_group, location,
           state, postal_code, note, requested_by, contact_shared, expires_at
         )
         SELECT $1, $2, $3, $4::text, $5::text, $6, $7, $8, $9, $10, $11, true,
                $4::text::date + $5::text::time
         WHERE ($4::text::date + $5::text::time) > (NOW() AT TIME ZONE 'Asia/Kolkata')
         RETURNING *
       ), notifications_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT donors.id, new_request.id,
           'A blood request needs help',
           'A request for compatible blood was posted in your state. Sign in to review it.'
         FROM users AS donors CROSS JOIN new_request
         WHERE donors.user_type = 'Donor'
           AND donors.status = 'active'
           AND donors.available = true
           AND donors.location_shared = true
           AND donors.availability_confirmed_at >= NOW() - INTERVAL '30 days'
           AND LOWER(donors.state) = LOWER(new_request.state)
           AND donors.blood_group = ANY($12::text[])
         RETURNING id
       )
       SELECT new_request.*, (SELECT COUNT(*) FROM notifications_added)::int AS notified_count
       FROM new_request`,
      [
        patientName.trim(),
        normalizedPhone,
        String(unitCount),
        date,
        time,
        bloodGroup,
        `${city.trim()}, ${state.trim()} ${postalCode}`,
        state.trim(),
        String(postalCode),
        note?.trim() || null,
        req.user.id,
        compatibleDonors,
      ],
    );
    if (!rows[0]) {
      return res.status(400).json({ message: "Choose a request date and time in the future (India time)." });
    }
    const notifiedCount = Number(rows[0].notified_count);
    try {
      await writeAuditEvent({
        actorId: req.user.id,
        action: "blood_request.created",
        entityType: "blood_request",
        entityId: rows[0].id,
        details: {
          bloodGroup,
          state: state.trim(),
          unitCount,
          notifiedCount,
          contactShared: true,
        },
      });
    } catch (auditError) {
      console.error("Blood request audit event failed:", auditError.message);
    }
    return res.status(201).json({
      message:
        notifiedCount > 0
          ? `Blood request created. ${notifiedCount} eligible donor${notifiedCount === 1 ? " has" : "s have"} been notified in Donor Mate.`
          : "Blood request created. No currently available compatible donors in your state were notified.",
      request: toRequest(rows[0]),
    });
  } catch (error) {
    console.error("Create Blood Request Error:", error.message);
    return res.status(500).json({ message: "Unable to create the blood request right now." });
  }
};

export const getMyRequests = async (req, res) => {
  try {
    const pool = getPool();
    await expireOpenRequests(pool);
    const { rows } = await pool.query(
      `SELECT * FROM blood_requests
       WHERE requested_by = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id],
    );
    return res.status(200).json({ requests: rows.map(toRequest) });
  } catch (error) {
    console.error("Get Requests Error:", error.message);
    return res.status(500).json({ message: "Unable to load your requests right now." });
  }
};

export const getNotifications = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT id, request_id, title, message, read_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id],
    );
    return res.status(200).json({
      notifications: rows.map((row) => ({
        id: row.id,
        requestId: row.request_id,
        title: row.title,
        message: row.message,
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    console.error("Get Notifications Error:", error.message);
    return res.status(500).json({ message: "Unable to load notifications right now." });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `UPDATE notifications SET read_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [req.params.notificationId, req.user.id],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Notification not found." });
    }
    return res.status(200).json({ message: "Notification marked as read." });
  } catch (error) {
    console.error("Mark Notification Read Error:", error.message);
    return res.status(500).json({ message: "Unable to update the notification right now." });
  }
};

export const getMatchingRequests = async (req, res) => {
  if (req.user.userType !== "Donor") {
    return res.status(403).json({ message: "Only donor accounts can view matching requests." });
  }
  if (req.user.status !== "active") {
    return res.status(403).json({ message: "Your donor profile must be approved first." });
  }
  try {
    const pool = getPool();
    await expireOpenRequests(pool);
    const { rows: donorRows } = await pool.query(
      "SELECT blood_group, state, available, location_shared, availability_confirmed_at FROM users WHERE id = $1",
      [req.user.id],
    );
    const donor = donorRows[0];
    if (
      !donor?.available ||
      !donor.location_shared ||
      !donor.availability_confirmed_at ||
      Date.now() - new Date(donor.availability_confirmed_at).getTime() > 30 * 24 * 60 * 60 * 1000
    ) {
      return res.status(200).json({ requests: [] });
    }
    const compatibleRequests = compatibleRecipientGroups(donor.blood_group);
    const { rows } = await pool.query(
      `SELECT requests.id, requests.patient_name, requests.unit, requests.date,
              requests.time, requests.blood_group,
              split_part(requests.patient_name, ' ', 1) AS patient_name,
              regexp_replace(requests.location, ' [1-8][0-9]{5}$', '') AS location,
              requests.state, requests.status, requests.expires_at, requests.created_at,
              responses.status AS response_status
       FROM blood_requests AS requests
       LEFT JOIN blood_request_responses AS responses
         ON responses.request_id = requests.id AND responses.donor_id = $3
       WHERE requests.status = 'open'
         AND requests.contact_shared = true
         AND LOWER(requests.state) = LOWER($1)
         AND requests.blood_group = ANY($2::text[])
         AND requests.expires_at > (NOW() AT TIME ZONE 'Asia/Kolkata')
       ORDER BY requests.created_at DESC
       LIMIT 50`,
      [donor.state, compatibleRequests, req.user.id],
    );
    return res.status(200).json({
      requests: rows.map((row) => ({
        ...toRequest(row, false),
        responseStatus: row.response_status,
      })),
    });
  } catch (error) {
    console.error("Get Matching Requests Error:", error.message);
    return res.status(500).json({ message: "Unable to load matching requests right now." });
  }
};

export const respondToBloodRequest = async (req, res) => {
  if (req.user.userType !== "Donor" || req.user.status !== "active") {
    return res.status(403).json({ message: "Only approved donor accounts can respond to requests." });
  }
  try {
    const pool = getPool();
    await expireOpenRequests(pool);
    const { rows: donorRows } = await pool.query(
      "SELECT blood_group FROM users WHERE id = $1 AND status = 'active' AND user_type = 'Donor'",
      [req.user.id],
    );
    const compatibleGroups = compatibleRecipientGroups(donorRows[0]?.blood_group);
    if (!compatibleGroups.length) {
      return res.status(403).json({ message: "Your donor profile needs an approved blood group before responding." });
    }
    const { rows } = await pool.query(
      `WITH eligible_request AS (
         SELECT requests.id, requests.requested_by
         FROM blood_requests AS requests
         JOIN users AS donors ON donors.id = $2
         WHERE requests.id = $1
           AND requests.status = 'open'
           AND requests.contact_shared = true
           AND requests.expires_at > (NOW() AT TIME ZONE 'Asia/Kolkata')
           AND LOWER(requests.state) = LOWER(donors.state)
           AND requests.blood_group = ANY($3::text[])
           AND donors.user_type = 'Donor'
           AND donors.status = 'active'
           AND donors.available = true
           AND donors.location_shared = true
           AND donors.availability_confirmed_at >= NOW() - INTERVAL '30 days'
       ), response_added AS (
         INSERT INTO blood_request_responses (request_id, donor_id)
         SELECT id, $2 FROM eligible_request
         ON CONFLICT (request_id, donor_id) DO UPDATE
           SET status = 'interested', updated_at = NOW()
           WHERE blood_request_responses.status = 'declined'
         RETURNING id, request_id, donor_id, status
       ), notification_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT eligible_request.requested_by, response_added.request_id,
           'A donor can help',
           'A donor has responded to your blood request. Review the response in your dashboard.'
         FROM response_added
         JOIN eligible_request ON eligible_request.id = response_added.request_id
         WHERE eligible_request.requested_by IS NOT NULL
         RETURNING id
       )
       SELECT id, status FROM response_added`,
      [req.params.requestId, req.user.id, compatibleGroups],
    );
    if (!rows[0]) {
      return res.status(409).json({ message: "This request is no longer open, has expired, or does not match your active donor profile." });
    }
    return res.status(201).json({ response: rows[0] });
  } catch (error) {
    console.error("Respond to Blood Request Error:", error.message);
    return res.status(500).json({ message: "Unable to respond to this request right now." });
  }
};

export const getMyRequestResponses = async (req, res) => {
  try {
    const pool = getPool();
    await expireOpenRequests(pool);
    const { rows } = await pool.query(
      `SELECT responses.id, responses.request_id, responses.status, responses.created_at,
              requests.status AS request_status, requests.blood_group, requests.location,
              donors.name AS donor_name, donors.blood_group AS donor_blood_group,
              donors.city AS donor_city,
              CASE WHEN responses.status = 'accepted' THEN donors.phone END AS donor_phone
       FROM blood_request_responses AS responses
       JOIN blood_requests AS requests ON requests.id = responses.request_id
       JOIN users AS donors ON donors.id = responses.donor_id
       WHERE requests.requested_by = $1
       ORDER BY responses.created_at DESC
       LIMIT 100`,
      [req.user.id],
    );
    return res.status(200).json({
      responses: rows.map((row) => ({
        id: row.id,
        requestId: row.request_id,
        status: row.status,
        requestStatus: row.request_status,
        bloodGroup: row.blood_group,
        location: row.location,
        donorName: row.donor_name.trim().split(/\s+/)[0],
        donorBloodGroup: row.donor_blood_group,
        donorCity: row.donor_city,
        donorPhone: row.donor_phone,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    console.error("Get Blood Request Responses Error:", error.message);
    return res.status(500).json({ message: "Unable to load request responses right now." });
  }
};

export const updateBloodRequestResponse = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["accepted", "declined"].includes(status)) {
    return res.status(400).json({ message: "Choose whether to accept or decline this donor response." });
  }
  try {
    const { rows } = await getPool().query(
      `WITH owned_request AS (
         SELECT id FROM blood_requests
         WHERE id = $1 AND requested_by = $2 AND status = 'open'
           AND expires_at > (NOW() AT TIME ZONE 'Asia/Kolkata')
       ), updated_response AS (
         UPDATE blood_request_responses AS responses
         SET status = $3, updated_at = NOW()
         FROM owned_request
         WHERE responses.id = $4
           AND responses.request_id = owned_request.id
           AND responses.status = 'interested'
         RETURNING responses.id, responses.request_id, responses.donor_id, responses.status
       ), notification_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT donor_id, request_id, 'Your donor response was reviewed',
           CASE WHEN status = 'accepted'
               THEN 'The requester accepted your response and can now contact you.'
             ELSE 'The requester has closed your response.'
           END
         FROM updated_response
         RETURNING id
       )
       SELECT id, status FROM updated_response`,
      [req.params.requestId, req.user.id, status, req.params.responseId],
    );
    if (!rows[0]) {
      return res.status(409).json({ message: "This response is no longer available to review." });
    }
    return res.status(200).json({ response: rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "Another donor response has already been accepted for this request." });
    }
    console.error("Update Blood Request Response Error:", error.message);
    return res.status(500).json({ message: "Unable to update this donor response right now." });
  }
};

export const updateMyBloodRequestStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["fulfilled", "cancelled"].includes(status)) {
    return res.status(400).json({ message: "A request can be marked fulfilled or cancelled." });
  }
  try {
    const { rows } = await getPool().query(
      `WITH updated_request AS (
         UPDATE blood_requests
         SET status = $1, updated_at = NOW()
         WHERE id = $2 AND requested_by = $3 AND status = 'open'
           AND expires_at > (NOW() AT TIME ZONE 'Asia/Kolkata')
         RETURNING id, status
       ), notifications_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT responses.donor_id, updated_request.id, 'Blood request closed',
           CASE WHEN updated_request.status = 'fulfilled'
             THEN 'The requester marked this blood request as fulfilled.'
             ELSE 'The requester cancelled this blood request.'
           END
         FROM blood_request_responses AS responses
         JOIN updated_request ON updated_request.id = responses.request_id
         WHERE responses.status IN ('interested', 'accepted')
         RETURNING id
       )
       SELECT id, status FROM updated_request`,
      [status, req.params.requestId, req.user.id],
    );
    if (!rows[0]) {
      return res.status(409).json({ message: "This request is no longer open or available to update." });
    }
    return res.status(200).json({ request: rows[0] });
  } catch (error) {
    console.error("Update Blood Request Status Error:", error.message);
    return res.status(500).json({ message: "Unable to update this blood request right now." });
  }
};

export const reportBloodRequest = async (req, res) => {
  const { details } = req.body ?? {};
  if (typeof details !== "string" || details.trim().length < 10 || details.trim().length > 1000) {
    return res.status(400).json({ message: "Please describe the concern in 10 to 1000 characters." });
  }
  try {
    const { rows } = await getPool().query(
      `INSERT INTO safety_reports (request_id, reporter_id, details)
       SELECT id, $2, $3
       FROM blood_requests
       WHERE id = $1
       RETURNING id`,
      [req.params.requestId, req.user.id, details.trim()],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Blood request not found." });
    }
    return res.status(201).json({ message: "Thank you. Your report has been sent for review." });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "You have already reported this request." });
    }
    console.error("Report Blood Request Error:", error.message);
    return res.status(500).json({ message: "Unable to submit your report right now." });
  }
};

export const getImpactStats = async (_req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE user_type = 'Donor' AND status = 'active')::int AS approved_donors,
         (SELECT COUNT(*) FROM blood_requests WHERE status = 'fulfilled')::int AS fulfilled_requests,
         (SELECT COUNT(*) FROM users WHERE user_type IN ('Hospital', 'Organization') AND status = 'active')::int AS approved_organizations`,
    );
    return res.status(200).json({ impact: rows[0] });
  } catch (error) {
    console.error("Get Impact Stats Error:", error.message);
    return res.status(500).json({ message: "Unable to load community impact right now." });
  }
};
