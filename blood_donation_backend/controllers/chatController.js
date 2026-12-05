import { getPool } from "../config/db.js";
import { subscribeToChatNotifications } from "../services/chatEvents.js";
import {
  ChatRealtimeConfigurationError,
  createChatRealtimeTokenRequest,
  publishChatConversationUpdates,
  publishChatMessageUpdates,
} from "../services/chatRealtime.js";
import {
  ChatAttachmentValidationError,
  ChatMediaConfigurationError,
  getChatAttachmentUrl,
  removeChatAttachment,
  storeChatAttachment,
} from "../services/chatMedia.js";

const messageLimit = 50;
const receiptBatchLimit = 100;
const allowedReactions = new Set(["❤️", "👍", "🙏", "🎉", "😊"]);
const allowedChatThemes = new Set(["rose", "ocean", "meadow", "lavender", "sunset"]);
const allowedAppearanceModes = new Set(["light", "dark", "system"]);
const allowedUserSettings = new Set([
  "about",
  "profilePhotoVisibility",
  "aboutVisibility",
  "wallpaper",
  "fontSize",
  "enterIsSend",
  "autoDownloadMedia",
  "messageNotifications",
  "notificationSound",
  "groupNotifications",
]);
const allowedVisibility = new Set(["everyone", "nobody"]);
const allowedWallpapers = new Set(["default", "warm", "calm", "mint"]);
const allowedFontSizes = new Set(["small", "medium", "large"]);
const allowedAutoDownloadModes = new Set(["never", "wifi", "always"]);

const refreshMessageReceiptState = async (pool, messageIds) => {
  if (!messageIds.length) return;
  const { rows } = await pool.query(
    `WITH receipt_totals AS (
       SELECT message_id,
              COUNT(*)::int AS recipient_count,
              COUNT(*) FILTER (
                WHERE delivery_status IN ('delivered', 'read')
              )::int AS delivered_count,
              COUNT(*) FILTER (
                WHERE delivery_status = 'read'
                  AND COALESCE(preferences.read_receipts_enabled, true)
              )::int AS read_count,
              COUNT(*) FILTER (
                WHERE COALESCE(preferences.read_receipts_enabled, true)
              )::int AS read_recipient_count,
              MAX(delivered_at) AS delivered_at,
              MAX(read_at) FILTER (
                WHERE COALESCE(preferences.read_receipts_enabled, true)
              ) AS read_at
       FROM chat_message_receipts AS receipt
       LEFT JOIN chat_user_preferences AS preferences
         ON preferences.user_id = receipt.user_id
       WHERE message_id = ANY($1::text[])
       GROUP BY message_id
     ),
     next_states AS (
       SELECT message_id,
              CASE
                WHEN read_recipient_count > 0
                  AND read_count = read_recipient_count THEN 'read'
                WHEN recipient_count > 0 AND delivered_count = recipient_count THEN 'delivered'
                ELSE 'sent'
              END AS delivery_status,
              delivered_at,
              read_at
       FROM receipt_totals
     )
     UPDATE chat_messages AS message
     SET delivery_status = CASE
           WHEN next_states.delivery_status = 'read' THEN 'read'
           WHEN message.delivery_status = 'delivered'
             OR next_states.delivery_status = 'delivered' THEN 'delivered'
           ELSE 'sent'
         END,
         delivered_at = CASE
           WHEN message.delivered_at IS NOT NULL THEN message.delivered_at
           WHEN next_states.delivery_status IN ('delivered', 'read')
             THEN COALESCE(next_states.delivered_at, NOW())
           ELSE NULL
         END,
         read_at = CASE
           WHEN next_states.delivery_status = 'read'
             THEN COALESCE(next_states.read_at, message.read_at, NOW())
           ELSE NULL
         END
     FROM next_states
     WHERE message.id = next_states.message_id
     RETURNING message.conversation_id`,
    [messageIds],
  );
  const conversationIds = [...new Set(rows.map((row) => row.conversation_id))];
  if (conversationIds.length) {
    await pool.query(
      `SELECT pg_notify('chat_messages', conversations.conversation_id)
       FROM unnest($1::text[]) AS conversations(conversation_id)`,
      [conversationIds],
    );
  }
};

const markPendingMessagesDelivered = async (pool, userId, conversationId = null) => {
  const { rows } = await pool.query(
    `UPDATE chat_message_receipts AS receipt
     SET delivery_status = 'delivered',
         delivered_at = COALESCE(receipt.delivered_at, NOW())
     FROM chat_messages AS message
     WHERE receipt.message_id = message.id
       AND receipt.user_id = $1
       AND receipt.delivery_status = 'sent'
       AND ($2::text IS NULL OR message.conversation_id = $2)
       AND message.status = 'visible'
     RETURNING receipt.message_id`,
    [userId, conversationId],
  );
  await refreshMessageReceiptState(pool, rows.map((row) => row.message_id));
  await publishChatMessageUpdates(pool, rows.map((row) => row.message_id));
  return rows.length;
};

const findConversationForUser = async (pool, conversationId, userId, isAdmin = false) => {
  const { rows } = await pool.query(
    `SELECT conversation.id, conversation.kind, conversation.support_status,
            CASE
              WHEN conversation.kind = 'direct' THEN
                CASE WHEN conversation.participant_one_id = $2
                  THEN conversation.participant_two_id ELSE conversation.participant_one_id END
              WHEN conversation.kind = 'support' AND $3::boolean
                THEN conversation.support_user_id
              ELSE NULL
            END AS other_user_id
     FROM chat_conversations AS conversation
     WHERE conversation.id = $1
       AND (
         conversation.kind = 'community'
         OR conversation.participant_one_id = $2
         OR conversation.participant_two_id = $2
          OR (
            conversation.kind = 'group'
            AND EXISTS (
              SELECT 1 FROM chat_conversation_members AS member
              WHERE member.conversation_id = conversation.id
                AND member.user_id = $2
            )
          )
          OR (
            conversation.kind = 'support'
            AND (conversation.support_user_id = $2 OR $3::boolean)
          )
        )
       AND (
         conversation.kind = 'community'
         OR NOT EXISTS (
           SELECT 1
           FROM chat_blocks
           WHERE (user_id = $2 AND blocked_user_id = CASE
                    WHEN conversation.participant_one_id = $2
                    THEN conversation.participant_two_id ELSE conversation.participant_one_id END)
              OR (blocked_user_id = $2 AND user_id = CASE
                    WHEN conversation.participant_one_id = $2
                    THEN conversation.participant_two_id ELSE conversation.participant_one_id END)
         )
       )`,
    [conversationId, userId, isAdmin],
  );
  return rows[0] ?? null;
};

