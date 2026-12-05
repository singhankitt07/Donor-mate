"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiRequest } from "@/lib/api";

type PendingUser = {
  id: string;
  name: string;
  email: string;
  user_type: string;
  city: string;
  state: string | null;
  created_at: string;
};

type OpenRequest = {
  id: string;
  patient_name: string;
  blood_group: string;
  unit: string;
  location: string;
  state: string | null;
  status: string;
  created_at: string;
};

type SafetyReport = {
  id: string;
  request_id: string;
  details: string;
  status: string;
  created_at: string;
  reporter_name: string;
  patient_name: string;
  blood_group: string;
  location: string;
};

type ChatReport = {
  id: string;
  message_id: string | null;
  reported_user_id: string | null;
  details: string;
  created_at: string;
  reporter_name: string;
  reported_user_name: string | null;
  message_body: string | null;
  message_sender_name: string | null;
};

type SupportThread = {
  id: string;
  support_status: "open" | "resolved";
  requester_id: string;
  requester_name: string;
  last_message: string | null;
  last_message_at: string | null;
  created_at: string;
};

type Account = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  user_type: string;
  blood_group: string | null;
  city: string;
  state: string | null;
  status: string;
  login_count: number;
  last_login_at: string | null;
  created_at: string;
};

type AdminOverview = {
  pendingUsers: PendingUser[];
  openRequests: OpenRequest[];
  safetyReports: SafetyReport[];
  chatReports: ChatReport[];
  supportThreads: SupportThread[];
  accounts: Account[];
  totals: {
    accounts: string;
    donors: string;
    donor_logins: string;
    recipients: string;
    recipient_logins: string;
    organizations: string;
    organization_logins: string;
    logged_in_accounts: string;
    successful_logins: string;
    recent_logins: string;
    available_donors: string;
    open_requests: string;
    open_support_threads: string;
  };
};

