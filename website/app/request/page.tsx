"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ApiError,
  BLOOD_GROUPS,
  INDIA_STATES,
  apiRequest,
} from "@/lib/api";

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

export default function RequestPage() {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setLoading(true);
    try {
      const result = await apiRequest<{ message: string }>("/api/home/blood-requests", {
        method: "POST",
        body: JSON.stringify({
          patientName: form.get("patientName"),
          phone: form.get("phone"),
          units: form.get("units"),
          date: form.get("date"),
          time: form.get("time"),
          bloodGroup: form.get("bloodGroup"),
          city: form.get("city"),
          state: form.get("state"),
          postalCode: form.get("postalCode"),
          note: form.get("note"),
          shareContact: form.get("shareContact") === "on",
        }),
      });
      setSuccess(result.message);
      formElement.reset();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        setError("Please log in before creating a request.");
      } else {
        setError(reason instanceof Error ? reason.message : "The request could not be submitted.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">Request blood · India</p>
        <h1>Let your community know.</h1>
        <p>Share the essentials so approved, available donors in your state with compatible blood groups can see your request.</p>
      </div>
      <form className="form-card" onSubmit={submit}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="patientName">Patient or contact name</label>
            <input id="patientName" name="patientName" autoComplete="name" required maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="phone">Contact phone (India)</label>
            <input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" required />
          </div>
          <div className="field">
            <label htmlFor="bloodGroup">Blood group needed</label>
            <select id="bloodGroup" name="bloodGroup" defaultValue="" required>
              <option value="" disabled>Select blood group</option>
              {BLOOD_GROUPS.map((group) => <option key={group}>{group}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="units">Units needed</label>
            <input id="units" name="units" type="number" min="1" max="20" defaultValue="1" required />
          </div>
          <div className="field">
            <label htmlFor="date">Date needed</label>
            <input id="date" name="date" type="date" min={indiaToday()} required />
            <p className="field-hint">Requests close automatically after the requested date and time (India time).</p>
          </div>
          <div className="field">
            <label htmlFor="time">Time needed</label>
            <input id="time" name="time" type="time" required />
          </div>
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
          <div className="field field-full">
            <label htmlFor="note">Additional details (optional)</label>
            <textarea id="note" name="note" maxLength={500} placeholder="Share only information needed to coordinate the request." />
          </div>
          <div className="field field-full">
            <label className="check-row">
              <input name="shareContact" type="checkbox" required />
              <span>I agree that my contact phone will be shown to eligible, available donors in my state for this request.</span>
            </label>
          </div>
        </div>
        {error && <p className="form-message form-error" role="alert">{error} {error.includes("log in") && <Link href="/login">Log in</Link>}</p>}
        {success && <p className="form-message" role="status">{success} <Link href="/dashboard">View dashboard</Link></p>}
        <button className="button button-primary form-submit" type="submit" disabled={loading}>
          {loading ? "Submitting…" : "Share blood request"}
        </button>
      </form>
      <p className="form-note">Donor Mate is not an emergency service and cannot guarantee a response. Please contact a hospital or blood bank directly for urgent help.</p>
    </section>
  );
}
