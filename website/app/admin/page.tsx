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

type AdminOverview = {
  pendingUsers: PendingUser[];
  openRequests: OpenRequest[];
  totals: { accounts: string; available_donors: string; open_requests: string };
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
        router.replace("/login");
      } else {
        setError(reason instanceof Error ? reason.message : "Admin dashboard is unavailable.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function update(path: string, status: string) {
    setError("");
    try {
      await apiRequest(path, {
        method: "PATCH",
        body: JSON.stringify({ status }),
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
          <div className="dashboard-grid">
            <article className="dashboard-card"><p className="eyebrow">Community</p><h2>{overview.totals.accounts} accounts</h2></article>
            <article className="dashboard-card"><p className="eyebrow">Donor availability</p><h2>{overview.totals.available_donors} available donors</h2></article>
            <article className="dashboard-card"><p className="eyebrow">Requests</p><h2>{overview.totals.open_requests} open requests</h2></article>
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
        </>
      )}
    </section>
  );
}
