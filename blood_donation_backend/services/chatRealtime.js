import { createHttpClient } from "@ably/pubsub-server";

let client;
let configuredKey;
let hasWarnedAboutMissingKey = false;

export class ChatRealtimeConfigurationError extends Error {}

const getAblyClient = () => {
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new ChatRealtimeConfigurationError("ABLY_API_KEY must be configured.");
  if (!client || configuredKey !== key) {
    client = createHttpClient({ key });
    configuredKey = key;
  }
  return client;
};

export const createChatRealtimeTokenRequest = async (userId, isAdmin = false) => {
  const capability = {
    [`chat:user:${userId}`]: ["subscribe"],
    "chat:community": ["subscribe"],
  };
  if (isAdmin) capability["chat:admins"] = ["subscribe"];
  return getAblyClient().auth.createTokenRequest({
    clientId: userId,
    capability: JSON.stringify(capability),
    ttl: 30 * 60 * 1000,
  });
};

export const publishChatConversationUpdates = async (pool, conversationIds) => {
  const uniqueIds = [...new Set(conversationIds.filter(Boolean))];
  if (!uniqueIds.length) return;

  if (!process.env.ABLY_API_KEY) {
    if (!hasWarnedAboutMissingKey) {
      console.error("ABLY_API_KEY is not configured; chat updates will use the fallback transport.");
      hasWarnedAboutMissingKey = true;
    }
    return;
  }

  try {
    const { rows } = await pool.query(
      `SELECT conversation.id, conversation.kind, conversation.support_user_id,
              CASE
                WHEN conversation.kind = 'direct' THEN ARRAY(
                  SELECT participant.user_id
                  FROM unnest(ARRAY[
                    conversation.participant_one_id,
                    conversation.participant_two_id
                  ]) AS participant(user_id)
                  JOIN users AS member_user ON member_user.id = participant.user_id
                  WHERE member_user.status <> 'suspended'
                )
                WHEN conversation.kind = 'support' THEN ARRAY[conversation.support_user_id]
                ELSE ARRAY(
                  SELECT member.user_id
                  FROM chat_conversation_members AS member
                  JOIN users AS member_user ON member_user.id = member.user_id
                  WHERE member.conversation_id = conversation.id
                    AND member_user.status <> 'suspended'
                )
              END AS user_ids
       FROM chat_conversations AS conversation
       WHERE conversation.id = ANY($1::text[])`,
      [uniqueIds],
    );
    const ably = getAblyClient();
    const publishes = rows.flatMap((conversation) =>
      conversation.kind === "community"
        ? [ably.channels.get("chat:community").publish("chat-update", {
          conversationId: conversation.id,
        })]
        : [
          ...conversation.user_ids.map((userId) =>
            ably.channels.get(`chat:user:${userId}`).publish("chat-update", {
              conversationId: conversation.id,
            }),
          ),
          ...(conversation.kind === "support"
            ? [ably.channels.get("chat:admins").publish("chat-update", {
              conversationId: conversation.id,
            })]
            : []),
        ],
    );
    const results = await Promise.allSettled(publishes);
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) {
      console.error(
        `Publishing ${failures.length} Ably chat update(s) failed:`,
        failures.map((result) => result.reason?.message ?? String(result.reason)).join("; "),
      );
    }
  } catch (error) {
    console.error("Publish Ably chat update failed:", error.message);
  }
};

export const publishChatMessageUpdates = async (pool, messageIds) => {
  const uniqueIds = [...new Set(messageIds.filter(Boolean))];
  if (!uniqueIds.length) return;
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT conversation_id
       FROM chat_messages
       WHERE id = ANY($1::text[])`,
      [uniqueIds],
    );
    await publishChatConversationUpdates(
      pool,
      rows.map((row) => row.conversation_id),
    );
  } catch (error) {
    console.error("Resolve Ably chat message updates failed:", error.message);
  }
};
