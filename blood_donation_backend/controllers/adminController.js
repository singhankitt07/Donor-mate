import { getPool } from "../config/db.js";

export const getAdminOverview = async (_req, res) => {
  try {
    const pool = getPool();
    const [pendingUsers, openRequests, accounts, totals] = await Promise.all([
      pool.query(
        `SELECT id, name, email, user_type, city, state, created_at
         FROM users
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 50`,
      ),
      pool.query(
        `SELECT id, patient_name, blood_group, unit, location, state, status, created_at
         FROM blood_requests
         WHERE status = 'open'
         ORDER BY created_at DESC
         LIMIT 50`,
      ),
      pool.query(
        `SELECT id, name, email, phone, user_type, blood_group, city, state,
                status, login_count, last_login_at, created_at
         FROM users
         ORDER BY created_at DESC
         LIMIT 200`,
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*) FROM users) AS accounts,
           (SELECT COUNT(*) FROM users WHERE user_type = 'Donor') AS donors,
           (SELECT COUNT(*) FROM users WHERE user_type = 'Donor' AND login_count > 0) AS donor_logins,
           (SELECT COUNT(*) FROM users WHERE user_type = 'Patient') AS recipients,
           (SELECT COUNT(*) FROM users WHERE user_type = 'Patient' AND login_count > 0) AS recipient_logins,
           (SELECT COUNT(*) FROM users WHERE user_type IN ('Hospital', 'Organization')) AS organizations,
           (SELECT COUNT(*) FROM users WHERE user_type IN ('Hospital', 'Organization') AND login_count > 0) AS organization_logins,
           (SELECT COUNT(*) FROM users WHERE login_count > 0) AS logged_in_accounts,
           (SELECT COALESCE(SUM(login_count), 0) FROM users) AS successful_logins,
           (SELECT COUNT(*) FROM users WHERE last_login_at >= NOW() - INTERVAL '30 days') AS recent_logins,
           (SELECT COUNT(*) FROM users WHERE user_type = 'Donor' AND available = true AND status = 'active') AS available_donors,
           (SELECT COUNT(*) FROM blood_requests WHERE status = 'open') AS open_requests`,
      ),
    ]);
    return res.status(200).json({
      pendingUsers: pendingUsers.rows,
      openRequests: openRequests.rows,
      accounts: accounts.rows,
      totals: totals.rows[0],
    });
  } catch (error) {
    console.error("Admin Overview Error:", error.message);
    return res.status(500).json({ message: "Unable to load the admin dashboard." });
  }
};

export const updateAccountStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["active", "suspended", "pending"].includes(status)) {
    return res.status(400).json({ message: "Choose a valid account status." });
  }
  try {
    const { rows } = await getPool().query(
      `UPDATE users
       SET status = $1,
           available = CASE WHEN $1 = 'active' THEN available ELSE false END,
           location_shared = CASE WHEN $1 = 'active' THEN location_shared ELSE false END,
           latitude = CASE WHEN $1 = 'active' THEN latitude ELSE NULL END,
           longitude = CASE WHEN $1 = 'active' THEN longitude ELSE NULL END,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, status`,
      [status, req.params.userId],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Account not found." });
    }
    return res.status(200).json({ user: rows[0] });
  } catch (error) {
    console.error("Update Account Status Error:", error.message);
    return res.status(500).json({ message: "Unable to update the account right now." });
  }
};

export const updateRequestStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["open", "fulfilled", "cancelled"].includes(status)) {
    return res.status(400).json({ message: "Choose a valid request status." });
  }
  try {
    const { rows } = await getPool().query(
      `WITH updated AS (
         UPDATE blood_requests SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, status, requested_by
       ), notification_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT requested_by, id, 'Blood request updated',
           'An administrator marked your request as ' || status || '.'
         FROM updated
         WHERE requested_by IS NOT NULL
         RETURNING id
       )
       SELECT id, status FROM updated`,
      [status, req.params.requestId],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Blood request not found." });
    }
    return res.status(200).json({ request: rows[0] });
  } catch (error) {
    console.error("Update Request Status Error:", error.message);
    return res.status(500).json({ message: "Unable to update the request right now." });
  }
};