export const listChatConversations = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT conversation.id, conversation.kind, conversation.name, conversation.topic,
             conversation.support_status, support_user.name AS support_user_name,
             conversation.icon,
              other.id AS other_user_id, other.name AS other_user_name,
             (other_profile.avatar_key IS NOT NULL
               AND COALESCE(other_preferences.settings->>'profilePhotoVisibility', 'everyone') <> 'nobody'
             ) AS other_has_avatar,
              CASE
                WHEN latest.attachment_type = 'image' THEN 'Image'
                WHEN latest.attachment_type = 'audio' THEN 'Voice note'
                WHEN latest.attachment_type = 'video' THEN 'Video'
                ELSE latest.body
              END AS last_message,
              latest.created_at AS last_message_at,
              COALESCE(preferences.muted, false) AS muted,
              (SELECT COUNT(*)::int
               FROM chat_messages AS unread
               WHERE unread.conversation_id = conversation.id
                 AND unread.status = 'visible'
                 AND unread.sender_id <> $1
                 AND unread.created_at > COALESCE(reads.last_read_at, 'epoch'::timestamptz)
                 AND NOT COALESCE(preferences.muted, false)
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
       LEFT JOIN users AS support_user
         ON conversation.kind = 'support'
        AND support_user.id = conversation.support_user_id
       LEFT JOIN chat_profiles AS other_profile ON other_profile.user_id = other.id
       LEFT JOIN chat_user_preferences AS other_preferences ON other_preferences.user_id = other.id
       LEFT JOIN chat_conversation_reads AS reads
         ON reads.conversation_id = conversation.id AND reads.user_id = $1
       LEFT JOIN chat_conversation_preferences AS preferences
         ON preferences.conversation_id = conversation.id AND preferences.user_id = $1
       LEFT JOIN LATERAL (
         SELECT body, attachment_type, created_at
         FROM chat_messages
         WHERE conversation_id = conversation.id AND status = 'visible'
         ORDER BY created_at DESC, id DESC
         LIMIT 1
       ) AS latest ON true
       WHERE conversation.kind = 'community'
          OR (
            conversation.kind = 'group'
            AND EXISTS (
              SELECT 1 FROM chat_conversation_members AS member
              WHERE member.conversation_id = conversation.id AND member.user_id = $1
            )
          )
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
          OR (
            conversation.kind = 'support'
            AND (conversation.support_user_id = $1 OR $2::boolean)
          )
       ORDER BY COALESCE(latest.created_at, conversation.created_at) DESC`,
      [req.user.id, req.user.isAdmin],
    );
    return res.status(200).json({
      conversations: rows.map((conversation) => ({
        id: conversation.id,
        kind: conversation.kind,
        name: conversation.kind === "direct"
          ? conversation.other_user_name
          : conversation.kind === "support"
            ? req.user.isAdmin
              ? `Support · ${conversation.support_user_name ?? "Member"}`
              : "Donor Mate Support"
            : conversation.name,
        icon: conversation.icon,
        topic: conversation.topic,
        supportStatus: conversation.kind === "support" ? conversation.support_status : null,
        muted: conversation.muted,
        otherUserId: conversation.other_user_id,
        otherHasAvatar: conversation.other_has_avatar,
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

export const createOrReopenSupportConversation = async (req, res) => {
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `INSERT INTO chat_conversations (
         kind, name, topic, created_by, support_user_id, support_status
       )
       VALUES ('support', 'Donor Mate Support', 'Private support conversation', $1, $1, 'open')
       ON CONFLICT (support_user_id) WHERE kind = 'support'
       DO UPDATE SET support_status = 'open'
       RETURNING id, support_status`,
      [req.user.id],
    );
    if (!rows[0]) throw new Error("Support conversation was not returned after saving.");
    await pool.query("SELECT pg_notify('chat_messages', $1)", [rows[0].id]);
    await publishChatConversationUpdates(pool, [rows[0].id]);
    return res.status(200).json({
      conversationId: rows[0].id,
      supportStatus: rows[0].support_status,
    });
  } catch (error) {
    console.error("Open support conversation failed:", error.message);
    return res.status(500).json({ message: "Unable to open the support conversation right now." });
  }
};

export const getCommunityChatSummary = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT
         (SELECT COUNT(*)::int FROM users WHERE status <> 'suspended') AS total_members,
         (SELECT COUNT(*)::int
          FROM chat_presence
          WHERE is_online = true
            AND last_seen_at > NOW() - INTERVAL '60 seconds') AS online_members,
         (SELECT COUNT(*)::int FROM chat_conversations WHERE kind = 'community') AS community_rooms`,
    );
    const summary = rows[0] ?? {};
    return res.status(200).json({
      summary: {
        totalMembers: Number(summary.total_members ?? 0),
        onlineMembers: Number(summary.online_members ?? 0),
        communityRooms: Number(summary.community_rooms ?? 0),
      },
    });
  } catch (error) {
    console.error("Load chat community summary failed:", error.message);
    return res.status(500).json({ message: "Unable to load community activity right now." });
  }
};

export const searchChatMessages = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const conversationId = typeof req.query.conversationId === "string"
    ? req.query.conversationId
    : "";
  if (query.length < 2 || query.length > 100 || !conversationId) {
    return res.status(400).json({ message: "Choose a conversation and enter 2 to 100 characters to search." });
  }
  try {
    const pool = getPool();
    const conversation = await findConversationForUser(pool, conversationId, req.user.id, req.user.isAdmin);
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    const { rows } = await pool.query(
      `SELECT message.id, message.body, message.created_at, message.sender_id,
              sender.name AS sender_name
       FROM chat_messages AS message
       JOIN users AS sender ON sender.id = message.sender_id
       WHERE message.conversation_id = $1
         AND message.status = 'visible'
         AND message.body ILIKE $2
         AND (message.sender_id = $3 OR NOT EXISTS (
           SELECT 1 FROM chat_blocks
           WHERE user_id = $3 AND blocked_user_id = message.sender_id
         ))
       ORDER BY message.created_at DESC
       LIMIT 20`,
      [conversation.id, `%${query}%`, req.user.id],
    );
    return res.status(200).json({ messages: rows });
  } catch (error) {
    console.error("Search chat messages failed:", error.message);
    return res.status(500).json({ message: "Unable to search messages right now." });
  }
};

