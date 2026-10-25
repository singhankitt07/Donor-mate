export default function AboutPage() {
  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">How Donor Mate works</p>
        <h1>Built for thoughtful connections.</h1>
        <p>Donor Mate helps people in India coordinate blood donation requests with willing, available donors and care organizations.</p>
      </div>
      <div className="about-grid">
        <article className="about-card">
          <p className="eyebrow">01 · Share</p>
          <h2>Make a clear request</h2>
          <p>Recipients and care organizations can share the blood group, location, and timing needed. Contact details are shared with eligible donors only when the requester agrees.</p>
        </article>
        <article className="about-card">
          <p className="eyebrow">02 · Match</p>
          <h2>Keep matching explainable</h2>
          <p>Donor suggestions use blood-group compatibility, a donor’s availability, and an approximate location they chose to share. Matches are ranked with simple, understandable rules—not an unverified AI score.</p>
        </article>
        <article className="about-card">
          <p className="eyebrow">03 · Connect</p>
          <h2>Coordinate with care</h2>
          <p>Eligible donors receive in-app notifications for requests in their state. Please confirm eligibility and next steps with a qualified healthcare professional.</p>
        </article>
      </div>
      <p className="notice">Donor Mate does not determine medical eligibility, guarantee donor availability, or replace hospitals, blood banks, or emergency services. In an emergency, contact a hospital or emergency service immediately.</p>
    </section>
  );
}
