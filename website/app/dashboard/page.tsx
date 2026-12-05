"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiError,
  apiRequest,
  BloodRequest,
  getApproximateLocation,
  INDIA_STATES,
  Notification,
  RequestResponse,
  User,
} from "@/lib/api";

const requestStatusLabels: Record<string, string> = {
  open: "Open — seeking donors",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled",
  expired: "Expired",
};

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [requests, setRequests] = useState<BloodRequest[]>([]);
  const [requestResponses, setRequestResponses] = useState<RequestResponse[]>([]);
  const [matches, setMatches] = useState<BloodRequest[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [error, setError] = useState("");
  const [profileSaved, setProfileSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [updatingRequest, setUpdatingRequest] = useState("");
  const [reportingRequestId, setReportingRequestId] = useState("");
  const [reportDetails, setReportDetails] = useState("");

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      try {
        const profile = await apiRequest<{ user: User }>("/api/auth/me");
        if (!active) return;
        setUser(profile.user);
        const [requestResult, notificationResult, responseResult] = await Promise.all([
          apiRequest<{ requests: BloodRequest[] }>("/api/home/blood-requests"),
          apiRequest<{ notifications: Notification[] }>("/api/home/notifications"),
          apiRequest<{ responses: RequestResponse[] }>("/api/home/blood-requests/responses"),
        ]);
        if (!active) return;
        setRequests(requestResult.requests);
        setNotifications(notificationResult.notifications);
        setRequestResponses(responseResult.responses);
        if (profile.user.userType === "Donor" && profile.user.status === "active") {
          const matchResult = await apiRequest<{ requests: BloodRequest[] }>("/api/home/matching-requests");
          if (active) setMatches(matchResult.requests);
        }
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 401) {
          router.replace("/login");
          return;
        }
        if (active) setError(reason instanceof Error ? reason.message : "Dashboard data could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDashboard();
    return () => { active = false; };
  }, [router]);

  async function toggleAvailability() {
    setError("");
    setUpdatingAvailability(true);
    try {
      const staleAvailability =
        !user?.availabilityConfirmedAt ||
        Date.now() - new Date(user.availabilityConfirmedAt).getTime() > 30 * 24 * 60 * 60 * 1000;
      if (user?.available && !staleAvailability) {
        await apiRequest("/api/home/availability", {
          method: "PATCH",
          body: JSON.stringify({ available: false, locationShared: false }),
        });
        setUser((current) => current ? { ...current, available: false, locationShared: false } : current);
        setMatches([]);
      } else {
        const location = await getApproximateLocation();
        await apiRequest("/api/home/availability", {
          method: "PATCH",
          body: JSON.stringify({
            available: true,
            locationShared: true,
            lat: location.lat,
            lng: location.lng,
          }),
        });
        setUser((current) => current ? {
          ...current,
          available: true,
          locationShared: true,
          availabilityConfirmedAt: new Date().toISOString(),
        } : current);
        const matchResult = await apiRequest<{ requests: BloodRequest[] }>("/api/home/matching-requests");
        setMatches(matchResult.requests);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Availability could not be updated.");
    } finally {
      setUpdatingAvailability(false);
    }
  }

  async function respondToRequest(requestId: string) {
    setError("");
    setUpdatingRequest(requestId);
    try {
      await apiRequest(`/api/home/blood-requests/${encodeURIComponent(requestId)}/responses`, {
        method: "POST",
      });
      setMatches((current) =>
        current.map((request) =>
          request.id === requestId ? { ...request, responseStatus: "interested" } : request,
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your response could not be sent.");
    } finally {
      setUpdatingRequest("");
    }
  }

  async function reviewResponse(response: RequestResponse, status: "accepted" | "declined") {
    setError("");
    setUpdatingRequest(response.id);
    try {
      await apiRequest(
        `/api/home/blood-requests/${encodeURIComponent(response.requestId)}/responses/${encodeURIComponent(response.id)}`,
        { method: "PATCH", body: JSON.stringify({ status }) },
      );
      const result = await apiRequest<{ responses: RequestResponse[] }>(
        "/api/home/blood-requests/responses",
      );
      setRequestResponses(result.responses);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The donor response could not be updated.");
    } finally {
      setUpdatingRequest("");
    }
  }

  async function updateRequestStatus(requestId: string, status: "fulfilled" | "cancelled") {
    setError("");
    setUpdatingRequest(requestId);
    try {
      await apiRequest(`/api/home/blood-requests/${encodeURIComponent(requestId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setRequests((current) =>
        current.map((request) => request.id === requestId ? { ...request, status } : request),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The blood request could not be updated.");
    } finally {
      setUpdatingRequest("");
    }
  }

  async function reportRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportingRequestId) return;
    setError("");
    setUpdatingRequest(reportingRequestId);
    try {
      await apiRequest(`/api/home/blood-requests/${encodeURIComponent(reportingRequestId)}/report`, {
        method: "POST",
        body: JSON.stringify({ details: reportDetails }),
      });
      setReportingRequestId("");
      setReportDetails("");
      setProfileSaved("Your report was sent to the Donor Mate review team.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The report could not be submitted.");
    } finally {
      setUpdatingRequest("");
    }
  }

  async function markRead(id: string) {
    setError("");
    try {
      await apiRequest(`/api/home/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      setNotifications((current) =>
        current.map((notification) =>
          notification.id === id ? { ...notification, readAt: new Date().toISOString() } : notification,
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Notification could not be updated.");
    }
  }

  async function logout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "You could not be logged out.");
    }
  }

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setProfileSaved("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<{ user: User }>("/api/auth/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          city: form.get("city"),
          state: form.get("state"),
          postalCode: form.get("postalCode"),
        }),
      });
      setUser(result.user);
      setProfileSaved("Your India location details were saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Profile details could not be updated.");
    }
  }

  if (loading) {
    return <section className="content-page"><p role="status">Loading your dashboard…</p></section>;
  }

  const availabilityStale =
    !user?.availabilityConfirmedAt ||
    Date.now() - new Date(user.availabilityConfirmedAt).getTime() > 30 * 24 * 60 * 60 * 1000;

  return (
    <section className="content-page">
      <div className="dashboard-header">
        <div className="page-heading">
          <p className="eyebrow">Your Donor Mate</p>
          <h1>Hello, {user?.name.split(/\s+/)[0] ?? "there"}.</h1>
          <p>{user?.userType} account · {user?.city}{user?.state ? `, ${user.state}` : ""}</p>
        </div>
        <button className="button button-outline" type="button" onClick={logout}>Log out</button>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {profileSaved && <p className="form-message" role="status">{profileSaved}</p>}
      {user?.status === "pending" && (
        <p className="notice">Your {user.userType.toLowerCase()} profile is waiting for administrator review. It will not appear in searches until it is approved.</p>
      )}
      <div className="dashboard-grid">
        {(!user?.state || !user.postalCode) && (
          <form className="dashboard-card" onSubmit={updateProfile}>
            <h2>Complete your India location</h2>
            <p>Your existing profile needs a state and PIN code to appear in relevant donor matches.</p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="profile-city">City</label>
                <input id="profile-city" name="city" defaultValue={user?.city ?? ""} required maxLength={100} />
              </div>
              <div className="field">
                <label htmlFor="profile-state">State or union territory</label>
                <select id="profile-state" name="state" defaultValue={user?.state ?? ""} required>
                  <option value="" disabled>Select state</option>
                  {INDIA_STATES.map((item) => <option key={item}>{item}</option>)}
                </select>
              </div>
              <div className="field field-full">
                <label htmlFor="profile-pin">PIN code</label>
                <input id="profile-pin" name="postalCode" inputMode="numeric" pattern="[1-8][0-9]{5}" maxLength={6} defaultValue={user?.postalCode ?? ""} required />
              </div>
            </div>
            <button className="button button-primary form-submit" type="submit">Save location details</button>
          </form>
        )}
        {user?.userType === "Donor" && (
          <section className="dashboard-card">
            <h2>Your donor availability</h2>
            <p>{user.status !== "active"
              ? "Your profile must be approved before you can appear in donor searches."
              : user.available
                ? availabilityStale
                  ? "Please reconfirm your availability before your profile can appear in searches."
                  : "You are available. Your approximate location is shared with matching searches."
                : "You are not currently appearing in donor searches."}</p>
            {user.available && user.availabilityConfirmedAt && (
              <p className="form-note">Last confirmed {new Date(user.availabilityConfirmedAt).toLocaleDateString("en-IN")}.</p>
            )}
            {user.status === "active" && (
              <button
                className={`button ${user.available && !availabilityStale ? "button-outline" : "button-primary"}`}
                type="button"
                onClick={toggleAvailability}
                disabled={updatingAvailability}
              >
                {updatingAvailability
                  ? "Updating…"
                  : user.available && !availabilityStale
                    ? "Pause and remove location"
                    : user.available
                      ? "Reconfirm availability"
                      : "Share approximate location & become available"}
              </button>
            )}
            <p className="form-note">Location is rounded before saving and is removed when you pause availability. You can change this at any time.</p>
          </section>
        )}
        <section className="dashboard-card">
          <h2>{user?.userType === "Donor" ? "Requests you may be able to help with" : "Your blood requests"}</h2>
          {user?.userType === "Donor" ? (
            matches.length ? (
              <div className="dashboard-list">
                {matches.map((request) => (
                  <article className="dashboard-row" key={request.id}>
                    <span>
                      <b>{request.bloodGroup} · {request.units} unit(s)</b><br />
                      {request.location} · {request.date} at {request.time}<br />
                      {request.patientName}
                    </span>
                    <div className="admin-actions">
                      {request.responseStatus === "interested" ? (
                        <span className="status-pill">Response sent</span>
                      ) : request.responseStatus ? (
                        <span className="status-pill">{request.responseStatus}</span>
                      ) : (
                        <button
                          className="button button-primary button-small"
                          type="button"
                          disabled={updatingRequest === request.id}
                          onClick={() => respondToRequest(request.id)}
                        >
                          {updatingRequest === request.id ? "Sending…" : "I can help"}
                        </button>
                      )}
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => { setReportingRequestId(request.id); setReportDetails(""); }}
                      >
                        Report
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state">{user.available ? "No matching open requests in your state right now." : "Become available to see requests that may match your profile."}</div>
          ) : requests.length ? (
            <div className="dashboard-list">
              {requests.map((request) => (
                <div className="dashboard-list" key={request.id}>
                  <article className="dashboard-row">
                    <span>
                      <b>{request.bloodGroup} · {request.units} unit(s)</b><br />
                      {request.location} · {request.date} at {request.time}
                    </span>
                    <div className="admin-actions">
                      <span className="status-pill">{requestStatusLabels[request.status] ?? request.status}</span>
                      {request.status === "open" && (
                        <>
                          <button
                            className="button button-primary button-small"
                            type="button"
                            disabled={updatingRequest === request.id}
                            onClick={() => updateRequestStatus(request.id, "fulfilled")}
                          >
                            Mark fulfilled
                          </button>
                          <button
                            className="button button-outline button-small"
                            type="button"
                            disabled={updatingRequest === request.id}
                            onClick={() => updateRequestStatus(request.id, "cancelled")}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                  {requestResponses.filter((response) => response.requestId === request.id).map((response) => (
                    <article className="dashboard-row" key={response.id}>
                      <span>
                        <b>{response.donorName} · {response.donorBloodGroup} donor</b><br />
                        {response.donorCity}
                        {response.donorPhone && <> · <a href={`tel:${response.donorPhone}`}>{response.donorPhone}</a></>}
                      </span>
                      {response.status === "interested" && request.status === "open" ? (
                        <div className="admin-actions">
                          <button
                            className="button button-primary button-small"
                            type="button"
                            disabled={updatingRequest === response.id}
                            onClick={() => reviewResponse(response, "accepted")}
                          >
                            Accept
                          </button>
                          <button
                            className="button button-outline button-small"
                            type="button"
                            disabled={updatingRequest === response.id}
                            onClick={() => reviewResponse(response, "declined")}
                          >
                            Decline
                          </button>
                        </div>
                      ) : <span className="status-pill">{response.status}</span>}
                    </article>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">You have not created a blood request yet. <Link href="/request">Create one</Link></div>
          )}
        </section>
        <section className="dashboard-card">
          <h2>In-app notifications</h2>
          {notifications.length ? (
            <div className="dashboard-list">
              {notifications.map((notification) => (
                <article className="dashboard-row" key={notification.id}>
                  <span><b>{notification.title}</b><br />{notification.message}<br /><small>{new Date(notification.createdAt).toLocaleString("en-IN")}</small></span>
                  {notification.readAt ? <span className="status-pill">Read</span> : <button className="button button-outline button-small" type="button" onClick={() => markRead(notification.id)}>Mark read</button>}
                </article>
              ))}
            </div>
          ) : <div className="empty-state">You’re all caught up. New in-app updates will show here.</div>}
          <p className="form-note">Email and SMS notifications are not enabled yet.</p>
        </section>
        <section className="dashboard-card">
          <h2>Need help?</h2>
          <p>Browse available donors, or share a request with your community.</p>
          <div className="hero-actions">
            <Link className="button button-outline" href="/find-donors">Find donors</Link>
            <Link className="button button-primary" href="/request">Create request</Link>
          </div>
          <p className="form-note"><Link href="/admin">Administrator dashboard</Link> is for configured admin accounts only.</p>
        </section>
      </div>
      {reportingRequestId && (
        <form className="dashboard-card dashboard-card-spaced" onSubmit={reportRequest}>
          <h2>Report a concern</h2>
          <p>Reports are visible to Donor Mate administrators for review. Don’t include unnecessary medical details.</p>
          <div className="field">
            <label htmlFor="report-details">What should we review?</label>
            <textarea
              id="report-details"
              value={reportDetails}
              onChange={(event) => setReportDetails(event.target.value)}
              minLength={10}
              maxLength={1000}
              required
            />
          </div>
          <div className="hero-actions">
            <button className="button button-primary" type="submit" disabled={updatingRequest === reportingRequestId}>
              {updatingRequest === reportingRequestId ? "Sending…" : "Send report"}
            </button>
            <button className="button button-outline" type="button" onClick={() => setReportingRequestId("")}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
