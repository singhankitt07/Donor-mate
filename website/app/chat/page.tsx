"use client";

import { ChangeEvent, FormEvent, Fragment, KeyboardEvent, UIEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import EmojiPicker, { EmojiClickData } from "emoji-picker-react";
import * as Ably from "ably";
import {
  ApiError,
  apiRequest,
  User,
} from "@/lib/api";

type Conversation = {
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
  delivery?: "sending" | "failed";
  localConversationId?: string;
  retryBody?: string;
  retryAttachment?: File | null;
  retryParentMessageId?: string | null;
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
  about?: string | null;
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
type AppearanceMode = "light" | "dark" | "system";
type ChatSettingsSection = "Account" | "Privacy" | "Chats" | "Data" | "Appearance" | "Notifications";
type UserChatSettings = {
  about: string;
  profilePhotoVisibility: "everyone" | "nobody";
  aboutVisibility: "everyone" | "nobody";
  wallpaper: "default" | "warm" | "calm" | "mint";
  fontSize: "small" | "medium" | "large";
  enterIsSend: boolean;
  autoDownloadMedia: "never" | "wifi" | "always";
  messageNotifications: boolean;
  notificationSound: boolean;
  groupNotifications: boolean;
};
type CommunitySummary = {
  totalMembers: number;
  onlineMembers: number;
  communityRooms: number;
};

const defaultUserChatSettings: UserChatSettings = {
  about: "",
  profilePhotoVisibility: "everyone",
  aboutVisibility: "everyone",
  wallpaper: "default",
  fontSize: "medium",
  enterIsSend: true,
  autoDownloadMedia: "wifi",
  messageNotifications: true,
  notificationSound: true,
  groupNotifications: true,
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

function formatMessageDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}

function shouldAutoDownloadMedia(mode: UserChatSettings["autoDownloadMedia"]) {
  if (mode === "always") return true;
  if (mode === "never" || typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return connection?.type === "wifi";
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
  icon,
  isCommunity = false,
}: {
  label: string;
  avatarUrl?: string | null;
  icon?: string | null;
  isCommunity?: boolean;
}) {
  return (
    <span className="chat-avatar" aria-hidden="true">
      {icon ? icon : avatarUrl ? (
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
  const [conversationFilter, setConversationFilter] = useState("");
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ChatMember[]>([]);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createChatKind, setCreateChatKind] = useState<"group" | "community" | null>(null);
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatName, setNewChatName] = useState("");
  const [newChatDescription, setNewChatDescription] = useState("");
  const [newChatIcon, setNewChatIcon] = useState("");
  const [groupMemberSearch, setGroupMemberSearch] = useState("");
  const [groupMemberResults, setGroupMemberResults] = useState<ChatMember[]>([]);
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<ChatMember[]>([]);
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
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>("system");
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [showOnline, setShowOnline] = useState(true);
  const [chatSettings, setChatSettings] = useState<UserChatSettings>(defaultUserChatSettings);
  const [aboutDraft, setAboutDraft] = useState("");
  const [settingsSection, setSettingsSection] = useState<ChatSettingsSection>("Account");
  const [storageUsageBytes, setStorageUsageBytes] = useState(0);
  const [accountPassword, setAccountPassword] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [chatPreferencesLoaded, setChatPreferencesLoaded] = useState(false);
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
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [live, setLive] = useState(false);
  const [polling, setPolling] = useState(false);
  const [ablyRealtime, setAblyRealtime] = useState(false);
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
  const refreshActiveMessagesRef = useRef<((forceFullRefresh?: boolean) => void) | null>(null);
  const chatMenuRef = useRef<HTMLDivElement>(null);
  const typingRef = useRef(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const typingDebounceRef = useRef<number | null>(null);
  const notificationPermissionRef = useRef<NotificationPermission | "unsupported">("default");
  const chatSettingsRef = useRef(chatSettings);
  const conversationSnapshotsRef = useRef(new Map<string, string | null>());
  const conversationSnapshotReadyRef = useRef(false);
  const loadingOlderMessagesRef = useRef(false);
  const shouldAutoScrollRef = useRef(true);
  const activeConversation = conversations.find((conversation) => conversation.id === activeId);
  const otherUserId = activeConversation?.kind === "direct"
    ? activeConversation.otherUserId
    : null;
  const isDefaultCommunityRoom = activeConversation?.kind === "community" &&
    Object.values(communityChannelConversationIds).includes(activeConversation.id);

  useEffect(() => {
    chatSettingsRef.current = chatSettings;
  }, [chatSettings]);

  useEffect(() => {
    if (!chatMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!chatMenuRef.current?.contains(event.target as Node)) setChatMenuOpen(false);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setChatMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [chatMenuOpen]);

  useEffect(() => {
    if (!createChatKind && !settingsOpen) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setCreateChatKind(null);
      setSettingsOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [createChatKind, settingsOpen]);

  useEffect(() => {
    if (!activeConversation || activeConversation.kind !== "community") return;
    const nextChannel = (Object.entries(communityChannelConversationIds)
      .find(([, conversationId]) => conversationId === activeConversation.id)?.[0] ?? "general") as CommunityChannel;
    setSelectedCommunityChannel((current) => (current === nextChannel ? current : nextChannel));
  }, [activeConversation?.id, activeConversation?.kind]);

  async function loadConversations(preferredConversationId?: string | null) {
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
          !conversation.muted &&
          chatSettingsRef.current.messageNotifications &&
          (conversation.kind === "direct" ||
            conversation.kind === "support" ||
            chatSettingsRef.current.groupNotifications)
        ) {
          try {
            new Notification(conversation.name, {
              body: conversation.lastMessage || "You have a new message.",
              tag: `donor-mate-${conversation.id}-${conversation.lastMessageAt}`,
            });
            if (chatSettingsRef.current.notificationSound && "AudioContext" in window) {
              const audioContext = new AudioContext();
              const oscillator = audioContext.createOscillator();
              const gain = audioContext.createGain();
              oscillator.frequency.value = 740;
              gain.gain.value = 0.035;
              oscillator.connect(gain);
              gain.connect(audioContext.destination);
              oscillator.start();
              oscillator.stop(audioContext.currentTime + 0.12);
              oscillator.onended = () => void audioContext.close();
            }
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
      preferredConversationId && result.conversations.some(
        (conversation) => conversation.id === preferredConversationId,
      )
        ? preferredConversationId
        : current && result.conversations.some((conversation) => conversation.id === current)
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
    const result = await apiRequest<{
      theme: ChatTheme;
      appearanceMode: AppearanceMode;
      readReceiptsEnabled: boolean;
      showOnline: boolean;
      settings: Partial<UserChatSettings>;
    }>("/api/chat/preferences");
    setChatTheme(result.theme);
    setAppearanceMode(result.appearanceMode);
    setReadReceiptsEnabled(result.readReceiptsEnabled);
    setShowOnline(result.showOnline);
    setChatSettings({ ...defaultUserChatSettings, ...result.settings });
    setAboutDraft(result.settings.about ?? "");
    setChatPreferencesLoaded(true);
  }

  async function loadCommunitySummary() {
    const result = await apiRequest<{ summary: CommunitySummary }>("/api/chat/community/summary");
    setCommunitySummary(result.summary);
  }

  async function loadStorageUsage() {
    const result = await apiRequest<{ storageBytes: number }>("/api/chat/storage");
    setStorageUsageBytes(result.storageBytes);
  }

  function openChatSettings() {
    setSettingsOpen(true);
    setSettingsSection("Account");
    void loadStorageUsage().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Storage usage could not be loaded.");
    });
  }

  async function clearChatCache() {
    try {
      if ("caches" in window) {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((cacheName) => window.caches.delete(cacheName)));
      }
      setError("Cached website data cleared.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Cached data could not be cleared.");
    }
  }

  function exportLoadedMessages() {
    const exportData = messages
      .filter((message) => !message.delivery)
      .map(({ id, body, created_at, sender_name, attachment_type }) => ({
        id,
        body,
        createdAt: created_at,
        sender: sender_name,
        attachmentType: attachment_type ?? null,
      }));
    const file = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "donor-mate-chat-history.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const profile = await apiRequest<{ user: User }>("/api/auth/me");
        if (!active) return;
        setUser(profile.user);
        const preferredConversationId = new URLSearchParams(window.location.search)
          .get("conversationId");
        await Promise.all([
          loadConversations(preferredConversationId),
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
    if (user && chatSettings.messageNotifications && notificationPermission === "default") {
      setNotificationPromptOpen(true);
    }
    else setNotificationPromptOpen(false);
  }, [chatSettings.messageNotifications, notificationPermission, user]);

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
    if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current);
    if (typingDebounceRef.current !== null) window.clearTimeout(typingDebounceRef.current);
    if (mediaRecorderRef.current?.state === "recording") mediaRecorderRef.current.stop();
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    activeConversationIdRef.current = activeId;
    if (!activeId) {
      setMessages([]);
      setHasOlderMessages(false);
      loadingOlderMessagesRef.current = false;
      shouldAutoScrollRef.current = true;
      setShowScrollToBottom(false);
      return;
    }
    setMessages([]);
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
    let queuedFullRefresh = false;
    let lastMessageId: string | null = null;
    async function refreshMessages(forceFullRefresh = false) {
      if (requestInProgress) {
        refreshQueued ||= forceFullRefresh;
        queuedFullRefresh ||= forceFullRefresh;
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
          hasMore: boolean;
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
          if (!afterMessageId) setHasOlderMessages(result.hasMore);
          if (result.messages.length > 0) {
            lastMessageId = afterMessageId
              ? result.messages.at(-1)?.id ?? lastMessageId
              : result.latestMessageId ?? result.messages.at(-1)?.id ?? lastMessageId;
            setMessages((current) => {
              const receivedIds = new Set(result.messages.map((message) => message.id));
              if (!afterMessageId) {
                const pending = current.filter((message) =>
                  (message.delivery === "sending" || message.delivery === "failed") &&
                  message.localConversationId === activeId,
                );
                const firstLoadedMessageTime = result.messages[0]?.created_at;
                const older = firstLoadedMessageTime
                  ? current.filter((message) =>
                    !message.delivery &&
                    new Date(message.created_at).getTime() < new Date(firstLoadedMessageTime).getTime() &&
                    !receivedIds.has(message.id),
                  )
                  : [];
                return [
                  ...older,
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
          } else if (forceFullRefresh) {
            setMessages((current) => current.filter((message) =>
              (message.delivery === "sending" || message.delivery === "failed") &&
              message.localConversationId === activeId,
            ));
          }
          if (afterMessageId && result.hasMore) refreshQueued = true;
        }
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Messages could not be refreshed.");
        }
      } finally {
        requestInProgress = false;
        if (active && refreshQueued) {
          const forceNextRefresh = queuedFullRefresh;
          refreshQueued = false;
          queuedFullRefresh = false;
          void refreshMessages(forceNextRefresh);
        }
      }
    }

    const refreshCurrentMessages = (forceFullRefresh = false) => {
      void refreshMessages(forceFullRefresh);
    };
    refreshActiveMessagesRef.current = refreshCurrentMessages;
    void refreshMessages();
    return () => {
      active = false;
      if (refreshActiveMessagesRef.current === refreshCurrentMessages) {
        refreshActiveMessagesRef.current = null;
      }
    };
  }, [activeId, user?._id]);

  useEffect(() => {
    if (!user?._id) return;
    const userId = user._id;
    const isAdmin = user.isAdmin === true;
    let active = true;
    let ablyConnected = false;
    let eventSource: EventSource | null = null;
    let fallbackPollInterval: number | undefined;
    let reconciliationInterval: number | undefined;
    let heartbeatInterval: number | undefined;
    let realtimeConnectionId: string | null = null;
    let registeringConnection = false;
    let conversationRefreshInProgress = false;

    async function refreshConversationList() {
      if (!active || conversationRefreshInProgress) return;
      conversationRefreshInProgress = true;
      try {
        await loadConversations();
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
        }
      } finally {
        conversationRefreshInProgress = false;
      }
    }

    function handleConversationUpdate(value: unknown) {
      if (!value || typeof value !== "object" || !("conversationId" in value)) return;
      const { conversationId } = value;
      if (typeof conversationId !== "string") return;
      if (conversationId === activeConversationIdRef.current) {
        refreshActiveMessagesRef.current?.(true);
      }
      void refreshConversationList();
    }

    function refreshFallbackData() {
      if (!active || document.visibilityState !== "visible") return;
      refreshActiveMessagesRef.current?.();
      void refreshConversationList();
    }

    function startFallbackPolling() {
      if (fallbackPollInterval !== undefined) return;
      setPolling(true);
      refreshFallbackData();
      fallbackPollInterval = window.setInterval(refreshFallbackData, 5000);
    }

    function stopFallbackPolling() {
      if (fallbackPollInterval !== undefined) {
        window.clearInterval(fallbackPollInterval);
        fallbackPollInterval = undefined;
      }
      setPolling(false);
    }

    function closeEventSource() {
      eventSource?.close();
      eventSource = null;
    }

    function closeRealtimeConnection() {
      if (heartbeatInterval !== undefined) {
        window.clearInterval(heartbeatInterval);
        heartbeatInterval = undefined;
      }
      const connectionId = realtimeConnectionId;
      realtimeConnectionId = null;
      if (connectionId) {
        void apiRequest(
          `/api/chat/realtime/connections/${encodeURIComponent(connectionId)}`,
          { method: "DELETE" },
        ).catch((reason: unknown) => {
          console.error("Close Ably chat connection failed:", reason);
        });
      }
    }

    async function openRealtimeConnection() {
      if (!active || !ablyConnected || realtimeConnectionId || registeringConnection) return;
      registeringConnection = true;
      try {
        const result = await apiRequest<{ connectionId: string }>(
          "/api/chat/realtime/connections",
          { method: "POST" },
        );
        if (!active || !ablyConnected) {
          await apiRequest(
            `/api/chat/realtime/connections/${encodeURIComponent(result.connectionId)}`,
            { method: "DELETE" },
          );
          return;
        }
        realtimeConnectionId = result.connectionId;
        heartbeatInterval = window.setInterval(() => {
          if (!realtimeConnectionId || !ablyConnected) return;
          void apiRequest(
            `/api/chat/realtime/connections/${encodeURIComponent(realtimeConnectionId)}`,
            { method: "PATCH" },
          ).catch((reason: unknown) => {
            console.error("Refresh Ably chat connection failed:", reason);
          });
        }, 20_000);
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error
            ? reason.message
            : "Chat delivery status could not be updated.");
        }
      } finally {
        registeringConnection = false;
      }
    }

    function startEventSourceFallback() {
      if (!active || eventSource) return;
      startFallbackPolling();
      const fallback = new EventSource("/api/chat/events", { withCredentials: true });
      eventSource = fallback;
      fallback.addEventListener("ready", () => {
        if (!active || eventSource !== fallback) return;
        setLive(true);
        setAblyRealtime(false);
        stopFallbackPolling();
        refreshActiveMessagesRef.current?.(true);
        void refreshConversationList();
      });
      fallback.addEventListener("message", (event) => {
        if (!active || eventSource !== fallback) return;
        try {
          handleConversationUpdate(JSON.parse((event as MessageEvent<string>).data) as unknown);
        } catch (reason) {
          console.error("Invalid chat fallback event:", reason);
        }
      });
      fallback.onerror = () => {
        if (!active || eventSource !== fallback) return;
        setLive(false);
        startFallbackPolling();
      };
    }

    setLive(false);
    setPolling(true);
    setAblyRealtime(false);
    fallbackPollInterval = window.setInterval(refreshFallbackData, 5000);

    const realtime = new Ably.Realtime({
      authCallback: async (_tokenParams, callback) => {
        try {
          const tokenRequest = await apiRequest<Ably.TokenRequest>("/api/chat/realtime-token");
          callback(null, tokenRequest);
        } catch (reason) {
          callback(
            reason instanceof Error ? reason.message : "Unable to authorize realtime chat.",
            null,
          );
        }
      },
    });
    const handleAblyUpdate = (message: { data?: unknown }) => {
      handleConversationUpdate(message.data);
    };
    const channelNames = [`chat:user:${userId}`, "chat:community"];
    if (isAdmin) channelNames.push("chat:admins");
    const subscriptions = Promise.all(
      channelNames.map((channelName) =>
        realtime.channels.get(channelName).subscribe("chat-update", handleAblyUpdate),
      ),
    );

    const handleConnectionState = ({ current }: Ably.ConnectionStateChange) => {
      if (!active) return;
      if (current === "connected") {
        void subscriptions.then(async () => {
          if (!active || realtime.connection.state !== "connected") return;
          ablyConnected = true;
          setLive(true);
          setAblyRealtime(true);
          stopFallbackPolling();
          closeEventSource();
          await openRealtimeConnection();
          refreshActiveMessagesRef.current?.(true);
          void refreshConversationList();
        }).catch((reason: unknown) => {
          console.error("Ably chat subscription failed:", reason);
          ablyConnected = false;
          setLive(false);
          setAblyRealtime(false);
          startEventSourceFallback();
        });
        return;
      }
      if (current === "disconnected" || current === "suspended" || current === "failed") {
        ablyConnected = false;
        setLive(false);
        setAblyRealtime(false);
        closeRealtimeConnection();
        startEventSourceFallback();
      }
    };
    realtime.connection.on(handleConnectionState);
    void subscriptions.catch((reason: unknown) => {
      console.error("Ably chat channel attachment failed:", reason);
      startEventSourceFallback();
    });

    reconciliationInterval = window.setInterval(() => {
      if (!active || !ablyConnected || document.visibilityState !== "visible") return;
      refreshActiveMessagesRef.current?.(true);
      void refreshConversationList();
    }, 30_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      refreshActiveMessagesRef.current?.(true);
      void refreshConversationList();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      ablyConnected = false;
      realtime.close();
      closeEventSource();
      closeRealtimeConnection();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (fallbackPollInterval !== undefined) window.clearInterval(fallbackPollInterval);
      if (reconciliationInterval !== undefined) window.clearInterval(reconciliationInterval);
    };
  }, [user?._id, user?.isAdmin]);

  async function loadOlderMessages() {
    const firstLoadedMessage = messages.find((message) => !message.delivery);
    if (
      !activeId ||
      !firstLoadedMessage ||
      !hasOlderMessages ||
      loadingOlderMessagesRef.current
    ) return;
    const conversationId = activeId;
    const list = document.querySelector<HTMLElement>(".chat-message-list");
    const previousHeight = list?.scrollHeight ?? 0;
    loadingOlderMessagesRef.current = true;
    setLoadingOlderMessages(true);
    try {
      const result = await apiRequest<{
        messages: ChatMessage[];
        hasMore: boolean;
      }>(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages?before=${encodeURIComponent(firstLoadedMessage.id)}`,
      );
      if (activeConversationIdRef.current !== conversationId) return;
      const existingIds = new Set(messages.map((message) => message.id));
      const older = result.messages.filter((message) => !existingIds.has(message.id));
      setMessages((current) => {
        const currentIds = new Set(current.map((message) => message.id));
        return [
          ...older.filter((message) => !currentIds.has(message.id)),
          ...current,
        ];
      });
      setHasOlderMessages(result.hasMore);
      requestAnimationFrame(() => {
        if (activeConversationIdRef.current === conversationId && list) {
          list.scrollTop += list.scrollHeight - previousHeight;
        }
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Older messages could not be loaded.");
    } finally {
      loadingOlderMessagesRef.current = false;
      setLoadingOlderMessages(false);
    }
  }

  const readingMessageIdsRef = useRef(new Set<string>());
  useEffect(() => {
    if (!activeId || !user || !chatPreferencesLoaded || !readReceiptsEnabled) return;
    const messageList = document.querySelector(".chat-message-list");
    if (!messageList || typeof IntersectionObserver === "undefined") return;
    const pendingMessageIds = new Set<string>();
    let flushTimer: number | undefined;

    const flushReadReceipts = () => {
      flushTimer = undefined;
      if (document.visibilityState !== "visible" || !readReceiptsEnabled) {
        pendingMessageIds.forEach((id) => readingMessageIdsRef.current.delete(id));
        pendingMessageIds.clear();
        return;
      }

      const messageIds = [...pendingMessageIds].slice(0, 100);
      messageIds.forEach((id) => pendingMessageIds.delete(id));
      if (!messageIds.length) return;

      void apiRequest<{ updatedCount: number }>("/api/chat/messages/receipts/read", {
        method: "POST",
        body: JSON.stringify({ messageIds }),
      }).then((result) => {
        if (result.updatedCount === 0) {
          messageIds.forEach((id) => readingMessageIdsRef.current.delete(id));
        }
      }).catch((reason: unknown) => {
        messageIds.forEach((id) => readingMessageIdsRef.current.delete(id));
        setError(reason instanceof Error ? reason.message : "Message read receipts could not be updated.");
      }).finally(() => {
        if (pendingMessageIds.size && flushTimer === undefined) {
          flushTimer = window.setTimeout(flushReadReceipts, 75);
        }
      });
    };

    const observer = new IntersectionObserver((entries) => {
      if (document.visibilityState !== "visible") return;
      const messageIds = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => (entry.target as HTMLElement).dataset.messageId)
        .filter((id): id is string =>
          id !== undefined && !readingMessageIdsRef.current.has(id),
        );
      if (!messageIds.length) return;
      messageIds.forEach((id) => {
        readingMessageIdsRef.current.add(id);
        pendingMessageIds.add(id);
      });
      if (flushTimer === undefined) flushTimer = window.setTimeout(flushReadReceipts, 75);
    }, { root: messageList, threshold: 0.1 });
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      for (const message of messages) {
        if (message.sender_id === user._id || message.delivery_status === "read" || message.delivery) {
          continue;
        }
        const element = document.getElementById(`chat-message-${message.id}`);
        if (element) {
          observer.unobserve(element);
          observer.observe(element);
        }
      }
    };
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
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      observer.disconnect();
      if (flushTimer !== undefined) window.clearTimeout(flushTimer);
      pendingMessageIds.forEach((id) => readingMessageIdsRef.current.delete(id));
      pendingMessageIds.clear();
    };
  }, [activeId, chatPreferencesLoaded, messages, readReceiptsEnabled, user]);

  useEffect(() => {
    if (!activeId || activeConversation?.kind === "support") return;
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
  }, [activeId, activeConversation?.kind]);

  useEffect(() => {
    if (!messages.length) return;
    if (shouldAutoScrollRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      setShowScrollToBottom(false);
    } else {
      setShowScrollToBottom(true);
    }
  }, [activeId, messages.at(-1)?.id]);

  function handleMessageListScroll(event: UIEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    shouldAutoScrollRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 100;
    setShowScrollToBottom(!shouldAutoScrollRef.current && messages.length > 0);
    if (element.scrollTop < 64) void loadOlderMessages();
  }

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

  async function updateAppearanceMode(nextMode: AppearanceMode) {
    if (nextMode === appearanceMode) return;
    const previousMode = appearanceMode;
    setAppearanceMode(nextMode);
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ appearanceMode: nextMode }),
      });
    } catch (reason) {
      setAppearanceMode(previousMode);
      setError(reason instanceof Error ? reason.message : "Appearance preference could not be saved.");
    }
  }

  async function updateUserSettings(patch: Partial<UserChatSettings>) {
    const previousSettings = chatSettings;
    const nextSettings = { ...previousSettings, ...patch };
    setChatSettings(nextSettings);
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ settings: patch }),
      });
    } catch (reason) {
      setChatSettings(previousSettings);
      setError(reason instanceof Error ? reason.message : "Settings could not be saved.");
    }
  }

  async function updateShowOnline(nextValue: boolean) {
    const previousValue = showOnline;
    setShowOnline(nextValue);
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ showOnline: nextValue }),
      });
    } catch (reason) {
      setShowOnline(previousValue);
      setError(reason instanceof Error ? reason.message : "Privacy preference could not be saved.");
    }
  }

  async function logoutFromSettings() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      router.push("/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to log out.");
    }
  }

  async function deleteAccountFromSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteConfirmation !== "DELETE") {
      setError('Type "DELETE" to confirm account deletion.');
      return;
    }
    setDeletingAccount(true);
    setError("");
    try {
      await apiRequest("/api/auth/me", {
        method: "DELETE",
        body: JSON.stringify({ password: accountPassword, confirmation: deleteConfirmation }),
      });
      router.push("/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Account deletion failed.");
    } finally {
      setDeletingAccount(false);
    }
  }

  async function updateReadReceipts(nextEnabled: boolean) {
    if (nextEnabled === readReceiptsEnabled) return;
    const previousValue = readReceiptsEnabled;
    setReadReceiptsEnabled(nextEnabled);
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ readReceiptsEnabled: nextEnabled }),
      });
    } catch (reason) {
      setReadReceiptsEnabled(previousValue);
      setError(reason instanceof Error ? reason.message : "Privacy preference could not be saved.");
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
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    if (value.trim() && !typingRef.current) {
      typingDebounceRef.current = window.setTimeout(() => {
        typingDebounceRef.current = null;
        if (value.trim()) void setTypingState(true);
      }, 250);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      typingTimeoutRef.current = null;
      if (typingDebounceRef.current !== null) {
        window.clearTimeout(typingDebounceRef.current);
        typingDebounceRef.current = null;
      }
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

  async function searchGroupMembers() {
    const query = groupMemberSearch.trim();
    if (query.length < 2) return;
    setError("");
    try {
      const result = await apiRequest<{ users: ChatMember[] }>(
        `/api/chat/users?q=${encodeURIComponent(query)}`,
      );
      setGroupMemberResults(result.users.filter(
        (member) => !selectedGroupMembers.some((selected) => selected.id === member.id),
      ));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Member search failed.");
    }
  }

  function openCreateChat(kind: "group" | "community") {
    setChatMenuOpen(false);
    setCreateChatKind(kind);
    setNewChatName("");
    setNewChatDescription("");
    setNewChatIcon("");
    setGroupMemberSearch("");
    setGroupMemberResults([]);
    setSelectedGroupMembers([]);
  }

  async function createChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createChatKind || creatingChat) return;
    if (createChatKind === "group" && !selectedGroupMembers.length) {
      setError("Choose at least one member for the group.");
      return;
    }
    setCreatingChat(true);
    setError("");
    try {
      const result = await apiRequest<{ conversationId: string }>(
        `/api/chat/${createChatKind === "group" ? "groups" : "communities"}`,
        {
          method: "POST",
          body: JSON.stringify({
            name: newChatName.trim(),
            description: newChatDescription.trim(),
            icon: newChatIcon.trim(),
            ...(createChatKind === "group"
              ? { memberIds: selectedGroupMembers.map((member) => member.id) }
              : {}),
          }),
        },
      );
      await loadConversations();
      setActiveId(result.conversationId);
      setShowConversationList(false);
      setCreateChatKind(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The conversation could not be created.");
    } finally {
      setCreatingChat(false);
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

  async function openSupportConversation() {
    setError("");
    try {
      const result = await apiRequest<{
        conversationId: string;
        supportStatus: "open" | "resolved";
      }>("/api/chat/support", { method: "POST" });
      await loadConversations(result.conversationId);
      setActiveId(result.conversationId);
      setShowConversationList(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Support chat could not be opened.");
    }
  }

  async function changeSupportStatus(status: "open" | "resolved") {
    if (!activeConversation || activeConversation.kind !== "support") return;
    setError("");
    try {
      if (user?.isAdmin) {
        await apiRequest(
          `/api/admin/support/${encodeURIComponent(activeConversation.id)}`,
          { method: "PATCH", body: JSON.stringify({ status }) },
        );
      } else if (status === "open") {
        await apiRequest("/api/chat/support", { method: "POST" });
      }
      await loadConversations(activeConversation.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Support status could not be updated.");
    }
  }

  async function submitMessageToApi(
    conversationId: string,
    body: string,
    attachment: File | null,
    parentMessageId: string | null,
  ) {
    return apiRequest<{ message: ChatMessage }>(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: attachment
          ? (() => {
            const form = new FormData();
            form.set("body", body);
            if (parentMessageId) form.set("parentMessageId", parentMessageId);
            form.set("attachment", attachment);
            return form;
          })()
          : JSON.stringify({ body, parentMessageId }),
      },
    );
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
        ? attachment.type.startsWith("image/")
          ? "image"
          : attachment.type.startsWith("video/") ? "video" : "audio"
        : null,
      parent_message_id: replyingTo?.id ?? null,
      parent_body: replyingTo?.body ?? null,
      parent_sender_name: replyingTo?.sender_name ?? null,
      delivery: "sending",
      localConversationId: conversationId,
      retryBody: body,
      retryAttachment: attachment,
      retryParentMessageId: replyingTo?.id ?? null,
    };
    setError("");
    setSending(true);
    setMessageBody("");
    setSelectedAttachment(null);
    setReplyTarget(null);
    if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current);
    if (typingDebounceRef.current !== null) window.clearTimeout(typingDebounceRef.current);
    typingTimeoutRef.current = null;
    typingDebounceRef.current = null;
    void setTypingState(false);
    setMessages((current) => [...current, pendingMessage]);
    try {
      const result = await submitMessageToApi(
        conversationId,
        body,
        attachment,
        replyingTo?.id ?? null,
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
      setMessages((current) => current.map((message) =>
        message.id === temporaryId ? { ...message, delivery: "failed" } : message,
      ));
      setMessageBody((current) => current || body);
      setSelectedAttachment((current) => current || attachment);
      setError(reason instanceof Error ? reason.message : "Your message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  async function retryPendingMessage(message: ChatMessage) {
    const conversationId = message.localConversationId;
    if (!conversationId || message.delivery !== "failed" || sending) return;
    setSending(true);
    setError("");
    setMessageBody((current) => current === (message.retryBody ?? message.body) ? "" : current);
    setSelectedAttachment((current) =>
      current === (message.retryAttachment ?? null) ? null : current,
    );
    setMessages((current) => current.map((item) =>
      item.id === message.id ? { ...item, delivery: "sending" } : item,
    ));
    try {
      const result = await submitMessageToApi(
        conversationId,
        message.retryBody ?? message.body,
        message.retryAttachment ?? null,
        message.retryParentMessageId ?? null,
      );
      setMessages((current) => current.map((item) =>
        item.id === message.id ? {
          ...result.message,
          reactions: [],
          parent_body: message.parent_body,
          parent_sender_name: message.parent_sender_name,
        } : item,
      ));
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    } catch (reason) {
      setMessages((current) => current.map((item) =>
        item.id === message.id ? { ...item, delivery: "failed" } : item,
      ));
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
    const message = messages.find((item) => item.id === messageId);
    if (!message) return;
    const previousReactions = message.reactions;
    const currentReaction = previousReactions.find((reaction) => reaction.emoji === emoji);
    const nextReactions = currentReaction?.reactedByMe
      ? currentReaction.count > 1
        ? previousReactions.map((reaction) =>
          reaction.emoji === emoji
            ? { ...reaction, count: reaction.count - 1, reactedByMe: false }
            : reaction,
        )
        : previousReactions.filter((reaction) => reaction.emoji !== emoji)
      : currentReaction
        ? previousReactions.map((reaction) =>
          reaction.emoji === emoji
            ? { ...reaction, count: reaction.count + 1, reactedByMe: true }
            : reaction,
        )
        : [...previousReactions, { emoji, count: 1, reactedByMe: true }];
    setMessages((current) => current.map((item) =>
      item.id === messageId ? { ...item, reactions: nextReactions } : item,
    ));
    try {
      await apiRequest(`/api/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
    } catch (reason) {
      setMessages((current) => current.map((item) =>
        item.id === messageId ? { ...item, reactions: previousReactions } : item,
      ));
      setError(reason instanceof Error ? reason.message : "Your reaction could not be saved.");
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      chatSettings.enterIsSend &&
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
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
    return (
      <section className="content-page chat-page chat-loading" role="status" aria-label="Loading community chat">
        <div className="chat-skeleton-heading" />
        <div className="chat-skeleton-layout">
          <div className="chat-skeleton-sidebar">
            {[0, 1, 2, 3].map((item) => <i key={item} />)}
          </div>
          <div className="chat-skeleton-messages">
            <i /><i /><i />
          </div>
        </div>
      </section>
    );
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
    <section className={`content-page chat-page chat-theme-${chatTheme} chat-appearance-${appearanceMode} chat-font-${chatSettings.fontSize} chat-wallpaper-${chatSettings.wallpaper}`}>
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
            <span
              className={live ? "chat-live-status" : polling ? "chat-polling-status" : ""}
              aria-live="polite"
            >
              <i aria-hidden="true" />
              {live
                ? ablyRealtime ? "Live · Ably" : "Live · SSE fallback"
                : polling ? "Checking for updates" : "Connecting…"}
            </span>
            <div className="chat-menu-wrap" ref={chatMenuRef}>
              <button
                className="chat-menu-trigger"
                type="button"
                aria-label="Chat options"
                aria-haspopup="menu"
                aria-expanded={chatMenuOpen}
                onClick={() => setChatMenuOpen((open) => !open)}
              >
                <span aria-hidden="true">⋮</span>
              </button>
              {chatMenuOpen && (
                <div className="chat-menu" role="menu" aria-label="Chat options">
                  <button type="button" role="menuitem" onClick={() => openCreateChat("group")}>
                    New Group
                  </button>
                  <button type="button" role="menuitem" onClick={() => openCreateChat("community")}>
                    New Community
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setChatMenuOpen(false);
                      openChatSettings();
                    }}
                  >
                    Settings
                  </button>
                </div>
              )}
            </div>
          </div>
          <label className="visually-hidden" htmlFor="chat-conversation-search">Search conversations</label>
          <input
            id="chat-conversation-search"
            className="chat-conversation-search"
            value={conversationFilter}
            onChange={(event) => setConversationFilter(event.target.value)}
            placeholder="Search conversations"
            maxLength={60}
          />
          <div className="chat-conversation-list">
            {conversations
              .filter((conversation) =>
                `${conversation.name} ${conversation.lastMessage ?? ""}`
                  .toLowerCase()
                  .includes(conversationFilter.trim().toLowerCase()),
              )
              .map((conversation) => (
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
                  icon={conversation.icon}
                  isCommunity={conversation.kind === "community" || conversation.kind === "group"}
                  avatarUrl={conversation.otherHasAvatar
                    ? `/api/chat/users/${encodeURIComponent(conversation.otherUserId ?? "")}/avatar`
                    : null}
                />
                <span className="chat-conversation-copy">
                  <b>{conversation.name}</b>
                  <small>
                    {conversation.kind === "support"
                      ? `${conversation.supportStatus === "resolved" ? "Resolved · " : "Open · "}`
                      : conversation.muted ? "Muted · " : ""}
                    {conversation.lastMessage ?? conversation.topic ?? "Start a conversation"}
                  </small>
                </span>
                {conversation.unreadCount > 0 && <span className="chat-unread">{conversation.unreadCount}</span>}
              </button>
            ))}
          </div>
          <button
            className="button button-outline button-small chat-support-button"
            type="button"
            onClick={() => {
              if (user.isAdmin) router.push("/admin#support-inbox");
              else void openSupportConversation();
            }}
          >
            {user.isAdmin ? "Open support inbox" : "Contact Donor Mate support"}
          </button>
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
          <input
            ref={avatarInputRef}
            className="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose profile photo"
            onChange={(event) => void saveProfileAvatar(event)}
          />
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
                  icon={activeConversation.icon}
                  isCommunity={activeConversation.kind === "community" || activeConversation.kind === "group"}
                  avatarUrl={activeConversation.otherHasAvatar
                    ? `/api/chat/users/${encodeURIComponent(activeConversation.otherUserId ?? "")}/avatar`
                    : null}
                />
                <span className="chat-panel-copy">
                  <b>{activeConversation.name}</b>
                  <small className="chat-presence-line">
                    <i
                      className={
                        (activeConversation.kind === "community" || activeConversation.kind === "group"
                          ? presence.onlineCount > 0
                          : presence.otherOnline)
                          ? "chat-presence-online"
                          : ""
                      }
                      aria-hidden="true"
                    />
                    {activeConversation.kind === "support"
                      ? activeConversation.supportStatus === "resolved"
                        ? "Resolved support conversation"
                        : "Donor Mate support"
                      : activeConversation.kind === "community" || activeConversation.kind === "group"
                      ? `${activeConversation.topic ?? (activeConversation.kind === "group" ? "Group chat" : "Community")} · ${presence.onlineCount} online`
                      : presence.otherOnline ? "Online" : formatLastSeen(presence.otherLastSeenAt)}
                    {" · "}{live
                      ? ablyRealtime ? "Live · Ably" : "Live · SSE fallback"
                      : polling ? "Polling for updates" : "Connecting…"}
                  </small>
                </span>
                <div className="chat-header-actions">
                  {(activeConversation.kind === "community" || activeConversation.kind === "group") && (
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
                  {activeConversation.kind === "support" &&
                    (user.isAdmin || activeConversation.supportStatus === "resolved") && (
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => void changeSupportStatus(
                        activeConversation.supportStatus === "resolved" ? "open" : "resolved",
                      )}
                    >
                      {activeConversation.supportStatus === "resolved"
                        ? "Reopen"
                        : user.isAdmin ? "Resolve" : "Reopen support"}
                    </button>
                  )}
                </div>
              </header>
              {activeConversation.kind === "support" && (
                <p className="chat-support-notice" role="status">
                  {activeConversation.supportStatus === "resolved"
                    ? "This conversation is resolved. Reopen it from the header to continue."
                    : "Private support chat for website and account help. Don’t use it for medical advice or emergencies."}
                </p>
              )}
              {isDefaultCommunityRoom && (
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
              {isDefaultCommunityRoom && (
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
              {isDefaultCommunityRoom && communityAnnouncements.length > 0 && (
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
              <div className="chat-message-list" aria-live="polite" onScroll={handleMessageListScroll}>
                {loadingOlderMessages && (
                  <p className="chat-loading-older" role="status">Loading earlier messages…</p>
                )}
                {messages.length ? messages.map((message, index) => {
                  const dateLabel = formatMessageDate(message.created_at);
                  const previous = messages[index - 1];
                  const previousDateLabel = previous ? formatMessageDate(previous.created_at) : null;
                  return (
                  <Fragment key={message.id}>
                  {dateLabel !== previousDateLabel && (
                    <div className="chat-date-separator"><span>{dateLabel}</span></div>
                  )}
                  <article
                    className={`chat-message ${message.sender_id === user._id ? "chat-message-own" : ""}`}
                    id={`chat-message-${message.id}`}
                    data-message-id={message.id}
                  >
                    <div className="chat-message-meta">
                      <b>{message.sender_id === user._id ? "You" : message.sender_name}</b>
                      <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                      {message.delivery === "sending" && (
                        <small className="chat-message-delivery" aria-label="Sending">
                          <span aria-hidden="true">◷</span> Sending…
                        </small>
                      )}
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
                    {message.attachment_type && !message.delivery && !shouldAutoDownloadMedia(chatSettings.autoDownloadMedia) && (
                      <a
                        className="chat-media-manual"
                        href={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Load {message.attachment_type} attachment
                      </a>
                    )}
                    {message.attachment_type === "image" && !message.delivery && shouldAutoDownloadMedia(chatSettings.autoDownloadMedia) && (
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
                    {message.attachment_type === "audio" && !message.delivery && shouldAutoDownloadMedia(chatSettings.autoDownloadMedia) && (
                      <audio
                        className="chat-audio-message"
                        controls
                        preload="metadata"
                        src={`/api/chat/messages/${encodeURIComponent(message.id)}/media`}
                        aria-label={`Voice message from ${message.sender_name}`}
                      />
                    )}
                    {message.attachment_type === "video" && !message.delivery && shouldAutoDownloadMedia(chatSettings.autoDownloadMedia) && (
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
                        {message.delivery === "failed" ? "Failed to send" : "Sending"}{" "}
                        {message.attachment_type === "image"
                          ? "image"
                          : message.attachment_type === "video" ? "video" : "voice note"}…
                      </small>
                    )}
                    {message.delivery === "failed" && (
                      <div className="chat-message-failed" role="status">
                        <span>Message not sent</span>
                        <button type="button" onClick={() => void retryPendingMessage(message)}>Retry</button>
                      </div>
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
                  </Fragment>
                  );
                }) : (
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
                {showScrollToBottom && (
                  <button
                    className="chat-scroll-bottom"
                    type="button"
                    onClick={() => {
                      shouldAutoScrollRef.current = true;
                      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                      setShowScrollToBottom(false);
                    }}
                  >
                    ↓ New messages
                  </button>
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
              {activeConversation.kind === "support" &&
              activeConversation.supportStatus === "resolved" ? (
                <div className="chat-support-resolved">
                  <b>This support conversation is closed</b>
                  <p>Reopen it from the header when you need more help.</p>
                </div>
              ) : (
                <>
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
                <small>
                  {chatSettings.enterIsSend ? "Enter to send · Shift + Enter for a new line." : "Enter for a new line · use Send to submit."}
                  {" "}Keep personal and medical details private.
                </small>
              </form>
                </>
              )}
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
      {createChatKind && (
        <div
          className="chat-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCreateChatKind(null);
          }}
        >
          <section
            className="chat-create-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-create-title"
          >
            <button
              className="chat-dialog-close"
              type="button"
              aria-label="Close"
              onClick={() => setCreateChatKind(null)}
            >
              ×
            </button>
            <h2 id="chat-create-title">
              {createChatKind === "group" ? "Create a group" : "Create a community"}
            </h2>
            <p>
              {createChatKind === "group"
                ? "Only the members you select can see this group."
                : "This community will be visible to all signed-in members."}
            </p>
            <form onSubmit={createChat}>
              <label>
                Name
                <input
                  autoFocus
                  required
                  minLength={2}
                  maxLength={60}
                  value={newChatName}
                  onChange={(event) => setNewChatName(event.currentTarget.value)}
                />
              </label>
              <label>
                Description
                <textarea
                  maxLength={500}
                  rows={3}
                  value={newChatDescription}
                  onChange={(event) => setNewChatDescription(event.currentTarget.value)}
                />
              </label>
              <label>
                Icon (optional)
                <input
                  maxLength={8}
                  value={newChatIcon}
                  onChange={(event) => setNewChatIcon(event.currentTarget.value)}
                  placeholder="For example, 🩸"
                />
              </label>
              {createChatKind === "group" && (
                <div className="chat-group-member-picker">
                  <label htmlFor="chat-group-member-search">Select members</label>
                  <div className="chat-group-member-search">
                    <input
                      id="chat-group-member-search"
                      minLength={2}
                      value={groupMemberSearch}
                      onChange={(event) => setGroupMemberSearch(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void searchGroupMembers();
                        }
                      }}
                      placeholder="Search by name"
                    />
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => void searchGroupMembers()}
                    >
                      Search
                    </button>
                  </div>
                  {selectedGroupMembers.length > 0 && (
                    <ul aria-label="Selected members">
                      {selectedGroupMembers.map((member) => (
                        <li key={member.id}>
                          <span>{member.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${member.name}`}
                            onClick={() => {
                              setSelectedGroupMembers((current) =>
                                current.filter((selected) => selected.id !== member.id),
                              );
                              setGroupMemberResults((current) => [...current, member]);
                            }}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {groupMemberResults.length > 0 && (
                    <ul aria-label="Available members">
                      {groupMemberResults.map((member) => (
                        <li key={member.id}>
                          <span>{member.name}</span>
                          <button
                            type="button"
                            disabled={selectedGroupMembers.length >= 49}
                            onClick={() => {
                              setSelectedGroupMembers((current) => [...current, member]);
                              setGroupMemberResults((current) =>
                                current.filter((result) => result.id !== member.id),
                              );
                            }}
                          >
                            Add
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <small>{selectedGroupMembers.length}/49 members selected</small>
                </div>
              )}
              <div className="chat-dialog-actions">
                <button
                  className="button button-outline"
                  type="button"
                  onClick={() => setCreateChatKind(null)}
                >
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={creatingChat || (createChatKind === "group" && !selectedGroupMembers.length)}
                >
                  {creatingChat ? "Creating…" : "Create"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {settingsOpen && (
        <div
          className="chat-settings-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          }}
        >
          <section
            className="chat-settings-screen"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-settings-title"
          >
            <header>
              <h2 id="chat-settings-title">Settings</h2>
              <button
                className="chat-dialog-close"
                type="button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="chat-settings-layout">
              <nav className="chat-settings-nav" aria-label="Settings sections">
                {(["Account", "Privacy", "Chats", "Data", "Appearance", "Notifications"] as const).map((section) => (
                  <button
                    key={section}
                    type="button"
                    aria-current={settingsSection === section ? "page" : undefined}
                    onClick={() => {
                      setSettingsSection(section);
                      if (section === "Data") {
                        void loadStorageUsage().catch((reason: unknown) => {
                          setError(reason instanceof Error ? reason.message : "Storage usage could not be loaded.");
                        });
                      }
                    }}
                  >
                    {section}
                  </button>
                ))}
              </nav>
              <div className="chat-settings-detail">
                {settingsSection === "Account" && (
                  <div className="chat-settings-section">
                    <h3>Account</h3>
                    <div className="chat-account-summary">
                      <ChatAvatar label={user.name} avatarUrl={profileAvatarUrl} />
                      <div><b>{user.name}</b><small>{user.email}</small><small>{user.phone || "Phone not provided"}</small></div>
                      <button className="chat-tool-button" type="button" onClick={() => avatarInputRef.current?.click()}>
                        Profile photo
                      </button>
                    </div>
                    <label className="chat-settings-field">
                      About
                      <textarea
                        rows={3}
                        maxLength={300}
                        value={aboutDraft}
                        onChange={(event) => setAboutDraft(event.currentTarget.value)}
                      />
                    </label>
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => void updateUserSettings({ about: aboutDraft.trim() })}
                    >
                      Save about
                    </button>
                    <button className="button button-outline button-small" type="button" onClick={() => void logoutFromSettings()}>
                      Log out
                    </button>
                    <form className="chat-delete-account" onSubmit={deleteAccountFromSettings}>
                      <h4>Delete account</h4>
                      <p>This permanently deletes your account, owned blood requests, chat messages and media.</p>
                      <label className="chat-settings-field">
                        Current password
                        <input
                          type="password"
                          autoComplete="current-password"
                          value={accountPassword}
                          onChange={(event) => setAccountPassword(event.currentTarget.value)}
                          required
                        />
                      </label>
                      <label className="chat-settings-field">
                        Type DELETE to confirm
                        <input
                          value={deleteConfirmation}
                          onChange={(event) => setDeleteConfirmation(event.currentTarget.value)}
                          required
                        />
                      </label>
                      <button className="button button-danger" type="submit" disabled={deletingAccount}>
                        {deletingAccount ? "Deleting…" : "Permanently delete account"}
                      </button>
                    </form>
                  </div>
                )}
                {settingsSection === "Privacy" && (
                  <div className="chat-settings-section">
                    <h3>Privacy</h3>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={showOnline} onChange={(event) => void updateShowOnline(event.currentTarget.checked)} />
                      <span><b>Last seen and online</b><small>Let members see your online status and last seen</small></span>
                    </label>
                    <label className="chat-settings-field">
                      Profile photo visibility
                      <select
                        value={chatSettings.profilePhotoVisibility}
                        onChange={(event) => void updateUserSettings({ profilePhotoVisibility: event.currentTarget.value as UserChatSettings["profilePhotoVisibility"] })}
                      >
                        <option value="everyone">Everyone</option>
                        <option value="nobody">Nobody</option>
                      </select>
                    </label>
                    <label className="chat-settings-field">
                      About visibility
                      <select
                        value={chatSettings.aboutVisibility}
                        onChange={(event) => void updateUserSettings({ aboutVisibility: event.currentTarget.value as UserChatSettings["aboutVisibility"] })}
                      >
                        <option value="everyone">Everyone</option>
                        <option value="nobody">Nobody</option>
                      </select>
                    </label>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={readReceiptsEnabled} onChange={(event) => void updateReadReceipts(event.currentTarget.checked)} />
                      <span><b>Read receipts</b><small>Share when you have read messages</small></span>
                    </label>
                    <h4>Blocked contacts</h4>
                    {blockedUsers.length ? blockedUsers.map((member) => (
                      <div className="chat-blocked-contact" key={member.id}>
                        <span>{member.name}</span>
                        <button type="button" onClick={() => void unblockMember(member.id)}>Unblock</button>
                      </div>
                    )) : <p>No blocked contacts.</p>}
                  </div>
                )}
                {settingsSection === "Chats" && (
                  <div className="chat-settings-section">
                    <h3>Chats</h3>
                    <label className="chat-settings-field">
                      Wallpaper
                      <select
                        value={chatSettings.wallpaper}
                        onChange={(event) => void updateUserSettings({ wallpaper: event.currentTarget.value as UserChatSettings["wallpaper"] })}
                      >
                        <option value="default">Default</option>
                        <option value="warm">Warm</option>
                        <option value="calm">Calm</option>
                        <option value="mint">Mint</option>
                      </select>
                    </label>
                    <label className="chat-settings-field">
                      Font size
                      <select
                        value={chatSettings.fontSize}
                        onChange={(event) => void updateUserSettings({ fontSize: event.currentTarget.value as UserChatSettings["fontSize"] })}
                      >
                        <option value="small">Small</option>
                        <option value="medium">Medium</option>
                        <option value="large">Large</option>
                      </select>
                    </label>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={chatSettings.enterIsSend} onChange={(event) => void updateUserSettings({ enterIsSend: event.currentTarget.checked })} />
                      <span><b>Enter is send</b><small>Use Shift + Enter for a new line</small></span>
                    </label>
                    <button className="button button-outline button-small" type="button" onClick={exportLoadedMessages}>
                      Export loaded messages
                    </button>
                  </div>
                )}
                {settingsSection === "Data" && (
                  <div className="chat-settings-section">
                    <h3>Data and storage</h3>
                    <p>Chat attachments use about {(storageUsageBytes / (1024 * 1024)).toFixed(1)} MB of your account storage.</p>
                    <label className="chat-settings-field">
                      Auto-download media
                      <select
                        value={chatSettings.autoDownloadMedia}
                        onChange={(event) => void updateUserSettings({ autoDownloadMedia: event.currentTarget.value as UserChatSettings["autoDownloadMedia"] })}
                      >
                        <option value="never">Never (load manually)</option>
                        <option value="wifi">Wi-Fi</option>
                        <option value="always">Always</option>
                      </select>
                    </label>
                    <button className="button button-outline button-small" type="button" onClick={() => void clearChatCache()}>
                      Clear cached website data
                    </button>
                    <button className="button button-outline button-small" type="button" onClick={() => void loadStorageUsage()}>
                      Refresh storage usage
                    </button>
                  </div>
                )}
                {settingsSection === "Appearance" && (
                  <div className="chat-settings-section">
                    <h3>Appearance</h3>
                    <fieldset className="chat-theme-settings">
                      <legend>Chat color</legend>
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
                    <label className="chat-settings-field">
                      Theme
                      <select
                        value={appearanceMode}
                        onChange={(event) => void updateAppearanceMode(event.currentTarget.value as AppearanceMode)}
                      >
                        <option value="light">Light</option>
                        <option value="dark">Dark</option>
                        <option value="system">System</option>
                      </select>
                    </label>
                  </div>
                )}
                {settingsSection === "Notifications" && (
                  <div className="chat-settings-section">
                    <h3>Notifications</h3>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={chatSettings.messageNotifications} onChange={(event) => void updateUserSettings({ messageNotifications: event.currentTarget.checked })} />
                      <span><b>Message notifications</b><small>Show browser notifications for new messages</small></span>
                    </label>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={chatSettings.notificationSound} onChange={(event) => void updateUserSettings({ notificationSound: event.currentTarget.checked })} />
                      <span><b>Notification sound</b><small>Allow sound with browser notifications</small></span>
                    </label>
                    <label className="chat-preference-toggle">
                      <input type="checkbox" checked={chatSettings.groupNotifications} onChange={(event) => void updateUserSettings({ groupNotifications: event.currentTarget.checked })} />
                      <span><b>Group and community notifications</b><small>Include messages from groups and communities</small></span>
                    </label>
                    <p>{notificationPermission === "granted" ? "Browser notifications are allowed." : "Browser permission is controlled by your browser."}</p>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
