"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

type Impact = {
  approved_donors: number;
  fulfilled_requests: number;
  approved_organizations: number;
};

export default function CommunityImpact() {
  const [impact, setImpact] = useState<Impact | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ impact: Impact }>("/api/home/impact")
      .then(({ impact: stats }) => {
        if (active) setImpact(stats);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Community impact could not be loaded.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="community-impact" aria-labelledby="impact-heading">
      <div>
        <p className="eyebrow">Community, together</p>
        <h2 id="impact-heading">Small acts. Shared impact.</h2>
        <p>Privacy-safe totals from approved community accounts and completed requests.</p>
      </div>
      {impact ? (
        <dl className="impact-stats">
          <div><dt>Approved donors</dt><dd>{impact.approved_donors}</dd></div>
          <div><dt>Requests fulfilled</dt><dd>{impact.fulfilled_requests}</dd></div>
          <div><dt>Approved organizations</dt><dd>{impact.approved_organizations}</dd></div>
        </dl>
      ) : error ? (
        <p className="form-message form-error" role="status">{error}</p>
      ) : (
        <p role="status">Loading community totals…</p>
      )}
    </section>
  );
}
