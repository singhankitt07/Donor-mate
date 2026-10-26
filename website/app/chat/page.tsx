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
  const activeConversation = conversations.find((conversation) => conversation.id === activeId);
  const otherUserId = activeConversation?.kind === "direct"
    ? activeConversation.otherUserId
    : null;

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

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const profile = await apiRequest<{ user: User }>("/api/auth/me");
        if (!active) return;
        setUser(profile.user);
        await Promise.all([loadConversations(), loadBlockedUsers()]);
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
    activeConversationIdRef.current = activeId;
    if (!activeId) {
      setMessages([]);
      setLive(false);
      return;
    }
    setMessages([]);
    setLive(false);
    let active = true;
    let requestInProgress = false;
    async function refreshMessages() {
      if (requestInProgress) return;
      requestInProgress = true;
      try {
        const result = await apiRequest<{ messages: ChatMessage[] }>(
          `/api/chat/conversations/${encodeURIComponent(activeId)}/messages`,
        );
        if (active) {
          setMessages((current) => {
            const pending = current.filter((message) =>
              message.delivery === "sending" && message.localConversationId === activeId,
            );
            const receivedIds = new Set(result.messages.map((message) => message.id));
            return [
              ...result.messages,
              ...pending.filter((message) => !receivedIds.has(message.id)),
            ];
          });
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Messages could not be refreshed.");
      } finally {
        requestInProgress = false;
      }
    }

    void refreshMessages();
    const stream = new EventSource(
      `/api/chat/events?conversationId=${encodeURIComponent(activeId)}`,
    );
    stream.onopen = () => setLive(true);
    stream.onerror = () => {
      setLive(false);
      void refreshMessages();
    };
    const handleMessageEvent = () => {
      void refreshMessages();
      void loadConversations().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Conversation list could not be refreshed.");
      });
    };
    stream.addEventListener("message", handleMessageEvent);
    stream.addEventListener("ready", handleMessageEvent);
    const fallbackInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshMessages();
    }, 20000);
    return () => {
      active = false;
      stream.close();
      window.clearInterval(fallbackInterval);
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
    const temporaryId = `sending-${Date.now()}`;
    const pendingMessage: ChatMessage = {
      id: temporaryId,
      body,
      created_at: new Date().toISOString(),
      sender_id: user?._id ?? "",
      sender_name: user?.name ?? "You",
      reactions: [],
      delivery: "sending",
      localConversationId: conversationId,
    };
    setError("");
    setSending(true);
    setMessageBody("");
    setMessages((current) => [...current, pendingMessage]);
    try {
      const result = await apiRequest<{ message: ChatMessage }>(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ body }),
        },
      );
      setMessages((current) => {
        if (current.some((message) => message.id === result.message.id)) {
          return current.filter((message) => message.id !== temporaryId);
        }
        return current.map((message) =>
          message.id === temporaryId ? { ...result.message, reactions: [] } : message,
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
                  <small>{conversation.lastMessage ?? (conversation.kind === "community" ? "Welcome to the community room" : "Start a conversation")}</small>
                </span>
                {conversation.unreadCount > 0 && <span className="chat-unread">{conversation.unreadCount}</span>}
              </button>
            ))}
          </div>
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
                    {activeConversation.kind === "community" ? "Shared community room" : "Private conversation"}
                    {" · "}{live ? "Live" : "Reconnecting…"}
                  </small>
                </span>
                {otherUserId && (
                  <div className="chat-header-actions">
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
                  </div>
                )}
              </header>
              <div className="chat-message-list" aria-live="polite">
                {messages.length ? messages.map((message) => (
                  <article
                    className={`chat-message ${message.sender_id === user._id ? "chat-message-own" : ""}`}
                    key={message.id}
                  >
                    <div className="chat-message-meta">
                      <b>{message.sender_id === user._id ? "You" : message.sender_name}</b>
                      <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                      {message.delivery && <small className="chat-message-delivery">Sending…</small>}
                    </div>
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
                  onChange={(event) => setMessageBody(event.target.value)}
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
