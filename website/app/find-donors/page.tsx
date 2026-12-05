"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ApiError,
  BLOOD_GROUPS,
  DonorMatch,
  getApproximateLocation,
  INDIA_STATES,
  apiRequest,
} from "@/lib/api";

export default function FindDonorsPage() {
  const [bloodGroup, setBloodGroup] = useState("A+");
  const [state, setState] = useState("");
  const [radius, setRadius] = useState("25");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [donors, setDonors] = useState<DonorMatch[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function useLocation() {
    setLocationMessage("Checking your location…");
    try {
      const approximate = await getApproximateLocation();
      setLocation(approximate);
      setLocationMessage("Approximate location ready. It will only be used for this search.");
    } catch (reason) {
      setLocation(null);
      setLocationMessage(reason instanceof Error ? reason.message : "Location lookup failed.");
    }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setDonors(null);
    if (!state) {
      setError("Choose a state or union territory in India.");
      return;
    }
    setLoading(true);
    try {
      const result = await apiRequest<{ donors: DonorMatch[] }>("/api/home/default-donors", {
        method: "POST",
        body: JSON.stringify({
          bloodGroup,
          state: state || null,
          city: city.trim() || null,
          postalCode: postalCode.trim() || null,
          lat: location?.lat,
          lng: location?.lng,
          distance: Number(radius),
        }),
      });
      setDonors(result.donors);
    } catch (reason) {
      setError(
        reason instanceof ApiError || reason instanceof Error
          ? reason.message
          : "Donor search could not be completed.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">Find a donor · India</p>
        <h1>A little closer to help.</h1>
        <p>Search willing, approved donors by blood compatibility and location. Only donors who are available and have opted in are shown.</p>
      </div>
      <form className="form-card" onSubmit={search}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="bloodGroup">Blood group needed</label>
            <select id="bloodGroup" value={bloodGroup} onChange={(event) => setBloodGroup(event.target.value)}>
              {BLOOD_GROUPS.map((group) => <option key={group}>{group}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="radius">Search radius</label>
            <select id="radius" value={radius} onChange={(event) => setRadius(event.target.value)}>
              {["5", "10", "25", "50", "100", "200"].map((km) => <option key={km} value={km}>{km} km</option>)}
            </select>
          </div>
          <div className="field field-full">
            <label htmlFor="state">State or union territory (India)</label>
            <select id="state" value={state} onChange={(event) => setState(event.target.value)} required>
              <option value="">Choose a state (required)</option>
              {INDIA_STATES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="city">City (optional)</label>
            <input id="city" value={city} onChange={(event) => setCity(event.target.value)} maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="postalCode">PIN code (optional)</label>
            <input id="postalCode" value={postalCode} onChange={(event) => setPostalCode(event.target.value)} inputMode="numeric" pattern="[1-8][0-9]{5}" maxLength={6} />
          </div>
          <div className="field field-full">
            <button className="button button-outline" type="button" onClick={useLocation} disabled={loading}>
              Use my approximate location
            </button>
            <p className="field-hint">{locationMessage || "Optional. Your browser will ask permission; coordinates are rounded and used only for this search."}</p>
          </div>
        </div>
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        <button className="button button-primary form-submit" type="submit" disabled={loading}>
          {loading ? "Searching…" : "Search available donors"}
        </button>
      </form>
      {donors && (
        <div className="result-list" aria-live="polite">
          <h2>{donors.length} {donors.length === 1 ? "possible match" : "possible matches"}</h2>
          {donors.length === 0 ? (
            <div className="empty-state">No available donors matched this search. Try a wider radius or another state, or create a request so eligible donors can be notified.</div>
          ) : donors.map((donor, index) => (
            <article className="result-card" key={`${donor.displayName}-${donor.bloodGroup}-${index}`}>
              <span className="mini-avatar avatar-red">{donor.bloodGroup}</span>
              <span className="result-main">
                <b>{donor.displayName}</b>
                <small>{donor.city}{donor.state ? `, ${donor.state}` : ""} · {donor.bloodGroup} donor</small>
              </span>
              <span className="result-distance">
                {donor.distanceKm === null ? "Same state" : `~${donor.distanceKm} km`}
              </span>
            </article>
          ))}
          <div className="notice">Donor contact details are kept private. <Link href="/request">Create a request</Link> to notify eligible available donors in your state; your phone is shared only when you consent.</div>
        </div>
      )}
      <p className="form-note">Distance is approximate and not a promise of response or medical suitability. Confirm eligibility and donation arrangements with a healthcare professional.</p>
    </section>
  );
}
