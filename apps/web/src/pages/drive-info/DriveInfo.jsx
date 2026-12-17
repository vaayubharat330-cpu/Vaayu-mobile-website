import React from 'react';
import LangSwitch from '../../components/LangSwitch.jsx';

export default function DriveInfo() {
  return (
    <>
<header className="bh"><div className="wrap">
  <a href="/"><img src="/brand/logo.png" alt="Vaayu" /></a>
  <div className="right"><a href="/">Send a parcel</a><a href="/for-business">For business</a><a href="/drive" className="cur">Drive with Vaayu</a><LangSwitch as="span" className="lang" /><a href="/register" className="signup">Apply to drive</a></div>
</div></header>
<main>
<section className="hero"><div className="wrap">
  <h1>Drive with Vaayu. Earn on your own time.</h1>
  <p>Deliver parcels in Hyderabad with your bike, auto or Tata Ace. You see what you earn on every trip, and tips are all yours.</p>
  <a className="btn" href="/register">Apply to drive</a><a className="btn alt" href="#join">How to join</a>
</div></section>

<section><div className="wrap">
  <h2>Why drivers choose Vaayu</h2>
  <p className="lead">Simple rules, written down, so there are no surprises.</p>
  <div className="grid">
    <div className="card"><div className="ico">📊</div><h3>See every deduction</h3><p>A statement for each trip shows the fare, the commission and what you take home.</p></div>
    <div className="card"><div className="ico">🙏</div><h3>Tips are 100% yours</h3><p>When a customer tips you, the whole amount goes to you.</p></div>
    <div className="card"><div className="ico">🕒</div><h3>You choose when to work</h3><p>Go online when you want orders and go offline when you want to stop.</p></div>
    <div className="card"><div className="ico">🗣️</div><h3>Apply in your language</h3><p>Our application speaks to you in English, Hindi or Telugu, one step at a time.</p></div>
    <div className="card"><div className="ico">🛟</div><h3>Help when you need it</h3><p>An SOS button on every trip, support tickets, a call back and WhatsApp for questions.</p></div>
    <div className="card"><div className="ico">🚛</div><h3>Own several vehicles?</h3><p>Fleet owners can add their own drivers and manage vehicles from the Partner app.</p></div>
  </div>
</div></section>

<section className="alt" id="join"><div className="wrap">
  <h2>How to join</h2>
  <p className="lead">Four steps. We only ask for what we need and we keep it to a minimum.</p>
  <div className="steps">
    <div><h3>Apply</h3><p>Open the application in the Vaayu Partner app or here on the web. Say yes to the consent, then tell us your name and address.</p></div>
    <div><h3>Take photos</h3><p>Your selfie, driving licence, PAN and a photo of your vehicle. Aadhaar, bank details, RC, PUC and insurance are asked too and may be optional.</p></div>
    <div><h3>We verify</h3><p>We check your documents and run police verification the proper way. We tell you at each step where your application stands.</p></div>
    <div><h3>Get access and go online</h3><p>Once Vaayu gives you access, you can go online and start taking orders.</p></div>
  </div>
  <p className="note">Your documents are kept private. We keep only the last 4 digits of Aadhaar and only minimum bank details.</p>
</div></section>

<section className="cta-band"><div className="wrap">
  <h2>Ready to start?</h2>
  <p>It takes a few minutes. You can stop and continue later.</p>
  <a className="btn" href="/register">Apply to drive</a>
</div></section>
</main>
<footer><div className="wrap"><div><a href="/">Send a parcel</a><a href="/for-business">For business</a><a href="/drive">Drive with Vaayu</a></div><div>Vaayu. Made proudly in Bharath.</div></div></footer>
    </>
  );
}
