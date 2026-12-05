import bcrypt from "bcryptjs";
import { getPool } from "../config/db.js";
import { uploadFileToS3 } from "../utils/s3Client.util.js";
import {
  createSession,
  expiredSessionCookie,
  isAdminEmail,
  sessionCookie,
} from "../utils/session.js";
import { isIndianPostalCode, isIndianRegion } from "../utils/india.js";
import { BLOOD_GROUPS } from "../utils/bloodCompatibility.js";
import {
  ChatMediaConfigurationError,
  removeChatAttachment,
} from "../services/chatMedia.js";

const toUser = (row) => ({
  _id: row.id,
  name: row.name,
  email: row.email,
  age: row.age,
  bloodGroup: row.blood_group,
  gender: row.gender,
  phone: row.phone,
  termsCondations: row.terms_condations,
  profilePicture: row.profile_picture,
  medicalReport: row.medical_report,
  userType: row.user_type,
  city: row.city,
  address: row.address,
  latitude: row.latitude,
  longitude: row.longitude,
  status: row.status,
  available: row.available,
  availabilityConfirmedAt: row.availability_confirmed_at,
  locationShared: row.location_shared,
  state: row.state,
  postalCode: row.postal_code,
  country: row.country,
  eligibilityConfirmedAt: row.eligibility_confirmed_at,
  lastDonationAt: row.last_donation_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const signup = async (req, res) => {
  const {
    name,
    email,
    age,
    bloodGroup,
    gender,
    phone,
    password,
    termsCondations,
    profilePicture,
    medicalReport,
    city,
    address,
    state,
    postalCode,
    country,
    latitude,
    longitude,
    locationShared = false,
    eligibilityConfirmed = false,
    lastDonationDate,
    userType,
  } = req.body ?? {};
  const normalizedEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";
  const normalizedPhone =
    phone == null ? null : String(phone).replace(/[\s()-]/g, "");
  const supportedUserTypes = ["Donor", "Hospital", "Patient", "Organization"];
  const shareLocation = locationShared === true;
  const parsedLatitude = shareLocation ? Number(latitude) : null;
  const parsedLongitude = shareLocation ? Number(longitude) : null;

  if (
    typeof name !== "string" ||
    !name.trim() ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
    typeof password !== "string" ||
    password.length < 8 ||
    !supportedUserTypes.includes(userType) ||
    typeof city !== "string" ||
    !city.trim() ||
    !isIndianRegion(state) ||
    !isIndianPostalCode(postalCode) ||
    country !== "India" ||
    termsCondations !== true ||
    (userType === "Donor" && !BLOOD_GROUPS.includes(bloodGroup)) ||
    (userType === "Donor" && eligibilityConfirmed !== true) ||
    (normalizedPhone !== null &&
      !/^(?:\+91)?[6-9]\d{9}$/.test(normalizedPhone)) ||
    (shareLocation &&
      (!Number.isFinite(parsedLatitude) ||
        !Number.isFinite(parsedLongitude) ||
        parsedLatitude < 6.5 ||
        parsedLatitude > 37.5 ||
        parsedLongitude < 68 ||
        parsedLongitude > 98))
  ) {
    return res.status(400).json({ message: "Please check the required India-based registration fields." });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await getPool().query(
      `INSERT INTO users (
        name, email, age, blood_group, gender, phone, password,
        terms_condations, profile_picture, medical_report, city, address,
        state, postal_code, country, latitude, longitude, location_shared,
        available, status, user_type, eligibility_confirmed_at, last_donation_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, false, $19, $20, $21, $22)
      RETURNING *`,
      [
        name.trim(),
        normalizedEmail,
        age ? Number(age) : null,
        bloodGroup ?? null,
        gender ?? null,
        normalizedPhone,
        passwordHash,
        true,
        profilePicture ??
          "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQIf4R5qPKHPNMyAqV-FjS_OTBB8pfUV29Phg&s",
        medicalReport ?? null,
        city.trim(),
        typeof address === "string" && address.trim()
          ? address.trim()
          : `${city.trim()}, ${state.trim()} ${postalCode}`,
        state.trim(),
        String(postalCode),
        "India",
        shareLocation ? String(Math.round(parsedLatitude * 100) / 100) : null,
        shareLocation ? String(Math.round(parsedLongitude * 100) / 100) : null,
        shareLocation,
        ["Donor", "Hospital", "Organization"].includes(userType)
          ? "pending"
          : "active",
        userType,
        userType === "Donor" ? new Date().toISOString() : null,
        userType === "Donor" && /^\d{4}-\d{2}-\d{2}$/.test(String(lastDonationDate ?? ""))
          ? lastDonationDate
          : null,
      ],
    );

    const user = toUser(rows[0]);
    res.status(201).json({
      message: "User registered successfully",
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        userType: user.userType,
        status: user.status,
        city: user.city,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(400).json({ message: "User already exists" });
    }
    console.error("Signup Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const { rows } = await getPool().query(
      "SELECT * FROM users WHERE email = $1",
      [String(email).trim().toLowerCase()],
    );
    const row = rows[0];
    if (!row || !(await bcrypt.compare(password, row.password))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    if (row.status === "suspended") {
      return res.status(403).json({ message: "This account is currently unavailable." });
    }

    const session = createSession(toUser(row));
    const { rows: updatedRows } = await getPool().query(
      `UPDATE users
       SET login_count = login_count + 1, last_login_at = NOW()
       WHERE id = $1 AND status <> 'suspended'
       RETURNING *`,
      [row.id],
    );
    if (!updatedRows[0]) {
      return res.status(403).json({ message: "This account is currently unavailable." });
    }
    const user = toUser(updatedRows[0]);
    const secure =
      req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", sessionCookie(session, secure));
    res.status(200).json({
      message: "Login successful",
      user: { ...user, isAdmin: isAdminEmail(user.email) },
    });
  } catch (error) {
    if (error.message === "SESSION_SECRET must contain at least 32 characters.") {
      return res.status(503).json({ message: "Account sign-in is not configured yet." });
    }
    console.error("Login Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

export const getUserById = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId || req.user.id !== userId) {
      return res.status(403).json({ message: "You can only view your own profile." });
    }

    const { rows } = await getPool().query(
      "SELECT * FROM users WHERE id = $1",
      [userId],
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      message: "User fetched successfully",
      user: toUser(rows[0]),
    });
  } catch (error) {
    console.error("Get User Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

export const getCurrentUser = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      "SELECT * FROM users WHERE id = $1",
      [req.user.id],
    );
    if (!rows[0] || rows[0].status === "suspended") {
      res.setHeader(
        "Set-Cookie",
        expiredSessionCookie(req.secure || req.headers["x-forwarded-proto"] === "https"),
      );
      return res.status(401).json({ message: "Please log in to continue." });
    }
    const user = toUser(rows[0]);
    return res.status(200).json({
      user: { ...user, isAdmin: isAdminEmail(user.email) },
    });
  } catch (error) {
    console.error("Get Current User Error:", error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

export const logout = async (req, res) => {
  try {
    await getPool().query(
      `UPDATE chat_presence
       SET is_online = false, last_seen_at = NOW(), typing_updated_at = NULL
       WHERE user_id = $1`,
      [req.user.id],
    );
  } catch (error) {
    console.error("Update chat presence on logout failed:", error.message);
    return res.status(503).json({ message: "Unable to update chat presence before logging out." });
  }
  const secure =
    req.secure || req.headers["x-forwarded-proto"] === "https";
  res.setHeader("Set-Cookie", expiredSessionCookie(secure));
  res.status(200).json({ message: "Logged out successfully." });
};

export const deleteAccount = async (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password || req.body?.confirmation !== "DELETE") {
    return res.status(400).json({ message: 'Enter your password and type "DELETE" to confirm.' });
  }

  let client;
  try {
    const pool = getPool();
    const { rows: accountRows } = await pool.query(
      "SELECT password FROM users WHERE id = $1 AND status <> 'suspended'",
      [req.user.id],
    );
    if (!accountRows[0]) return res.status(404).json({ message: "Account not found." });
    if (!(await bcrypt.compare(password, accountRows[0].password))) {
      return res.status(403).json({ message: "The password is incorrect." });
    }

    const { rows: mediaRows } = await pool.query(
      `SELECT attachment_key AS media_key
       FROM chat_messages
       WHERE sender_id = $1 AND attachment_key IS NOT NULL
       UNION
       SELECT media_key FROM chat_statuses
       WHERE user_id = $1 AND media_key IS NOT NULL
       UNION
       SELECT avatar_key AS media_key FROM chat_profiles
       WHERE user_id = $1 AND avatar_key IS NOT NULL`,
      [req.user.id],
    );
    for (const media of mediaRows) await removeChatAttachment(media.media_key);

    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("DELETE FROM blood_requests WHERE requested_by = $1", [req.user.id]);
    const { rowCount } = await client.query("DELETE FROM users WHERE id = $1", [req.user.id]);
    if (rowCount !== 1) throw new Error("Account deletion did not remove the requested user.");
    await client.query("COMMIT");

    const secure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", expiredSessionCookie(secure));
    return res.status(200).json({ message: "Your account and associated chat data were deleted." });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({
        message: "Chat media storage is unavailable, so the account was not deleted.",
      });
    }
    console.error("Delete account failed:", error.message);
    return res.status(500).json({ message: "Unable to delete your account right now." });
  } finally {
    client?.release();
  }
};

export const updateProfile = async (req, res) => {
  const { city, state, postalCode } = req.body ?? {};
  if (
    typeof city !== "string" ||
    !city.trim() ||
    !isIndianRegion(state) ||
    !isIndianPostalCode(postalCode)
  ) {
    return res.status(400).json({ message: "Enter a valid city, Indian state, and six-digit PIN code." });
  }
  try {
    const { rows } = await getPool().query(
      `UPDATE users
       SET city = $1, state = $2, postal_code = $3, country = 'India',
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [city.trim(), state.trim(), String(postalCode), req.user.id],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Account not found." });
    }
    return res.status(200).json({ user: toUser(rows[0]) });
  } catch (error) {
    console.error("Update Profile Error:", error.message);
    return res.status(500).json({ message: "Unable to update your profile right now." });
  }
};

export const uploadProfile = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: "No file uploaded" });
  }

  try {
    const accessUrl = await uploadFileToS3(req.file.path, "userProfile");
    return res.json({
      message: "Profile Pic Uploaded successfully",
      url: accessUrl,
    });
  } catch (error) {
    console.error("Profile upload failed:", error.message);
    return res.status(500).json({ message: "Profile upload failed" });
  }
};
