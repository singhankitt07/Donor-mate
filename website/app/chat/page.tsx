"use client";

import { ChangeEvent, FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import EmojiPicker, { EmojiClickData } from "emoji-picker-react";
import {
  ApiError,
  apiRequest,
  User,
} from "@/lib/api";

type Conversation = {
  id: string;
  kind: "community" | "direct";
  name: string;
  topic: string | null;
  muted: boolean;
  otherUserId: string | null;
  otherHasAvatar: boolean;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
};

type ChatMessage = {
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
  delivery?: "sending";
  localConversationId?: string;
};

type ChatStatus = {
  id: string;
  user_id: string;
  user_name: string;
  body: string;
  media_type: "image" | "video" | null;
  mediaUrl: string | null;
  has_avatar: boolean;
  created_at: string;
  expires_at: string;
};

type MessageReaction = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
};

type ChatMember = {
  id: string;
  name: string;
  user_type: string;
};

type BlockedMember = {
  id: string;
  name: string;
};

type ReportTarget = { kind: "message"; id: string } | { kind: "user"; id: string };
type ChatPresence = {
  onlineCount: number;
  typingMembers: string[];
  otherOnline: boolean;
  otherLastSeenAt: string | null;
};
type ChatTheme = "rose" | "ocean" | "meadow" | "lavender" | "sunset";
type CommunitySummary = {
  totalMembers: number;
  onlineMembers: number;
  communityRooms: number;
};

const chatThemes: { id: ChatTheme; label: string }[] = [
  { id: "rose", label: "Rose" },
  { id: "ocean", label: "Ocean" },
  { id: "meadow", label: "Meadow" },
  { id: "lavender", label: "Lavender" },
  { id: "sunset", label: "Sunset" },
];
const maxAttachmentBytes = 3 * 1024 * 1024;

const quickReactions = ["❤️", "👍", "🙏", "🎉", "😊"];
type CommunityChannel = "general" | "questions" | "events" | "stories" | "mods";

const communityChannels: { id: CommunityChannel; label: string; description: string }[] = [
  { id: "general", label: "General", description: "Daily updates and check-ins" },
  { id: "questions", label: "Questions", description: "Help and support" },
  { id: "events", label: "Events", description: "Volunteer meetups and drives" },
  { id: "stories", label: "Stories", description: "Donor wins and community wins" },
  { id: "mods", label: "Moderators", description: "Official updates and safety" },
];

const communityChannelConversationIds: Record<CommunityChannel, string> = {
  general: "community",
  questions: "community-questions",
  events: "community-wellness",
  stories: "community-donors",
  mods: "community-local",
};

const communityAnnouncements = [
  { title: "Weekend blood drive", detail: "Volunteers are needed at the East Campus drive on Saturday at 9:00 AM." },
  { title: "New donor resources", detail: "Eligibility checklist and post-donation recovery tips are pinned in the help channel." },
];

const communityMentions = ["@everyone", "@moderators", "@volunteers", "@donors"];

function formatLastSeen(value: string | null) {
  if (!value) return "Last seen unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Last seen unavailable";
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `Last seen today at ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Last seen yesterday at ${time}`;
  return `Last seen ${date.toLocaleDateString([], { day: "numeric", month: "short" })} at ${time}`;
}

function MediaIcon({ kind }: { kind: "image" | "audio" | "video" | "notification" }) {
  if (kind === "image") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <circle cx="8.5" cy="9" r="1.5" />
        <path d="m21 15-5-5L5 20" />
      </svg>
    );
  }
  if (kind === "audio") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
      </svg>
    );
  }
  if (kind === "video") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="5" width="13" height="14" rx="2" />
        <path d="m16 10 5-3v10l-5-3z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function ChatAvatar({
  label,
  avatarUrl,
  isCommunity = false,
}: {
  label: string;
  avatarUrl?: string | null;
  isCommunity?: boolean;
}) {
  return (
    <span className="chat-avatar" aria-hidden="true">
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" />
      ) : isCommunity ? "✦" : label.slice(0, 1).toUpperCase()}
    </span>
  );
}