export default function AdminPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setError("");
    try {
      const result = await apiRequest<AdminOverview>("/api/admin/overview");
      setOverview(result);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        router.replace("/login?next=%2Fadmin");
      } else {
        setError(reason instanceof Error ? reason.message : "Admin dashboard is unavailable.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  async function update(
    path: string,
    status: string,
    action?: "hide_message" | "suspend_user",
  ) {
    setError("");
    try {
      await apiRequest(path, {
        method: "PATCH",
        body: JSON.stringify({ status, action }),
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The update could not be completed.");
    }
  }

  if (loading) {
    return <section className="content-page"><p role="status">Loading administrator dashboard…</p></section>;
  }

  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">Donor Mate · Administration</p>
        <h1>Community review.</h1>
        <p>Review new donor and organization accounts, and keep request statuses up to date.</p>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {!overview ? (
        <div className="dashboard-card">
          <h2>Administrator access required</h2>
          <p>Sign in with an account whose email is configured in the API’s <code>ADMIN_EMAILS</code> environment variable.</p>
          <Link href="/login" className="button button-primary">Log in</Link>
        </div>
      ) : (
        <>
          <div className="dashboard-grid admin-stats">
            <article className="dashboard-card"><p className="eyebrow">Donors</p><h2>{overview.totals.donors}</h2><p>{overview.totals.donor_logins} have signed in</p></article>
            <article className="dashboard-card"><p className="eyebrow">Recipients</p><h2>{overview.totals.recipients}</h2><p>{overview.totals.recipient_logins} have signed in</p></article>
            <article className="dashboard-card"><p className="eyebrow">Organizations &amp; hospitals</p><h2>{overview.totals.organizations}</h2><p>{overview.totals.organization_logins} have signed in</p></article>
            <article className="dashboard-card"><p className="eyebrow">Community accounts</p><h2>{overview.totals.accounts}</h2><p>{overview.totals.logged_in_accounts} have signed in</p></article>
            <article className="dashboard-card"><p className="eyebrow">Successful sign-ins</p><h2>{overview.totals.successful_logins}</h2><p>{overview.totals.recent_logins} accounts active in the last 30 days</p></article>
            <article className="dashboard-card"><p className="eyebrow">Donor availability</p><h2>{overview.totals.available_donors} available donors</h2></article>
            <article className="dashboard-card"><p className="eyebrow">Requests</p><h2>{overview.totals.open_requests} open requests</h2></article>
            <article className="dashboard-card"><p className="eyebrow">Support inbox</p><h2>{overview.totals.open_support_threads} open conversations</h2></article>
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2>Accounts awaiting review</h2>
            {overview.pendingUsers.length ? (
              <div className="dashboard-list">
                {overview.pendingUsers.map((account) => (
                  <article className="dashboard-row" key={account.id}>
                    <span>
                      <b>{account.name}</b> · {account.user_type}<br />
                      {account.email} · {account.city}{account.state ? `, ${account.state}` : ""}
                    </span>
                    <div className="admin-actions">
                      <button className="button button-primary button-small" type="button" onClick={() => update(`/api/admin/users/${encodeURIComponent(account.id)}/status`, "active")}>Approve</button>
                      <button className="button button-outline button-small" type="button" onClick={() => update(`/api/admin/users/${encodeURIComponent(account.id)}/status`, "suspended")}>Suspend</button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No accounts are waiting for review.</div>}
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2>Open blood requests</h2>
            {overview.openRequests.length ? (
              <div className="dashboard-list">
                {overview.openRequests.map((request) => (
                  <article className="dashboard-row" key={request.id}>
                    <span><b>{request.blood_group} · {request.unit} unit(s)</b><br />{request.patient_name} · {request.location}</span>
                    <button className="button button-outline button-small" type="button" onClick={() => update(`/api/admin/requests/${encodeURIComponent(request.id)}/status`, "fulfilled")}>Mark fulfilled</button>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No open requests.</div>}
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2>Safety reports</h2>
            {overview.safetyReports.length ? (
              <div className="dashboard-list">
                {overview.safetyReports.map((report) => (
                  <article className="dashboard-row" key={report.id}>
                    <span>
                      <b>{report.blood_group} · {report.patient_name}</b><br />
                      {report.location} · Reported by {report.reporter_name}<br />
                      {report.details}
                    </span>
                    <div className="admin-actions">
                      <button
                        className="button button-primary button-small"
                        type="button"
                        onClick={() => update(`/api/admin/reports/${encodeURIComponent(report.id)}/status`, "reviewed")}
                      >
                        Mark reviewed
                      </button>
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => update(`/api/admin/reports/${encodeURIComponent(report.id)}/status`, "dismissed")}
                      >
                        Dismiss
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No safety reports are waiting for review.</div>}
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2 id="support-inbox">Support inbox</h2>
            <p>Private ongoing conversations started by Donor Mate members. Open one to reply or resolve it.</p>
            {overview.supportThreads.length ? (
              <div className="dashboard-list">
                {overview.supportThreads.map((thread) => (
                  <article className="dashboard-row" key={thread.id}>
                    <span>
                      <b>{thread.requester_name}</b>{" "}
                      <span className="status-pill">{thread.support_status}</span><br />
                      {thread.last_message || "No messages yet"}<br />
                      <small>
                        {thread.last_message_at
                          ? new Date(thread.last_message_at).toLocaleString()
                          : `Started ${new Date(thread.created_at).toLocaleString()}`}
                      </small>
                    </span>
                    <div className="admin-actions">
                      <Link
                        className="button button-outline button-small"
                        href={`/chat?conversationId=${encodeURIComponent(thread.id)}`}
                      >
                        Open chat
                      </Link>
                      <button
                        className="button button-primary button-small"
                        type="button"
                        onClick={() => update(
                          `/api/admin/support/${encodeURIComponent(thread.id)}`,
                          thread.support_status === "open" ? "resolved" : "open",
                        )}
                      >
                        {thread.support_status === "open" ? "Resolve" : "Reopen"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No support conversations yet.</div>}
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2>Chat reports</h2>
            {overview.chatReports.length ? (
              <div className="dashboard-list">
                {overview.chatReports.map((report) => (
                  <article className="dashboard-row chat-report-row" key={report.id}>
                    <span>
                      <b>
                        {report.message_id
                          ? `Message from ${report.message_sender_name ?? "a member"}`
                          : `Member report: ${report.reported_user_name ?? "account unavailable"}`}
                      </b><br />
                      {report.message_body && <span className="chat-report-quote">“{report.message_body}”<br /></span>}
                      Reported by {report.reporter_name} · {new Date(report.created_at).toLocaleString()}<br />
                      {report.details}
                    </span>
                    <div className="admin-actions">
                      {report.message_id && (
                        <button
                          className="button button-primary button-small"
                          type="button"
                          onClick={() => update(`/api/admin/chat-reports/${encodeURIComponent(report.id)}`, "reviewed", "hide_message")}
                        >
                          Hide message
                        </button>
                      )}
                      {report.reported_user_id && (
                        <button
                          className="button button-primary button-small"
                          type="button"
                          onClick={() => update(`/api/admin/chat-reports/${encodeURIComponent(report.id)}`, "reviewed", "suspend_user")}
                        >
                          Suspend account
                        </button>
                      )}
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => update(`/api/admin/chat-reports/${encodeURIComponent(report.id)}`, "reviewed")}
                      >
                        Mark reviewed
                      </button>
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => update(`/api/admin/chat-reports/${encodeURIComponent(report.id)}`, "dismissed")}
                      >
                        Dismiss
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No chat reports are waiting for review.</div>}
          </div>
          <div className="dashboard-card dashboard-card-spaced">
            <h2>Community accounts</h2>
            <p>Contact and account details are only available to allowlisted administrators.</p>
            {overview.accounts.length ? (
              <div className="admin-account-list">
                {overview.accounts.map((account) => (
                  <article className="admin-account" key={account.id}>
                    <div className="admin-account-heading">
                      <div>
                        <h3>{account.name}</h3>
                        <span className="status-pill">
                          {account.status === "active" && ["Hospital", "Organization"].includes(account.user_type)
                            ? "Approved"
                            : account.status}
                        </span>
                      </div>
                      <span className="admin-account-type">{account.user_type}</span>
                    </div>
                    <dl>
                      <div><dt>Email</dt><dd><a href={`mailto:${account.email}`}>{account.email}</a></dd></div>
                      {account.phone && <div><dt>Phone</dt><dd><a href={`tel:${account.phone}`}>{account.phone}</a></dd></div>}
                      {account.blood_group && <div><dt>Blood group</dt><dd>{account.blood_group}</dd></div>}
                      <div><dt>Location</dt><dd>{account.city}{account.state ? `, ${account.state}` : ""}</dd></div>
                      <div><dt>Successful sign-ins</dt><dd>{account.login_count}</dd></div>
                      <div><dt>Last sign-in</dt><dd>{account.last_login_at ? new Date(account.last_login_at).toLocaleString() : "Not yet"}</dd></div>
                      <div><dt>Joined</dt><dd>{new Date(account.created_at).toLocaleDateString()}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">No community accounts yet.</div>}
          </div>
        </>
      )}
    </section>
  );
}
