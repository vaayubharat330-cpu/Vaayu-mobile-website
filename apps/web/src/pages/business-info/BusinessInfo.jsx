import React from 'react';
import LangSwitch from '../../components/LangSwitch.jsx';

export default function BusinessInfo() {
  return (
    <>
<header className="v2-top"><div className="v2-top-in">
  <a className="v2-logo" href="/" aria-label="Vaayu home"><img className="full" src="/brand/logo.png" alt="Vaayu Fleet Services" /><img className="mono" src="/brand/monogram.png" alt="Vaayu" /></a>
  <div className="v2-switch" role="tablist"><a role="tab" aria-selected="false" href="/"><i className="fa-regular fa-user"></i>Customer</a><a role="tab" aria-selected="true" className="on" href="/for-business"><i className="fa-solid fa-briefcase"></i>Business</a></div>
  <LangSwitch className="v2-lang" withTitles />
  <div className="v2-top-actions"><a className="v2-link" href="/business">Log in</a><a className="v2-btn v2-btn-sm" href="/business?register=1">Sign up</a></div>
</div></header>

<main className="v2-wrap">
  <section className="v2-hero">
    <div>
      <span className="v2-eyebrow">Vaayu for business in Hyderabad</span>
      <h1>Deliveries for your business, in one place.</h1>
      <p className="v2-lead">Book any vehicle, pay from one wallet, get files ready for GST, and let your own vehicles earn when they are free.</p>
      <div className="v2-card v2-card-gap">
        <a className="v2-field v2-field-link" href="/business"><label>Pickup</label><span className="dot"></span><span className="fake">Where should we pick up?</span></a>
        <a className="v2-field v2-field-link" href="/business"><label>Drop</label><span className="dot drop"></span><span className="fake">Where should we deliver?</span></a>
        <a className="v2-btn wide" href="/business">Log in to see prices</a>
        <p className="v2-muted v2-note">New to Vaayu? <a className="v2-inline" href="/business?register=1">Create a business account</a></p>
      </div>
    </div>
    <aside className="v2-panel">
      <img src="/brand/logo-reversed.png" alt="Vaayu Fleet Services" />
      <h2>Everything a business needs.</h2>
      <p>One account to book deliveries and, if you have vehicles, to earn from them.</p>
      <div className="v2-codes">
        <div className="v2-code"><span className="n">1</span><div><strong>Business wallet</strong><span>Deliveries are paid from it. Money your vehicles earn comes back to it.</span></div></div>
        <div className="v2-code"><span className="n">2</span><div><strong>GST files</strong><span>Invoices for every order and a monthly summary for your accountant.</span></div></div>
        <div className="v2-code"><span className="n">3</span><div><strong>Your own vehicles</strong><span>When a vehicle is free, it can take Vaayu deliveries and earn for you.</span></div></div>
      </div>
    </aside>
  </section>

  <section className="v2-section">
    <span className="v2-eyebrow">Book</span>
    <h2>Any vehicle, any job</h2>
    <div className="v2-uses">
      <div className="v2-use"><span className="e">🚚</span><h3>Any vehicle you need</h3><p>Choose the vehicle for every job, not one plan for all.</p></div>
      <div className="v2-use"><span className="e">📦</span><h3>Many drops at once</h3><p>One pickup and many drops, or paste a list and book all with one tap.</p></div>
      <div className="v2-use"><span className="e">🔁</span><h3>Regular runs</h3><p>Schedule deliveries that repeat every day or week.</p></div>
      <div className="v2-use"><span className="e">👥</span><h3>Your team can book</h3><p>Add staff so they can book under the company.</p></div>
    </div>
    <div className="v2-facts">
      <div><i className="fa-solid fa-location-crosshairs"></i><span><strong>Track and prove it</strong>Live tracking, a delivery code at the door, and a photo as proof.</span></div>
      <div><i className="fa-solid fa-shield-halved"></i><span><strong>Drivers we verify</strong>Every Vaayu driver is checked, including police verification, before taking orders.</span></div>
      <div><i className="fa-regular fa-clock"></i><span><strong>Now or later</strong>Book now, or for a slot up to 7 days ahead.</span></div>
    </div>
  </section>

  <section className="v2-section v2-section-tight">
    <span className="v2-eyebrow">Wallet and GST</span>
    <h2>One wallet. Files ready for GST.</h2>
    <div className="v2-steps">
      <div className="v2-step"><span className="n">01</span><h3>Top up and book</h3><p>Add money to your wallet and book from it. Online top-up and withdrawal to your bank are coming soon.</p></div>
      <div className="v2-step"><span className="n">02</span><h3>A tax invoice for every delivery</h3><p>A statement of everything paid and earned, always up to date.</p></div>
      <div className="v2-step"><span className="n">03</span><h3>Monthly GST summary</h3><p>A file your accountant can use for GST filing and claims.</p></div>
    </div>
  </section>

  <section className="v2-section v2-section-tight">
    <span className="v2-eyebrow">Own vehicles</span>
    <h2>Your vehicles can earn when they are free</h2>
    <div className="v2-facts">
      <div><i className="fa-solid fa-truck"></i><span><strong>You choose the driver</strong>Register your vehicles under your business. Earnings go straight to your business wallet.</span></div>
      <div><i className="fa-regular fa-calendar-check"></i><span><strong>No clashing orders</strong>Keep a vehicle for your own work any time, and plan a schedule that Vaayu respects.</span></div>
      <div><i className="fa-solid fa-route"></i><span><strong>Closer to work</strong>If a vehicle is far from your work place, we suggest going there first.</span></div>
    </div>
  </section>

  <section className="v2-section v2-section-tight">
    <div className="v2-biz">
      <div>
        <h2>Ready to move your deliveries?</h2>
        <p>Create your business account, or log in if you already have one.</p>
      </div>
      <a className="v2-btn" href="/business?register=1">Sign up</a>
    </div>
  </section>
</main>

<footer className="v2-foot">
  <div className="v2-foot-in">
    <div>
      <img src="/brand/logo-reversed.png" alt="Vaayu Fleet Services" />
      <p className="made">Made proudly in Bharath</p>
    </div>
    <nav>
      <a href="/">Send a parcel</a>
      <a href="/driver/">Drive with Vaayu Partner</a>
    </nav>
  </div>
</footer>
    </>
  );
}