export const getChatPreferences = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT
         COALESCE((
           SELECT json_agg(json_build_object(
             'conversationId', conversation_id, 'muted', muted
           ))
           FROM chat_conversation_preferences
           WHERE user_id = $1
         ), '[]'::json) AS conversations,
         COALESCE((
           SELECT theme FROM chat_user_preferences WHERE user_id = $1
         ), 'rose') AS theme,
         COALESCE((
           SELECT read_receipts_enabled FROM chat_user_preferences WHERE user_id = $1
         ), true) AS read_receipts_enabled,
         COALESCE((
           SELECT appearance_mode FROM chat_user_preferences WHERE user_id = $1
         ), 'system') AS appearance_mode,
         COALESCE((
           SELECT show_online FROM chat_user_preferences WHERE user_id = $1
         ), true) AS show_online,
         COALESCE((
           SELECT settings FROM chat_user_preferences WHERE user_id = $1
         ), '{}'::jsonb) AS settings`,
      [req.user.id],
    );
    return res.status(200).json({
      conversations: rows[0].conversations,
      theme: rows[0].theme,
      readReceiptsEnabled: rows[0].read_receipts_enabled,
      appearanceMode: rows[0].appearance_mode,
      showOnline: rows[0].show_online,
      settings: rows[0].settings,
    });
  } catch (error) {
    console.error("Load chat preferences failed:", error.message);
    return res.status(500).json({ message: "Unable to load chat preferences right now." });
  }
};

export const updateChatPreferences = async (req, res) => {
  const {
    conversationId,
    muted,
    theme,
    readReceiptsEnabled,
    appearanceMode,
    showOnline,
    settings,
  } = req.body ?? {};
  const settingsEntries = settings && typeof settings === "object" && !Array.isArray(settings)
    ? Object.entries(settings)
    : [];
  const settingsInvalid =
    settings !== undefined &&
    (settings === null ||
      typeof settings !== "object" ||
      Array.isArray(settings) ||
      settingsEntries.some(([key, value]) => {
        if (!allowedUserSettings.has(key)) return true;
        if (key === "about") return typeof value !== "string" || value.length > 300;
        if (key === "profilePhotoVisibility" || key === "aboutVisibility") {
          return typeof value !== "string" || !allowedVisibility.has(value);
        }
        if (key === "wallpaper") return typeof value !== "string" || !allowedWallpapers.has(value);
        if (key === "fontSize") return typeof value !== "string" || !allowedFontSizes.has(value);
        if (key === "autoDownloadMedia") {
          return typeof value !== "string" || !allowedAutoDownloadModes.has(value);
        }
        return typeof value !== "boolean";
      }));
  if (
    (conversationId !== undefined &&
      (typeof conversationId !== "string" || typeof muted !== "boolean")) ||
    (theme !== undefined && (typeof theme !== "string" || !allowedChatThemes.has(theme))) ||
    (readReceiptsEnabled !== undefined && typeof readReceiptsEnabled !== "boolean") ||
    (appearanceMode !== undefined &&
      (typeof appearanceMode !== "string" || !allowedAppearanceModes.has(appearanceMode))) ||
    (showOnline !== undefined && typeof showOnline !== "boolean") ||
    settingsInvalid ||
    (conversationId === undefined && theme === undefined &&
      readReceiptsEnabled === undefined && appearanceMode === undefined &&
      showOnline === undefined && settings === undefined)
  ) {
    return res.status(400).json({ message: "Choose a valid chat notification or appearance preference." });
  }
  try {
    const pool = getPool();
    if (conversationId !== undefined) {
      const conversation = await findConversationForUser(pool, conversationId, req.user.id, req.user.isAdmin);
      if (!conversation) return res.status(404).json({ message: "Conversation not found." });
      await pool.query(
        `INSERT INTO chat_conversation_preferences (conversation_id, user_id, muted)
         VALUES ($1, $2, $3)
         ON CONFLICT (conversation_id, user_id) DO UPDATE SET muted = EXCLUDED.muted`,
        [conversation.id, req.user.id, muted],
      );
    }
    if (theme !== undefined) {
      await pool.query(
        `INSERT INTO chat_user_preferences (user_id, theme)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE
         SET theme = EXCLUDED.theme,
             updated_at = NOW()`,
        [req.user.id, theme],
      );
    }
    if (readReceiptsEnabled !== undefined || appearanceMode !== undefined) {
      await pool.query(
        `INSERT INTO chat_user_preferences (
           user_id, read_receipts_enabled, appearance_mode
         )
         VALUES ($1, COALESCE($2, true), COALESCE($3, 'system'))
         ON CONFLICT (user_id) DO UPDATE
         SET read_receipts_enabled = COALESCE($2, chat_user_preferences.read_receipts_enabled),
             appearance_mode = COALESCE($3, chat_user_preferences.appearance_mode),
             updated_at = NOW()`,
        [req.user.id, readReceiptsEnabled ?? null, appearanceMode ?? null],
      );
      if (readReceiptsEnabled === false) {
        const { rows } = await pool.query(
          `SELECT message_id
           FROM chat_message_receipts
           WHERE user_id = $1 AND delivery_status = 'read'`,
          [req.user.id],
        );
        const messageIds = rows.map((row) => row.message_id);
        await refreshMessageReceiptState(pool, messageIds);
        await publishChatMessageUpdates(pool, messageIds);
      }
    }
    if (showOnline !== undefined || settings !== undefined) {
      await pool.query(
        `INSERT INTO chat_user_preferences (user_id, show_online, settings)
         VALUES ($1, COALESCE($2, true), COALESCE($3::jsonb, '{}'::jsonb))
         ON CONFLICT (user_id) DO UPDATE
         SET show_online = COALESCE($2, chat_user_preferences.show_online),
             settings = chat_user_preferences.settings || COALESCE($3::jsonb, '{}'::jsonb),
             updated_at = NOW()`,
        [req.user.id, showOnline ?? null, settings === undefined ? null : JSON.stringify(settings)],
      );
    }
    return res.status(200).json({ message: "Chat preferences updated." });
  } catch (error) {
    console.error("Update chat preferences failed:", error.message);
    return res.status(500).json({ message: "Unable to update chat preferences right now." });
  }
};

export const updateChatPresence = async (req, res) => {
  const conversationId = typeof req.body?.conversationId === "string"
    ? req.body.conversationId.trim()
    : "";
  if (
    (req.body?.conversationId !== undefined && !conversationId) ||
    (req.body?.typing !== undefined && typeof req.body.typing !== "boolean") ||
    (req.body?.typing === true && !conversationId)
  ) {
    return res.status(400).json({ message: "Choose a valid chat presence update." });
  }
  const typing = req.body?.typing === true;
  try {
    const pool = getPool();
    const conversation = conversationId
      ? await findConversationForUser(pool, conversationId, req.user.id, req.user.isAdmin)
      : null;
    if (conversationId && !conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }
    await pool.query(
      `INSERT INTO chat_presence (
         user_id, conversation_id, typing_updated_at, last_seen_at, is_online
       )
       VALUES ($1, $2, CASE WHEN $3 THEN NOW() ELSE NULL END, NOW(), true)
       ON CONFLICT (user_id) DO UPDATE
       SET conversation_id = EXCLUDED.conversation_id,
           typing_updated_at = CASE WHEN $3 THEN NOW() ELSE NULL END,
           last_seen_at = NOW(),
           is_online = true`,
      [req.user.id, conversation?.id ?? null, typing],
    );
    if (!conversation) {
      return res.status(200).json({
        onlineCount: 0,
        typingMembers: [],
        otherOnline: false,
        otherLastSeenAt: null,
      });
    }
    const { rows } = await pool.query(
      `SELECT user_row.id, user_row.name, presence.last_seen_at,
              presence.is_online
                AND presence.last_seen_at > NOW() - INTERVAL '60 seconds' AS online,
              presence.conversation_id = $1
                AND presence.typing_updated_at > NOW() - INTERVAL '8 seconds' AS typing
       FROM chat_presence AS presence
       JOIN users AS user_row ON user_row.id = presence.user_id
       LEFT JOIN chat_user_preferences AS preferences ON preferences.user_id = presence.user_id
       WHERE presence.user_id <> $2
         AND (user_row.status <> 'suspended')
         AND COALESCE(preferences.show_online, true)
         AND (
           $3 = 'community'
           OR presence.user_id = $4
           OR (
             $3 = 'group'
             AND EXISTS (
               SELECT 1 FROM chat_conversation_members AS member
               WHERE member.conversation_id = $1 AND member.user_id = presence.user_id
             )
           )
         )
       ORDER BY user_row.name
       LIMIT 50`,
      [conversation.id, req.user.id, conversation.kind, conversation.other_user_id],
    );
    const otherMember = rows.find((member) => member.id === conversation.other_user_id);
    return res.status(200).json({
      onlineCount: 1 + rows.filter((member) => member.online).length,
      typingMembers: rows.filter((member) => member.typing).map((member) => member.name),
      otherOnline: otherMember?.online ?? false,
      otherLastSeenAt: otherMember?.last_seen_at ?? null,
    });
  } catch (error) {
    console.error("Update chat presence failed:", error.message);
    return res.status(500).json({ message: "Unable to update chat presence right now." });
  }
};

export const getChatRealtimeToken = async (req, res) => {
  try {
    const tokenRequest = await createChatRealtimeTokenRequest(req.user.id, req.user.isAdmin);
    res.set("Cache-Control", "no-store");
    return res.status(200).json(tokenRequest);
  } catch (error) {
    if (error instanceof ChatRealtimeConfigurationError) {
      return res.status(503).json({ message: "Realtime chat is not configured yet." });
    }
    console.error("Create chat realtime token failed:", error.message);
    return res.status(503).json({ message: "Unable to connect to realtime chat right now." });
  }
};

export const createChatRealtimeConnection = async (req, res) => {
  try {
    const pool = getPool();
    await pool.query("DELETE FROM chat_live_connections WHERE expires_at <= NOW()");
    const { rows } = await pool.query(
      `INSERT INTO chat_live_connections (user_id, conversation_id)
       VALUES ($1, NULL)
       RETURNING id`,
      [req.user.id],
    );
    if (!rows[0]) throw new Error("Realtime chat connection was not recorded.");
    await markPendingMessagesDelivered(pool, req.user.id);
    return res.status(201).json({ connectionId: rows[0].id });
  } catch (error) {
    console.error("Create chat realtime connection failed:", error.message);
    return res.status(500).json({ message: "Unable to register your realtime chat connection." });
  }
};

export const refreshChatRealtimeConnection = async (req, res) => {
  const connectionId = typeof req.params.connectionId === "string"
    ? req.params.connectionId.trim()
    : "";
  if (!connectionId || connectionId.length > 200) {
    return res.status(400).json({ message: "Choose a valid realtime chat connection." });
  }
  try {
    const { rows } = await getPool().query(
      `UPDATE chat_live_connections
       SET expires_at = NOW() + INTERVAL '60 seconds'
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [connectionId, req.user.id],
    );
    if (!rows[0]) {
      return res.status(404).json({ message: "Realtime chat connection not found." });
    }
    return res.status(200).json({ refreshed: true });
  } catch (error) {
    console.error("Refresh chat realtime connection failed:", error.message);
    return res.status(500).json({ message: "Unable to refresh your realtime chat connection." });
  }
};

