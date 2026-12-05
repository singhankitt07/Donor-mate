"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ApiError,
  BLOOD_GROUPS,
  getApproximateLocation,
  INDIA_STATES,
  apiRequest,
} from "@/lib/api";

type AccountType = "Donor" | "Patient" | "Hospital" | "Organization";

function indiaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export default function RegisterPage() {
  const [accountType, setAccountType] = useState<AccountType>("Donor");
  const [shareLocation, setShareLocation] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function captureLocation() {
    setLocationMessage("Waiting for your permission…");
    try {
      const approximate = await getApproximateLocation();
      setLocation(approximate);
      setShareLocation(true);
      setLocationMessage("Approximate location captured and rounded. You can remove consent any time.");
    } catch (reason) {
      setLocationMessage(reason instanceof Error ? reason.message : "Location lookup failed.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (accountType === "Donor" && !form.get("bloodGroup")) {
      setError("Choose your blood group to register as a donor.");
      return;
    }
    if (shareLocation && !location) {
      setError("To share your location, use the location button and grant permission—or turn location sharing off.");
      return;
    }
    setLoading(true);
    try {
      const result = await apiRequest<{ message: string; user: { status: string } }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          phone: form.get("phone"),
          password: form.get("password"),
          userType: accountType,
          bloodGroup: accountType === "Donor" ? form.get("bloodGroup") : null,
          city: form.get("city"),
          state: form.get("state"),
          postalCode: form.get("postalCode"),
          country: "India",
          termsCondations: form.get("terms") === "on",
          locationShared: shareLocation,
          latitude: location?.lat ?? null,
          longitude: location?.lng ?? null,
          eligibilityConfirmed: accountType === "Donor" ? form.get("eligibility") === "on" : true,
          lastDonationDate: accountType === "Donor" ? form.get("lastDonation") || null : null,
        }),
      });
      setSuccess(
        result.user.status === "pending"
          ? "Your account is registered and awaiting review. You can sign in while it is reviewed."
          : "Your account is ready. Please sign in to continue.",
      );
      formElement.reset();
    } catch (reason) {
      setError(reason instanceof ApiError || reason instanceof Error ? reason.message : "Registration could not be completed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">Join Donor Mate · India</p>
        <h1>Make care more connected.</h1>
        <p>Create a donor, recipient, hospital, or organization account. Donor and organization profiles are reviewed before appearing in the community.</p>
      </div>
      <form className="form-card" onSubmit={submit}>
        <div className="form-grid">
          <div className="field field-full">
            <label htmlFor="accountType">I’m joining as</label>
            <select id="accountType" value={accountType} onChange={(event) => setAccountType(event.target.value as AccountType)}>
              <option value="Donor">Blood donor</option>
              <option value="Patient">Recipient / patient</option>
              <option value="Hospital">Hospital</option>
              <option value="Organization">Blood donation organization</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="name">{accountType === "Hospital" || accountType === "Organization" ? "Contact or organization name" : "Full name"}</label>
            <input id="name" name="name" autoComplete="name" required maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="phone">Phone number (India)</label>
            <input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" required />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          </div>
          {accountType === "Donor" && (
            <div className="field">
              <label htmlFor="bloodGroup">Blood group</label>
              <select id="bloodGroup" name="bloodGroup" defaultValue="" required>
                <option value="" disabled>Select blood group</option>
                {BLOOD_GROUPS.map((group) => <option key={group}>{group}</option>)}
              </select>
            </div>
          )}
          {accountType === "Donor" && (
            <div className="field">
              <label htmlFor="lastDonation">Last donation (optional)</label>
              <input id="lastDonation" name="lastDonation" type="date" max={indiaToday()} />
            </div>
          )}
          <div className="field">
            <label htmlFor="city">City</label>
            <input id="city" name="city" autoComplete="address-level2" required maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="state">State or union territory</label>
            <select id="state" name="state" defaultValue="" required>
              <option value="" disabled>Select state</option>
              {INDIA_STATES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="postalCode">PIN code</label>
            <input id="postalCode" name="postalCode" inputMode="numeric" pattern="[1-8][0-9]{5}" maxLength={6} autoComplete="postal-code" required />
          </div>
          {accountType === "Donor" && (
            <div className="field field-full">
              <span className="field-label">Approximate donor location</span>
              <p className="field-hint">Optional. If you opt in, your coordinates are rounded to roughly kilometre-level precision and used only while you are available.</p>
              <button className="button button-outline" type="button" onClick={captureLocation} disabled={loading}>
                {shareLocation ? "Refresh shared location" : "Choose to share approximate location"}
              </button>
              {locationMessage && <p className="field-hint" role="status">{locationMessage}</p>}
              {shareLocation && (
                <label className="check-row">
                  <input type="checkbox" checked={shareLocation} onChange={(event) => { setShareLocation(event.target.checked); if (!event.target.checked) setLocation(null); }} />
                  <span>I consent to share this approximate location with matching searches while I am available. I can withdraw consent later.</span>
                </label>
              )}
            </div>
          )}
          {accountType === "Donor" && (
            <div className="field field-full">
              <label className="check-row">
                <input name="eligibility" type="checkbox" required />
                <span>I acknowledge that I meet the basic local eligibility guidance and will confirm final eligibility with a healthcare professional or blood bank.</span>
              </label>
            </div>
          )}
          <div className="field field-full">
            <label className="check-row">
              <input name="terms" type="checkbox" required />
              <span>I confirm the information is accurate and agree to the community terms. I understand Donor Mate does not confirm medical eligibility.</span>
            </label>
          </div>
        </div>
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        {success && <p className="form-message" role="status">{success} <Link href="/login">Log in</Link></p>}
        <button className="button button-primary form-submit" type="submit" disabled={loading}>
          {loading ? "Creating account…" : "Create account"}
        </button>
        <p className="auth-switch">Already have an account? <Link href="/login">Log in</Link></p>
      </form>
    </section>
  );
}
