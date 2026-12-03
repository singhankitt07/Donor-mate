import { getPool } from "../config/db.js";
import { publishChatConversationUpdates } from "../services/chatRealtime.js";

export const getAdminOverview = async (_req, res) => {
  try {
    const pool = getPool();
    await pool.query(
      `UPDATE blood_requests
       SET status = 'expired', updated_at = NOW()
       WHERE status = 'open'
         AND expires_at <= (NOW() AT TIME ZONE 'Asia/Kolkata')`,
    );
    const [pendingUsers, openRequests, safetyReports, chatReports, supportThreads, accounts, totals] = await Promise.all([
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
        `SELECT reports.id, reports.request_id, reports.details, reports.status,
                reports.created_at, reporter.name AS reporter_name,
                requests.patient_name, requests.blood_group, requests.location
         FROM safety_reports AS reports
         JOIN users AS reporter ON reporter.id = reports.reporter_id
         JOIN blood_requests AS requests ON requests.id = reports.request_id
         WHERE reports.status = 'open'
         ORDER BY reports.created_at ASC
         LIMIT 50`,
      ),
      pool.query(
        `SELECT report.id, report.message_id, report.reported_user_id,
                report.details, report.status, report.created_at,
                reporter.name AS reporter_name,
                reported_user.name AS reported_user_name,
                message.body AS message_body,
                sender.name AS message_sender_name
         FROM chat_reports AS report
         JOIN users AS reporter ON reporter.id = report.reporter_id
         LEFT JOIN users AS reported_user ON reported_user.id = report.reported_user_id
         LEFT JOIN chat_messages AS message ON message.id = report.message_id
         LEFT JOIN users AS sender ON sender.id = message.sender_id
         WHERE report.status = 'open'
         ORDER BY report.created_at ASC
         LIMIT 50`,
      ),
      pool.query(
        `SELECT conversation.id, conversation.support_status, conversation.created_at,
                requester.id AS requester_id, requester.name AS requester_name,
                latest.created_at AS last_message_at,
                CASE
                  WHEN latest.attachment_type = 'image' THEN 'Image'
                  WHEN latest.attachment_type = 'audio' THEN 'Voice note'
                  WHEN latest.attachment_type = 'video' THEN 'Video'
                  ELSE latest.body
                END AS last_message
         FROM chat_conversations AS conversation
         JOIN users AS requester ON requester.id = conversation.support_user_id
         LEFT JOIN LATERAL (
           SELECT body, attachment_type, created_at
           FROM chat_messages
           WHERE conversation_id = conversation.id AND status = 'visible'
           ORDER BY created_at DESC, id DESC
           LIMIT 1
         ) AS latest ON true
         WHERE conversation.kind = 'support'
         ORDER BY (conversation.support_status = 'open') DESC,
                  COALESCE(latest.created_at, conversation.created_at) DESC
         LIMIT 100`,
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
           (SELECT COUNT(*) FROM users WHERE user_type = 'Donor' AND available = true AND status = 'active' AND location_shared = true AND availability_confirmed_at >= NOW() - INTERVAL '30 days') AS available_donors,
           (SELECT COUNT(*) FROM blood_requests WHERE status = 'open') AS open_requests,
           (SELECT COUNT(*) FROM chat_conversations
            WHERE kind = 'support' AND support_status = 'open') AS open_support_threads`,
      ),
    ]);
    return res.status(200).json({
      pendingUsers: pendingUsers.rows,
      openRequests: openRequests.rows,
      safetyReports: safetyReports.rows,
      chatReports: chatReports.rows,
      supportThreads: supportThreads.rows,
      accounts: accounts.rows,
      totals: totals.rows[0],
    });
  } catch (error) {
    console.error("Admin Overview Error:", error.message);
    return res.status(500).json({ message: "Unable to load the admin dashboard." });
  }
};

export const updateSupportConversation = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["open", "resolved"].includes(status)) {
    return res.status(400).json({ message: "Choose open or resolved for this support conversation." });
  }
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `UPDATE chat_conversations
       SET support_status = $1
       WHERE id = $2 AND kind = 'support'
       RETURNING id, support_status`,
      [status, req.params.conversationId],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Support conversation not found." });
    }
    await pool.query("SELECT pg_notify('chat_messages', $1)", [rows[0].id]);
    await publishChatConversationUpdates(pool, [rows[0].id]);
    return res.status(200).json({ conversation: rows[0] });
  } catch (error) {
    console.error("Update support conversation failed:", error.message);
    return res.status(500).json({ message: "Unable to update the support conversation right now." });
  }
};

export const updateChatReport = async (req, res) => {
  const { status, action = null } = req.body ?? {};
  if (!["reviewed", "dismissed"].includes(status)) {
    return res.status(400).json({ message: "Choose reviewed or dismissed for this report." });
  }
  if (![null, "hide_message", "suspend_user"].includes(action)) {
    return res.status(400).json({ message: "Choose a valid moderation action." });
  }
  if (action && status !== "reviewed") {
    return res.status(400).json({ message: "Moderation actions require marking the report reviewed." });
  }

  let client;
  let updatedConversationId;
  try {
    client = await getPool().connect();
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT message_id, reported_user_id
       FROM chat_reports
       WHERE id = $1 AND status = 'open'
       FOR UPDATE`,
      [req.params.reportId],
    );
    const report = rows[0];
    if (!report) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Open chat report not found." });
    }

    if (action === "hide_message") {
      if (!report.message_id) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "This report is not about a message." });
      }
      const { rows: messageRows } = await client.query(
        `UPDATE chat_messages
         SET status = 'hidden'
         WHERE id = $1
         RETURNING conversation_id`,
        [report.message_id],
      );
      updatedConversationId = messageRows[0]?.conversation_id;
    } else if (action === "suspend_user") {
      if (!report.reported_user_id || report.reported_user_id === req.user.id) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "This report cannot be used to suspend that account." });
      }
      await client.query(
        `UPDATE users
         SET status = 'suspended', available = false, location_shared = false,
             latitude = NULL, longitude = NULL, availability_confirmed_at = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [report.reported_user_id],
      );
    }

    await client.query(
      "UPDATE chat_reports SET status = $1 WHERE id = $2",
      [status, req.params.reportId],
    );
    await client.query("COMMIT");
    if (updatedConversationId) {
      await publishChatConversationUpdates(getPool(), [updatedConversationId]);
    }
    return res.status(200).json({ report: { id: req.params.reportId, status, action } });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    console.error("Update chat report failed:", error.message);
    return res.status(500).json({ message: "Unable to update the chat report right now." });
  } finally {
    client?.release();
  }
};

export const updateChatPin = async (req, res) => {
  const pinned = req.body?.pinned;
  if (typeof pinned !== "boolean") {
    return res.status(400).json({ message: "Choose whether to pin or unpin the message." });
  }
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT message.id, message.conversation_id
       FROM chat_messages AS message
       JOIN chat_conversations AS conversation ON conversation.id = message.conversation_id
       WHERE message.id = $1 AND message.status = 'visible'
         AND conversation.kind = 'community'`,
      [req.params.messageId],
    );
    if (!rows[0]) return res.status(404).json({ message: "That community message is not available." });
    if (pinned) {
      await pool.query(
        `INSERT INTO chat_pinned_messages (conversation_id, message_id, pinned_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (conversation_id) DO UPDATE
         SET message_id = EXCLUDED.message_id,
             pinned_by = EXCLUDED.pinned_by,
             pinned_at = NOW()`,
        [rows[0].conversation_id, rows[0].id, req.user.id],
      );
    } else {
      await pool.query(
        "DELETE FROM chat_pinned_messages WHERE conversation_id = $1 AND message_id = $2",
        [rows[0].conversation_id, rows[0].id],
      );
    }
    await pool.query("SELECT pg_notify('chat_messages', $1)", [rows[0].conversation_id]);
    await publishChatConversationUpdates(pool, [rows[0].conversation_id]);
    return res.status(200).json({ pinned });
  } catch (error) {
    console.error("Update chat pin failed:", error.message);
    return res.status(500).json({ message: "Unable to update the pinned message right now." });
  }
};

