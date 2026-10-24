import { getPool } from "../config/db.js";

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

const toBloodRequest = (row) => ({
  _id: row.id,
  patient_name: row.patient_name,
  phone: row.phone,
  unit: row.unit,
  date: row.date,
  time: row.time,
  blood_group: row.blood_group,
  location: row.location,
  note: row.note,
  requestedBy: row.requested_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toDonationRequest = (row) => ({
  _id: row.id,
  name: row.name,
  location: row.location,
  phone: row.phone,
  bloodType: row.blood_type,
  donationDate: row.donation_date,
  donationTime: row.donation_time,
  note: row.note,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const getDonors = async (req, res) => {
  try {
    const { bloodGroup, distance, lat, lng } = req.body;
    const group = bloodGroup === "All" ? null : bloodGroup || "A+";
    const { rows } = await getPool().query(
      `SELECT * FROM users
       WHERE user_type = 'Donor' AND ($1::text IS NULL OR blood_group = $1)`,
      [group],
    );

    let donors = rows.map(toUser);
    if (distance != null && lat != null && lng != null) {
      const userLat = Number.parseFloat(lat);
      const userLng = Number.parseFloat(lng);
      const maxDistance = Number.parseFloat(distance);
      donors = donors.filter((donor) => {
        const donorLat = Number.parseFloat(donor.latitude);
        const donorLng = Number.parseFloat(donor.longitude);
        if (!Number.isFinite(donorLat) || !Number.isFinite(donorLng)) {
          return false;
        }
        const dLat = deg2rad(donorLat - userLat);
        const dLng = deg2rad(donorLng - userLng);
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(deg2rad(userLat)) *
            Math.cos(deg2rad(donorLat)) *
            Math.sin(dLng / 2) ** 2;
        const distanceInKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return distanceInKm <= maxDistance;
      });
    }

    res.status(200).json({
      message: "Donors fetched successfully",
      donors: donors.slice(0, 10),
    });
  } catch (error) {
    console.error("Get Donors Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

function deg2rad(deg) {
  return deg * (Math.PI / 180);
}

export const createBloodRequest = async (req, res) => {
  try {
    const {
      patient_name,
      phone,
      unit,
      date,
      time,
      blood_group,
      location,
      note,
    } = req.body;
    const requestedBy =
      req.query.userId || "67e99111eb32dbea224507ab";

    const { rows } = await getPool().query(
      `INSERT INTO blood_requests (
        patient_name, phone, unit, date, time, blood_group, location, note, requested_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [
        patient_name,
        phone,
        unit,
        date,
        time,
        blood_group,
        location,
        note ?? null,
        requestedBy,
      ],
    );

    res.status(201).json({
      message: "Blood request created successfully",
      request: toBloodRequest(rows[0]),
    });
  } catch (error) {
    console.error("Create Blood Request Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

export const createDonor = async (req, res) => {
  try {
    const { name, location, phone, bloodType, donationDate, donationTime, note } =
      req.body;
    if (!name || !location || !phone || !bloodType || !donationDate || !donationTime) {
      return res.status(400).json({ message: "All required fields must be filled." });
    }

    const { rows } = await getPool().query(
      `INSERT INTO donation_requests (
        name, location, phone, blood_type, donation_date, donation_time, note
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *`,
      [name, location, String(phone), bloodType, donationDate, donationTime, note ?? null],
    );

    res.status(201).json({
      message: "Donor created successfully",
      donor: toDonationRequest(rows[0]),
    });
  } catch (error) {
    console.error("Error creating donor:", error.message);
    res.status(500).json({ message: "Internal server error" });
  }
};
