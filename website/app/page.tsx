import Link from "next/link";
import CommunityImpact from "./community-impact";

const groups = ["A+", "A−", "B+", "B−", "O+", "O−", "AB+", "AB−"];

export default function HomePage() {
  return (
    <>
      <section className="hero-section">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> A community for care, across India</div>
            <h1>When every moment matters, <span>connection matters.</span></h1>
            <p className="hero-description">
              Find willing blood donors nearby, share a request, and bring people
              who can help a little closer together.
            </p>
            <div className="hero-actions">
              <Link href="/request" className="button button-primary button-large">Request blood <span aria-hidden="true">↗</span></Link>
              <Link href="/find-donors" className="button button-outline button-large">Find a donor</Link>
            </div>
            <div className="trust-note"><span aria-hidden="true">⌖</span> India only <span className="trust-divider">·</span> Location shared only with your consent</div>
          </div>
          <div className="hero-visual" aria-label="Illustration of blood donors connected to care">
            <div className="visual-orbit orbit-one" />
            <div className="visual-orbit orbit-two" />
            <div className="visual-center"><span>+</span><small>care<br />connects</small></div>
            <div className="blood-card blood-card-top"><span className="mini-avatar avatar-red">A+</span><span><b>A little closer</b><small>Donors in your community</small></span><span className="card-arrow">↗</span></div>
            <div className="blood-card blood-card-bottom"><span className="mini-avatar avatar-green">♥</span><span><b>Every donation counts</b><small>One community. Many ways to help.</small></span></div>
            <div className="visual-stamp">DONOR<br />MATE</div>
          </div>
        </div>
        <div className="hero-bottom"><span>BUILT AROUND PEOPLE</span><span>DONORS <i /> RECIPIENTS <i /> ORGANIZATIONS</span><span>01 — 03</span></div>
      </section>

      <section className="section section-intro">
        <div className="section-heading">
          <p className="eyebrow">A simpler way to show up</p>
          <h2>From searching to support,<br /><span>all in one place.</span></h2>
        </div>
        <div className="intro-copy">
          <p>Paperwork and scattered contacts can slow down an already difficult moment. Donor Mate brings donor profiles and blood requests into one community platform with consent-based sharing.</p>
          <Link className="text-link" href="/about">See how it works <span aria-hidden="true">→</span></Link>
        </div>
      </section>

      <section className="section steps-section">
        <div className="step-card">
          <span className="step-number">01</span><span className="step-icon">◎</span>
          <h3>Tell us what you need</h3><p>Share a blood request or search by blood group and location.</p>
        </div>
        <div className="step-card step-card-highlight">
          <span className="step-number">02</span><span className="step-icon">⌖</span>
          <h3>Find a nearby connection</h3><p>See available, consented donors filtered by compatibility and ranked by approximate distance.</p>
        </div>
        <div className="step-card">
          <span className="step-number">03</span><span className="step-icon">♡</span>
          <h3>Reach out with care</h3><p>Connect directly and coordinate next steps with a healthcare professional.</p>
        </div>
      </section>

      <CommunityImpact />

      <section className="blood-groups-section">
        <div><p className="eyebrow">Every blood group matters</p><h2>Make your next step<br /><span>count.</span></h2></div>
        <div className="blood-group-grid" aria-label="Blood groups">
          {groups.map((group) => <span className="blood-group" key={group}>{group}</span>)}
        </div>
        <Link className="button button-light button-large" href="/register">Become a donor <span aria-hidden="true">↗</span></Link>
      </section>

      <section className="closing-section">
        <div><p className="eyebrow">Care starts with a connection</p><h2>Ready to be there<br />for someone?</h2></div>
        <div className="closing-actions">
          <Link href="/register" className="button button-primary button-large">Join as a donor <span aria-hidden="true">↗</span></Link>
          <Link href="/request" className="button button-outline button-large">Create a request</Link>
        </div>
      </section>
    </>
  );
}
