import { getPool } from "../config/db.js";
import {
  BLOOD_GROUPS,
  compatibleDonorGroups,
  compatibleRecipientGroups,
} from "../utils/bloodCompatibility.js";
import { isIndianPostalCode, isIndianRegion } from "../utils/india.js";
const isIndianCoordinate = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= 6.5 &&
  lat <= 37.5 &&
  lng >= 68 &&
  lng <= 98;

const toRequest = (row) => ({
  id: row.id,
  patientName: row.patient_name,
  phone: row.phone,
  units: row.unit,
  date: row.date,
  time: row.time,
  bloodGroup: row.blood_group,
  location: row.location,
  state: row.state,
  postalCode: row.postal_code,
  note: row.note,
  status: row.status,
  createdAt: row.created_at,
});

export const getDonors = async (req, res) => {
  const { bloodGroup, state, lat, lng, distance = 50 } = req.body ?? {};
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

  const maxDistance = Number(distance);
  if (!Number.isFinite(maxDistance) || maxDistance < 1 || maxDistance > 200) {
    return res.status(400).json({ message: "Search radius must be between 1 and 200 km." });
  }

  try {
    const { rows } = await getPool().query(
      `WITH candidates AS (
         SELECT name, blood_group, city, state,
           CASE WHEN latitude ~ '^-?[0-9]+([.][0-9]+)?$'
             THEN latitude::double precision END AS donor_lat,
           CASE WHEN longitude ~ '^-?[0-9]+([.][0-9]+)?$'
             THEN longitude::double precision END AS donor_lng
         FROM users
         WHERE user_type = 'Donor'
           AND status = 'active'
           AND available = true
           AND location_shared = true
           AND blood_group = ANY($3::text[])
       ), ranked AS (
         SELECT name, blood_group, city, state,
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
       ORDER BY distance_km ASC NULLS LAST, blood_group, name
       LIMIT 30`,
      [
        searchLatitude,
        searchLongitude,
        compatibleGroups,
        state?.trim() ?? null,
        maxDistance,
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
    const compatibleDonors = compatibleDonorGroups(bloodGroup);
    const { rows } = await getPool().query(
      `WITH new_request AS (
         INSERT INTO blood_requests (
           patient_name, phone, unit, date, time, blood_group, location,
           state, postal_code, note, requested_by, contact_shared
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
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
    const notifiedCount = Number(rows[0].notified_count);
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
    const { rows } = await getPool().query(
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
    const { rows: donorRows } = await getPool().query(
      "SELECT blood_group, state, available, location_shared FROM users WHERE id = $1",
      [req.user.id],
    );
    const donor = donorRows[0];
    if (!donor?.available || !donor.location_shared) {
      return res.status(200).json({ requests: [] });
    }
    const compatibleRequests = compatibleRecipientGroups(donor.blood_group);
    const { rows } = await getPool().query(
      `SELECT id, patient_name, phone, unit, date, time, blood_group,
              location, state, postal_code, created_at
       FROM blood_requests
       WHERE status = 'open'
         AND contact_shared = true
         AND LOWER(state) = LOWER($1)
         AND blood_group = ANY($2::text[])
       ORDER BY created_at DESC
       LIMIT 50`,
      [donor.state, compatibleRequests],
    );
    return res.status(200).json({ requests: rows.map(toRequest) });
  } catch (error) {
    console.error("Get Matching Requests Error:", error.message);
    return res.status(500).json({ message: "Unable to load matching requests right now." });
  }
};