export const deleteChatRealtimeConnection = async (req, res) => {
  const connectionId = typeof req.params.connectionId === "string"
    ? req.params.connectionId.trim()
    : "";
  if (!connectionId || connectionId.length > 200) {
    return res.status(400).json({ message: "Choose a valid realtime chat connection." });
  }
  try {
    await getPool().query(
      "DELETE FROM chat_live_connections WHERE id = $1 AND user_id = $2",
      [connectionId, req.user.id],
    );
    return res.status(200).json({ closed: true });
  } catch (error) {
    console.error("Delete chat realtime connection failed:", error.message);
    return res.status(500).json({ message: "Unable to close your realtime chat connection." });
  }
};

export const searchChatUsers = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 60) {
    return res.status(400).json({ message: "Enter between 2 and 60 characters to search members." });
  }
  try {
    const { rows } = await getPool().query(
      `SELECT target.id, target.name, target.user_type,
              CASE
                WHEN COALESCE(preferences.settings->>'aboutVisibility', 'everyone') = 'everyone'
                  THEN preferences.settings->>'about'
                ELSE NULL
              END AS about
       FROM users AS target
       LEFT JOIN chat_user_preferences AS preferences ON preferences.user_id = target.id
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
      `SELECT id, status,
              EXISTS (
                SELECT 1 FROM chat_blocks
                WHERE (user_id = $2 AND blocked_user_id = users.id)
                   OR (user_id = users.id AND blocked_user_id = $2)
              ) AS blocked
       FROM users
       WHERE id = $1`,
      [targetId, req.user.id],
    );
    if (!targetRows[0] || targetRows[0].status === "suspended") {
      return res.status(404).json({ message: "That member is not available." });
    }
    if (targetRows[0].blocked) {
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
    await publishChatConversationUpdates(pool, [rows[0].id]);
    return res.status(200).json({ conversationId: rows[0].id });
  } catch (error) {
    console.error("Create direct conversation failed:", error.message);
    return res.status(500).json({ message: "Unable to start that conversation right now." });
  }
};

export const createChatGroup = async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const topic = typeof req.body?.description === "string"
    ? req.body.description.trim()
    : "";
  const icon = typeof req.body?.icon === "string" ? req.body.icon.trim() : "";
  const memberIds = Array.isArray(req.body?.memberIds)
    ? [...new Set(req.body.memberIds)]
    : [];
  if (
    name.length < 2 ||
    name.length > 60 ||
    topic.length > 500 ||
    icon.length > 16 ||
    memberIds.length < 1 ||
    memberIds.length > 49 ||
    memberIds.some((id) => typeof id !== "string" || !id || id.length > 200 || id === req.user.id)
  ) {
    return res.status(400).json({ message: "Add a group name and choose 1 to 49 members." });
  }

  let client;
  try {
    const pool = getPool();
    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: eligibleMembers } = await client.query(
      `SELECT target.id
       FROM users AS target
       WHERE target.id = ANY($1::text[])
         AND target.status <> 'suspended'
         AND NOT EXISTS (
           SELECT 1 FROM chat_blocks
           WHERE (user_id = $2 AND blocked_user_id = target.id)
              OR (user_id = target.id AND blocked_user_id = $2)
         )`,
      [memberIds, req.user.id],
    );
    if (eligibleMembers.length !== memberIds.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "One or more selected members are unavailable." });
    }
    const { rows } = await client.query(
      `INSERT INTO chat_conversations (kind, name, topic, icon, created_by)
       VALUES ('group', $1, $2, NULLIF($3, ''), $4)
       RETURNING id`,
      [name, topic || null, icon, req.user.id],
    );
    const conversationId = rows[0]?.id;
    if (!conversationId) throw new Error("Chat group insert did not return an id.");
    await client.query(
      `INSERT INTO chat_conversation_members (conversation_id, user_id, role)
       SELECT $1, member_id, CASE WHEN member_id = $2 THEN 'admin' ELSE 'member' END
       FROM unnest($3::text[]) AS selected(member_id)`,
      [conversationId, req.user.id, [req.user.id, ...memberIds]],
    );
    await client.query("COMMIT");
    await publishChatConversationUpdates(pool, [conversationId]);
    return res.status(201).json({ conversationId });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    console.error("Create chat group failed:", error.message);
    return res.status(500).json({ message: "Unable to create that group right now." });
  } finally {
    client?.release();
  }
};

export const createChatCommunity = async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const topic = typeof req.body?.description === "string"
    ? req.body.description.trim()
    : "";
  const icon = typeof req.body?.icon === "string" ? req.body.icon.trim() : "";
  if (name.length < 2 || name.length > 60 || topic.length > 500 || icon.length > 16) {
    return res.status(400).json({ message: "Enter a community name and a description under 500 characters." });
  }
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `INSERT INTO chat_conversations (kind, name, topic, icon, created_by)
       VALUES ('community', $1, $2, NULLIF($3, ''), $4)
       RETURNING id`,
      [name, topic || null, icon, req.user.id],
    );
    if (!rows[0]) throw new Error("Community insert did not return an id.");
    await publishChatConversationUpdates(pool, [rows[0].id]);
    return res.status(201).json({ conversationId: rows[0].id });
  } catch (error) {
    console.error("Create community failed:", error.message);
    return res.status(500).json({ message: "Unable to create that community right now." });
  }
};

export const getChatMessages = async (req, res) => {
  const afterMessageId = typeof req.query.after === "string" ? req.query.after : null;
  const beforeMessageId = typeof req.query.before === "string" ? req.query.before : null;
  if (
    (afterMessageId && afterMessageId.length > 200) ||
    (beforeMessageId && beforeMessageId.length > 200) ||
    (afterMessageId && beforeMessageId)
  ) {
    return res.status(400).json({ message: "The message cursor is invalid." });
  }
  try {
    const pool = getPool();
    const conversation = await findConversationForUser(pool, req.params.conversationId, req.user.id, req.user.isAdmin);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    const cursorMessageId = afterMessageId ?? beforeMessageId;
    const cursorDirection = beforeMessageId ? "before" : "after";
    const messageOrder = cursorMessageId && !beforeMessageId
      ? "message.created_at ASC, message.id ASC"
      : "message.created_at DESC, message.id DESC";
    const { rows: [result] } = await pool.query(
      `WITH cursor AS (
         SELECT created_at, id
         FROM chat_messages
         WHERE conversation_id = $1 AND id = $4
       ),
       selected_messages AS (
         SELECT message.id, message.body, message.created_at, message.sender_id,
                message.parent_message_id, sender.name AS sender_name,
                (sender_profile.avatar_key IS NOT NULL
                  AND (sender.id = $2
                    OR COALESCE(sender_preferences.settings->>'profilePhotoVisibility', 'everyone') <> 'nobody')
                ) AS sender_has_avatar,
                message.attachment_type, message.attachment_mime, message.attachment_size,
                message.delivery_status, message.sent_at, message.delivered_at, message.read_at,
                COALESCE(receipt_totals.recipient_count, 0) AS recipient_count,
                COALESCE(receipt_totals.delivered_count, 0) AS delivered_count,
                COALESCE(receipt_totals.read_count, 0) AS read_count,
                parent.body AS parent_body,
                parent_sender.name AS parent_sender_name,
                EXISTS (
                  SELECT 1 FROM chat_pinned_messages AS pin
                  WHERE pin.message_id = message.id
                ) AS pinned,
                COALESCE((
                  SELECT json_agg(json_build_object(
                    'emoji', reaction_totals.emoji,
                    'count', reaction_totals.reaction_count,
                    'reactedByMe', reaction_totals.reacted_by_me
                  ))
                  FROM (
                    SELECT emoji, COUNT(*)::int AS reaction_count,
                           bool_or(user_id = $2) AS reacted_by_me
                    FROM chat_message_reactions
                    WHERE message_id = message.id
                    GROUP BY emoji
                  ) AS reaction_totals
                ), '[]'::json) AS reactions
         FROM chat_messages AS message
         JOIN users AS sender ON sender.id = message.sender_id
         LEFT JOIN chat_profiles AS sender_profile ON sender_profile.user_id = sender.id
         LEFT JOIN chat_user_preferences AS sender_preferences ON sender_preferences.user_id = sender.id
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS recipient_count,
                  COUNT(*) FILTER (
                    WHERE delivery_status IN ('delivered', 'read')
                  )::int AS delivered_count,
                  COUNT(*) FILTER (
                    WHERE delivery_status = 'read'
                      AND COALESCE(preferences.read_receipts_enabled, true)
                  )::int AS read_count
           FROM chat_message_receipts AS receipt
           LEFT JOIN chat_user_preferences AS preferences
             ON preferences.user_id = receipt.user_id
           WHERE message_id = message.id
         ) AS receipt_totals ON true
         LEFT JOIN chat_messages AS parent
           ON parent.id = message.parent_message_id AND parent.status = 'visible'
         LEFT JOIN users AS parent_sender ON parent_sender.id = parent.sender_id
         WHERE message.conversation_id = $1
           AND message.status = 'visible'
           AND (
             $4::text IS NULL
             OR NOT EXISTS (SELECT 1 FROM cursor)
             OR ($5::text = 'before' AND (message.created_at, message.id) < (SELECT created_at, id FROM cursor))
             OR ($5::text = 'after' AND (message.created_at, message.id) > (SELECT created_at, id FROM cursor))
           )
           AND (message.sender_id = $2 OR NOT EXISTS (
             SELECT 1 FROM chat_blocks
             WHERE user_id = $2 AND blocked_user_id = message.sender_id
           ))
         ORDER BY ${messageOrder}
         LIMIT $3 + 1
       )
       SELECT COALESCE((
                SELECT json_agg(to_jsonb(message) ORDER BY message.created_at, message.id)
                FROM selected_messages AS message
              ), '[]'::json) AS messages,
              (
                SELECT json_build_object(
                  'id', message.id,
                  'body', message.body,
                  'sender_id', message.sender_id,
                  'sender_name', sender.name
                )
                FROM chat_pinned_messages AS pin
                JOIN chat_messages AS message ON message.id = pin.message_id
                JOIN users AS sender ON sender.id = message.sender_id
                WHERE pin.conversation_id = $1 AND message.status = 'visible'
              ) AS pinned_message,
              (
                SELECT id
                FROM chat_messages
                WHERE conversation_id = $1
                ORDER BY created_at DESC, id DESC
                LIMIT 1
              ) AS latest_message_id`,
      [conversation.id, req.user.id, messageLimit, cursorMessageId, cursorDirection],
    );
    const hasMore = result.messages.length > messageLimit;
    const messages = beforeMessageId || !afterMessageId
      ? result.messages.slice(-messageLimit)
      : result.messages.slice(0, messageLimit);
    return res.status(200).json({
      messages,
      hasMore,
      pinnedMessage: result.pinned_message,
      latestMessageId: result.latest_message_id,
    });
  } catch (error) {
    console.error("Load chat messages failed:", error.message);
    return res.status(500).json({ message: "Unable to load messages right now." });
  }
};

export const markChatMessagesRead = async (req, res) => {
  const messageIds = Array.isArray(req.body?.messageIds)
    ? [...new Set(req.body.messageIds)]
    : [];
  if (
    !messageIds.length ||
    messageIds.length > receiptBatchLimit ||
    messageIds.some((id) => typeof id !== "string" || !id || id.length > 200)
  ) {
    return res.status(400).json({ message: "Choose up to 100 valid messages to mark as read." });
  }
  try {
    const pool = getPool();
    const { rows: preferenceRows } = await pool.query(
      `SELECT COALESCE(read_receipts_enabled, true) AS enabled
       FROM chat_user_preferences
       WHERE user_id = $1`,
      [req.user.id],
    );
    if (preferenceRows[0]?.enabled === false) {
      return res.status(200).json({ updatedCount: 0 });
    }
    const { rows } = await pool.query(
      `UPDATE chat_message_receipts AS receipt
       SET delivery_status = 'read',
           delivered_at = COALESCE(receipt.delivered_at, NOW()),
           read_at = COALESCE(receipt.read_at, NOW())
       FROM chat_messages AS message
       WHERE receipt.message_id = message.id
         AND receipt.user_id = $1
         AND receipt.delivery_status <> 'read'
         AND message.id = ANY($2::text[])
         AND message.status = 'visible'
       RETURNING receipt.message_id`,
      [req.user.id, messageIds],
    );
    const updatedIds = rows.map((row) => row.message_id);
    await refreshMessageReceiptState(pool, updatedIds);
    await publishChatMessageUpdates(pool, updatedIds);
    if (updatedIds.length) {
      await pool.query(
        `INSERT INTO chat_conversation_reads (conversation_id, user_id, last_read_at)
         SELECT conversation_id, $1, MAX(created_at)
         FROM chat_messages
         WHERE id = ANY($2::text[]) AND sender_id <> $1
         GROUP BY conversation_id
         ON CONFLICT (conversation_id, user_id)
         DO UPDATE SET last_read_at = GREATEST(
           chat_conversation_reads.last_read_at, EXCLUDED.last_read_at
         )`,
        [req.user.id, updatedIds],
      );
    }
    return res.status(200).json({ updatedCount: updatedIds.length });
  } catch (error) {
    console.error("Mark chat messages read failed:", error.message);
    return res.status(500).json({ message: "Unable to update message receipts right now." });
  }
};

export const getChatMedia = async (req, res) => {
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT conversation_id, attachment_key, attachment_mime
       FROM chat_messages
       WHERE id = $1 AND status = 'visible' AND attachment_key IS NOT NULL`,
      [req.params.messageId],
    );
    const message = rows[0];
    if (!message || !await findConversationForUser(pool, message.conversation_id, req.user.id, req.user.isAdmin)) {
      return res.status(404).json({ message: "That attachment is not available." });
    }
    const url = await getChatAttachmentUrl(message.attachment_key, message.attachment_mime);
    res.set("Cache-Control", "private, no-store");
    return res.redirect(302, url);
  } catch (error) {
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    console.error("Load chat attachment failed:", error.message);
    return res.status(500).json({ message: "Unable to load that attachment right now." });
  }
};