export default function ChatPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedMember[]>([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ChatMember[]>([]);
  const [messageBody, setMessageBody] = useState("");
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [messageSearch, setMessageSearch] = useState("");
  const [messageSearchResults, setMessageSearchResults] = useState<ChatMessage[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<Pick<ChatMessage, "id" | "body" | "sender_name"> | null>(null);
  const [presence, setPresence] = useState<ChatPresence>({
    onlineCount: 0,
    typingMembers: [],
    otherOnline: false,
    otherLastSeenAt: null,
  });
  const [chatTheme, setChatTheme] = useState<ChatTheme>("rose");
  const [selectedCommunityChannel, setSelectedCommunityChannel] = useState<CommunityChannel>("general");
  const [communitySummary, setCommunitySummary] = useState<CommunitySummary>({
    totalMembers: 0,
    onlineMembers: 0,
    communityRooms: 0,
  });
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<ChatStatus[]>([]);
  const [statusBody, setStatusBody] = useState("");
  const [statusMedia, setStatusMedia] = useState<File | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<File | null>(null);
  const [attachmentPreviewUrl, setAttachmentPreviewUrl] = useState("");
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [notificationPromptOpen, setNotificationPromptOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportDetails, setReportDetails] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const [showConversationList, setShowConversationList] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const statusMediaInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStopTimerRef = useRef<number | null>(null);
  const activeConversationIdRef = useRef("");
  const typingRef = useRef(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const notificationPermissionRef = useRef<NotificationPermission | "unsupported">("default");
  const conversationSnapshotsRef = useRef(new Map<string, string | null>());
  const conversationSnapshotReadyRef = useRef(false);
  const activeConversation = conversations.find((conversation) => conversation.id === activeId);
  const otherUserId = activeConversation?.kind === "direct"
    ? activeConversation.otherUserId
    : null;

  useEffect(() => {
    if (!activeConversation || activeConversation.kind !== "community") return;
    const nextChannel = (Object.entries(communityChannelConversationIds)
      .find(([, conversationId]) => conversationId === activeConversation.id)?.[0] ?? "general") as CommunityChannel;
    setSelectedCommunityChannel((current) => (current === nextChannel ? current : nextChannel));
  }, [activeConversation?.id, activeConversation?.kind]);

  async function loadConversations() {
    const result = await apiRequest<{ conversations: Conversation[] }>("/api/chat/conversations");
    const previousSnapshots = conversationSnapshotsRef.current;
    if (
      conversationSnapshotReadyRef.current &&
      document.visibilityState === "hidden" &&
      notificationPermissionRef.current === "granted"
    ) {
      for (const conversation of result.conversations) {
        const previousLastMessageAt = previousSnapshots.get(conversation.id);
        if (
          previousLastMessageAt !== undefined &&
          conversation.lastMessageAt &&
          conversation.lastMessageAt !== previousLastMessageAt &&
          conversation.unreadCount > 0 &&
          !conversation.muted
        ) {
          try {
            new Notification(conversation.name, {
              body: conversation.lastMessage || "You have a new message.",
              tag: `donor-mate-${conversation.id}-${conversation.lastMessageAt}`,
            });
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "The desktop notification could not be shown.");
          }
        }
      }
    }
    conversationSnapshotsRef.current = new Map(
      result.conversations.map((conversation) => [conversation.id, conversation.lastMessageAt]),
    );
    conversationSnapshotReadyRef.current = true;
    setConversations(result.conversations);
    setActiveId((current) =>
      current && result.conversations.some((conversation) => conversation.id === current)
        ? current
        : result.conversations[0]?.id ?? "",
    );
  }

  async function loadBlockedUsers() {
    const result = await apiRequest<{ blockedUsers: BlockedMember[] }>("/api/chat/blocks");
    setBlockedUsers(result.blockedUsers);
  }

  async function loadChatProfile() {
    const result = await apiRequest<{ avatarUrl: string | null }>("/api/chat/profile");
    setProfileAvatarUrl(result.avatarUrl);
  }

  async function loadChatStatuses() {
    const result = await apiRequest<{ statuses: ChatStatus[] }>("/api/chat/statuses");
    setStatuses(result.statuses);
  }

  async function loadChatPreferences() {
    const result = await apiRequest<{ theme: ChatTheme }>("/api/chat/preferences");
    setChatTheme(result.theme);
  }

  async function loadCommunitySummary() {
    const result = await apiRequest<{ summary: CommunitySummary }>("/api/chat/community/summary");
    setCommunitySummary(result.summary);
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const profile = await apiRequest<{ user: User }>("/api/auth/me");
        if (!active) return;
        setUser(profile.user);
        await Promise.all([
          loadConversations(),
          loadCommunitySummary(),
          loadBlockedUsers(),
          loadChatPreferences(),
          loadChatProfile(),
          loadChatStatuses(),
        ]);
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 401) {
          router.replace("/login?next=%2Fchat");
        } else if (active) {
          setError(reason instanceof Error ? reason.message : "Chat could not be loaded.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    function updateNotificationPermission() {
      const permission = "Notification" in window ? Notification.permission : "unsupported";
      notificationPermissionRef.current = permission;
      setNotificationPermission(permission);
    }
    updateNotificationPermission();
    window.addEventListener("focus", updateNotificationPermission);
    return () => window.removeEventListener("focus", updateNotificationPermission);
  }, []);

  useEffect(() => {
    if (user && notificationPermission === "default") setNotificationPromptOpen(true);
    else setNotificationPromptOpen(false);
  }, [notificationPermission, user]);

  useEffect(() => {
    if (!user) return;
    const interval = window.setInterval(() => {
      void Promise.all([
        loadChatStatuses(),
        loadCommunitySummary(),
      ]).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Community activity could not be refreshed.");
      });
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [user?._id]);

  useEffect(() => {
    if (!selectedAttachment || !selectedAttachment.type.startsWith("image/")) {
      setAttachmentPreviewUrl("");
      return;
    }
    const previewUrl = URL.createObjectURL(selectedAttachment);
    setAttachmentPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [selectedAttachment]);

  useEffect(() => () => {
    if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
    if (recordingStopTimerRef.current !== null) window.clearTimeout(recordingStopTimerRef.current);
    if (mediaRecorderRef.current?.state === "recording") mediaRecorderRef.current.stop();
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    activeConversationIdRef.current = activeId;
    if (!activeId) {
      setMessages([]);
      setLive(false);
      return;
    }
    setMessages([]);
    setLive(false);
    setPresence({
      onlineCount: 0,
      typingMembers: [],
      otherOnline: false,
      otherLastSeenAt: null,
    });
    setPinnedMessage(null);
    setMessageSearchResults([]);
    setReplyTarget(null);
    let active = true;
    let requestInProgress = false;
    let refreshQueued = false;
    let lastMessageId: string | null = null;
    async function refreshMessages(forceFullRefresh = false) {
      if (requestInProgress) {
        refreshQueued ||= forceFullRefresh;
        return;
      }
      requestInProgress = true;
      try {
        const afterMessageId = lastMessageId && !forceFullRefresh
          ? `?after=${encodeURIComponent(lastMessageId)}`
          : "";
        const result = await apiRequest<{
          messages: ChatMessage[];
          pinnedMessage: typeof pinnedMessage;
          latestMessageId: string | null;
        }>(
          `/api/chat/conversations/${encodeURIComponent(activeId)}/messages${afterMessageId}`,
        );
        if (active) {
          setPinnedMessage((current) =>
            current?.id === result.pinnedMessage?.id &&
            current?.body === result.pinnedMessage?.body &&
            current?.sender_name === result.pinnedMessage?.sender_name
              ? current
              : result.pinnedMessage,
          );
          if (result.messages.length < 100 && result.latestMessageId) {
            lastMessageId = result.latestMessageId;
          }
          if (result.messages.length > 0) {
            lastMessageId = result.messages.length < 100
              ? result.latestMessageId ?? result.messages.at(-1)?.id ?? lastMessageId
              : result.messages.at(-1)?.id ?? lastMessageId;
            setMessages((current) => {
              const receivedIds = new Set(result.messages.map((message) => message.id));
              if (!afterMessageId) {
                const pending = current.filter((message) =>
                  message.delivery === "sending" && message.localConversationId === activeId,
                );
                return [
                  ...result.messages,
                  ...pending.filter((message) => !receivedIds.has(message.id)),
                ];
              }
              const currentIds = new Set(current.map((message) => message.id));
              return [
                ...current,
                ...result.messages.filter((message) => !currentIds.has(message.id)),
              ];
            });
            void loadConversations().catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
            });
          } else if (forceFullRefresh) {
            setMessages((current) => current.filter((message) =>
              message.delivery === "sending" && message.localConversationId === activeId,
            ));
          }
        }
      } catch (reason) {
        if (active) {
          setLive(false);
          setError(reason instanceof Error ? reason.message : "Messages could not be refreshed.");
        }
      } finally {
        requestInProgress = false;
        if (active && refreshQueued) {
          refreshQueued = false;
          void refreshMessages(true);
        }
      }
    }

    void refreshMessages();
    const eventSource = new EventSource("/api/chat/events", { withCredentials: true });
    eventSource.addEventListener("ready", () => {
      if (!active) return;
      setLive(true);
      void refreshMessages(true);
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    });
    eventSource.addEventListener("message", (event) => {
      if (!active) return;
      const { conversationId } = JSON.parse((event as MessageEvent<string>).data) as {
        conversationId: string;
      };
      if (conversationId === activeId) void refreshMessages(true);
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    });
    eventSource.onerror = () => {
      if (active) setLive(false);
    };
    const fallbackInterval = window.setInterval(() => {
      void refreshMessages();
    }, 15000);
    const fullRefreshInterval = window.setInterval(() => {
      void refreshMessages(true);
    }, 60000);
    return () => {
      active = false;
      eventSource.close();
      window.clearInterval(fallbackInterval);
      window.clearInterval(fullRefreshInterval);
    };
  }, [activeId, user?._id]);

  const readingMessageIdsRef = useRef(new Set<string>());
  useEffect(() => {
    if (!activeId || !user) return;
    const messageList = document.querySelector(".chat-message-list");
    if (!messageList || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (document.visibilityState !== "visible") return;
      const messageIds = entries
        .filter((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.65)
        .map((entry) => (entry.target as HTMLElement).dataset.messageId)
        .filter((id): id is string =>
          id !== undefined && !readingMessageIdsRef.current.has(id),
        );
      if (!messageIds.length) return;
      messageIds.forEach((id) => readingMessageIdsRef.current.add(id));
      void apiRequest<{ updatedCount: number }>("/api/chat/messages/receipts/read", {
        method: "POST",
        body: JSON.stringify({ messageIds }),
      }).catch((reason: unknown) => {
        messageIds.forEach((id) => readingMessageIdsRef.current.delete(id));
        setError(reason instanceof Error ? reason.message : "Message read receipts could not be updated.");
      });
    }, { root: messageList, threshold: 0.65 });
    for (const message of messages) {
      if (
        message.sender_id !== user._id &&
        message.delivery_status !== "read" &&
        !message.delivery
      ) {
        const element = document.getElementById(`chat-message-${message.id}`);
        if (element) observer.observe(element);
      }
    }
    return () => observer.disconnect();
  }, [activeId, messages, user]);

  useEffect(() => {
    if (!activeId) return;
    let active = true;
    async function refreshPresence() {
      try {
        const result = await apiRequest<ChatPresence>("/api/chat/presence", {
          method: "POST",
          body: JSON.stringify({ conversationId: activeId, typing: typingRef.current }),
        });
        if (active && activeConversationIdRef.current === activeId) setPresence(result);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Chat presence could not be refreshed.");
      }
    }
    void refreshPresence();
    const interval = window.setInterval(() => void refreshPresence(), 7000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeId]);

  useEffect(() => {
    if (messages.length) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeId, messages.at(-1)?.id]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    }, 8000);
    return () => window.clearInterval(interval);
  }, []);

  async function searchMessages(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = messageSearch.trim();
    if (!activeId || query.length < 2) return;
    setError("");
    try {
      const result = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/chat/messages/search?conversationId=${encodeURIComponent(activeId)}&q=${encodeURIComponent(query)}`,
      );
      setMessageSearchResults(result.messages);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Message search failed.");
    }
  }

  async function updateRoomMute(muted: boolean) {
    if (!activeId) return;
    setError("");
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ conversationId: activeId, muted }),
      });
      await loadConversations();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Notification preference could not be saved.");
    }
  }

  async function updateChatTheme(nextTheme: ChatTheme) {
    if (nextTheme === chatTheme) return;
    const previousTheme = chatTheme;
    setChatTheme(nextTheme);
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: nextTheme }),
      });
    } catch (reason) {
      setChatTheme(previousTheme);
      setError(reason instanceof Error ? reason.message : "Chat appearance could not be saved.");
    }
  }

  function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image, or an MP4/WebM video.");
      return;
    }
    if (file.size > maxAttachmentBytes) {
      setError("Images and videos must be 3 MB or smaller.");
      return;
    }
    setError("");
    setSelectedAttachment(file);
  }

  function chooseStatusMedia(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image, or an MP4/WebM video.");
      return;
    }
    if (file.size > maxAttachmentBytes) {
      setError("Status images and videos must be 3 MB or smaller.");
      return;
    }
    setError("");
    setStatusMedia(file);
  }

  async function saveProfileAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP profile photo.");
      return;
    }
    if (file.size > maxAttachmentBytes) {
      setError("Profile photos must be 3 MB or smaller.");
      return;
    }
    const form = new FormData();
    form.set("avatar", file);
    setError("");
    try {
      const result = await apiRequest<{ avatarUrl: string }>("/api/chat/profile/avatar", {
        method: "POST",
        body: form,
      });
      setProfileAvatarUrl(`${result.avatarUrl}?updated=${Date.now()}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your profile photo could not be saved.");
    }
  }

  async function publishStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = statusBody.trim();
    if (!body && !statusMedia) return;
    setError("");
    try {
      const result = statusMedia
        ? await apiRequest<{ status: ChatStatus }>("/api/chat/statuses", {
          method: "POST",
          body: (() => {
            const form = new FormData();
            form.set("body", body);
            form.set("media", statusMedia);
            return form;
          })(),
        })
        : await apiRequest<{ status: ChatStatus }>("/api/chat/statuses", {
          method: "POST",
          body: JSON.stringify({ body }),
        });
      setStatuses((current) => [{
        ...result.status,
        user_name: user?.name ?? "You",
        has_avatar: Boolean(profileAvatarUrl),
      }, ...current]);
      setStatusBody("");
      setStatusMedia(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your status could not be published.");
    }
  }

  async function deleteStatus(statusId: string) {
    if (!window.confirm("Delete this status for everyone?")) return;
    setError("");
    try {
      await apiRequest(`/api/chat/statuses/${encodeURIComponent(statusId)}`, { method: "DELETE" });
      setStatuses((current) => current.filter((status) => status.id !== statusId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your status could not be deleted.");
    }
  }

  async function deleteMessage(messageId: string) {
    if (!window.confirm("Permanently delete this message and its media for everyone?")) return;
    setError("");
    try {
      await apiRequest(`/api/chat/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
      setMessages((current) => current.filter((message) => message.id !== messageId));
      setReplyTarget((current) => current?.id === messageId ? null : current);
      setPinnedMessage((current) => current?.id === messageId ? null : current);
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your message could not be deleted.");
    }
  }

  async function toggleVoiceRecording() {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const supportedTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
      const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recordingChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) recordingChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
        if (recordingStopTimerRef.current !== null) window.clearTimeout(recordingStopTimerRef.current);
        recordingTimerRef.current = null;
        recordingStopTimerRef.current = null;
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecordingVoice(false);
        const recording = new Blob(recordingChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (!recording.size) {
          setError("No audio was recorded. Please check your microphone and try again.");
          return;
        }
        if (recording.size > maxAttachmentBytes) {
          setError("Voice notes must be 3 MB or smaller. Try a shorter recording.");
          return;
        }
        const extension = recording.type.includes("mp4") ? "m4a" : "webm";
        setError("");
        setSelectedAttachment(new File([recording], `voice-note.${extension}`, {
          type: recording.type,
        }));
      };
      recorder.start(250);
      setSelectedAttachment(null);
      setRecordingSeconds(0);
      setRecordingVoice(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((seconds) => Math.min(seconds + 1, 60));
      }, 1000);
      recordingStopTimerRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 60_000);
    } catch (reason) {
      setError(reason instanceof Error
        ? `Microphone access failed: ${reason.message}`
        : "Microphone access failed. Allow microphone access and try again.");
    }
  }

  async function enableBrowserNotifications() {
    if (!("Notification" in window)) {
      notificationPermissionRef.current = "unsupported";
      setNotificationPermission("unsupported");
      setError("This browser does not support desktop notifications.");
      return;
    }
    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      notificationPermissionRef.current = permission;
      setNotificationPermission(permission);
      setNotificationPromptOpen(false);
      if (permission === "granted") {
        setError("");
      } else if (permission === "denied") {
        setError("Desktop notifications are blocked. Allow them for Donor Mate in your browser site settings.");
      } else {
        setError("Notification permission was not granted. Choose Allow in the browser prompt to enable notifications.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Desktop notifications could not be enabled.");
    }
  }

  async function setTypingState(typing: boolean) {
    const conversationId = activeId;
    if (!conversationId) return;
    typingRef.current = typing;
    try {
      const result = await apiRequest<ChatPresence>("/api/chat/presence", {
        method: "POST",
        body: JSON.stringify({ conversationId, typing }),
      });
      if (activeConversationIdRef.current === conversationId) setPresence(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Typing status could not be updated.");
    }
  }

  function handleMessageBodyChange(value: string) {
    setMessageBody(value);
    if (!activeId) return;
    if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current);
    if (value.trim() && !typingRef.current) void setTypingState(true);
    typingTimeoutRef.current = window.setTimeout(() => {
      typingTimeoutRef.current = null;
      void setTypingState(false);
    }, 2200);
  }

  async function updatePinnedMessage(messageId: string, pinned: boolean) {
    setError("");
    try {
      await apiRequest(`/api/admin/chat-messages/${encodeURIComponent(messageId)}/pin`, {
        method: "PATCH",
        body: JSON.stringify({ pinned }),
      });
      const result = await apiRequest<{ messages: ChatMessage[]; pinnedMessage: typeof pinnedMessage }>(
        `/api/chat/conversations/${encodeURIComponent(activeId)}/messages`,
      );
      setPinnedMessage(result.pinnedMessage);
      setMessages((current) => current.map((message) => ({
        ...message,
        pinned: message.id === messageId ? pinned : false,
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pinned message could not be updated.");
    }
  }

  async function searchMembers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const result = await apiRequest<{ users: ChatMember[] }>(
        `/api/chat/users?q=${encodeURIComponent(search.trim())}`,
      );
      setSearchResults(result.users);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Member search failed.");
    }
  }

  async function startConversation(member: ChatMember) {
    setError("");
    try {
      const result = await apiRequest<{ conversationId: string }>("/api/chat/conversations", {
        method: "POST",
        body: JSON.stringify({ userId: member.id }),
      });
      await loadConversations();
      setActiveId(result.conversationId);
      setSearchResults([]);
      setSearch("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Conversation could not be started.");
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = messageBody.trim();
    const attachment = selectedAttachment;
    if (!activeId || (!body && !attachment) || sending) return;
    const conversationId = activeId;
    const replyingTo = replyTarget;
    const temporaryId = `sending-${Date.now()}`;
    const pendingMessage: ChatMessage = {
      id: temporaryId,
      body,
      created_at: new Date().toISOString(),
      sender_id: user?._id ?? "",
      sender_name: user?.name ?? "You",
      reactions: [],
      attachment_type: attachment
        ? attachment.type.startsWith("image/") ? "image" : "audio"
        : null,
      parent_message_id: replyingTo?.id ?? null,
      parent_body: replyingTo?.body ?? null,
      parent_sender_name: replyingTo?.sender_name ?? null,
      delivery: "sending",
      localConversationId: conversationId,
    };
    setError("");
    setSending(true);
    setMessageBody("");
    setSelectedAttachment(null);
    setReplyTarget(null);
    if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = null;
    void setTypingState(false);
    setMessages((current) => [...current, pendingMessage]);
    try {
      const result = await apiRequest<{ message: ChatMessage }>(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: "POST",
          body: attachment
            ? (() => {
              const form = new FormData();
              form.set("body", body);
              if (replyingTo) form.set("parentMessageId", replyingTo.id);
              form.set("attachment", attachment);
              return form;
            })()
            : JSON.stringify({ body, parentMessageId: replyingTo?.id }),
        },
      );
      setMessages((current) => {
        if (current.some((message) => message.id === result.message.id)) {
          return current.filter((message) => message.id !== temporaryId);
        }
        return current.map((message) =>
          message.id === temporaryId ? {
            ...result.message,
            reactions: [],
            parent_body: replyingTo?.body ?? null,
            parent_sender_name: replyingTo?.sender_name ?? null,
          } : message,
        );
      });
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    } catch (reason) {
      setMessages((current) => current.filter((message) => message.id !== temporaryId));
      setMessageBody((current) => current || body);
      setSelectedAttachment((current) => current || attachment);
      setError(reason instanceof Error ? reason.message : "Your message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  function insertEmoji(emoji: string) {
    setMessageBody((current) => `${current}${emoji}`);
    messageInputRef.current?.focus();
  }

  function handleEmojiClick(emoji: EmojiClickData) {
    insertEmoji(emoji.emoji);
    setEmojiPickerOpen(false);
  }

  function insertMention(mention: string) {
    setMessageBody((current) => {
      const trimmed = current.trimEnd();
      return trimmed ? `${trimmed} ${mention} ` : `${mention} `;
    });
    messageInputRef.current?.focus();
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const conversationId = activeId;
    if (!conversationId) return;
    setError("");
    try {
      await apiRequest(`/api/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
      const result = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      );
      if (activeConversationIdRef.current === conversationId) {
        setMessages((current) => [
          ...result.messages,
          ...current.filter((message) =>
            message.delivery === "sending" && message.localConversationId === conversationId,
          ),
        ]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your reaction could not be saved.");
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function blockMember(memberId: string) {
    setError("");
    try {
      await apiRequest("/api/chat/blocks", {
        method: "POST",
        body: JSON.stringify({ userId: memberId }),
      });
      await Promise.all([loadBlockedUsers(), loadConversations()]);
      if (activeConversation?.otherUserId === memberId) setActiveId("community");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Member could not be blocked.");
    }
  }

  async function unblockMember(memberId: string) {
    setError("");
    try {
      await apiRequest(`/api/chat/blocks/${encodeURIComponent(memberId)}`, { method: "DELETE" });
      await Promise.all([loadBlockedUsers(), loadConversations()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Member could not be unblocked.");
    }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportTarget) return;
    setError("");
    try {
      const path = reportTarget.kind === "message"
        ? `/api/chat/messages/${encodeURIComponent(reportTarget.id)}/report`
        : `/api/chat/users/${encodeURIComponent(reportTarget.id)}/report`;
      await apiRequest(path, {
        method: "POST",
        body: JSON.stringify({ details: reportDetails }),
      });
      setReportTarget(null);
      setReportDetails("");
      setError("Thank you. Your report was sent to the Donor Mate review team.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your report could not be submitted.");
    }
  }

  if (loading) {
    return <section className="content-page"><p role="status">Loading community chat…</p></section>;
  }
  if (!user) {
    return (
      <section className="content-page">
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        <div className="dashboard-card">
          <h2>Sign in to join the conversation</h2>
          <p>Community chat is available to Donor Mate members.</p>
        </div>
      </section>
    );
  }

  return (
    <section className={`content-page chat-page chat-theme-${chatTheme}`}>
      <div className="page-heading">
        <p className="eyebrow">Donor Mate · Community</p>
        <h1>Talk, support, connect.</h1>
        <p>Chat with the community or start a private conversation. Please keep personal and medical details private.</p>
      </div>
      {error && <p className={`form-message ${error.startsWith("Thank you") ? "" : "form-error"}`} role="status">{error}</p>}
      <div className={`chat-layout ${showConversationList ? "" : "chat-mobile-chat-open"}`}>
        <aside className="chat-sidebar" aria-label="Conversations and member search">
          <div className="chat-sidebar-heading">
            <h2>Conversations</h2>
            <span className={live ? "chat-live-status" : ""}>
              <i aria-hidden="true" />{live ? "Live" : "Reconnecting…"}
            </span>
          </div>
          <div className="chat-conversation-list">
            {conversations.map((conversation) => (
              <button
                className={`chat-conversation ${activeId === conversation.id ? "chat-conversation-active" : ""}`}
                key={conversation.id}
                type="button"
                onClick={() => {
                  setActiveId(conversation.id);
                  setReportTarget(null);
                  setShowConversationList(false);
                }}
              >
                <ChatAvatar
                  label={conversation.name}
                  isCommunity={conversation.kind === "community"}
                  avatarUrl={conversation.otherHasAvatar
                    ? `/api/chat/users/${encodeURIComponent(conversation.otherUserId ?? "")}/avatar`
                    : null}
                />
                <span className="chat-conversation-copy">
                  <b>{conversation.name}</b>
                  <small>{conversation.muted ? "Muted · " : ""}{conversation.lastMessage ?? conversation.topic ?? "Start a conversation"}</small>
                </span>
                {conversation.unreadCount > 0 && <span className="chat-unread">{conversation.unreadCount}</span>}
              </button>
            ))}
          </div>
          <details className="chat-status-section">
            <summary>Community status <small>24 hours</small></summary>
            <form className="chat-status-form" onSubmit={publishStatus}>
              <label className="visually-hidden" htmlFor="chat-status-body">Write a status</label>
              <textarea
                id="chat-status-body"
                value={statusBody}
                onChange={(event) => setStatusBody(event.target.value)}
                maxLength={700}
                rows={2}
                placeholder="Share a text status…"
              />
              <input
                ref={statusMediaInputRef}
                className="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                aria-label="Choose status image or video"
                onChange={chooseStatusMedia}
              />
              <div className="chat-status-form-actions">
                <button
                  className="chat-tool-button"
                  type="button"
                  onClick={() => statusMediaInputRef.current?.click()}
                >
                  Add image/video
                </button>
                <button
                  className="button button-primary button-small"
                  type="submit"
                  disabled={!statusBody.trim() && !statusMedia}
                >
                  Post status
                </button>
              </div>
              {statusMedia && (
                <div className="chat-status-selected">
                  <small>{statusMedia.name}</small>
                  <button type="button" onClick={() => setStatusMedia(null)}>Remove</button>
                </div>
              )}
            </form>
            <div className="chat-status-list">
              {statuses.length ? statuses.map((status) => (
                <article className="chat-status-item" key={status.id}>
                  <ChatAvatar
                    label={status.user_name}
                    avatarUrl={status.has_avatar
                      ? `/api/chat/users/${encodeURIComponent(status.user_id)}/avatar`
                      : null}
                  />
                  <div className="chat-status-content">
                    <b>{status.user_name}{status.user_id === user._id ? " · You" : ""}</b>
                    <small>Expires {new Date(status.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                    {status.body && <p>{status.body}</p>}
                    {status.media_type === "image" && status.mediaUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={status.mediaUrl} alt={`Status from ${status.user_name}`} loading="lazy" />
                    )}
                    {status.media_type === "video" && status.mediaUrl && (
                      <video controls preload="metadata" src={status.mediaUrl} aria-label={`Status video from ${status.user_name}`} />
                    )}
                    {status.user_id === user._id && (
                      <button type="button" onClick={() => void deleteStatus(status.id)}>Delete status</button>
                    )}
                  </div>
                </article>
              )) : <p className="chat-status-empty">No recent statuses. Share the first one.</p>}
            </div>
          </details>
          <div className="chat-settings">
            <details className="chat-profile-settings">
              <summary>Profile settings</summary>
              <input
                ref={avatarInputRef}
                className="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Choose profile photo"
                onChange={(event) => void saveProfileAvatar(event)}
              />
              <div>
                <ChatAvatar label={user.name} avatarUrl={profileAvatarUrl} />
                <span><b>{user.name}</b><small>Your private chat profile</small></span>
                <button
                  className="chat-tool-button"
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  Upload photo
                </button>
              </div>
            </details>
            <fieldset className="chat-theme-settings">
              <legend>Chat appearance</legend>
              <div className="chat-theme-picker" role="group" aria-label="Choose chat colors">
                {chatThemes.map((option) => (
                  <button
                    className={`chat-theme-choice chat-theme-choice-${option.id}`}
                    key={option.id}
                    type="button"
                    aria-pressed={chatTheme === option.id}
                    onClick={() => void updateChatTheme(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <small className="chat-notification-status" role="status">
              {notificationPermission === "granted"
                ? "Message notifications are enabled when you are away from this tab."
                : notificationPermission === "denied"
                  ? "Allow notifications for Donor Mate in your browser site settings."
                  : notificationPermission === "unsupported"
                    ? "This browser does not support desktop notifications."
                    : "Choose whether to receive new-message notifications."}
            </small>
          </div>
          <details className="chat-rules">
            <summary>Community guidelines</summary>
            <ul>
              <li>Be kind and respectful; do not harass or discriminate.</li>
              <li>Never share private contact, address, or medical details in chat.</li>
              <li>Do not use chat for emergencies; contact local emergency services.</li>
              <li>Report concerning messages to the Donor Mate review team.</li>
            </ul>
          </details>
          <form className="chat-search" onSubmit={searchMembers}>
            <label htmlFor="chat-member-search">Start a private conversation</label>
            <div className="chat-search-row">
              <input
                id="chat-member-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search member names"
                maxLength={60}
              />
              <button className="button button-outline button-small" type="submit">Search</button>
            </div>
          </form>
          {searchResults.length > 0 && (
            <div className="chat-search-results" aria-label="Search results">
              {searchResults.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    void startConversation(member);
                    setShowConversationList(false);
                  }}
                >
                  <span><b>{member.name}</b><small>{member.user_type}</small></span>
                  <span aria-hidden="true">Message</span>
                </button>
              ))}
            </div>
          )}
          <div className="chat-blocked-list">
            <h3>Blocked members</h3>
            {blockedUsers.length ? blockedUsers.map((member) => (
              <div key={member.id}>
                <span>{member.name}</span>
                <button type="button" onClick={() => void unblockMember(member.id)}>Unblock</button>
              </div>
            )) : <p>No members blocked.</p>}
          </div>
        </aside>

        <section className="chat-panel" aria-label="Chat messages">
          {activeConversation ? (
            <>
              <header className="chat-panel-header">
                <button
                  className="chat-mobile-back"
                  type="button"
                  onClick={() => setShowConversationList(true)}
                  aria-label="Back to conversations"
                >
                  ←
                </button>
                <ChatAvatar
                  label={activeConversation.name}
                  isCommunity={activeConversation.kind === "community"}
                  avatarUrl={activeConversation.otherHasAvatar
                    ? `/api/chat/users/${encodeURIComponent(activeConversation.otherUserId ?? "")}/avatar`
                    : null}
                />
                <span className="chat-panel-copy">
                  <b>{activeConversation.name}</b>
                  <small className="chat-presence-line">
                    <i
                      className={
                        (activeConversation.kind === "community"
                          ? presence.onlineCount > 0
                          : presence.otherOnline)
                          ? "chat-presence-online"
                          : ""
                      }
                      aria-hidden="true"
                    />
                    {activeConversation.kind === "community"
                      ? `${activeConversation.topic ?? "Community room"} · ${presence.onlineCount} online`
                      : presence.otherOnline ? "Online" : formatLastSeen(presence.otherLastSeenAt)}
                    {" · "}{live ? "Live" : "Reconnecting…"}
                  </small>
                </span>
                <div className="chat-header-actions">
                  {activeConversation.kind === "community" && (
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => void updateRoomMute(!activeConversation.muted)}
                    >
                      {activeConversation.muted ? "Unmute room" : "Mute room"}
                    </button>
                  )}
                  {otherUserId && (
                    <>
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => setReportTarget({ kind: "user", id: otherUserId })}
                      >
                        Report member
                      </button>
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => void blockMember(otherUserId)}
                      >
                        Block
                      </button>
                    </>
                  )}
                </div>
              </header>
              {activeConversation.kind === "community" && (
                <div className="chat-community-bar" role="tablist" aria-label="Community channels">
                  {communityChannels.map((channel) => (
                    <button
                      key={channel.id}
                      type="button"
                      role="tab"
                      aria-selected={selectedCommunityChannel === channel.id}
                      className={selectedCommunityChannel === channel.id ? "chat-channel-button active" : "chat-channel-button"}
                      onClick={() => {
                        setSelectedCommunityChannel(channel.id);
                        setActiveId(communityChannelConversationIds[channel.id]);
                      }}
                    >
                      <span>{channel.label}</span>
                      <small>{channel.description}</small>
                    </button>
                  ))}
                </div>
              )}
              {activeConversation.kind === "community" && (
                <div className="chat-community-overview">
                  <div className="chat-community-card">
                    <span className="chat-community-card-label">Community pulse</span>
                    <b>{communitySummary.onlineMembers} members online</b>
                    <small>
                      {communitySummary.totalMembers > 0
                        ? `${communitySummary.totalMembers} total members across community rooms`
                        : "Across volunteer, donor, and moderator conversations"}
                    </small>
                  </div>
                  <div className="chat-community-card">
                    <span className="chat-community-card-label">Community rooms</span>
                    <b>{communitySummary.communityRooms} active rooms</b>
                    <small>Updated from the live chat data</small>
                  </div>
                </div>
              )}
              {activeConversation.kind === "community" && communityAnnouncements.length > 0 && (
                <div className="chat-announcement-banner" aria-live="polite">
                  <b>Announcements</b>
                  <ul>
                    {communityAnnouncements.map((item) => (
                      <li key={item.title}>
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {pinnedMessage && (
                <div className="chat-pinned-message">
                  <b>📌 Pinned by a moderator · {pinnedMessage.sender_name}</b>
                  <span>{pinnedMessage.body}</span>
                </div>
              )}
              <form className="chat-message-search" onSubmit={searchMessages}>
                <label className="visually-hidden" htmlFor="chat-message-search">Search messages in this conversation</label>
                <input
                  id="chat-message-search"
                  value={messageSearch}
                  onChange={(event) => setMessageSearch(event.target.value)}
                  minLength={2}
                  maxLength={100}
                  placeholder="Search messages in this room"
                />
                <button className="button button-outline button-small" type="submit">Search</button>
                {messageSearchResults.length > 0 && (
                  <button className="button button-outline button-small" type="button" onClick={() => setMessageSearchResults([])}>
                    Clear results
                  </button>
                )}
              </form>
              {messageSearchResults.length > 0 && (
                <div className="chat-search-results chat-message-search-results" aria-label="Message search results">
                  {messageSearchResults.map((result) => (
                    <button
                      key={result.id}
                      type="button"
                      onClick={() => document.getElementById(`chat-message-${result.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                    >
                      <span><b>{result.sender_name}</b><small>{result.body}</small></span>
                      <span>{new Date(result.created_at).toLocaleDateString()}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="chat-message-list" aria-live="polite">
                {messages.length ? messages.map((message) => (
                  <article
                    className={`chat-message ${message.sender_id === user._id ? "chat-message-own" : ""}`}
                    key={message.id}
                    id={`chat-message-${message.id}`}
                    data-message-id={message.id}
                  >
                    <div className="chat-message-meta">
                      <b>{message.sender_id === user._id ? "You" : message.sender_name}</b>
                      <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                      {message.delivery && <small className="chat-message-delivery">Sending…</small>}
                      {message.sender_id === user._id && !message.delivery && (
                        <span
                          className={`chat-message-receipt chat-message-receipt-${message.delivery_status ?? "sent"}`}
                          aria-label={message.delivery_status === "read"
                            ? `Read by ${message.read_count ?? 0} of ${message.recipient_count ?? 0} members`
                            : message.delivery_status === "delivered"
                              ? `Delivered to ${message.delivered_count ?? 0} of ${message.recipient_count ?? 0} members`
                              : "Sent"}
                          title={message.delivery_status === "read"
                            ? `Read by ${message.read_count ?? 0} of ${message.recipient_count ?? 0} members`
                            : message.delivery_status === "delivered"
                              ? `Delivered to ${message.delivered_count ?? 0} of ${message.recipient_count ?? 0} members`
                              : "Sent"}
                        >
                          {message.delivery_status === "sent" || !message.delivery_status
                            ? "✓"
                            : "✓✓"}
                        </span>
                      )}
                    </div>
                    {message.parent_body && (
                      <blockquote className="chat-reply-quote">
                        <b>{message.parent_sender_name ?? "Member"} wrote</b>
                        <span>{message.parent_body}</span>
                      </blockquote>
                    )}
                    {message.body && <p>{message.body}</p>}
                    {message.attachment_type === "image" && !message.delivery && (
                      <a
                        className="chat-image-link"
                        href={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open image shared by ${message.sender_name}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                          alt={`Image shared by ${message.sender_name}`}
                          loading="lazy"
                        />
                      </a>
                    )}
                    {message.attachment_type === "audio" && !message.delivery && (
                      <audio
                        className="chat-audio-message"
                        controls
                        preload="metadata"
                        src={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                        aria-label={`Voice message from ${message.sender_name}`}
                      />
                    )}
                    {message.attachment_type === "video" && !message.delivery && (
                      <video
                        className="chat-video-message"
                        controls
                        preload="metadata"
                        src={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                        aria-label={`Video from ${message.sender_name}`}
                      />
                    )}
                    {message.delivery && message.attachment_type && (
                      <small className="chat-message-delivery">
                        Sending {message.attachment_type === "image"
                          ? "image"
                          : message.attachment_type === "video" ? "video" : "voice note"}…
                      </small>
                    )}
                    <div className="chat-reactions" aria-label="React to message">
                      {quickReactions.map((emoji) => {
                        const reaction = message.reactions.find((item) => item.emoji === emoji);
                        return (
                          <button
                            key={emoji}
                            className={reaction?.reactedByMe ? "chat-reaction chat-reaction-active" : "chat-reaction"}
                            type="button"
                            aria-label={`${emoji} reaction${reaction ? `, ${reaction.count} total` : ""}`}
                            aria-pressed={reaction?.reactedByMe ?? false}
                            disabled={Boolean(message.delivery)}
                            onClick={() => void toggleReaction(message.id, emoji)}
                          >
                            {emoji}{reaction && <span>{reaction.count}</span>}
                          </button>
                        );
                      })}
                    </div>
                    <div className="chat-message-actions">
                      <button type="button" onClick={() => {
                        setReplyTarget(message);
                        messageInputRef.current?.focus();
                      }}>Reply</button>
                      {user.isAdmin && activeConversation.kind === "community" && (
                        <button
                          type="button"
                          onClick={() => void updatePinnedMessage(message.id, !message.pinned)}
                        >
                          {message.pinned ? "Unpin" : "Pin"}
                        </button>
                      )}
                      {message.sender_id === user._id && !message.delivery && (
                        <button
                          type="button"
                          onClick={() => void deleteMessage(message.id)}
                        >
                          Delete for everyone
                        </button>
                      )}
                    </div>
                    {message.sender_id !== user._id && (
                      <button
                        className="chat-report-link"
                        type="button"
                        onClick={() => setReportTarget({ kind: "message", id: message.id })}
                      >
                        Report message
                      </button>
                    )}
                  </article>
                )) : (
                  <div className="chat-empty">
                    <b>No messages yet</b>
                    <p>Start with a kind hello. Avoid sharing phone numbers, addresses, or detailed medical information here.</p>
                  </div>
                )}
                {presence.typingMembers.length > 0 && (
                  <p className="chat-typing-indicator" role="status">
                    {presence.typingMembers.join(", ")} {presence.typingMembers.length === 1 ? "is" : "are"} typing…
                  </p>
                )}
                <div ref={bottomRef} />
              </div>
              {reportTarget && (
                <form className="chat-report-form" onSubmit={submitReport}>
                  <label htmlFor="chat-report-details">
                    Tell our moderators why you are reporting this {reportTarget.kind}.
                  </label>
                  <textarea
                    id="chat-report-details"
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                    minLength={10}
                    maxLength={1000}
                    required
                    rows={3}
                  />
                  <div className="chat-header-actions">
                    <button className="button button-primary button-small" type="submit">Send report</button>
                    <button className="button button-outline button-small" type="button" onClick={() => setReportTarget(null)}>Cancel</button>
                  </div>
                </form>
              )}
              {replyTarget && (
                <div className="chat-reply-composer">
                  <span>Replying to <b>{replyTarget.sender_name}</b>: {replyTarget.body.slice(0, 100)}</span>
                  <button type="button" onClick={() => setReplyTarget(null)}>Cancel reply</button>
                </div>
              )}
              {selectedAttachment && (
                <div className="chat-attachment-preview" role="status">
                  {attachmentPreviewUrl
                    ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={attachmentPreviewUrl} alt="Selected image preview" />
                    )
                    : <span className="chat-media-icon">
                      <MediaIcon kind={selectedAttachment.type.startsWith("video/") ? "video" : "audio"} />
                    </span>}
                  <span>
                    <b>{selectedAttachment.type.startsWith("image/")
                      ? "Image ready"
                      : selectedAttachment.type.startsWith("video/") ? "Video ready" : "Voice note ready"}</b>
                    <small>{(selectedAttachment.size / 1024).toFixed(0)} KB</small>
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => setSelectedAttachment(null)}
                  >
                    Remove
                  </button>
                </div>
              )}
              <form className="chat-compose" onSubmit={sendMessage}>
                <div className="chat-compose-tools">
                  <input
                    ref={imageInputRef}
                    className="visually-hidden"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                    aria-label="Choose an image or video"
                    onChange={chooseImage}
                  />
                  <button
                    className="chat-tool-button"
                    type="button"
                    aria-label="Attach an image"
                    disabled={sending || recordingVoice}
                    onClick={() => imageInputRef.current?.click()}
                  >
                    <span><MediaIcon kind="image" /></span> Image/video
                  </button>
                  <button
                    className={`chat-tool-button ${recordingVoice ? "chat-tool-recording" : ""}`}
                    type="button"
                    aria-label={recordingVoice ? "Stop voice recording" : "Record a voice note"}
                    disabled={sending}
                    onClick={() => void toggleVoiceRecording()}
                  >
                    <span>{recordingVoice ? "■" : <MediaIcon kind="audio" />}</span>
                    {recordingVoice ? `Stop · ${recordingSeconds}s / 60s` : "Voice note"}
                  </button>
                </div>
                {recordingVoice && (
                  <p className="chat-recording-status" role="status">
                    Recording voice note. Select Stop when finished; recordings stop at 60 seconds.
                  </p>
                )}
                <button
                  className="chat-emoji-toggle"
                  type="button"
                  aria-expanded={emojiPickerOpen}
                  aria-label={emojiPickerOpen ? "Close emoji picker" : "Open emoji picker"}
                  onClick={() => setEmojiPickerOpen((open) => !open)}
                >
                  ☺ <span>Emoji</span>
                </button>
                {emojiPickerOpen && (
                  <div className="chat-emoji-picker" aria-label="Choose an emoji">
                    <EmojiPicker
                      onEmojiClick={handleEmojiClick}
                      emojiStyle="native"
                      height={350}
                      width="100%"
                      previewConfig={{ showPreview: false }}
                      searchPlaceHolder="Search all emojis"
                    />
                  </div>
                )}
                {activeConversation.kind === "community" && (
                  <div className="chat-mention-row" aria-label="Quick mentions">
                    {communityMentions.map((mention) => (
                      <button key={mention} type="button" className="chat-mention-button" onClick={() => insertMention(mention)}>
                        {mention}
                      </button>
                    ))}
                  </div>
                )}
                <label className="visually-hidden" htmlFor="chat-message">Write a message</label>
                <textarea
                  id="chat-message"
                  ref={messageInputRef}
                  value={messageBody}
                  onChange={(event) => handleMessageBodyChange(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  maxLength={2000}
                  rows={2}
                  placeholder="Write a message…"
                />
                <button className="button button-primary" type="submit" disabled={sending || (!messageBody.trim() && !selectedAttachment)}>
                  {sending ? "Sending…" : "Send"}
                </button>
                <small>Enter to send · Shift + Enter for a new line. Keep personal and medical details private.</small>
              </form>
            </>
          ) : (
            <div className="chat-empty chat-empty-panel">
              <b>Your community chat is getting ready</b>
              <p>Choose Community to join the shared room or search for a member to start a private conversation.</p>
            </div>
          )}
        </section>
      </div>
      {notificationPromptOpen && notificationPermission === "default" && (
        <div className="chat-notification-backdrop">
          <section
            className="chat-notification-prompt"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-notification-title"
            aria-describedby="chat-notification-description"
          >
            <span className="chat-notification-icon"><MediaIcon kind="notification" /></span>
            <h2 id="chat-notification-title">Stay in the loop?</h2>
            <p id="chat-notification-description">
              Get a browser notification when someone sends you a chat message, including photos and voice notes.
            </p>
            <div>
              <button
                className="button button-outline"
                type="button"
                onClick={() => setNotificationPromptOpen(false)}
              >
                Not now
              </button>
              <button
                className="button button-primary"
                type="button"
                onClick={() => void enableBrowserNotifications()}
              >
                Turn on notifications
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
