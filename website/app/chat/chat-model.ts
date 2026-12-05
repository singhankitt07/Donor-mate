export type Conversation = {
  id: string;
  kind: "community" | "direct" | "group" | "support";
  name: string;
  icon: string | null;
  topic: string | null;
  muted: boolean;
  otherUserId: string | null;
  otherHasAvatar: boolean;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  supportStatus?: "open" | "resolved" | null;
};

export type ChatMessage = {
  id: string;
  body: string;
  created_at: string;
  sender_id: string;
  sender_name: string;
  reactions: MessageReaction[];
  parent_message_id?: string | null;
  parent_body?: string | null;
  parent_sender_name?: string | null;
  attachment_type?: "image" | "audio" | "video" | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  sender_has_avatar?: boolean;
  delivery_status?: "sent" | "delivered" | "read";
  sent_at?: string;
  delivered_at?: string | null;
  read_at?: string | null;
  recipient_count?: number;
  delivered_count?: number;
  read_count?: number;
  pinned?: boolean;
  delivery?: "sending" | "failed";
  localConversationId?: string;
  retryBody?: string;
  retryAttachment?: File | null;
  retryParentMessageId?: string | null;
};

export type MessageReaction = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
};

export type ChatTheme = "rose" | "ocean" | "meadow" | "lavender" | "sunset";
export type AppearanceMode = "light" | "dark" | "system";
