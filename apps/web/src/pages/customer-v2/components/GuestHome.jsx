import React from 'react';
import { V2_FLEET, useRef, useState } from '../core.jsx';
import { TopBar } from './TopBar.jsx';
import { V2Footer } from './V2Footer.jsx';

// Guest landing: price a trip first, sign in only to book.
    export function GuestHome({ onLogin, onSignup, onBook }) {
      const [pickup, setPickup] = useState({ address: '', lat: null, lng: null });
      const [drop, setDrop] = useState({ address: '', lat: null, lng: null });
      const [results, setResults] = useState({ field: null, items: [] });
      const [quotes, setQuotes] = useState(null);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const timer = useRef(null);
      const cardRef = useRef(null);

      function search(field, text) {
        (field === 'pickup' ? setPickup : setDrop)({ address: text, lat: null, lng: null });
        setQuotes(null); setError('');
        clearTimeout(timer.current);
        if (text.trim().length < 2) { setResults({ field, items: [] }); return; }
        timer.current = setTimeout(() => {
          fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(text.trim())}`)
            .then(r => r.json())
            .then(d => setResults({ field, items: d.success ? (d.results || []).slice(0, 5) : [] }))
            .catch(() => {});
        }, 250);
      }
      async function choose(field, item0) {
        const item = await window.vaayuPlace(item0);
        if (!item) return;
        (field === 'pickup' ? setPickup : setDrop)({ address: item.name, lat: item.lat, lng: item.lng });
        setResults({ field: null, items: [] });
        setQuotes(null);
      }
      async function seePrices() {
        if (pickup.lat == null || drop.lat == null) { setError('Choose the pickup and the drop from the suggestions.'); return; }
        setBusy(true); setError('');
        try {
          const res = await fetch('/api/trips/estimate', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, intermediateStops: [], helperCount: 0, extraDropsCount: 0, waitingTimeMinutes: 0, isOutstation: false })
          });
          const data = await res.json();
          if (data.success) setQuotes({ list: (data.estimates || []).filter(v => v.serviceable !== false), distanceKm: data.distanceKm, durationMin: data.durationMin });
          else setError(data.error || 'We could not get prices just now. Try again.');
        } catch (e) { setError('We could not get prices just now. Try again.'); }
        setBusy(false);
      }
      function book(vehicleId) { onBook({ pickup, drop, vehicleId }); }
      const toCard = () => { if (cardRef.current) cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

      const field = (name, label, value) => (
        <div className="v2-field">
          <label htmlFor={`guest-${name}`}>{label}</label>
          <span className={`dot ${name === 'drop' ? 'drop' : ''}`}></span>
          <input id={`guest-${name}`} type="text" data-testid={`guest-${name}`} value={value.address} onChange={e => search(name, e.target.value)} placeholder={name === 'pickup' ? 'Where should we pick up?' : 'Where should we deliver?'} autoComplete="off" />
          {results.field === name && results.items.length > 0 && (
            <ul className="v2-suggest">
              {results.items.map((it, i) => (<li key={i}><button type="button" onClick={() => choose(name, it)}>{it.name}</button></li>))}
            </ul>
          )}
        </div>
      );

      return (
        <div data-testid="guest-home">
          <TopBar onLogo={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <button type="button" className="v2-link" data-testid="guest-login" onClick={onLogin}>Log in</button>
            <button type="button" className="v2-btn" style={{ height: 42 }} data-testid="guest-signup" onClick={onSignup}>Sign up</button>
          </TopBar>

          <main className="v2-wrap">
            <section className="v2-hero">
              <div>
                <span className="v2-eyebrow">Goods delivery in Hyderabad</span>
                <h1>Move anything across the city.</h1>
                <p className="v2-lead">Pick a vehicle. We find a driver nearby. You see the fare before you book.</p>
                <div className="v2-card" ref={cardRef} style={{ marginTop: 24 }}>
                  {field('pickup', 'Pickup', pickup)}
                  {field('drop', 'Drop', drop)}
                  {error && <p className="v2-error" data-testid="guest-error">{error}</p>}
                  <button type="button" className="v2-btn wide" data-testid="guest-see-prices" onClick={seePrices} disabled={busy}>{busy ? 'Getting prices…' : 'See prices'}</button>
                  {quotes && (
                    <div className="v2-quotes" data-testid="guest-quotes">
                      <p className="v2-muted" style={{ margin: '0 0 4px', fontSize: 14 }}>{quotes.distanceKm} km · about {quotes.durationMin} min on the road</p>
                      {quotes.list.map(v => (
                        <div key={v.vehicleId} className="v2-quote">
                          <span className="ic">{v.icon}</span>
                          <div className="tx"><strong>{v.vehicleName}</strong><small>Carries up to {v.capacityKg} kg</small></div>
                          <span className="pr">₹{v.totalFare}</span>
                          <button type="button" className="v2-btn" onClick={() => book(v.vehicleId)}>Book</button>
                        </div>
                      ))}
                      <p className="v2-muted" style={{ fontSize: 13, margin: '8px 0 0' }}>Includes GST and the platform fee. Tolls are not included.</p>
                    </div>
                  )}
                </div>
              </div>
              <aside className="v2-panel">
                <img src="/brand/logo-reversed.png" alt="Vaayu Fleet Services" />
                <h2>Two codes keep every delivery safe.</h2>
                <p>Your goods leave only with your code, and are handed over only with the receiver's.</p>
                <div className="v2-codes">
                  <div className="v2-code"><span className="n">1</span><div><strong>Pickup code</strong><span>Give it to the driver when the goods are loaded.</span></div></div>
                  <div className="v2-code"><span className="n">2</span><div><strong>Delivery code</strong><span>The receiver gives it to the driver at the door.</span></div></div>
                  <div className="v2-code"><span className="n">3</span><div><strong>Live tracking</strong><span>Share the link so the receiver can follow the vehicle.</span></div></div>
                </div>
              </aside>
            </section>

            <section className="v2-section">
              <span className="v2-eyebrow">How it works</span>
              <h2>Three steps, no surprises</h2>
              <div className="v2-steps">
                <div className="v2-step"><span className="n">01</span><h3>Tell us the route</h3><p>Pickup, drop and up to three stops on the way.</p></div>
                <div className="v2-step"><span className="n">02</span><h3>Pick a vehicle</h3><p>Every vehicle shows its full fare before you book. Book now or for later.</p></div>
                <div className="v2-step"><span className="n">03</span><h3>Hand over with codes</h3><p>A driver nearby accepts. Pickup code at loading, delivery code at the door.</p></div>
              </div>
            </section>

            <section className="v2-section" style={{ paddingTop: 8 }}>
              <span className="v2-eyebrow">Fleet</span>
              <h2>From a parcel to a full truck</h2>
              <div className="v2-fleet">
                {V2_FLEET.map(v => (
                  <button key={v.id} type="button" className="v2-veh" onClick={toCard} data-testid={`fleet-${v.id}`}>
                    <div className="e">{v.e}</div><strong>{v.name}</strong><span>{v.use}</span>
                  </button>
                ))}
              </div>
              <p className="v2-muted" style={{ fontSize: 14, marginTop: 14 }}>Inside Hyderabad, within the Outer Ring Road. Outstation trips on the Tata Ace and bigger.</p>
            </section>

            <section className="v2-section" style={{ paddingTop: 8 }}>
              <span className="v2-eyebrow">What you can send</span>
              <h2>Made for everyday moves</h2>
              <div className="v2-uses">
                <div className="v2-use"><span className="e">📦</span><h3>Parcels and documents</h3><p>A bike picks up within the city, from a single envelope to a small box.</p></div>
                <div className="v2-use"><span className="e">🏪</span><h3>Shop stock</h3><p>Cartons for your shop or customers, by auto or Tata Ace.</p></div>
                <div className="v2-use"><span className="e">🛋️</span><h3>Furniture and appliances</h3><p>A sofa, a fridge or a washing machine, with a loading helper if you need one.</p></div>
                <div className="v2-use"><span className="e">🏠</span><h3>House and office moves</h3><p>A covered 14 ft or 17 ft truck for a full home or office.</p></div>
              </div>
              <div className="v2-facts">
                <div><i className="fa-regular fa-clock"></i><span><strong>Now or later</strong>Book now, or for a slot up to 7 days ahead.</span></div>
                <div><i className="fa-solid fa-route"></i><span><strong>Up to 3 stops</strong>Drop at several places in one trip.</span></div>
                <div><i className="fa-solid fa-location-crosshairs"></i><span><strong>Live tracking</strong>Share a link so the receiver can follow the vehicle.</span></div>
              </div>
            </section>

            <section className="v2-section" style={{ paddingTop: 8 }}>
              <div className="v2-biz">
                <div>
                  <h2>Send goods every day?</h2>
                  <p>Book many deliveries at once, pay from a wallet and get GST files.</p>
                </div>
                <a className="v2-btn" href="/for-business">Vaayu for business</a>
              </div>
            </section>
          </main>
          <V2Footer />
        </div>
      );
    }