export const getChatProfile = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT avatar_key FROM chat_profiles WHERE user_id = $1`,
      [req.user.id],
    );
    return res.status(200).json({
      avatarUrl: rows[0]?.avatar_key
        ? `/api/chat/users/${encodeURIComponent(req.user.id)}/avatar`
        : null,
    });
  } catch (error) {
    console.error("Load chat profile failed:", error.message);
    return res.status(500).json({ message: "Unable to load your chat profile right now." });
  }
};

export const getChatStorageUsage = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT (
         COALESCE((
           SELECT SUM(attachment_size)
           FROM chat_messages
           WHERE sender_id = $1 AND attachment_key IS NOT NULL
         ), 0)
         + COALESCE((
           SELECT SUM(media_size)
           FROM chat_statuses
           WHERE user_id = $1 AND media_key IS NOT NULL
         ), 0)
       )::bigint AS storage_bytes`,
      [req.user.id],
    );
    return res.status(200).json({ storageBytes: Number(rows[0].storage_bytes) });
  } catch (error) {
    console.error("Load chat storage usage failed:", error.message);
    return res.status(500).json({ message: "Unable to load storage usage right now." });
  }
};

export const updateChatProfileAvatar = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: "Choose a profile photo to upload." });
  }
  let storedAvatar;
  let previousAvatarKey;
  let client;
  let committed = false;
  try {
    const pool = getPool();
    storedAvatar = await storeChatAttachment(req.file, `chat/profiles/${req.user.id}`);
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO chat_profiles (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [req.user.id],
    );
    const { rows: profileRows } = await client.query(
      `SELECT avatar_key FROM chat_profiles WHERE user_id = $1 FOR UPDATE`,
      [req.user.id],
    );
    previousAvatarKey = profileRows[0]?.avatar_key ?? null;
    const { rowCount } = await client.query(
      `UPDATE chat_profiles
       SET avatar_key = $2, updated_at = NOW()
       WHERE user_id = $1`,
      [req.user.id, storedAvatar.key],
    );
    if (!rowCount) throw new Error("Chat profile update did not return a saved profile.");
    await client.query("COMMIT");
    committed = true;
    if (previousAvatarKey && previousAvatarKey !== storedAvatar.key) {
      await removeChatAttachment(previousAvatarKey);
    }
    return res.status(200).json({
      avatarUrl: `/api/chat/users/${encodeURIComponent(req.user.id)}/avatar`,
    });
  } catch (error) {
    if (client && !committed) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Roll back chat profile update failed:", rollbackError.message);
      }
    }
    if (storedAvatar && !committed) {
      try {
        await removeChatAttachment(storedAvatar.key);
      } catch (cleanupError) {
        console.error("Clean up unsaved chat profile photo failed:", cleanupError.message);
      }
    }
    if (committed) {
      console.error("Delete replaced chat profile photo failed:", error.message);
      return res.status(500).json({
        message: "Your new profile photo was saved, but the old photo could not be removed.",
      });
    }
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    if (error instanceof ChatAttachmentValidationError) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Update chat profile failed:", error.message);
    return res.status(500).json({ message: "Unable to save your profile photo right now." });
  } finally {
    client?.release();
  }
};

