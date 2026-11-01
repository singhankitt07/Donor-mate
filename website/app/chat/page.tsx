"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  pinned?: boolean;
  delivery?: "sending";
  localConversationId?: string;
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
};

const messageEmojis = ["😀", "😂", "🥰", "🙏", "❤️", "👍", "🎉", "🩸", "✨", "🤗"];
const quickReactions = ["❤️", "👍", "🙏", "🎉", "😊"];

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
  const [presence, setPresence] = useState<ChatPresence>({ onlineCount: 0, typingMembers: [], otherOnline: false });
  const [showOnline, setShowOnline] = useState(true);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportDetails, setReportDetails] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const [showConversationList, setShowConversationList] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const activeConversationIdRef = useRef("");
  const typingRef = useRef(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const mutedConversationIdsRef = useRef(new Set<string>());
  const activeConversation = conversations.find((conversation) => conversation.id === activeId);
  const otherUserId = activeConversation?.kind === "direct"
    ? activeConversation.otherUserId
    : null;
  mutedConversationIdsRef.current = new Set(
    conversations.filter((conversation) => conversation.muted).map((conversation) => conversation.id),
  );

  async function loadConversations() {
    const result = await apiRequest<{ conversations: Conversation[] }>("/api/chat/conversations");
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

  async function loadChatPreferences() {
    const result = await apiRequest<{ showOnline: boolean }>("/api/chat/preferences");
    setShowOnline(result.showOnline);
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const profile = await apiRequest<{ user: User }>("/api/auth/me");
        if (!active) return;
        setUser(profile.user);
        await Promise.all([loadConversations(), loadBlockedUsers(), loadChatPreferences()]);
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
      setNotificationPermission(
        "Notification" in window ? Notification.permission : "unsupported",
      );
    }
    updateNotificationPermission();
    window.addEventListener("focus", updateNotificationPermission);
    return () => window.removeEventListener("focus", updateNotificationPermission);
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
    setPresence({ onlineCount: 0, typingMembers: [], otherOnline: false });
    setPinnedMessage(null);
    setMessageSearchResults([]);
    setReplyTarget(null);
    let active = true;
    let requestInProgress = false;
    const knownMessageIds = new Set<string>();
    let lastMessageId: string | null = null;
    async function refreshMessages(notify = false, forceFullRefresh = false) {
      if (requestInProgress) return;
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
          setLive(true);
          setPinnedMessage((current) =>
            current?.id === result.pinnedMessage?.id &&
            current?.body === result.pinnedMessage?.body &&
            current?.sender_name === result.pinnedMessage?.sender_name
              ? current
              : result.pinnedMessage,
          );
          if (
            notify &&
            document.visibilityState === "hidden" &&
            !mutedConversationIdsRef.current.has(activeId) &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            const incoming = result.messages.find(
              (message) => !knownMessageIds.has(message.id) && message.sender_id !== user?._id,
            );
            if (incoming) {
              try {
                new Notification(incoming.sender_name, {
                  body: incoming.body.slice(0, 140),
                  tag: `donor-mate-${incoming.id}`,
                });
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : "The desktop notification could not be shown.");
              }
            }
          }
          for (const message of result.messages) knownMessageIds.add(message.id);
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
      }
    }

    void refreshMessages();
    const fallbackInterval = window.setInterval(() => {
      void refreshMessages(document.visibilityState === "hidden");
    }, 3000);
    const fullRefreshInterval = window.setInterval(() => {
      void refreshMessages(document.visibilityState === "hidden", true);
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(fallbackInterval);
      window.clearInterval(fullRefreshInterval);
    };
  }, [activeId, user?._id]);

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
    }, 20000);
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

  async function updatePresencePrivacy(show: boolean) {
    setError("");
    try {
      await apiRequest("/api/chat/preferences", {
        method: "PATCH",
        body: JSON.stringify({ showOnline: show }),
      });
      setShowOnline(show);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Privacy preference could not be saved.");
    }
  }

  async function enableBrowserNotifications() {
    if (!("Notification" in window)) {
      setNotificationPermission("unsupported");
      setError("This browser does not support desktop notifications.");
      return;
    }
    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      setNotificationPermission(permission);
      if (permission === "granted") {
        new Notification("Donor Mate notifications are on", {
          body: "New chat messages can notify you while this browser tab is open.",
        });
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
    if (!activeId || !body || sending) return;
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
      parent_message_id: replyingTo?.id ?? null,
      parent_body: replyingTo?.body ?? null,
      parent_sender_name: replyingTo?.sender_name ?? null,
      delivery: "sending",
      localConversationId: conversationId,
    };
    setError("");
    setSending(true);
    setMessageBody("");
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
          body: JSON.stringify({ body, parentMessageId: replyingTo?.id }),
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
      setError(reason instanceof Error ? reason.message : "Your message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  function insertEmoji(emoji: string) {
    setMessageBody((current) => `${current}${emoji}`);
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
    <section className="content-page chat-page">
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
                <span className="chat-avatar" aria-hidden="true">
                  {conversation.kind === "community" ? "✦" : conversation.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="chat-conversation-copy">
                  <b>{conversation.name}</b>
                  <small>{conversation.muted ? "Muted · " : ""}{conversation.lastMessage ?? conversation.topic ?? "Start a conversation"}</small>
                </span>
                {conversation.unreadCount > 0 && <span className="chat-unread">{conversation.unreadCount}</span>}
              </button>
            ))}
          </div>
          <div className="chat-settings">
            <label>
              <input
                type="checkbox"
                checked={showOnline}
                onChange={(event) => void updatePresencePrivacy(event.target.checked)}
              />
              Show me as online
            </label>
            <button type="button" onClick={() => void enableBrowserNotifications()}>
              {notificationPermission === "granted"
                ? "Test desktop notifications"
                : notificationPermission === "denied"
                  ? "Notifications blocked in browser settings"
                  : notificationPermission === "unsupported"
                    ? "Desktop notifications unavailable"
                    : "Enable desktop notifications"}
            </button>
            <small role="status">
              {notificationPermission === "granted"
                ? "Notifications are enabled. Keep this chat open in a browser tab to receive new-message alerts."
                : notificationPermission === "denied"
                  ? "Allow notifications for Donor Mate in your browser site settings."
                  : notificationPermission === "unsupported"
                    ? "This browser does not support desktop notifications."
                    : "Allow notifications in your browser prompt to receive new-message alerts."}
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
                <span className="chat-avatar" aria-hidden="true">
                  {activeConversation.kind === "community" ? "✦" : activeConversation.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="chat-panel-copy">
                  <b>{activeConversation.name}</b>
                  <small>
                    {activeConversation.kind === "community"
                      ? `${activeConversation.topic ?? "Community room"} · ${presence.onlineCount} online`
                      : presence.otherOnline ? "Online now" : "Private conversation"}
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
                  >
                    <div className="chat-message-meta">
                      <b>{message.sender_id === user._id ? "You" : message.sender_name}</b>
                      <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                      {message.delivery && <small className="chat-message-delivery">Sending…</small>}
                    </div>
                    {message.parent_body && (
                      <blockquote className="chat-reply-quote">
                        <b>{message.parent_sender_name ?? "Member"} wrote</b>
                        <span>{message.parent_body}</span>
                      </blockquote>
                    )}
                    <p>{message.body}</p>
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
              <form className="chat-compose" onSubmit={sendMessage}>
                <div className="chat-emoji-picker" aria-label="Add an emoji">
                  {messageEmojis.map((emoji) => (
                    <button key={emoji} type="button" aria-label={`Add ${emoji}`} onClick={() => insertEmoji(emoji)}>
                      {emoji}
                    </button>
                  ))}
                </div>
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
                  required
                />
                <button className="button button-primary" type="submit" disabled={sending || !messageBody.trim()}>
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
    </section>
  );
}
