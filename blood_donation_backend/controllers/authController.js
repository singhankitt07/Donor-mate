import bcrypt from "bcryptjs";
import { getPool } from "../config/db.js";
import { uploadFileToS3 } from "../utils/s3Client.util.js";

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
    latitude,
    longitude,
    userType,
  } = req.body;

  if (!name || !email || !password || !userType || !city || !address) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await getPool().query(
      `INSERT INTO users (
        name, email, age, blood_group, gender, phone, password,
        terms_condations, profile_picture, medical_report, city, address,
        latitude, longitude, user_type
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *`,
      [
        name,
        email,
        age ? Number(age) : null,
        bloodGroup ?? null,
        gender ?? null,
        phone == null ? null : String(phone),
        passwordHash,
        termsCondations ?? null,
        profilePicture ??
          "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQIf4R5qPKHPNMyAqV-FjS_OTBB8pfUV29Phg&s",
        medicalReport ?? null,
        city,
        address,
        latitude == null ? "12.971656789" : String(latitude),
        longitude == null ? "77.59456789" : String(longitude),
        userType,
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
        city: user.city,
        address: user.address,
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
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const { rows } = await getPool().query(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    const row = rows[0];
    if (!row || !(await bcrypt.compare(password, row.password))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    res.status(200).json({ message: "Login successful", user: toUser(row) });
  } catch (error) {
    console.error("Login Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

export const getUserById = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) {
      return res.status(400).json({ message: "User ID is required" });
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