export const getChatProfileAvatar = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT profile.avatar_key,
              COALESCE(preferences.settings->>'profilePhotoVisibility', 'everyone') AS visibility
       FROM chat_profiles AS profile
       JOIN users AS user_row ON user_row.id = profile.user_id
       LEFT JOIN chat_user_preferences AS preferences ON preferences.user_id = profile.user_id
       WHERE profile.user_id = $1 AND user_row.status <> 'suspended'`,
      [req.params.userId],
    );
    if (
      !rows[0]?.avatar_key ||
      (rows[0].visibility === "nobody" && req.params.userId !== req.user.id)
    ) {
      return res.status(404).json({ message: "That profile photo is not available." });
    }
    const url = await getChatAttachmentUrl(rows[0].avatar_key, "image/webp");
    res.set("Cache-Control", "private, no-store");
    return res.redirect(302, url);
  } catch (error) {
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    console.error("Load chat profile photo failed:", error.message);
    return res.status(500).json({ message: "Unable to load that profile photo right now." });
  }
};

export const listChatStatuses = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT status.id, status.user_id, user_row.name AS user_name,
              (profile.avatar_key IS NOT NULL
                AND (status.user_id = $1
                  OR COALESCE(preferences.settings->>'profilePhotoVisibility', 'everyone') <> 'nobody')
              ) AS has_avatar,
              status.body, status.media_type, status.created_at, status.expires_at
       FROM chat_statuses AS status
       JOIN users AS user_row ON user_row.id = status.user_id
       LEFT JOIN chat_profiles AS profile ON profile.user_id = status.user_id
       LEFT JOIN chat_user_preferences AS preferences ON preferences.user_id = status.user_id
       WHERE status.expires_at > NOW() AND user_row.status <> 'suspended'
       ORDER BY status.created_at DESC
       LIMIT 200`,
      [req.user.id],
    );
    return res.status(200).json({
      statuses: rows.map((status) => ({
        ...status,
        mediaUrl: status.media_type
          ? `/api/chat/statuses/${encodeURIComponent(status.id)}/media`
          : null,
      })),
    });
  } catch (error) {
    console.error("Load chat statuses failed:", error.message);
    return res.status(500).json({ message: "Unable to load community statuses right now." });
  }
};

export const createChatStatus = async (req, res) => {
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if ((!body && !req.file) || body.length > 700) {
    return res.status(400).json({ message: "Add status text up to 700 characters, or choose an image or video." });
  }
  let storedMedia;
  try {
    const pool = getPool();
    if (req.file) {
      storedMedia = await storeChatAttachment(req.file, `chat/statuses/${req.user.id}`);
    }
    const { rows } = await pool.query(
      `INSERT INTO chat_statuses (user_id, body, media_key, media_type, media_mime, media_size)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, user_id, body, media_type, created_at, expires_at`,
      [
        req.user.id,
        body,
        storedMedia?.key ?? null,
        storedMedia?.type ?? null,
        storedMedia?.mimeType ?? null,
        storedMedia?.size ?? null,
      ],
    );
    return res.status(201).json({
      status: {
        ...rows[0],
        mediaUrl: rows[0].media_type
          ? `/api/chat/statuses/${encodeURIComponent(rows[0].id)}/media`
          : null,
      },
    });
  } catch (error) {
    if (storedMedia) {
      try {
        await removeChatAttachment(storedMedia.key);
      } catch (cleanupError) {
        console.error("Clean up unsaved chat status media failed:", cleanupError.message);
      }
    }
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    if (error instanceof ChatAttachmentValidationError) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Create chat status failed:", error.message);
    return res.status(500).json({ message: "Unable to publish your status right now." });
  }
};

export const getChatStatusMedia = async (req, res) => {
  try {
    const { rows } = await getPool().query(
      `SELECT media_key, media_mime
       FROM chat_statuses
       WHERE id = $1 AND expires_at > NOW() AND media_key IS NOT NULL`,
      [req.params.statusId],
    );
    if (!rows[0]) return res.status(404).json({ message: "That status media is not available." });
    const url = await getChatAttachmentUrl(rows[0].media_key, rows[0].media_mime);
    res.set("Cache-Control", "private, no-store");
    return res.redirect(302, url);
  } catch (error) {
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    console.error("Load chat status media failed:", error.message);
    return res.status(500).json({ message: "Unable to load that status media right now." });
  }
};

