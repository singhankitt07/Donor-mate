import { getPool } from "../config/db.js";

const messageLimit = 100;

const hasBlockedPair = async (pool, firstId, secondId) => {
  const { rows } = await pool.query(
    `SELECT EXISTS (
       SELECT 1 FROM chat_blocks
       WHERE (user_id = $1 AND blocked_user_id = $2)
          OR (user_id = $2 AND blocked_user_id = $1)
     ) AS blocked`,
    [firstId, secondId],
  );
  return rows[0].blocked;
};

const findConversationForUser = async (pool, conversationId, userId) => {
  const { rows } = await pool.query(
    `SELECT conversation.id, conversation.kind,
            CASE
              WHEN conversation.kind = 'direct' THEN
                CASE WHEN conversation.participant_one_id = $2
                  THEN conversation.participant_two_id ELSE conversation.participant_one_id END
              ELSE NULL
            END AS other_user_id
     FROM chat_conversations AS conversation
     WHERE conversation.id = $1
       AND (
         conversation.kind = 'community'
         OR conversation.participant_one_id = $2
         OR conversation.participant_two_id = $2
       )`,
    [conversationId, userId],
  );
  const conversation = rows[0];
  if (!conversation) return null;
  if (
    conversation.kind === "direct" &&
    await hasBlockedPair(pool, userId, conversation.other_user_id)
  ) {
    return null;
  }
  return conversation;
};

