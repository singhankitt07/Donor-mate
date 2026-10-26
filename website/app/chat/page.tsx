"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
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
  const [polling, setPolling] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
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
    if (!activeId) {
      setMessages([]);
      return;
    }
    let active = true;
    let requestInProgress = false;
    async function refreshMessages() {
      if (requestInProgress) return;
      requestInProgress = true;
      setPolling(true);
      try {
        const result = await apiRequest<{ messages: ChatMessage[] }>(
          `/api/chat/conversations/${encodeURIComponent(activeId)}/messages`,
        );
        if (active) setMessages(result.messages);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Messages could not be refreshed.");
      } finally {
        requestInProgress = false;
        if (active) setPolling(false);
      }
    }
    void refreshMessages();
    const interval = window.setInterval(() => { void refreshMessages(); }, 5000);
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
    }, 15000);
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
    if (!activeId || !messageBody.trim()) return;
    setError("");
    setSending(true);
    try {
      await apiRequest(`/api/chat/conversations/${encodeURIComponent(activeId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: messageBody }),
      });
      setMessageBody("");
      const [messageResult] = await Promise.all([
        apiRequest<{ messages: ChatMessage[] }>(
          `/api/chat/conversations/${encodeURIComponent(activeId)}/messages`,
        ),
        loadConversations(),
      ]);
      setMessages(messageResult.messages);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your message could not be sent.");
    } finally {
      setSending(false);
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
      <div className="chat-layout">
        <aside className="chat-sidebar" aria-label="Conversations and member search">
          <div className="chat-sidebar-heading">
            <h2>Conversations</h2>
            <span>{polling ? "Updating…" : "Refreshes every 5 sec"}</span>
          </div>
          <div className="chat-conversation-list">
            {conversations.map((conversation) => (
              <button
                className={`chat-conversation ${activeId === conversation.id ? "chat-conversation-active" : ""}`}
                key={conversation.id}
                type="button"
                onClick={() => { setActiveId(conversation.id); setReportTarget(null); }}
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
                <button key={member.id} type="button" onClick={() => void startConversation(member)}>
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
                <span className="chat-avatar" aria-hidden="true">
                  {activeConversation.kind === "community" ? "✦" : activeConversation.name.slice(0, 1).toUpperCase()}
                </span>
                <span>
                  <b>{activeConversation.name}</b>
                  <small>{activeConversation.kind === "community" ? "Shared community room" : "Private conversation"}</small>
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
                    </div>
                    <p>{message.body}</p>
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
                <label className="visually-hidden" htmlFor="chat-message">Write a message</label>
                <textarea
                  id="chat-message"
                  value={messageBody}
                  onChange={(event) => setMessageBody(event.target.value)}
                  maxLength={2000}
                  rows={2}
                  placeholder="Write a message…"
                  required
                />
                <button className="button button-primary" type="submit" disabled={sending || !messageBody.trim()}>
                  {sending ? "Sending…" : "Send"}
                </button>
                <small>Do not share passwords, phone numbers, addresses, or private medical information. Messages are visible to chat members and moderators.</small>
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