export const deleteChatStatus = async (req, res) => {
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `UPDATE chat_statuses AS status
       SET expires_at = NOW()
       WHERE status.id = $1 AND status.user_id = $2
       RETURNING status.media_key`,
      [req.params.statusId, req.user.id],
    );
    if (!rows[0]) return res.status(404).json({ message: "That status is not available to delete." });
    if (rows[0].media_key) await removeChatAttachment(rows[0].media_key);
    await pool.query(
      `DELETE FROM chat_statuses WHERE id = $1 AND user_id = $2`,
      [req.params.statusId, req.user.id],
    );
    return res.status(200).json({ message: "Status deleted." });
  } catch (error) {
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    console.error("Delete chat status failed:", error.message);
    return res.status(500).json({ message: "Unable to delete that status right now." });
  }
};

export const deleteChatMessage = async (req, res) => {
  const pool = getPool();
  let message;
  try {
    const { rows } = await pool.query(
      `UPDATE chat_messages AS message
       SET status = 'hidden'
       FROM chat_conversations AS conversation
       WHERE message.id = $1
         AND message.sender_id = $2
         AND message.conversation_id = conversation.id
         AND (
           conversation.kind = 'community'
           OR conversation.participant_one_id = $2
           OR conversation.participant_two_id = $2
           OR (
             conversation.kind = 'group'
             AND EXISTS (
               SELECT 1 FROM chat_conversation_members AS member
               WHERE member.conversation_id = conversation.id AND member.user_id = $2
             )
           )
           OR (
             conversation.kind = 'support'
             AND (conversation.support_user_id = $2 OR $3::boolean)
           )
         )
       RETURNING message.id, message.conversation_id, message.attachment_key`,
      [req.params.messageId, req.user.id, req.user.isAdmin],
    );
    message = rows[0];
    if (!message) return res.status(404).json({ message: "That message is not available to delete." });
    await pool.query("SELECT pg_notify('chat_messages', $1)", [message.conversation_id]);
    if (message.attachment_key) await removeChatAttachment(message.attachment_key);
    await pool.query(
      `DELETE FROM chat_messages
       WHERE id = $1 AND sender_id = $2 AND status = 'hidden'`,
      [message.id, req.user.id],
    );
    await publishChatConversationUpdates(pool, [message.conversation_id]);
    return res.status(200).json({ message: "Message deleted for everyone." });
  } catch (error) {
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({
        message: "The message is hidden, but its media could not be deleted. Try again after storage is available.",
      });
    }
    console.error("Delete chat message failed:", error.message);
    return res.status(500).json({
      message: message
        ? "The message is hidden, but could not be permanently deleted. Please try again."
        : "Unable to delete that message right now.",
    });
  }
};

export const sendChatMessage = async (req, res) => {
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  const parentMessageId = typeof req.body?.parentMessageId === "string"
    ? req.body.parentMessageId.trim()
    : null;
  if ((!body && !req.file) || body.length > 2000) {
    return res.status(400).json({ message: "Send a message with up to 2,000 characters or attach an image, video, or voice note." });
  }
  let storedAttachment;
  let client;
  let committed = false;
  try {
    const pool = getPool();
    const conversation = await findConversationForUser(pool, req.params.conversationId, req.user.id, req.user.isAdmin);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }
    if (conversation.kind === "support" && conversation.support_status === "resolved") {
      return res.status(409).json({ message: "Reopen this support conversation before sending a message." });
    }
    if (parentMessageId) {
      const { rows: parentRows } = await pool.query(
        `SELECT id FROM chat_messages
         WHERE id = $1 AND conversation_id = $2 AND status = 'visible'`,
        [parentMessageId, conversation.id],
      );
      if (!parentRows[0]) {
        return res.status(404).json({ message: "The message you are replying to is not available." });
      }
    }
    const { rows: rateLimitRows } = await pool.query(
      `SELECT COUNT(*)::int AS message_count
       FROM chat_messages
       WHERE sender_id = $1
         AND status = 'visible'
         AND created_at > NOW() - INTERVAL '1 minute'`,
      [req.user.id],
    );
    if (rateLimitRows[0].message_count >= 30) {
      return res.status(429).json({ message: "You’ve sent several messages recently. Please wait a moment before sending more." });
    }
    if (req.file) {
      storedAttachment = await storeChatAttachment(req.file, `chat/${conversation.id}`);
    }
    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: sentRows } = await client.query(
      `INSERT INTO chat_messages (
         conversation_id, sender_id, body, parent_message_id,
         attachment_key, attachment_type, attachment_mime, attachment_size
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, conversation_id, sent_at`,
      [
        conversation.id,
        req.user.id,
        body,
        parentMessageId || null,
        storedAttachment?.key ?? null,
        storedAttachment?.type ?? null,
        storedAttachment?.mimeType ?? null,
        storedAttachment?.size ?? null,
      ],
    );
    const sent = sentRows[0];
    if (!sent) throw new Error("Chat message insert did not return a saved message.");
    await client.query(
      `WITH recipients AS (
         SELECT CASE
                  WHEN participant_one_id = $2 THEN participant_two_id
                  ELSE participant_one_id
                END AS user_id
         FROM chat_conversations
         WHERE id = $1 AND kind = 'direct'
         UNION
         SELECT member.user_id
         FROM chat_conversation_members AS member
         JOIN chat_conversations AS conversation ON conversation.id = member.conversation_id
         WHERE conversation.id = $1 AND conversation.kind = 'group'
           AND member.user_id <> $2
         UNION
         SELECT support_user_id
         FROM chat_conversations
         WHERE id = $1 AND kind = 'support' AND support_user_id <> $2
         UNION
         SELECT recipient.id
         FROM users AS recipient
         WHERE $3 = 'community'
           AND recipient.id <> $2
           AND recipient.status <> 'suspended'
           AND NOT EXISTS (
             SELECT 1 FROM chat_blocks
             WHERE (user_id = recipient.id AND blocked_user_id = $2)
                OR (user_id = $2 AND blocked_user_id = recipient.id)
           )
       )
       INSERT INTO chat_message_receipts (
         message_id, user_id, delivery_status, sent_at, delivered_at
       )
       SELECT $4, recipients.user_id,
              CASE WHEN EXISTS (
                SELECT 1
                FROM chat_live_connections AS connection
                WHERE connection.user_id = recipients.user_id
                  AND (connection.conversation_id IS NULL OR connection.conversation_id = $1)
                  AND connection.expires_at > NOW()
              ) THEN 'delivered' ELSE 'sent' END,
              $5::timestamptz,
              CASE WHEN EXISTS (
                SELECT 1
                FROM chat_live_connections AS connection
                WHERE connection.user_id = recipients.user_id
                  AND (connection.conversation_id IS NULL OR connection.conversation_id = $1)
                  AND connection.expires_at > NOW()
              ) THEN $5::timestamptz ELSE NULL END
       FROM recipients`,
      [conversation.id, req.user.id, conversation.kind, sent.id, sent.sent_at],
    );
    await refreshMessageReceiptState(client, [sent.id]);
    await client.query("COMMIT");
    committed = true;
    if (conversation.kind === "support") {
      await pool.query("SELECT pg_notify('chat_messages', $1)", [conversation.id]);
    }
    await publishChatConversationUpdates(pool, [conversation.id]);
    const { rows } = await pool.query(
      `SELECT message.id, message.body, message.created_at, message.sender_id,
              message.parent_message_id, message.attachment_type, message.attachment_mime,
              message.attachment_size, message.delivery_status, message.sent_at,
              message.delivered_at, message.read_at,
              (SELECT COUNT(*)::int FROM chat_message_receipts
               WHERE message_id = message.id) AS recipient_count,
              (SELECT COUNT(*)::int FROM chat_message_receipts
               WHERE message_id = message.id AND delivery_status IN ('delivered', 'read')
              ) AS delivered_count,
              (SELECT COUNT(*)::int FROM chat_message_receipts
               WHERE message_id = message.id
                 AND delivery_status = 'read'
                 AND COALESCE((
                   SELECT read_receipts_enabled
                   FROM chat_user_preferences
                   WHERE user_id = chat_message_receipts.user_id
                 ), true)
              ) AS read_count,
              sender.name AS sender_name,
              (sender_profile.avatar_key IS NOT NULL) AS sender_has_avatar
       FROM chat_messages AS message
       JOIN users AS sender ON sender.id = message.sender_id
       LEFT JOIN chat_profiles AS sender_profile ON sender_profile.user_id = sender.id
       WHERE message.id = $1`,
      [sent.id],
    );
    if (!rows[0]) throw new Error("Saved chat message could not be loaded.");
    return res.status(201).json({
      message: rows[0],
    });
  } catch (error) {
    if (client && !committed) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Roll back chat message send failed:", rollbackError.message);
      }
    }
    if (storedAttachment && !committed) {
      try {
        await removeChatAttachment(storedAttachment.key);
      } catch (cleanupError) {
        console.error("Clean up unsaved chat attachment failed:", cleanupError.message);
      }
    }
    if (error instanceof ChatMediaConfigurationError) {
      return res.status(503).json({ message: "Private chat media storage is not configured." });
    }
    if (error instanceof ChatAttachmentValidationError) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Send chat message failed:", error.message);
    return res.status(500).json({ message: "Unable to send your message right now." });
  } finally {
    client?.release();
  }
};