export const listChatConversations = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT conversation.id, conversation.kind, conversation.name,
              other.id AS other_user_id, other.name AS other_user_name,
              latest.body AS last_message, latest.created_at AS last_message_at,
              (SELECT COUNT(*)::int
               FROM chat_messages AS unread
               WHERE unread.conversation_id = conversation.id
                 AND unread.status = 'visible'
                 AND unread.sender_id <> $1
                 AND unread.created_at > COALESCE(reads.last_read_at, 'epoch'::timestamptz)
                 AND NOT EXISTS (
                   SELECT 1 FROM chat_blocks
                   WHERE user_id = $1 AND blocked_user_id = unread.sender_id
                 )
              ) AS unread_count
       FROM chat_conversations AS conversation
       LEFT JOIN users AS other
         ON conversation.kind = 'direct'
        AND other.id = CASE
          WHEN conversation.participant_one_id = $1 THEN conversation.participant_two_id
          ELSE conversation.participant_one_id
        END
       LEFT JOIN chat_conversation_reads AS reads
         ON reads.conversation_id = conversation.id AND reads.user_id = $1
       LEFT JOIN LATERAL (
         SELECT body, created_at
         FROM chat_messages
         WHERE conversation_id = conversation.id AND status = 'visible'
         ORDER BY created_at DESC, id DESC
         LIMIT 1
       ) AS latest ON true
       WHERE conversation.id = 'community'
          OR (
            conversation.kind = 'direct'
            AND (conversation.participant_one_id = $1 OR conversation.participant_two_id = $1)
            AND other.status <> 'suspended'
            AND NOT EXISTS (
              SELECT 1 FROM chat_blocks
              WHERE (user_id = $1 AND blocked_user_id = other.id)
                 OR (user_id = other.id AND blocked_user_id = $1)
            )
          )
       ORDER BY COALESCE(latest.created_at, conversation.created_at) DESC`,
      [req.user.id],
    );
    return res.status(200).json({
      conversations: rows.map((conversation) => ({
        id: conversation.id,
        kind: conversation.kind,
        name: conversation.kind === "community" ? conversation.name : conversation.other_user_name,
        otherUserId: conversation.other_user_id,
        lastMessage: conversation.last_message,
        lastMessageAt: conversation.last_message_at,
        unreadCount: conversation.unread_count,
      })),
    });
  } catch (error) {
    console.error("List chat conversations failed:", error.message);
    return res.status(500).json({ message: "Unable to load conversations right now." });
  }
};

export const searchChatUsers = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 60) {
    return res.status(400).json({ message: "Enter between 2 and 60 characters to search members." });
  }
  try {
    const { rows } = await getPool().query(
      `SELECT id, name, user_type
       FROM users AS target
       WHERE target.id <> $1
         AND target.status <> 'suspended'
         AND target.name ILIKE $2
         AND NOT EXISTS (
           SELECT 1 FROM chat_blocks
           WHERE (user_id = $1 AND blocked_user_id = target.id)
              OR (user_id = target.id AND blocked_user_id = $1)
         )
       ORDER BY target.name
       LIMIT 20`,
      [req.user.id, `%${query}%`],
    );
    return res.status(200).json({ users: rows });
  } catch (error) {
    console.error("Search chat members failed:", error.message);
    return res.status(500).json({ message: "Unable to search members right now." });
  }
};

export const createDirectConversation = async (req, res) => {
  const targetId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
  if (!targetId || targetId === req.user.id) {
    return res.status(400).json({ message: "Choose another member to start a conversation." });
  }
  try {
    const pool = getPool();
    const { rows: targetRows } = await pool.query(
      "SELECT id, status FROM users WHERE id = $1",
      [targetId],
    );
    if (!targetRows[0] || targetRows[0].status === "suspended") {
      return res.status(404).json({ message: "That member is not available." });
    }
    if (await hasBlockedPair(pool, req.user.id, targetId)) {
      return res.status(403).json({ message: "This conversation is unavailable because one member has blocked the other." });
    }

    const [firstId, secondId] = [req.user.id, targetId].sort();
    let { rows } = await pool.query(
      `INSERT INTO chat_conversations
         (kind, participant_one_id, participant_two_id, created_by)
       VALUES ('direct', $1, $2, $3)
       ON CONFLICT (participant_one_id, participant_two_id) WHERE kind = 'direct'
       DO NOTHING
       RETURNING id`,
      [firstId, secondId, req.user.id],
    );
    if (!rows[0]) {
      ({ rows } = await pool.query(
        `SELECT id FROM chat_conversations
         WHERE kind = 'direct' AND participant_one_id = $1 AND participant_two_id = $2`,
        [firstId, secondId],
      ));
    }
    return res.status(200).json({ conversationId: rows[0].id });
  } catch (error) {
    console.error("Create direct conversation failed:", error.message);
    return res.status(500).json({ message: "Unable to start that conversation right now." });
  }
};

export const getChatMessages = async (req, res) => {
  try {
    const pool = getPool();
    const conversation = await findConversationForUser(pool, req.params.conversationId, req.user.id);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    const { rows } = await pool.query(
      `SELECT message.id, message.body, message.created_at, message.sender_id,
              sender.name AS sender_name
       FROM chat_messages AS message
       JOIN users AS sender ON sender.id = message.sender_id
       WHERE message.conversation_id = $1
         AND message.status = 'visible'
         AND (message.sender_id = $2 OR NOT EXISTS (
           SELECT 1 FROM chat_blocks
           WHERE user_id = $2 AND blocked_user_id = message.sender_id
         ))
       ORDER BY message.created_at DESC, message.id DESC
       LIMIT $3`,
      [conversation.id, req.user.id, messageLimit],
    );
    const messages = rows.reverse();
    const latestMessageId = messages.at(-1)?.id;
    if (latestMessageId) {
      await pool.query(
        `INSERT INTO chat_conversation_reads (conversation_id, user_id, last_read_at)
         SELECT $1, $2, created_at
         FROM chat_messages
         WHERE id = $3
         ON CONFLICT (conversation_id, user_id)
         DO UPDATE SET last_read_at = GREATEST(
           chat_conversation_reads.last_read_at, EXCLUDED.last_read_at
         )`,
        [conversation.id, req.user.id, latestMessageId],
      );
    }
    return res.status(200).json({ messages });
  } catch (error) {
    console.error("Load chat messages failed:", error.message);
    return res.status(500).json({ message: "Unable to load messages right now." });
  }
};

export const sendChatMessage = async (req, res) => {
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!body || body.length > 2000) {
    return res.status(400).json({ message: "Messages must contain between 1 and 2,000 characters." });
  }
  try {
    const pool = getPool();
    const conversation = await findConversationForUser(pool, req.params.conversationId, req.user.id);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }
    const { rows } = await pool.query(
      `INSERT INTO chat_messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, body, created_at, sender_id`,
      [conversation.id, req.user.id, body],
    );
    return res.status(201).json({
      message: rows[0],
    });
  } catch (error) {
    console.error("Send chat message failed:", error.message);
    return res.status(500).json({ message: "Unable to send your message right now." });
  }
};

export const reportChatMessage = async (req, res) => {
  const details = typeof req.body?.details === "string" ? req.body.details.trim() : "";
  if (details.length < 10 || details.length > 1000) {
    return res.status(400).json({ message: "Please provide 10 to 1,000 characters describing the concern." });
  }
  try {
    const { rows: messages } = await getPool().query(
      `SELECT message.id, message.sender_id
       FROM chat_messages AS message
       JOIN chat_conversations AS conversation ON conversation.id = message.conversation_id
       WHERE message.id = $1
         AND message.sender_id <> $2
         AND message.status = 'visible'
         AND (
           conversation.kind = 'community'
           OR conversation.participant_one_id = $2
           OR conversation.participant_two_id = $2
         )`,
      [req.params.messageId, req.user.id],
    );
    if (!messages[0]) {
      return res.status(404).json({ message: "That message is not available to report." });
    }
    await getPool().query(
      `INSERT INTO chat_reports (reporter_id, message_id, details)
       VALUES ($1, $2, $3)`,
      [req.user.id, messages[0].id, details],
    );
    return res.status(201).json({ message: "Your report was sent for administrator review." });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "You have already reported that message." });
    }
    console.error("Report chat message failed:", error.message);
    return res.status(500).json({ message: "Unable to submit the report right now." });
  }
};

export const reportChatUser = async (req, res) => {
  const details = typeof req.body?.details === "string" ? req.body.details.trim() : "";
  if (details.length < 10 || details.length > 1000) {
    return res.status(400).json({ message: "Please provide 10 to 1,000 characters describing the concern." });
  }
  if (req.params.userId === req.user.id) {
    return res.status(400).json({ message: "You cannot report your own account." });
  }
  try {
    const { rows } = await getPool().query(
      `INSERT INTO chat_reports (reporter_id, reported_user_id, details)
       SELECT $1, id, $3 FROM users
       WHERE id = $2 AND status <> 'suspended'
       RETURNING id`,
      [req.user.id, req.params.userId, details],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "That member is not available to report." });
    }
    return res.status(201).json({ message: "Your report was sent for administrator review." });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "You have already reported that member." });
    }
    console.error("Report chat member failed:", error.message);
    return res.status(500).json({ message: "Unable to submit the report right now." });
  }
};

export const listBlockedChatUsers = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT blocked.id, blocked.name, chat_blocks.created_at
       FROM chat_blocks
       JOIN users AS blocked ON blocked.id = chat_blocks.blocked_user_id
       WHERE chat_blocks.user_id = $1
       ORDER BY blocked.name`,
      [req.user.id],
    );
    return res.status(200).json({ blockedUsers: rows });
  } catch (error) {
    console.error("List blocked chat users failed:", error.message);
    return res.status(500).json({ message: "Unable to load blocked members right now." });
  }
};