export const updateSafetyReportStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["reviewed", "dismissed"].includes(status)) {
    return res.status(400).json({ message: "Choose reviewed or dismissed for this report." });
  }
  try {
    const { rows } = await getPool().query(
      `UPDATE safety_reports
       SET status = $1
       WHERE id = $2
       RETURNING id, status`,
      [status, req.params.reportId],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Safety report not found." });
    }
    return res.status(200).json({ report: rows[0] });
  } catch (error) {
    console.error("Update Safety Report Error:", error.message);
    return res.status(500).json({ message: "Unable to update the safety report right now." });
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
           availability_confirmed_at = CASE WHEN $1 = 'active' THEN availability_confirmed_at ELSE NULL END,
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
           AND ($1 <> 'open' OR expires_at > (NOW() AT TIME ZONE 'Asia/Kolkata'))
         RETURNING id, status, requested_by
       ), notification_added AS (
         INSERT INTO notifications (user_id, request_id, title, message)
         SELECT requested_by, id, 'Blood request updated',
           'An administrator marked your request as ' || status || '.'
         FROM updated
         WHERE requested_by IS NOT NULL
         UNION ALL
         SELECT responses.donor_id, updated.id, 'Blood request updated',
           'An administrator marked this request as ' || updated.status || '.'
         FROM updated
         JOIN blood_request_responses AS responses ON responses.request_id = updated.id
         WHERE responses.status IN ('interested', 'accepted')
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