export const toggleChatReaction = async (req, res) => {
  const emoji = typeof req.body?.emoji === "string" ? req.body.emoji : "";
  if (!allowedReactions.has(emoji)) {
    return res.status(400).json({ message: "Choose one of the available reactions." });
  }

  try {
    const pool = getPool();
    const { rows: messageRows } = await pool.query(
      `SELECT message.id, message.conversation_id, message.sender_id
       FROM chat_messages AS message
       JOIN chat_conversations AS conversation ON conversation.id = message.conversation_id
       WHERE message.id = $1
         AND message.status = 'visible'
         AND (
           conversation.kind = 'community'
           OR conversation.participant_one_id = $2
           OR conversation.participant_two_id = $2
           OR (
             conversation.kind = 'group'
             AND EXISTS (
               SELECT 1 FROM chat_conversation_members AS member
               WHERE member.conversation_id = conversation.id AND member.user_id = $2
             )
           )
           OR (
             conversation.kind = 'support'
             AND (conversation.support_user_id = $2 OR $3::boolean)
           )
         )
         AND (message.sender_id = $2 OR NOT EXISTS (
           SELECT 1 FROM chat_blocks
           WHERE user_id = $2 AND blocked_user_id = message.sender_id
         ))`,
      [req.params.messageId, req.user.id, req.user.isAdmin],
    );
    const message = messageRows[0];
    if (!message) return res.status(404).json({ message: "That message is not available." });

    const conversation = await findConversationForUser(pool, message.conversation_id, req.user.id, req.user.isAdmin);
    if (!conversation) return res.status(404).json({ message: "That message is not available." });

    const { rows: removed } = await pool.query(
      `DELETE FROM chat_message_reactions
       WHERE message_id = $1 AND user_id = $2 AND emoji = $3
       RETURNING message_id`,
      [message.id, req.user.id, emoji],
    );
    const changed = removed.length
      ? true
      : (await pool.query(
        `INSERT INTO chat_message_reactions (message_id, user_id, emoji)
         VALUES ($1, $2, $3)
         ON CONFLICT (message_id, user_id, emoji) DO NOTHING
         RETURNING message_id`,
        [message.id, req.user.id, emoji],
      )).rowCount > 0;

    if (changed) {
      await pool.query("SELECT pg_notify('chat_messages', $1)", [conversation.id]);
      await publishChatConversationUpdates(pool, [conversation.id]);
    }
    return res.status(200).json({ message: "Reaction updated." });
  } catch (error) {
    console.error("Update chat reaction failed:", error.message);
    return res.status(500).json({ message: "Unable to update that reaction right now." });
  }
};

export const streamChatEvents = async (req, res) => {
  if (process.env.VERCEL === "1") {
    return res.status(204).end();
  }

  try {
    const pool = getPool();
    let closed = false;
    let connectionId;
    let heartbeat;
    const writeStreamData = (data) => {
      if (closed || res.writableEnded) return;
      res.write(data);
      if (typeof res.flush === "function") res.flush();
    };
    const unsubscribe = await subscribeToChatNotifications(
      (conversationId) => {
        void (async () => {
          const conversation = await findConversationForUser(pool, conversationId, req.user.id, req.user.isAdmin);
          if (!conversation) return;
          await markPendingMessagesDelivered(pool, req.user.id, conversation.id);
          writeStreamData(`event: message\ndata: ${JSON.stringify({ conversationId: conversation.id })}\n\n`);
        })().catch((error) => {
          console.error("Deliver pending chat messages failed:", error.message);
          if (!res.writableEnded) res.end();
        });
      },
      (error) => {
        console.error("Chat event stream connection failed:", error.message);
        if (!res.writableEnded) res.end();
      },
    );
    try {
      await pool.query("DELETE FROM chat_live_connections WHERE expires_at <= NOW()");
      const { rows } = await pool.query(
        `INSERT INTO chat_live_connections (user_id, conversation_id)
         VALUES ($1, NULL)
         RETURNING id`,
        [req.user.id],
      );
      connectionId = rows[0]?.id;
      if (!connectionId) throw new Error("Chat live connection was not recorded.");
      await markPendingMessagesDelivered(pool, req.user.id);
    } catch (error) {
      await unsubscribe();
      throw error;
    }

    res.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();

    const refreshConnection = async () => {
      try {
        await pool.query(
          `UPDATE chat_live_connections
           SET expires_at = NOW() + INTERVAL '60 seconds'
           WHERE id = $1 AND user_id = $2`,
          [connectionId, req.user.id],
        );
        writeStreamData(": keep-alive\n\n");
      } catch (error) {
        console.error("Refresh chat live connection failed:", error.message);
        if (!res.writableEnded) res.end();
      }
    };
    heartbeat = setInterval(() => void refreshConnection(), 20000);
    writeStreamData("event: ready\ndata: {}\n\n");

    res.on("close", async () => {
      closed = true;
      clearInterval(heartbeat);
      await unsubscribe();
      try {
        await pool.query(
          "DELETE FROM chat_live_connections WHERE id = $1 AND user_id = $2",
          [connectionId, req.user.id],
        );
      } catch (error) {
        console.error("Remove chat live connection failed:", error.message);
      }
    });
  } catch (error) {
    console.error("Start chat event stream failed:", error.message);
    if (!res.headersSent) {
      return res.status(500).json({ message: "Unable to start live chat updates." });
    }
    res.end();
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
           OR (
             conversation.kind = 'group'
             AND EXISTS (
               SELECT 1 FROM chat_conversation_members AS member
               WHERE member.conversation_id = conversation.id AND member.user_id = $2
             )
           )
           OR (
             conversation.kind = 'support'
             AND (conversation.support_user_id = $2 OR $3::boolean)
           )
         )`,
      [req.params.messageId, req.user.id, req.user.isAdmin],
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