export const blockChatUser = async (req, res) => {
  const blockedUserId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
  if (!blockedUserId || blockedUserId === req.user.id) {
    return res.status(400).json({ message: "Choose another member to block." });
  }
  try {
    const { rows } = await getPool().query(
      `INSERT INTO chat_blocks (user_id, blocked_user_id)
       SELECT $1, id FROM users WHERE id = $2 AND status <> 'suspended'
       ON CONFLICT (user_id, blocked_user_id) DO NOTHING
       RETURNING blocked_user_id`,
      [req.user.id, blockedUserId],
    );
    if (!rows[0]) {
      const { rows: existing } = await getPool().query(
        "SELECT id FROM users WHERE id = $1 AND status <> 'suspended'",
        [blockedUserId],
      );
      if (!existing[0]) return res.status(404).json({ message: "That member is not available." });
    }
    return res.status(200).json({ message: "Member blocked.", userId: blockedUserId });
  } catch (error) {
    console.error("Block chat member failed:", error.message);
    return res.status(500).json({ message: "Unable to block that member right now." });
  }
};

export const unblockChatUser = async (req, res) => {
  try {
    const { rowCount } = await getPool().query(
      "DELETE FROM chat_blocks WHERE user_id = $1 AND blocked_user_id = $2",
      [req.user.id, req.params.userId],
    );
    if (!rowCount) return res.status(404).json({ message: "That member is not in your block list." });
    return res.status(200).json({ message: "Member unblocked." });
  } catch (error) {
    console.error("Unblock chat member failed:", error.message);
    return res.status(500).json({ message: "Unable to unblock that member right now." });
  }
};
