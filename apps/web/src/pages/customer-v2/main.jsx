import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../styles/brand-v2.css';
import '../../lib/delivery-proof.js';
window.React = React;
window.ReactDOM = ReactDOM;

    const { useState, useEffect, useRef } = React;
    let vaayuCustomerToken = null;
    const nativeCustomerFetch = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : input.url;
      if (vaayuCustomerToken && new URL(requestUrl, window.location.href).pathname.startsWith('/api/')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('Authorization', `Bearer ${vaayuCustomerToken}`);
        init = { ...init, headers };
      }
      return nativeCustomerFetch(input, init);
    };

    // Scheduling uses Hyderabad time (IST), whatever the device clock's time zone is. Same rules as the server:
    // a slot must start at least 45 minutes ahead and at most 7 days ahead.
    const SCHEDULE_SLOTS = ['09:00 AM - 10:00 AM', '10:00 AM - 11:00 AM', '11:00 AM - 12:00 PM', '12:00 PM - 01:00 PM', '01:00 PM - 02:00 PM', '02:00 PM - 03:00 PM', '03:00 PM - 04:00 PM', '04:00 PM - 05:00 PM', '05:00 PM - 06:00 PM', '06:00 PM - 07:00 PM', '07:00 PM - 08:00 PM', '08:00 PM - 09:00 PM'];
    function istDateString(daysAhead) { return new Date(Date.now() + 330 * 60000 + daysAhead * 86400000).toISOString().slice(0, 10); }
    function slotStartMs(dateStr, slot) {
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || ''); const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(slot || '');
      if (!d || !m) return NaN;
      let h = Number(m[1]) % 12; if (m[3].toUpperCase() === 'PM') h += 12;
      return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, Number(m[2])) - 330 * 60000;
    }
    function isSlotBookable(dateStr, slot) {
      const start = slotStartMs(dateStr, slot);
      return Number.isFinite(start) && start >= Date.now() + 45 * 60000 && start <= Date.now() + 7 * 86400000;
    }

    // Guest home: people can look around, search places and see prices before they sign in
    // (the same way Uber, Ola and Porter work). Signing in is asked for only when they press Book.
    // The one bar at the top of every screen: the Vaayu logo on the left, the screen's own buttons on the right.
    // Address search, like the app's sheet: suggestions as you type, current location, pick on the map,
    // saved and recent places, and a star to save a place. onPick({ address, lat, lng, confirmed }).
    // A Google suggestion has no coordinates yet: ask the server for the exact point of the one the customer tapped.
    window.vaayuPlace = window.vaayuPlace || (async function (item, ref) {
      if (!item || !item.needsResolve) return item;
      try {
        const near = ref && Number.isFinite(Number(ref.lat)) && Number.isFinite(Number(ref.lng)) ? `&refLat=${ref.lat}&refLng=${ref.lng}` : '';
        const res = await fetch('/api/geocoding/place?placeId=' + encodeURIComponent(item.placeId) + near);
        const d = await res.json();
        if (d && d.success && d.place) return d.place;
        alert((d && d.error) || 'Could not get this place right now. Try another or pick it on the map.');
      } catch (_) { alert('Could not get this place right now. Try another or pick it on the map.'); }
      return null;
    });

    function PlacePicker({ title, initialQuery, refPoint, saved, recent, onPick, onClose, onSaved }) {
      const [query, setQuery] = useState(initialQuery || '');
      const [results, setResults] = useState([]);
      const [searching, setSearching] = useState(false);
      const [mode, setMode] = useState('SEARCH'); // SEARCH | MAP
      const [mapCenter, setMapCenter] = useState(refPoint);
      const [mapAddress, setMapAddress] = useState('');
      const [note, setNote] = useState('');
      const [saving, setSaving] = useState(null); // place being saved
      const [saveLabel, setSaveLabel] = useState('Home');
      const [customLabel, setCustomLabel] = useState('');
      const timer = useRef(null);
      const mapDiv = useRef(null);
      const map = useRef(null);
      const inputRef = useRef(null);

      useEffect(() => { if (inputRef.current) inputRef.current.focus(); }, []);
      useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, []);

      const search = (q) => {
        setQuery(q);
        if (timer.current) clearTimeout(timer.current);
        if (!q.trim() || q.trim().length < 2) { setResults([]); setSearching(false); return; }
        setSearching(true);
        timer.current = setTimeout(async () => {
          try {
            const res = await fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(q.trim())}&refLat=${refPoint.lat}&refLng=${refPoint.lng}`);
            const data = await res.json();
            setResults(data.success ? (data.results || []) : []);
            if (data && data.googleLimit) setNote(data.googleMessage || 'The Google test limit for today is reached.');
          } catch (_) { setResults([]); }
          setSearching(false);
        }, 200);
      };

      const reverse = async (lat, lng) => {
        try {
          const res = await fetch(`/api/geocoding/reverse?lat=${lat}&lng=${lng}`);
          const data = await res.json();
          if (data.success && data.address) return data.address;
        } catch (_) {}
        return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      };

      const openMap = (center, hint) => { setMapCenter(center); setMapAddress(''); setNote(hint || ''); setMode('MAP'); };

      const choose = async (r0) => {
        const r = await window.vaayuPlace(r0, refPoint);
        if (!r) return;
        if (r.requiresPinConfirmation) { openMap({ lat: r.lat, lng: r.lng }, 'This address is approximate. Move the map so the pin is on the exact building or gate.'); return; }
        onPick({ address: r.name || r.address || r.title, lat: Number(r.lat), lng: Number(r.lng), confirmed: true });
      };

      const useMyLocation = () => {
        setNote('');
        if (!window.isSecureContext) { setNote('Your browser shares location only on a secure (https) page. Search for the address or pick it on the map.'); return; }
        if (!navigator.geolocation) { setNote('This browser cannot share its location. Search for the address or pick it on the map.'); return; }
        setNote('Finding your location…');
        navigator.geolocation.getCurrentPosition(
          (pos) => openMap({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 'Check the pin is on the exact building or gate, then confirm.'),
          (err) => setNote(err.code === 1 ? 'Location permission was denied. Allow it for this site, or pick on the map.' : 'Could not get your location. Search for the address or pick it on the map.'),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
        );
      };

      // The map: the pin stays in the middle; the customer moves the map under it.
      useEffect(() => {
        if (mode !== 'MAP' || !mapDiv.current || typeof L === 'undefined') return;
        const m = L.map(mapDiv.current, { zoomControl: true }).setView([mapCenter.lat, mapCenter.lng], 17);
        if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') window.VaayuMapEngine.attachBaseLayer(m, {});
        else L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
        map.current = m;
        let t = null;
        const update = () => {
          const c = m.getCenter();
          setMapCenter({ lat: c.lat, lng: c.lng });
          setMapAddress('');
          if (t) clearTimeout(t);
          t = setTimeout(async () => setMapAddress(await reverse(c.lat, c.lng)), 350);
        };
        m.on('moveend', update);
        update();
        setTimeout(() => m.invalidateSize(), 50);
        return () => { if (t) clearTimeout(t); m.remove(); map.current = null; };
      }, [mode]);

      const confirmMap = async () => {
        const address = mapAddress || await reverse(mapCenter.lat, mapCenter.lng);
        onPick({ address, lat: mapCenter.lat, lng: mapCenter.lng, confirmed: true });
      };

      const savePlace = async () => {
        const label = saveLabel === 'Other' ? customLabel.trim() : saveLabel;
        if (!label) { setNote('Give the place a name.'); return; }
        try {
          const res = await fetch('/api/customer/addresses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label, address: saving.address, lat: saving.lat, lng: saving.lng }) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save the place.');
          onSaved && onSaved(data.addresses || []);
          setNote(`Saved as ${label}.`); setSaving(null); setCustomLabel('');
        } catch (e) { setNote(e.message); }
      };

      const row = (key, icon, main, sub, onClick, place, testid) => (
        <div key={key} className="flex items-center border-b border-slate-800/70" data-testid={testid}>
          <button type="button" onClick={onClick} className="flex-1 min-w-0 flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-800/60">
            <i className={`fa-solid ${icon} w-5 text-center text-cyan-400`}></i>
            <span className="min-w-0"><span className="block text-sm font-bold text-white truncate">{main}</span>{sub && <span className="block text-xs text-slate-400 truncate">{sub}</span>}</span>
          </button>
          {place && <button type="button" title="Save this place" onClick={() => { setSaving(place); setNote(''); }} className="px-4 py-3 text-slate-400 hover:text-amber-400"><i className="fa-regular fa-star"></i></button>}
        </div>
      );

      return (
        <div className="fixed inset-0 z-[300] flex items-start md:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 md:p-6" onClick={onClose}>
          <div className="bg-slate-900 w-full md:max-w-xl h-full md:h-auto md:max-h-[85vh] md:rounded-3xl border border-slate-800 shadow-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} data-testid="place-picker">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
              <button type="button" onClick={() => (mode === 'MAP' ? setMode('SEARCH') : onClose())} className="w-9 h-9 rounded-xl hover:bg-slate-800 text-slate-300" aria-label="Back"><i className="fa-solid fa-arrow-left"></i></button>
              <h3 className="font-black text-white text-base">{mode === 'MAP' ? 'Pick on the map' : title}</h3>
            </div>

            {mode === 'SEARCH' && (
              <>
                <div className="p-4 pb-2">
                  <div className="flex items-center gap-2 bg-slate-950 border border-slate-700 focus-within:border-cyan-500 rounded-2xl px-3">
                    <i className="fa-solid fa-magnifying-glass text-slate-500"></i>
                    <input ref={inputRef} value={query} onChange={(e) => search(e.target.value)} placeholder="Area, street, landmark or building" data-testid="place-search-input"
                      className="flex-1 bg-transparent py-3 text-sm text-white placeholder-slate-500 focus:outline-none" />
                    {searching && <i className="fa-solid fa-spinner fa-spin text-slate-500"></i>}
                    {query && !searching && <button type="button" onClick={() => search('')} className="text-slate-500 hover:text-white" aria-label="Clear"><i className="fa-solid fa-xmark"></i></button>}
                  </div>
                </div>
                {note && <p className="px-4 pb-2 text-xs text-amber-300" role="status">{note}</p>}
                {saving && (
                  <div className="mx-4 mb-3 p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <p className="text-xs text-slate-300">Save <b className="text-white">{saving.address}</b> as</p>
                    <div className="flex flex-wrap gap-2">
                      {['Home', 'Shop', 'Warehouse', 'Office', 'Other'].map((l) => <button key={l} type="button" onClick={() => setSaveLabel(l)} className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${saveLabel === l ? 'bg-cyan-500 text-slate-950 border-cyan-500' : 'border-slate-700 text-slate-300'}`}>{l}</button>)}
                    </div>
                    {saveLabel === 'Other' && <input value={customLabel} maxLength={40} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Name, e.g. Godown 2" className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" />}
                    <div className="flex gap-2"><button type="button" onClick={savePlace} className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-black">Save</button><button type="button" onClick={() => setSaving(null)} className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-xs font-bold">Cancel</button></div>
                  </div>)}
                <div className="flex-1 overflow-y-auto">
                  {query.trim().length >= 2 ? (
                    <>
                      {results.map((r, i) => row(`r${i}`, 'fa-location-dot', r.title || r.name, [r.subtitle, r.distanceKm !== undefined ? `${r.distanceKm} km away` : null].filter(Boolean).join(' · '), () => choose(r), { address: r.name || r.title, lat: Number(r.lat), lng: Number(r.lng) }, `place-result-${i}`))}
                      {!searching && !results.length && <p className="px-4 py-3 text-sm text-slate-400">No match. Try a landmark or area name, or pick it on the map.</p>}
                      {row('map2', 'fa-map-pin', 'Pick on the map', 'Drop a pin on the exact building or gate', () => openMap(refPoint), null, 'place-pick-map-2')}
                    </>
                  ) : (
                    <>
                      {row('gps', 'fa-crosshairs', 'Use my current location', 'Then fine-tune the pin on the map', useMyLocation, null, 'place-use-location')}
                      {row('map', 'fa-map-pin', 'Pick on the map', 'Drop a pin on the exact building or gate', () => openMap(refPoint), null, 'place-pick-map')}
                      {saved.length > 0 && <p className="px-4 pt-4 pb-1 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Saved places</p>}
                      {saved.map((a) => row(`s${a.id}`, 'fa-star', a.label, a.address, () => onPick({ address: a.address, lat: Number(a.lat), lng: Number(a.lng), confirmed: true }), null, `place-saved-${a.id}`))}
                      {recent.length > 0 && <p className="px-4 pt-4 pb-1 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Recent</p>}
                      {recent.map((a, i) => row(`h${i}`, 'fa-clock-rotate-left', a.address.split(',')[0], a.address.split(',').slice(1).join(',').trim(), () => onPick({ address: a.address, lat: Number(a.lat), lng: Number(a.lng), confirmed: true }), { address: a.address, lat: Number(a.lat), lng: Number(a.lng) }, `place-recent-${i}`))}
                    </>
                  )}
                </div>
              </>
            )}

            {mode === 'MAP' && (
              <div className="flex-1 flex flex-col min-h-[420px]">
                <div className="relative flex-1 min-h-[320px]">
                  <div ref={mapDiv} className="absolute inset-0"></div>
                  <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full z-[500] text-4xl text-orange-500 drop-shadow-lg"><i className="fa-solid fa-location-dot"></i></div>
                </div>
                <div className="p-4 space-y-3 border-t border-slate-800">
                  {note && <p className="text-xs text-amber-300">{note}</p>}
                  <p className="text-sm text-white font-semibold min-h-[20px]" data-testid="map-address">{mapAddress || 'Finding the address…'}</p>
                  <button type="button" onClick={confirmMap} className="w-full py-3 rounded-2xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-black" data-testid="map-confirm">Confirm this location</button>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ---- New design (Brand Guidelines v1.0): one top bar with the primary logo, the Customer / Business
    // switch and the screen's own buttons. On phones the logo steps down to the V monogram.
    // English / Telugu / Hindi, always in the top bar so anyone can switch, signed in or not.
    // The choice is applied by /vaayu-i18n.js and remembered on this browser (and in the account when signed in).
    function LangSwitch() {
      const [lang, setLang] = useState(() => (window.VaayuI18n ? window.VaayuI18n.get() : 'en'));
      useEffect(() => {
        const on = (e) => setLang(e.detail);
        window.addEventListener('vaayu-language', on);
        return () => window.removeEventListener('vaayu-language', on);
      }, []);
      const pick = (code) => { if (window.VaayuI18n) window.VaayuI18n.set(code); };
      return (
        <div className="v2-lang" role="group" aria-label="Language" data-no-translate data-testid="lang-switch">
          {[['en', 'EN', 'English'], ['te', 'తె', 'తెలుగు'], ['hi', 'हि', 'हिन्दी']].map(([code, short, full]) => (
            <button key={code} type="button" title={full} aria-pressed={lang === code} className={lang === code ? 'on' : ''} onClick={() => pick(code)} data-testid={`top-lang-${code}`}>{short}</button>
          ))}
        </div>
      );
    }

    function TopBar({ onLogo, onBusiness, businessBusy, showSwitch = true, children }) {
      return (
        <header className="v2-top" data-testid="top-bar">
          <div className="v2-top-in">
            <button type="button" className="v2-logo" onClick={onLogo} aria-label="Vaayu home" data-testid="top-bar-logo">
              <img className="full" src="/brand/logo.png" alt="Vaayu Fleet Services" />
              <img className="mono" src="/brand/monogram.png" alt="Vaayu" />
            </button>
            {showSwitch && (
              <div className="v2-switch" role="tablist" data-testid="mode-switch">
                <button type="button" role="tab" aria-selected="true" className="on" data-testid="mode-customer"><i className="fa-regular fa-user"></i>Customer</button>
                <button type="button" role="tab" aria-selected="false" disabled={businessBusy} onClick={onBusiness || (() => { window.location.href = '/for-business'; })} data-testid="mode-business"><i className="fa-solid fa-briefcase"></i>{businessBusy ? 'Opening…' : 'Business'}</button>
              </div>
            )}
            <LangSwitch />
            <div className="v2-top-actions">{children}</div>
          </div>
        </header>
      );
    }

    const V2_FLEET = [
      { id: 'v_2w', e: '🛵', name: 'Bike', use: 'Documents and small parcels' },
      { id: 'v_3w', e: '🛺', name: 'Auto', use: 'Shop stock and cartons' },
      { id: 'v_mini_3w', e: '🔋', name: '3W Electric', use: 'Shop stock, quiet and clean' },
      { id: 'v_ace', e: '🚚', name: 'Tata Ace 7 ft', use: 'Furniture and small moves' },
      { id: 'v_pickup_8ft', e: '🛻', name: 'Pickup 8 ft', use: 'Bigger loads' },
      { id: 'v_pickup_9ft', e: '🛻', name: 'Pickup 9 ft', use: 'Bigger loads, up to 1.7 t' },
      { id: 'v_14ft', e: '🚛', name: '14 ft truck', use: 'House and office moves' },
      { id: 'v_17ft', e: '🚛', name: '17 ft truck', use: 'Full loads' }
    ];

    function V2Footer() {
      return (
        <footer className="v2-foot">
          <div className="v2-foot-in">
            <div>
              <img src="/brand/logo-reversed.png" alt="Vaayu Fleet Services" />
              <p className="made">Made proudly in Bharath</p>
            </div>
            <nav>
              <a href="/for-business">Vaayu for business</a>
              <a href="/driver/">Drive with Vaayu Partner</a>
            </nav>
          </div>
        </footer>
      );
    }

    // Guest landing: price a trip first, sign in only to book.
    function GuestHome({ onLogin, onSignup, onBook }) {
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

    function CustomerApp() {
      // User Auth State (Starts at Signup/Login screen when not logged in)
      const [currentUser, setCurrentUser] = useState(null);
      const [authTab, setAuthTab] = useState('SIGNUP'); // 'SIGNUP' | 'LOGIN'
      const [showAuth, setShowAuth] = useState(() => /[?&]profile=business/.test(window.location.search) || Boolean(sessionStorage.getItem('vaayu_customer_token')));
      const [authStep, setAuthStep] = useState('PHONE'); // 'PHONE' | 'OTP'
      
      // Sign Up, Login & OTP Form States
      const [signupName, setSignupName] = useState('');
      const [signupPhone, setSignupPhone] = useState('');
      const [signupEmail, setSignupEmail] = useState('');
      const [signupCity, setSignupCity] = useState('Hyderabad');
      const [loginPhone, setLoginPhone] = useState('');
      // Sign-in codes go by email while SMS is not set up; a number with no address on file asks for one.
      const [loginEmail, setLoginEmail] = useState('');
      const [needsEmail, setNeedsEmail] = useState(false);
      const [otpSentTo, setOtpSentTo] = useState('');
      const [otpCode, setOtpCode] = useState('');
      const [activeOtp, setActiveOtp] = useState('');
      const [otpMsg, setOtpMsg] = useState('');
      const [otpTimer, setOtpTimer] = useState(30);
      const [authError, setAuthError] = useState('');
      const [isLoading, setIsLoading] = useState(false);

      // Navigation & View State
      const [currentView, setCurrentView] = useState('BOOKING'); // 'BOOKING' | 'ORDERS_HISTORY' | 'INCOMING' | 'ACCOUNT' | 'WALLET' | 'SETTINGS' | 'SUPPORT'
      const [bookingStep, setBookingStep] = useState('HOME'); // 'HOME' | 'LOCATION' | 'VEHICLE' | 'PAYMENT'
      const [isSidebarOpen, setIsSidebarOpen] = useState(false);
      const [bookingMode, setBookingMode] = useState('LOCAL'); // 'LOCAL' | 'OUTSTATION'
      const [selectedLanguage, setSelectedLanguage] = useState(() => (window.VaayuI18n ? window.VaayuI18n.get() : 'en')); // 'en' | 'te' | 'hi'
      // The language last saved to the account, so a switch is saved once.
      const languageSavedRef = useRef(null);

      // Location & Booking States (map defaults are only a Hyderabad search anchor, never a confirmed pickup)
      const [pickupCoords, setPickupCoords] = useState({ lat: 17.4850, lng: 78.4041 });
      const [pickupAddress, setPickupAddress] = useState('');
      const [pickupCoordinatesConfirmed, setPickupCoordinatesConfirmed] = useState(false);
      const [pickupSearchResults, setPickupSearchResults] = useState([]);
      
      const [dropCoords, setDropCoords] = useState({ lat: 17.4401, lng: 78.3489 });
      const [dropAddress, setDropAddress] = useState('');
      const [dropSearchResults, setDropSearchResults] = useState([]);

      // Multi-Stop Routing State (Intermediate Stops)
      const [intermediateStops, setIntermediateStops] = useState([]);
      // The address search sheet: { target: 'PICKUP' | 'DROP' | <stop id>, title }
      const [placePicker, setPlacePicker] = useState(null);
      const [recentPlaces, setRecentPlaces] = useState([]);
      const [searchMsg, setSearchMsg] = useState('');
      const [laterOpen, setLaterOpen] = useState(false);

      function handleAddStop() {
        if (intermediateStops.length >= 3) {
          alert('Maximum 3 intermediate stops allowed per trip.');
          return;
        }
        const newStop = {
          id: Date.now(),
          address: '',
          lat: (pickupCoords.lat + dropCoords.lat) / 2,
          lng: (pickupCoords.lng + dropCoords.lng) / 2,
          type: 'DROP',
          contactPhone: '',
          searchResults: []
        };
        setIntermediateStops([...intermediateStops, newStop]);
      }

      // A place chosen in the address search goes to the pickup, the drop or a stop.
      function applyPickedPlace(target, place) {
        if (target === 'PICKUP') {
          setPickupAddress(place.address); setPickupCoords({ lat: place.lat, lng: place.lng });
          setPickupCoordinatesConfirmed(true); setGpsAccuracy(null); setGpsError(''); setPickupSearchResults([]);
        } else if (target === 'DROP') {
          setDropAddress(place.address); setDropCoords({ lat: place.lat, lng: place.lng }); setDropSearchResults([]);
        } else {
          setIntermediateStops(prev => prev.map(s => s.id === target ? { ...s, address: place.address, lat: place.lat, lng: place.lng, searchResults: [] } : s));
        }
        setSearchMsg('');
        setPlacePicker(null);
      }
      function closePlacePicker() {
        // A stop that was just added and never given an address is taken away again.
        if (placePicker && placePicker.target !== 'PICKUP' && placePicker.target !== 'DROP') {
          setIntermediateStops(prev => prev.filter(s => s.id !== placePicker.target || (s.address && Number.isFinite(Number(s.lat)))));
        }
        setPlacePicker(null);
      }
      useEffect(() => {
        if (!placePicker || !currentUser) return;
        fetch('/api/customer/addresses/recent').then(r => r.json()).then(d => { if (d && d.success) setRecentPlaces(d.recent || []); }).catch(() => {});
      }, [Boolean(placePicker)]);

      function handleRemoveStop(stopId) {
        setIntermediateStops(intermediateStops.filter(s => s.id !== stopId));
      }

      function handleStopAddressChange(stopId, query) {
        setIntermediateStops(prev => prev.map(s => {
          if (s.id === stopId) {
            return { ...s, address: query };
          }
          return s;
        }));

        if (!query || query.trim().length < 2) {
          setIntermediateStops(prev => prev.map(s => s.id === stopId ? { ...s, searchResults: [] } : s));
          return;
        }

        fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(query.trim())}&refLat=${pickupCoords.lat}&refLng=${pickupCoords.lng}`)
          .then(res => res.json())
          .then(data => {
            if (data.success) {
              setIntermediateStops(prev => prev.map(s => s.id === stopId ? { ...s, searchResults: data.results } : s));
            }
          })
          .catch(() => {});
      }

      async function handleSelectStopResult(stopId, item0) {
        const item = await window.vaayuPlace(item0, pickupCoords);
        if (!item) return;
        setIntermediateStops(prev => prev.map(s => {
          if (s.id === stopId) {
            return { ...s, address: item.name, lat: item.lat, lng: item.lng, searchResults: [] };
          }
          return s;
        }));
      }

      const mapRef = useRef(null);
      const mapInstance = useRef(null);
      const polylineRef = useRef(null);
      const pickupMarkerRef = useRef(null);
      const dropMarkerRef = useRef(null);
      const stopMarkersRef = useRef([]);
      const driverMarkerRef = useRef(null);
      const [senderName, setSenderName] = useState('');
      const [senderPhone, setSenderPhone] = useState('');
      const [receiverName, setReceiverName] = useState('');
      const [receiverPhone, setReceiverPhone] = useState('');

      // Vehicle & Addons
      const [selectedVehicle, setSelectedVehicle] = useState('v_ace');
      const [helperCount, setHelperCount] = useState(0);
      const [extraDropsCount, setExtraDropsCount] = useState(0);
      const [waitingTimeMinutes, setWaitingTimeMinutes] = useState(0);
      const [driverTip, setDriverTip] = useState(0);
      const [paymentMethod, setPaymentMethod] = useState('UPI');

      // Scheduled Booking & Goods Classification States
      const [dispatchMode, setDispatchMode] = useState('NOW'); // 'NOW' | 'SCHEDULED'
      const [scheduledDate, setScheduledDate] = useState(() => istDateString(SCHEDULE_SLOTS.some(slot => isSlotBookable(istDateString(0), slot)) ? 0 : 1));
      const [scheduledTimeSlot, setScheduledTimeSlot] = useState(() => { const d = istDateString(SCHEDULE_SLOTS.some(slot => isSlotBookable(istDateString(0), slot)) ? 0 : 1); return SCHEDULE_SLOTS.find(slot => isSlotBookable(d, slot)) || SCHEDULE_SLOTS[0]; });
      const [goodsCategory, setGoodsCategory] = useState('House Furniture & Appliances');
      const [isFragile, setIsFragile] = useState(false);
      const [goodsNotes, setGoodsNotes] = useState('');

      const [estimates, setEstimates] = useState([]);
      const [routeMetrics, setRouteMetrics] = useState({ distanceKm: 8.5, durationMin: 26, isDegraded: false, routeProvider: null });

      // Active Trip State & History
      const [activeTrip, setActiveTrip] = useState(null);
      const [tripHistory, setTripHistory] = useState([]);
      const [nearbyVehiclesCount, setNearbyVehiclesCount] = useState(null);
      const [showSupportModal, setShowSupportModal] = useState(false);
      const [supportTicketNotice, setSupportTicketNotice] = useState('');

      // Wallet Balance State
      const [walletBalance, setWalletBalance] = useState(0);
      const [walletMsg, setWalletMsg] = useState('');
      const bookingKeyRef = useRef(null);
      const [walletInfo, setWalletInfo] = useState(null); // { gateway, topUpAvailable, limits, transactions }
      const [walletBusy, setWalletBusy] = useState(false);
      const [customTopUp, setCustomTopUp] = useState('');
      const [copiedCode, setCopiedCode] = useState('');

      // Parcels other people are sending to this customer's phone number
      const [incomingDeliveries, setIncomingDeliveries] = useState([]);
      const [incomingLoading, setIncomingLoading] = useState(false);
      const [incomingError, setIncomingError] = useState('');

      // Saved Addresses State
      // Saved addresses are stored on the customer's account (no example entries).
      const [savedAddresses, setSavedAddresses] = useState([]);
      const [newAddrLabel, setNewAddrLabel] = useState('');
      const [newAddrText, setNewAddrText] = useState('');
      const [newAddrResults, setNewAddrResults] = useState([]);
      const [newAddrPick, setNewAddrPick] = useState(null); // { address, lat, lng } chosen from search
      const [addrMsg, setAddrMsg] = useState('');

      // Support tickets the customer has raised
      const [myTickets, setMyTickets] = useState([]);
      const [ticketsLoading, setTicketsLoading] = useState(false);
      const [ticketForm, setTicketForm] = useState({ category: 'Delivery issue', subject: '', tripId: '' });
      const [ticketMsg, setTicketMsg] = useState('');
      const [callbackBusy, setCallbackBusy] = useState(false);
      const [callbackMsg, setCallbackMsg] = useState('');

      // Profile editing
      const [isEditingProfile, setIsEditingProfile] = useState(false);
      const [profileForm, setProfileForm] = useState({ name: '', email: '', city: '' });
      const [profileMsg, setProfileMsg] = useState('');
      const [settingsMsg, setSettingsMsg] = useState('');

      // Notification Toggles
      const [notifSms, setNotifSms] = useState(true);
      const [notifWhatsapp, setNotifWhatsapp] = useState(true);

      // Dispatch Searching Radar & Invoice Modal States
      const [isDispatching, setIsDispatching] = useState(false);
      const [invoiceTrip, setInvoiceTrip] = useState(null);

      // Active Business Advertisements Feed
      const [activeAds, setActiveAds] = useState([]);

      useEffect(() => {
        fetch('/api/advertisements/active')
          .then(r => r.json())
          .then(d => { if (d && d.success) setActiveAds(d.advertisements || []); })
          .catch(() => {});
      }, []);

      function handleAdClick(ad) {
        fetch('/api/advertisements/click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ adId: ad.id })
        }).catch(() => {});
        if (ad.actionUrl && ad.actionUrl.startsWith('tel:')) {
          window.location.href = ad.actionUrl;
        } else if (ad.actionUrl) {
          window.open(ad.actionUrl, '_blank');
        }
      }

      // Live In-App Driver Chat & Call Modal States
      const [showChatModal, setShowChatModal] = useState(false);
      const [showCallModal, setShowCallModal] = useState(false);
      const [chatMessages, setChatMessages] = useState([]);
      const [newChatMessage, setNewChatMessage] = useState('');

      // Device GPS state. Accuracy is always the value reported by the browser.
      const [gpsAccuracy, setGpsAccuracy] = useState(null);
      const [isRefiningGps, setIsRefiningGps] = useState(false);
      const [gpsError, setGpsError] = useState('');

      // Automated AI Care Agent States & Handler
      const [showAiChatModal, setShowAiChatModal] = useState(false);
      const [aiChatMessages, setAiChatMessages] = useState([
        { sender: 'bot', text: 'Hi! I am Vaayu AI Assistant 🤖. How can I help you with your booking today?' }
      ]);
      const [aiChatInput, setAiChatInput] = useState('');

      async function handleSendAiChat(queryText = null) {
        const textToSend = queryText || aiChatInput;
        if (!textToSend || !textToSend.trim()) return;

        const newMsgs = [...aiChatMessages, { sender: 'user', text: textToSend }];
        setAiChatMessages(newMsgs);
        setAiChatInput('');

        try {
          const res = await fetch('/api/support/ai-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: textToSend,
              customerName: currentUser ? currentUser.name : senderName,
              customerPhone: currentUser ? currentUser.phone : senderPhone
            })
          });
          const data = await res.json();
          if (data.success) {
            setAiChatMessages([...newMsgs, { sender: 'bot', text: data.reply, escalated: data.escalated }]);
          }
        } catch(e) {
          setAiChatMessages([...newMsgs, { sender: 'bot', text: '🤖 Vaayu AI Agent is online. Type "agent" to connect to a human.' }]);
        }
      }

      async function fetchMyTickets() {
        setTicketsLoading(true);
        try {
          const res = await fetch('/api/support/tickets');
          const data = await res.json();
          if (res.ok && data.success) setMyTickets(data.tickets || []);
        } catch (e) {} finally { setTicketsLoading(false); }
      }

      // No public support number yet: the request goes to the admin panel and the team calls back.
      async function handleRequestCallback(tripId) {
        if (callbackBusy) return;
        setCallbackBusy(true); setCallbackMsg('');
        try {
          const res = await fetch('/api/support/callback-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tripId: tripId || null }) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not send the request.');
          setCallbackMsg(data.alreadyRequested ? 'You already asked for a call back. Our team will call you on your registered number.' : 'Request sent. Our team will call you on your registered number.');
          fetchMyTickets();
        } catch (e) { setCallbackMsg(e.message || 'Could not send the request. Please try again.'); }
        finally { setCallbackBusy(false); }
      }

      async function handleRaiseTicket(e) {
        e.preventDefault();
        setTicketMsg('');
        const subject = ticketForm.subject.trim();
        if (subject.length < 5) { setTicketMsg('Describe the problem in a few words.'); return; }
        try {
          const res = await fetch('/api/support/tickets/create', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ category: ticketForm.category, subject: subject.slice(0, 200), tripId: ticketForm.tripId || null })
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : (data.error?.message || data.message || 'Could not raise the ticket.'));
          setTicketForm({ category: ticketForm.category, subject: '', tripId: '' });
          setTicketMsg(`Ticket raised. Our team will reply here.`);
          fetchMyTickets();
        } catch (err) { setTicketMsg(err.message); }
      }

      async function fetchSavedAddresses() {
        try {
          const res = await fetch('/api/customer/addresses');
          const data = await res.json();
          if (res.ok && data.success) setSavedAddresses(data.addresses || []);
        } catch (e) {}
      }

      async function handleDeleteSavedAddress(id) {
        setAddrMsg('');
        try {
          const res = await fetch('/api/customer/addresses/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not delete the address.');
          setSavedAddresses(data.addresses || []);
        } catch (e) { setAddrMsg(e.message); }
      }

      function applyPreferences(profile) {
        const prefs = (profile && profile.preferences) || {};
        if (prefs.language) { languageSavedRef.current = prefs.language; setSelectedLanguage(prefs.language); if (window.VaayuI18n) window.VaayuI18n.set(prefs.language); }
        if (typeof prefs.notifySms === 'boolean') setNotifSms(prefs.notifySms);
        if (typeof prefs.notifyWhatsapp === 'boolean') setNotifWhatsapp(prefs.notifyWhatsapp);
      }

      // Saves one settings change to the account; on failure the previous value is put back.
      async function savePreference(key, value, revert) {
        setSettingsMsg('');
        try {
          const res = await fetch('/api/customer/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferences: { [key]: value } }) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save the setting.');
          setCurrentUser(prev => ({ ...prev, preferences: data.profile.preferences }));
          setSettingsMsg('Saved.');
        } catch (e) { revert(); setSettingsMsg(e.message || 'Could not save the setting.'); }
      }

      // A language picked anywhere (top bar or Settings) shows at once, and is saved to the account when signed in.
      useEffect(() => {
        const on = (e) => {
          const code = e.detail;
          setSelectedLanguage(code);
          if (currentUser && languageSavedRef.current !== code) {
            const prev = languageSavedRef.current;
            languageSavedRef.current = code;
            savePreference('language', code, () => { languageSavedRef.current = prev; });
          }
        };
        window.addEventListener('vaayu-language', on);
        return () => window.removeEventListener('vaayu-language', on);
      }, [currentUser]);

      async function handleSaveProfile(e) {
        e.preventDefault();
        setProfileMsg('');
        const body = { name: profileForm.name.trim(), city: profileForm.city.trim(), email: profileForm.email.trim() };
        if (!body.name) { setProfileMsg('Enter your name.'); return; }
        try {
          const res = await fetch('/api/customer/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save your profile.');
          setCurrentUser(prev => ({ ...prev, ...data.profile, walletBalance: prev.walletBalance }));
          setSenderName(data.profile.name);
          setIsEditingProfile(false);
          setProfileMsg('Profile saved.');
        } catch (e2) { setProfileMsg(e2.message); }
      }

      // Fetch Chat Messages Handler
      async function fetchChatMessages(tripId) {
        try {
          const tid = tripId || activeTrip?.id;
          if (!tid) { setChatMessages([]); return; }
          const res = await fetch(`/api/chat/messages?tripId=${tid}`);
          const data = await res.json();
          if (data.success) {
            setChatMessages(data.messages);
          }
        } catch(e) {}
      }

      // Send Chat Message Handler
      async function handleSendChatMessage(textOverride) {
        const textToSend = textOverride || newChatMessage;
        if (!textToSend || !textToSend.trim()) return;
        const tid = activeTrip?.id;
        if (!tid) return;
        try {
          const res = await fetch('/api/chat/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tripId: tid,
              senderRole: 'CUSTOMER',
              senderName: currentUser ? currentUser.name : 'Customer',
              messageText: textToSend.trim()
            })
          });
          const data = await res.json();
          if (data.success) {
            setNewChatMessage('');
            fetchChatMessages(tid);
            setTimeout(() => fetchChatMessages(tid), 1600);
          }
        } catch(e) {}
      }



      // Send OTP Handler
      async function handleSendOtp(e) {
        if (e) e.preventDefault();
        setAuthError('');
        setIsLoading(true);
        const phoneToUse = authTab === 'SIGNUP' ? signupPhone : loginPhone;
        
        const loginByEmail = authTab === 'LOGIN' && String(phoneToUse || '').includes('@');
        if (loginByEmail ? !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(phoneToUse.trim()) : (!phoneToUse || phoneToUse.replace(/\D/g, '').length < 10)) {
          setAuthError(authTab === 'LOGIN' ? 'Enter your mobile number or the email on your account.' : 'Please enter a valid 10-digit mobile number.');
          setIsLoading(false);
          return;
        }

        if (authTab === 'SIGNUP' && (!signupName || signupName.trim().length < 2)) {
          setAuthError('Please enter your full name.');
          setIsLoading(false);
          return;
        }

        try {
          const res = await fetch('/api/auth/send-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(loginByEmail ? { identifier: phoneToUse.trim() } : { phone: phoneToUse }),
              isSignUp: authTab === 'SIGNUP',
              name: signupName,
              email: (authTab === 'SIGNUP' ? signupEmail : loginEmail) || undefined
            })
          });
          const data = await res.json();
          if (data.success) {
            setActiveOtp(data.otp);
            setOtpMsg(data.message);
            setOtpSentTo(data.maskedEmail || '');
            setNeedsEmail(false);
            setAuthStep('OTP');
            setOtpCode('');
            setOtpTimer(30);
          } else {
            if (data.code === 'EMAIL_REQUIRED' || data.code === 'INVALID_EMAIL') setNeedsEmail(true);
            setAuthError(typeof data.error === 'string' ? data.error : (data.error?.message || 'Failed to send OTP.'));
          }
        } catch (err) {
          setAuthError('Failed to send OTP. Please check backend connection.');
        } finally {
          setIsLoading(false);
        }
      }

      // Verify OTP Handler
      async function handleVerifyOtp(e) {
        if (e) e.preventDefault();
        setAuthError('');
        if (!otpCode || otpCode.trim().length < 4 || otpCode.trim().length > 6) {
          setAuthError('Please enter the 6-digit OTP code.');
          return;
        }
        setIsLoading(true);
        const phoneToUse = authTab === 'SIGNUP' ? signupPhone : loginPhone;

        try {
          const res = await fetch('/api/auth/verify-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(authTab === 'LOGIN' && String(phoneToUse || '').includes('@') ? { identifier: phoneToUse.trim() } : { phone: phoneToUse }),
              otp: otpCode,
              isSignUp: authTab === 'SIGNUP',
              name: signupName,
              email: signupEmail,
              city: signupCity
            })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            vaayuCustomerToken = data.token;
            sessionStorage.setItem('vaayu_customer_token', data.token);
            setCurrentUser(data.user);
            setSenderName(data.user.name);
            setSenderPhone(data.user.phone.replace('+91 ', ''));
            setWalletBalance(Number(data.user.walletBalance) || 0);
            setAuthStep('PHONE');
            fetchHistory();
          } else {
            setAuthError(typeof data.error === 'string' ? data.error : (data.error?.message || 'Invalid OTP PIN.'));
          }
        } catch (err) {
          setAuthError('OTP Verification error occurred.');
        } finally {
          setIsLoading(false);
        }
      }

      function handleLogout() {
        vaayuCustomerToken = null;
        sessionStorage.removeItem('vaayu_customer_token');
        sessionStorage.removeItem('vaayu_merchant_token');
        setCurrentUser(null);
        setShowAuth(false);
        setActiveTrip(null);
        setAuthError('');
        setIsSidebarOpen(false);
        setBookingStep('HOME');
      }

      // One customer app: personal and business profiles on the same verified phone number.
      const [businessProfile, setBusinessProfile] = useState(null);
      const [profileSwitchError, setProfileSwitchError] = useState('');
      const [isSwitchingProfile, setIsSwitchingProfile] = useState(false);
      useEffect(() => {
        if (!currentUser || !currentUser.id || !vaayuCustomerToken) { setBusinessProfile(null); return; }
        let cancelled = false;
        fetch('/api/auth/profiles').then(r => r.json()).then(d => {
          if (cancelled || !d || !d.success) return;
          const business = (d.profiles || []).find(p => p.profile === 'BUSINESS') || null;
          setBusinessProfile(business);
          // Arrived from the business screens without a session: go back there after signing in.
          let wantsBusiness = false;
          try { wantsBusiness = new URLSearchParams(window.location.search).get('profile') === 'business'; } catch (_) {}
          if (wantsBusiness) openBusinessProfile(business);
        }).catch(() => {});
        return () => { cancelled = true; };
      }, [currentUser && currentUser.id]);

      async function openBusinessProfile(business = businessProfile) {
        setProfileSwitchError('');
        if (!business || !business.available) {
          // No business on this number yet: the business screens open on the registration form.
          window.location.href = '/merchant?register=1';
          return;
        }
        setIsSwitchingProfile(true);
        document.documentElement.classList.add('v2-leaving'); // fade the page while the switch is made
        try {
          const res = await fetch('/api/auth/switch-profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: 'BUSINESS' }) });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not open your business profile.');
          sessionStorage.setItem('vaayu_merchant_token', data.token);
          window.location.href = '/merchant';
        } catch (err) {
          document.documentElement.classList.remove('v2-leaving');
          setProfileSwitchError(err.message || 'Could not open your business profile.');
        } finally {
          setIsSwitchingProfile(false);
        }
      }

      // Fetch Trip History
      async function fetchHistory() {
        try {
          const res = await fetch('/api/trips/history');
          const data = await res.json();
          if (data.success) {
            setTripHistory(data.trips);
          }
        } catch (e) {}
      }

      useEffect(() => {
        let cancelled = false;
        const token = sessionStorage.getItem('vaayu_customer_token');
        if (!token) return () => { cancelled = true; };
        vaayuCustomerToken = token;
        fetch('/api/customer/profile').then(async response => {
          const data = await response.json();
          if (!response.ok || !data.success || !data.profile) throw new Error(data.error || 'Session expired');
          if (cancelled) return;
          setCurrentUser(data.profile);
          setSenderName(data.profile.name || 'Customer');
          setSenderPhone(String(data.profile.phone || '').replace(/\D/g, '').slice(-10));
          setWalletBalance(Number(data.profile.walletBalance) || 0);
          fetchHistory();
        }).catch(() => {
          if (!cancelled) {
            vaayuCustomerToken = null;
            sessionStorage.removeItem('vaayu_customer_token');
          }
        });
        return () => { cancelled = true; };
      }, []);

      // Account data that follows the customer: saved addresses and settings.
      useEffect(() => {
        if (!currentUser || !currentUser.id || !vaayuCustomerToken) return;
        fetchSavedAddresses();
        fetch('/api/customer/profile').then(r => r.json()).then(d => { if (d && d.success && d.profile) { applyPreferences(d.profile); setCurrentUser(prev => prev ? { ...prev, email: d.profile.email, city: d.profile.city, preferences: d.profile.preferences } : prev); } }).catch(() => {});
      }, [currentUser && currentUser.id]);

      useEffect(() => {
        if (!currentUser || !vaayuCustomerToken) return;
        let cancelled = false;
        let ws = null;
        let reconnectTimer = null;
        const activeId = activeTrip?.id;
        const isTerminal = !activeTrip || ['DELIVERED', 'COMPLETED', 'CANCELLED', 'FAILED'].includes(activeTrip.status);

        const refreshTrip = async () => {
          if (!activeId || isTerminal) return;
          try {
            const response = await fetch(`/api/trips/${encodeURIComponent(activeId)}`);
            const data = await response.json();
            if (!cancelled && response.ok && data.success && data.trip) {
              setActiveTrip(data.trip);
              setTripHistory(items => items.map(item => item.id === data.trip.id ? data.trip : item));
            }
          } catch (_) {}
        };

        const connectWs = () => {
          if (cancelled || !vaayuCustomerToken) return;
          try {
            const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws?token=${encodeURIComponent(vaayuCustomerToken)}`);
            ws.onopen = () => {
              if (cancelled) return;
              try {
                ws.send(JSON.stringify({ action: 'join', room: `customer:${currentUser.id}` }));
                if (activeId) ws.send(JSON.stringify({ action: 'join', room: `trip:${activeId}` }));
              } catch (_) {}
            };
            ws.onmessage = (event) => {
              try {
                const msg = JSON.parse(event.data);
                if (msg.event === 'LIVE_TRIP_LOCATION' && msg.data && activeId && msg.data.tripId === activeId) {
                  setActiveTrip(prev => prev && prev.id === activeId
                    ? { ...prev, driver: { ...(prev.driver || {}), currentLat: msg.data.lat, currentLng: msg.data.lng } }
                    : prev);
                } else if (msg.event === 'delivery:state_changed' || msg.event === 'trip_cancelled') {
                  refreshTrip();
                  fetchHistory();
                }
              } catch (_) {}
            };
            ws.onclose = () => {
              if (!cancelled) reconnectTimer = window.setTimeout(connectWs, 4000);
            };
          } catch (_) {}
        };
        connectWs();

        const timer = !isTerminal ? window.setInterval(refreshTrip, 5000) : null;
        return () => {
          cancelled = true;
          if (timer) window.clearInterval(timer);
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          if (ws) try { ws.close(); } catch (_) {}
        };
      }, [currentUser?.id, activeTrip?.id, activeTrip?.status]);

      // Fuzzy & Distance-Aware Autocomplete Search with Ultra-Fast Response
      const searchPickupTimer = useRef(null);
      const searchDropTimer = useRef(null);

      function searchPickupAddress(query) {
        setPickupAddress(query);
        setPickupCoordinatesConfirmed(false);
        setGpsAccuracy(null);
        setGpsError('');
        if (!query || !query.trim()) {
          setPickupSearchResults([]);
          return;
        }

        if (searchPickupTimer.current) clearTimeout(searchPickupTimer.current);

        searchPickupTimer.current = setTimeout(async () => {
          try {
            const res = await fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(query.trim())}&refLat=${pickupCoords.lat}&refLng=${pickupCoords.lng}`);
            const data = await res.json();
            if (data.success) setPickupSearchResults(data.results);
          } catch (e) {}
        }, 300);
      }

      async function selectPickupResult(item0) {
        const item = await window.vaayuPlace(item0, pickupCoords);
        if (!item) return;
        setPickupCoords({ lat: item.lat, lng: item.lng });
        setPickupAddress(item.name);
        setPickupCoordinatesConfirmed(!item.requiresPinConfirmation);
        setGpsAccuracy(null);
        setGpsError(item.requiresPinConfirmation
          ? 'This address is approximate. Move the pickup pin to the exact entrance before booking.'
          : '');
        setPickupSearchResults([]);
      }

      function searchDropAddress(query) {
        setDropAddress(query);
        if (!query || !query.trim()) {
          setDropSearchResults([]);
          return;
        }

        if (searchDropTimer.current) clearTimeout(searchDropTimer.current);

        searchDropTimer.current = setTimeout(async () => {
          try {
            const res = await fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(query.trim())}&refLat=${pickupCoords.lat}&refLng=${pickupCoords.lng}`);
            const data = await res.json();
            if (data.success) setDropSearchResults(data.results);
          } catch (e) {}
        }, 300);
      }

      async function selectDropResult(item0) {
        const item = await window.vaayuPlace(item0, pickupCoords);
        if (!item) return;
        setDropCoords({ lat: item.lat, lng: item.lng });
        setDropAddress(item.name);
        setDropSearchResults([]);
      }

      async function reverseGeocode(lat, lng, target) {
        try {
          const res = await fetch(`/api/geocoding/reverse?lat=${lat}&lng=${lng}`);
          const data = await res.json();
          if (data.success) {
            if (target === 'PICKUP') setPickupAddress(data.address);
            if (target === 'DROP') setDropAddress(data.address);
            return data.address;
          }
        } catch (e) {}
        return null;
      }

      function handleUseCurrentGPS() {
        setGpsAccuracy(null);
        if (!window.isSecureContext) {
          setGpsError('Phone GPS requires a secure HTTPS page. Search for and select your pickup address instead.');
          return;
        }
        if (!navigator.geolocation) {
          setGpsError('This browser does not provide device location. Search for and select your pickup address instead.');
          return;
        }

        setGpsError('');
        setIsRefiningGps(true);
        let samples = [];
        let watchId = null;

        const finishLocation = (bestLat, bestLng, rawAcc) => {
          if (watchId !== null) navigator.geolocation.clearWatch(watchId);
          setIsRefiningGps(false);
          
          setGpsError('');
          setGpsAccuracy(Math.round(rawAcc * 10) / 10);
          setPickupCoords({ lat: bestLat, lng: bestLng });
          setPickupCoordinatesConfirmed(true);
          setPickupAddress('Current location');
          reverseGeocode(bestLat, bestLng, 'PICKUP');
          if (mapInstance.current) mapInstance.current.setView([bestLat, bestLng], 17);
        };

        const timeoutTimer = setTimeout(() => {
          if (samples.length > 0) {
            samples.sort((a, b) => a.acc - b.acc);
            const best = samples[0];
            finishLocation(best.lat, best.lng, best.acc);
          } else {
            setIsRefiningGps(false);
            setGpsError('Could not get a GPS fix. Check the phone location setting and browser permission, then retry or select an address.');
          }
        }, 9000);

        watchId = navigator.geolocation.watchPosition(
          pos => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            const acc = Number(pos.coords.accuracy);
            if (!Number.isFinite(acc) || acc <= 0) return;
            
            samples.push({ lat, lng, acc });

            // Lock immediately if high precision sample <= 10m or after 3 samples
            if (acc <= 10.0 || samples.length >= 3) {
              clearTimeout(timeoutTimer);
              let totalWeight = 0;
              let weightedLat = 0;
              let weightedLng = 0;
              samples.forEach(s => {
                const weight = 1 / Math.max(0.5, s.acc);
                totalWeight += weight;
                weightedLat += s.lat * weight;
                weightedLng += s.lng * weight;
              });
              const finalLat = weightedLat / totalWeight;
              const finalLng = weightedLng / totalWeight;
              const minAcc = Math.min(...samples.map(s => s.acc));

              finishLocation(finalLat, finalLng, minAcc);
            }
          },
          err => {
            clearTimeout(timeoutTimer);
            if (watchId !== null) navigator.geolocation.clearWatch(watchId);
            setIsRefiningGps(false);
            const reason = err.code === 1
              ? 'Location permission was denied. Allow location for this site in the phone browser settings, then retry.'
              : err.code === 2
                ? 'The phone could not determine its location. Check that device location is enabled, then retry.'
                : 'Getting the phone location timed out. Retry outdoors or select an address.';
            setGpsError(reason);
          },
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
        );
      }

      function handleSwapLocations() {
        const tempAddr = pickupAddress;
        const tempCoords = pickupCoords;
        setPickupAddress(dropAddress);
        setPickupCoords(dropCoords);
        setPickupCoordinatesConfirmed(Boolean(dropAddress.trim()));
        setDropAddress(tempAddr);
        setDropCoords(tempCoords);
        setPickupSearchResults([]);
        setDropSearchResults([]);
      }

      // Fetch Dynamic Route & Estimates
      async function fetchFareEstimates() {
        try {
          const res = await fetch('/api/trips/estimate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pickupLat: pickupCoords.lat,
              pickupLng: pickupCoords.lng,
              dropLat: dropCoords.lat,
              dropLng: dropCoords.lng,
              intermediateStops: intermediateStops.map(s => ({ address: s.address, lat: s.lat, lng: s.lng, type: s.type || 'DROP', ...(s.contactPhone ? { contactPhone: s.contactPhone } : {}) })),
              helperCount,
              extraDropsCount,
              waitingTimeMinutes,
              isOutstation: bookingMode === 'OUTSTATION'
            })
          });
          const data = await res.json();
          if (data.success) {
            setEstimates(data.estimates);
            setRouteMetrics({ distanceKm: data.distanceKm, durationMin: data.durationMin, isDegraded: Boolean(data.isDegraded), routeProvider: data.routeProvider || null });
            updateMapPolyline(data.routePoints, data.isDegraded);
          }
        } catch (e) {}
      }

      // Handle Booking Creation
      async function handleCreateBooking() {
        if (isDispatching) return;
        if (!pickupCoordinatesConfirmed) {
          alert('Choose a pickup address from the suggestions or use device GPS before continuing. The map starting point is only a search anchor.');
          return;
        }
        if (dispatchMode === 'SCHEDULED' && !isSlotBookable(scheduledDate, scheduledTimeSlot)) {
          alert('That time slot is no longer available. Choose a slot at least 45 minutes from now (up to 7 days ahead), or book now.');
          return;
        }
        const selectedEst = estimates.find(e => e.vehicleId === selectedVehicle) || estimates[0];
        const totalPayable = (selectedEst ? selectedEst.totalFare : 0) + driverTip;

        if (paymentMethod === 'WALLET' && walletBalance < totalPayable) {
          alert(`⚠️ Insufficient Wallet Balance!\n\nYour Vaayu Wallet balance is ₹${walletBalance}, but total payable trip amount is ₹${totalPayable}.\n\nPlease top up your wallet by ₹${totalPayable - walletBalance} or switch to UPI / Cash.`);
          return;
        }

        setIsDispatching(true);
        // One key per booking: a retry after a network error is recognised and never books twice.
        if (!bookingKeyRef.current) bookingKeyRef.current = `web_book_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        try {
          const res = await fetch('/api/trips/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              vehicleId: selectedVehicle,
              pickupAddress: pickupAddress || 'Pickup Location',
              pickupLat: pickupCoords.lat,
              pickupLng: pickupCoords.lng,
              dropAddress: dropAddress || 'Drop Location',
              dropLat: dropCoords.lat,
              dropLng: dropCoords.lng,
              intermediateStops: intermediateStops.map(s => ({ address: s.address, lat: s.lat, lng: s.lng, type: s.type || 'DROP', ...(s.contactPhone ? { contactPhone: s.contactPhone } : {}) })),
              senderName,
              senderPhone,
              receiverName,
              receiverPhone,
              helperCount,
              extraDropsCount,
              waitingTimeMinutes,
              driverTip,
              paymentMethod,
              isOutstation: bookingMode === 'OUTSTATION',
              goodsCategory,
              isFragile,
              goodsNotes,
              dispatchMode,
              ...(dispatchMode === 'SCHEDULED' ? { scheduledDate, scheduledTimeSlot } : {}),
              idempotencyKey: bookingKeyRef.current
            })
          });
          const data = await res.json();
          // A definite answer from the server (success or refusal) ends this attempt; only a lost response keeps the key.
          bookingKeyRef.current = null;
          if (!res.ok || !data.success || !data.trip) throw new Error(typeof data.error === 'string' ? data.error : (data.error?.message || 'Booking could not be confirmed.'));
          if (mapInstance.current) {
            try { mapInstance.current.remove(); } catch(e) {}
            mapInstance.current = null;
          }
          setActiveTrip(data.trip);
          setTripHistory(prev => [data.trip, ...prev.filter(trip => trip.id !== data.trip.id)]);
          if (paymentMethod === 'WALLET') fetchWallet();
        } catch (e) {
          alert(e.message || 'Booking failed. Please try again.');
        } finally {
          setIsDispatching(false);
        }
      }

      // A customer may cancel until the driver has started heading to pickup (the server enforces the same rule).
      const CUSTOMER_CANCELLABLE = ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED'];
      const STATUS_LABELS = {
        CREATED: 'Booked', SEARCHING_DRIVER: 'Finding driver', DRIVER_ASSIGNED: 'Driver found', DRIVER_ACCEPTED: 'Driver accepted',
        DRIVER_ARRIVING: 'Driver on the way', DRIVER_AT_PICKUP: 'Driver at pickup', PICKUP_CONFIRMED: 'Picked up', IN_TRANSIT: 'On the way',
        DRIVER_AT_DROPOFF: 'At drop', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', FAILED: 'Not delivered'
      };
      function isScheduledHold(t) { return Boolean(t && t.dispatchMode === 'SCHEDULED' && t.status === 'CREATED'); }
      function statusLabel(t) { return isScheduledHold(t) ? 'Scheduled' : (STATUS_LABELS[t.status] || t.status); }
      function statusClasses(t) {
        if (isScheduledHold(t)) return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
        if (t.status === 'DELIVERED') return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
        if (t.status === 'CANCELLED' || t.status === 'FAILED') return 'bg-rose-500/20 text-rose-400 border-rose-500/30';
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
      }
      function formatSlotTime(iso) {
        if (!iso) return '';
        try { return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch (_) { return iso; }
      }

      const [cancellingId, setCancellingId] = useState(null);
      async function handleCancelTrip(trip) {
        if (!trip || !CUSTOMER_CANCELLABLE.includes(trip.status) || cancellingId) return;
        const reason = window.prompt(`Cancel booking ${trip.id}?\n\nReason (optional):`, '');
        if (reason === null) return; // dismissed
        setCancellingId(trip.id);
        try {
          const res = await fetch('/api/orders/transition', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: trip.id, nextState: 'CANCELLED', reason: reason.trim() || 'Cancelled by customer', idempotencyKey: `web_cancel_${trip.id}` })
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : (data.error?.message || 'This booking could not be cancelled.'));
          const fresh = await fetch(`/api/trips/${encodeURIComponent(trip.id)}`).then(r => r.json()).catch(() => null);
          const updated = fresh && fresh.success && fresh.trip ? fresh.trip : { ...trip, status: 'CANCELLED' };
          setTripHistory(items => items.map(item => item.id === updated.id ? updated : item));
          setActiveTrip(current => current && current.id === updated.id ? updated : current);
          const paidByWallet = String(trip.paymentInfo?.paymentMethod || trip.paymentMethod || '').toUpperCase() === 'WALLET' || trip.paymentInfo?.provider === 'VAAYU_WALLET';
          if (paidByWallet) { fetchWallet(); alert(`Booking cancelled. ₹${trip.totalFare} has been returned to your Vaayu wallet.`); }
          else alert('Booking cancelled.');
        } catch (e) {
          alert(e.message || 'This booking could not be cancelled.');
        } finally {
          setCancellingId(null);
        }
      }

      // Starts a new booking with the same places, vehicle, receiver and goods as an earlier one.
      function handleBookAgain(t) {
        setActiveTrip(null);
        setPickupAddress(t.pickupAddress || '');
        setPickupCoords({ lat: Number(t.pickupLat), lng: Number(t.pickupLng) });
        setPickupCoordinatesConfirmed(Number.isFinite(Number(t.pickupLat)) && Number.isFinite(Number(t.pickupLng)));
        setDropAddress(t.dropAddress || '');
        setDropCoords({ lat: Number(t.dropLat), lng: Number(t.dropLng) });
        setIntermediateStops((t.intermediateStops || []).map((s, i) => ({ id: Date.now() + i, address: s.address || '', lat: Number(s.lat), lng: Number(s.lng), type: s.type || 'DROP', contactPhone: s.contactPhone || '', searchResults: [] })));
        if (t.vehicleId) setSelectedVehicle(t.vehicleId);
        setReceiverName(t.receiverName || '');
        setReceiverPhone(t.receiverPhone || '');
        if (t.goodsCategory) setGoodsCategory(t.goodsCategory);
        setIsFragile(Boolean(t.isFragile));
        setGoodsNotes(t.goodsNotes || '');
        setDispatchMode('NOW');
        bookingKeyRef.current = null;
        setCurrentView('BOOKING');
        setBookingStep('LOCATION');
      }

      // Shows only the last 4 digits of a phone number.
      function maskPhone(phone) {
        const digits = String(phone || '').replace(/\D/g, '');
        return digits.length >= 4 ? `•••••• ${digits.slice(-4)}` : '';
      }

      function handleCopyCode(label, code) {
        if (!code) return;
        navigator.clipboard.writeText(String(code));
        setCopiedCode(label);
        setTimeout(() => setCopiedCode(''), 2000);
      }

      // The receiver gets their own delivery code by signing in with their phone number,
      // so the share message carries the tracking link, never a code.
      function handleShareWhatsApp() {
        if (!activeTrip) return;
        const driver = activeTrip.driver || {};
        const trackUrl = activeTrip.trackingToken ? `${window.location.origin}/public-track.html?token=${encodeURIComponent(activeTrip.trackingToken)}` : null;
        const name = activeTrip.receiverName || receiverName;
        const lines = [
          `Hi${name ? ` ${name}` : ''}, a Vaayu ${activeTrip.vehicleName || 'delivery vehicle'}${driver.vehicleNumber ? ` (${driver.vehicleNumber})` : ''} is bringing you a parcel.`,
          trackUrl ? `Track it live: ${trackUrl}` : null,
          `To get your delivery code, sign in to Vaayu with this phone number and open "Parcels for me". Give the code to the driver only when the parcel is in your hands.`
        ].filter(Boolean);
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
      }

      // Wallet balance and history, read from the ledger.
      async function fetchWallet() {
        try {
          const response = await fetch('/api/customer/wallet?limit=30');
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error?.message || 'Could not load the wallet.');
          setWalletInfo(result.wallet);
          setWalletBalance(Number(result.wallet.balance) || 0);
        } catch (error) {
          setWalletMsg(error.message || 'Could not load the wallet.');
        }
      }

      // Add money to the wallet. One key per click, so a double click or a retry is applied once.
      async function handleAddWalletMoney(amount) {
        const addVal = Number(amount);
        if (!Number.isFinite(addVal) || addVal <= 0 || !currentUser || walletBusy) return;
        setWalletBusy(true);
        const idempotencyKey = `web_${currentUser.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`.replace(/[^\w:.-]/g, '_').slice(0, 120);
        try {
          const response = await fetch('/api/customer/wallet/top-up', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': idempotencyKey },
            body: JSON.stringify({ amount: addVal, idempotencyKey })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error?.message || 'Top-up failed.');
          setWalletBalance(Number(result.balance) || 0);
          setWalletMsg(`₹${Number(result.amount).toLocaleString('en-IN')} added. Balance ₹${Number(result.balance).toLocaleString('en-IN')}.`);
          setCustomTopUp('');
          fetchWallet();
          setTimeout(() => setWalletMsg(''), 4000);
        } catch (error) {
          setWalletMsg(error.message || 'Top-up failed.');
          setTimeout(() => setWalletMsg(''), 6000);
        } finally {
          setWalletBusy(false);
        }
      }

      async function fetchIncomingDeliveries() {
        setIncomingLoading(true);
        setIncomingError('');
        try {
          const response = await fetch('/api/customer/incoming-deliveries?status=ALL');
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error?.message || 'Could not load parcels.');
          setIncomingDeliveries(result.deliveries || []);
        } catch (error) {
          setIncomingError(error.message || 'Could not load parcels.');
        } finally {
          setIncomingLoading(false);
        }
      }

      useEffect(() => {
        if (!currentUser) return;
        if (currentView === 'WALLET') fetchWallet();
        if (currentView === 'INCOMING') fetchIncomingDeliveries();
        if (currentView === 'SUPPORT') { fetchMyTickets(); if (tripHistory.length === 0) fetchHistory(); }
      }, [currentView, currentUser]);

      // Add Saved Address
      function searchNewAddress(query) {
        setNewAddrText(query);
        setNewAddrPick(null);
        if (!query || query.trim().length < 2) { setNewAddrResults([]); return; }
        fetch(`/api/geocoding/search?suggest=1&q=${encodeURIComponent(query.trim())}&refLat=${pickupCoords.lat}&refLng=${pickupCoords.lng}`)
          .then(res => res.json())
          .then(data => { if (data.success) setNewAddrResults(data.results || []); })
          .catch(() => {});
      }

      async function saveAddress(label, address, lat, lng) {
        const res = await fetch('/api/customer/addresses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label, address, lat, lng }) });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save the address.');
        setSavedAddresses(data.addresses || []);
        return data.address;
      }

      async function handleAddSavedAddress(e) {
        e.preventDefault();
        setAddrMsg('');
        if (!newAddrLabel.trim()) { setAddrMsg('Give the address a name, e.g. Home or Shop.'); return; }
        if (!newAddrPick) { setAddrMsg('Search for the address and choose it from the list so its map location is known.'); return; }
        try {
          await saveAddress(newAddrLabel.trim(), newAddrPick.address, newAddrPick.lat, newAddrPick.lng);
          setNewAddrLabel(''); setNewAddrText(''); setNewAddrPick(null); setNewAddrResults([]);
          setAddrMsg('Address saved.');
        } catch (err) { setAddrMsg(err.message); }
      }

      // Saves the pickup or drop currently chosen on the booking screen.
      async function handleSaveCurrentPlace(which) {
        const isPickup = which === 'PICKUP';
        const address = isPickup ? pickupAddress : dropAddress;
        const coords = isPickup ? pickupCoords : dropCoords;
        if (!address || (isPickup && !pickupCoordinatesConfirmed)) { alert(`Choose the ${isPickup ? 'pickup' : 'drop'} address first.`); return; }
        const label = window.prompt(`Name for this ${isPickup ? 'pickup' : 'drop'} address (e.g. Home, Shop):`, '');
        if (!label || !label.trim()) return;
        try { await saveAddress(label.trim().slice(0, 40), address, coords.lat, coords.lng); alert(`Saved as "${label.trim()}".`); }
        catch (err) { alert(err.message); }
      }

      // Leaflet Map Init & Multi-Stop Markers
      useEffect(() => {
        let isMounted = true;
        let timer = null;

        if (currentUser && currentView === 'BOOKING') {
          timer = setTimeout(() => {
            if (!isMounted) return;

            // Re-bind Leaflet map instance if container DOM element unmounted or changed
            if (mapInstance.current && mapRef.current) {
              const currentContainer = mapInstance.current.getContainer();
              if (currentContainer !== mapRef.current) {
                try { mapInstance.current.remove(); } catch(e) {}
                mapInstance.current = null;
              }
            }

            if (!mapInstance.current && mapRef.current) {
              mapInstance.current = L.map(mapRef.current).setView([pickupCoords.lat, pickupCoords.lng], 13);
              if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
                window.VaayuMapEngine.attachBaseLayer(mapInstance.current, { style: 'street' });
              } else {
                L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
                  maxZoom: 20,
                  subdomains: 'abcd',
                  attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
                }).addTo(mapInstance.current);
              }
            }

            if (mapInstance.current) {
              mapInstance.current.invalidateSize();

              // Clear old markers
              if (pickupMarkerRef.current) mapInstance.current.removeLayer(pickupMarkerRef.current);
              if (dropMarkerRef.current) mapInstance.current.removeLayer(dropMarkerRef.current);
              if (stopMarkersRef.current) {
                stopMarkersRef.current.forEach(m => mapInstance.current.removeLayer(m));
                stopMarkersRef.current = [];
              }

              // Display live nearby active fleet from backend on HOME screen map
              if (bookingStep === 'HOME') {
                fetch(`/api/drivers/nearby?lat=${pickupCoords.lat}&lng=${pickupCoords.lng}&radiusKm=5`)
                  .then(r => r.json())
                  .then(data => {
                    if (!data.success) return;
                    const list = data.drivers || [];
                    setNearbyVehiclesCount(list.length);
                    if (!mapInstance.current) return;
                    list.forEach((d) => {
                      if (!Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
                      const nm = L.marker([d.lat, d.lng], {
                        icon: L.divIcon({
                          html: `<div style="font-size: 28px; line-height: 1; filter: drop-shadow(0 2px 5px rgba(0,0,0,0.6));">${d.vehicleIcon || '🚚'}</div>`,
                          className: 'clean-leaflet-icon',
                          iconSize: [32, 32],
                          iconAnchor: [16, 16]
                        })
                      }).addTo(mapInstance.current).bindPopup(`<strong>${d.vehicleName || 'Vaayu vehicle'}</strong>`);
                      stopMarkersRef.current.push(nm);
                    });
                  })
                  .catch(() => {});
              }

              // Pickup Marker (CLEAN GREEN PIN DOT - NO BULKY OVERLAY)
              pickupMarkerRef.current = L.marker([pickupCoords.lat, pickupCoords.lng], {
                draggable: true,
                icon: L.divIcon({
                  html: '<div style="background:#1B3A66; width:20px; height:20px; border-radius:50%; border:3px solid #ffffff; box-shadow:0 0 12px rgba(16,185,129,0.9), 0 3px 6px rgba(0,0,0,0.5);"></div>',
                  className: 'clean-leaflet-icon',
                  iconSize: [20, 20],
                  iconAnchor: [10, 10]
                })
              }).addTo(mapInstance.current).bindPopup(`Pickup: ${pickupAddress}`);

              pickupMarkerRef.current.on('dragend', (e) => {
                const pos = e.target.getLatLng();
                setPickupCoords({ lat: pos.lat, lng: pos.lng });
                setPickupCoordinatesConfirmed(true);
                setPickupAddress('Map pin location');
                reverseGeocode(pos.lat, pos.lng, 'PICKUP');
              });

              // Intermediate Stop Markers (CLEAN AMBER DOT)
              intermediateStops.forEach((stop, i) => {
                if (!Number.isFinite(Number(stop.lat)) || !Number.isFinite(Number(stop.lng)) || stop.lat === null) return; // not chosen yet
                const stopM = L.marker([stop.lat, stop.lng], {
                  draggable: true,
                  icon: L.divIcon({
                    html: `<div style="background:#FE8006; width:18px; height:18px; border-radius:50%; border:3px solid #ffffff; box-shadow:0 0 10px rgba(245,158,11,0.9), 0 3px 6px rgba(0,0,0,0.5);"></div>`,
                    className: 'clean-leaflet-icon',
                    iconSize: [18, 18],
                    iconAnchor: [9, 9]
                  })
                }).addTo(mapInstance.current).bindPopup(`Stop #${i+1}: ${stop.address || 'Intermediate Stop'}`);

                stopM.on('dragend', (e) => {
                  const pos = e.target.getLatLng();
                  setIntermediateStops(prev => prev.map(s => s.id === stop.id ? { ...s, lat: pos.lat, lng: pos.lng } : s));
                });
                stopMarkersRef.current.push(stopM);
              });

              // Drop Marker (CLEAN RED PIN DOT)
              if (dropAddress && dropAddress.trim()) {
                dropMarkerRef.current = L.marker([dropCoords.lat, dropCoords.lng], {
                  draggable: true,
                  icon: L.divIcon({
                    html: '<div style="background:#f43f5e; width:20px; height:20px; border-radius:50%; border:3px solid #ffffff; box-shadow:0 0 12px rgba(244,63,94,0.9), 0 3px 6px rgba(0,0,0,0.5);"></div>',
                    className: 'clean-leaflet-icon',
                    iconSize: [20, 20],
                    iconAnchor: [10, 10]
                  })
                }).addTo(mapInstance.current).bindPopup(`Drop: ${dropAddress}`);

                dropMarkerRef.current.on('dragend', (e) => {
                  const pos = e.target.getLatLng();
                  setDropCoords({ lat: pos.lat, lng: pos.lng });
                  reverseGeocode(pos.lat, pos.lng, 'DROP');
                });
              }

              // Driver Partner Marker (VEHICLE ONLY)
              if (activeTrip && activeTrip.driver) {
                if (driverMarkerRef.current) mapInstance.current.removeLayer(driverMarkerRef.current);
                driverMarkerRef.current = L.marker([activeTrip.driver.currentLat, activeTrip.driver.currentLng], {
                  icon: L.divIcon({
                    html: `<div style="font-size: 32px; line-height: 1; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.6)); cursor: pointer;">🚚</div>`,
                    className: 'clean-leaflet-icon',
                    iconSize: [34, 34],
                    iconAnchor: [17, 17]
                  })
                }).addTo(mapInstance.current).bindPopup(`Driver: ${activeTrip.driver.name} (${activeTrip.driver.vehicleNumber})`);
              }

              if (dropAddress && dropAddress.trim()) {
                fetchFareEstimates();
              }

              // Multi-stage invalidateSize pulses after DOM transition completes
              setTimeout(() => {
                if (mapInstance.current) mapInstance.current.invalidateSize();
              }, 150);
              setTimeout(() => {
                if (mapInstance.current) mapInstance.current.invalidateSize();
              }, 400);
            }
          }, 100);
        } else {
          if (mapInstance.current) {
            try { mapInstance.current.remove(); } catch(e) {}
            mapInstance.current = null;
          }
        }

        return () => {
          isMounted = false;
          if (timer) clearTimeout(timer);
        };
      }, [currentUser, currentView, bookingStep, activeTrip, pickupCoords, dropCoords, intermediateStops, helperCount, extraDropsCount, waitingTimeMinutes, bookingMode]);

      function updateMapPolyline(points, isDegraded = false) {
        if (!mapInstance.current) return;
        if (polylineRef.current) mapInstance.current.removeLayer(polylineRef.current);

        if (points && points.length) {
          polylineRef.current = window.VaayuMapEngine.renderGeometry(mapInstance.current, points, {
            color: '#FE8006', isDegraded, weight: 5, padding: [50, 50]
          });
        }
      }

      // The static logo bar is for guests and the sign-in card; the signed-in app has its own header.
      useEffect(() => { document.body.classList.toggle('vx-in', Boolean(currentUser)); }, [currentUser]);

      // After signing in, carry over the route the person looked up as a guest.
      useEffect(() => {
        if (!currentUser) return;
        try {
          const raw = sessionStorage.getItem('vaayu_guest_trip');
          if (!raw) return;
          sessionStorage.removeItem('vaayu_guest_trip');
          const g = JSON.parse(raw);
          if (g.pickup && g.pickup.lat != null) { setPickupAddress(g.pickup.address); setPickupCoords({ lat: g.pickup.lat, lng: g.pickup.lng }); }
          if (g.drop && g.drop.lat != null) { setDropAddress(g.drop.address); setDropCoords({ lat: g.drop.lat, lng: g.drop.lng }); }
        } catch (e) {}
      }, [currentUser]);

      // 0. GUEST HOME: browse and price first; sign in when booking
      if (!currentUser && !showAuth) {
        return (
          <GuestHome
            onLogin={() => { setAuthTab('LOGIN'); setShowAuth(true); }}
            onSignup={() => { setAuthTab('SIGNUP'); setShowAuth(true); }}
            onBook={(g) => { try { sessionStorage.setItem('vaayu_guest_trip', JSON.stringify(g)); } catch (e) {} setAuthTab('SIGNUP'); setShowAuth(true); }}
          />
        );
      }

      // 1. ONBOARDING LOGIN / SIGN UP WITH OTP
      if (!currentUser) {
        return (
          <div className="min-h-screen flex flex-col">
          <TopBar onLogo={() => setShowAuth(false)} showSwitch={false} />
          <div className="v2-auth">
            <aside className="v2-auth-side">
              {/[?&]profile=business/.test(window.location.search) ? (
                <>
                  <span className="v2-eyebrow" style={{ color: 'var(--orange)' }}>Vaayu for business</span>
                  <h1 style={{ marginTop: 10 }}>Sign in to your business profile</h1>
                  <p>Use the mobile number you book with. Your business profile opens next.</p>
                </>
              ) : (
                <>
                  <span className="v2-eyebrow" style={{ color: 'var(--orange)' }}>Vaayu for customers</span>
                  <h1 style={{ marginTop: 10 }}>Book a vehicle in seconds</h1>
                  <p>Enter your mobile number to continue.</p>
                </>
              )}
              <p style={{ fontSize: 14, marginTop: 18 }}>Fair fares for you, better pay for drivers.</p>
              <p className="made">Made proudly in Bharath</p>
            </aside>
            <div className="v2-auth-main">
            <div className="max-w-md w-full v2-card space-y-6" style={{ padding: 28 }}>
              
              <button type="button" data-testid="auth-back" onClick={() => setShowAuth(false)} className="text-xs font-bold text-slate-400 hover:text-white">← Back to home</button>
              <div className="space-y-1">
                <h2 style={{ font: "700 22px/28px var(--display)", margin: 0 }}>Log in or sign up</h2>
                <p className="v2-muted" style={{ margin: 0, fontSize: 15 }}>We send a one-time code to your mobile number.</p>
              </div>

              {/* STEP 1: ENTER MOBILE NUMBER */}
              {authStep === 'PHONE' && (
                <div className="space-y-5">
                  <div className="flex bg-slate-950 p-1.5 rounded-xl border border-slate-800">
                    <button type="button" onClick={() => { setAuthTab('SIGNUP'); setAuthError(''); }} className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition ${authTab === 'SIGNUP' ? 'bg-cyan-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'}`}>
                      <i className="fa-solid fa-user-plus mr-1"></i> New here? Sign up
                    </button>
                    <button type="button" onClick={() => { setAuthTab('LOGIN'); setAuthError(''); }} className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition ${authTab === 'LOGIN' ? 'bg-cyan-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'}`}>
                      <i className="fa-solid fa-right-to-bracket mr-1"></i> I have an account
                    </button>
                  </div>

                  {authError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-400 font-medium flex items-center">
                      <i className="fa-solid fa-circle-exclamation mr-2 text-base"></i> {authError}
                    </div>
                  )}

                  {authTab === 'SIGNUP' && (
                    <form onSubmit={handleSendOtp} className="space-y-3.5">
                      <div>
                        <label className="text-xs font-semibold text-slate-400 block mb-1">Full name</label>
                        <input type="text" value={signupName} onChange={(e) => setSignupName(e.target.value)} required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-cyan-500" placeholder="e.g. Full name" />
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-slate-400 block mb-1">Mobile number</label>
                        <div className="flex">
                          <span className="px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-l-xl text-slate-400 text-sm font-mono flex items-center">+91</span>
                          <input type="text" value={signupPhone} onChange={(e) => setSignupPhone(e.target.value)} required className="flex-1 bg-slate-950 border border-slate-800 rounded-r-xl px-4 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-cyan-500" placeholder="Mobile number or email" />
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-slate-400 block mb-1">Email address (For your sign-in code)</label>
                        <input type="email" value={signupEmail} onChange={(e) => setSignupEmail(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-cyan-500" placeholder="suraj@example.com" />
                      </div>

                      <button type="submit" disabled={isLoading} className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-base shadow-lg shadow-cyan-500/25 transition mt-2 flex items-center justify-center space-x-2">
                        <span>{isLoading ? 'Sending the code…' : 'Continue'}</span>
                        <i className="fa-solid fa-arrow-right"></i>
                      </button>
                    </form>
                  )}

                  {authTab === 'LOGIN' && (
                    <form onSubmit={handleSendOtp} className="space-y-4">
                      <div>
                        <label className="text-xs font-semibold text-slate-400 block mb-1">Registered mobile number or email</label>
                        <div className="flex">
                          <span className="px-3 py-3 bg-slate-950 border border-slate-800 rounded-l-xl text-slate-400 text-sm font-mono flex items-center">+91 / @</span>
                          <input type="text" value={loginPhone} onChange={(e) => setLoginPhone(e.target.value)} required className="flex-1 bg-slate-950 border border-slate-800 rounded-r-xl px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-cyan-500" placeholder="10-digit mobile number" />
                        </div>
                      </div>

                      {needsEmail && (
                        <div>
                          <label className="text-xs font-semibold text-slate-400 block mb-1">Email address</label>
                          <input data-testid="login-email" type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-cyan-500" placeholder="you@example.com" />
                          <p className="text-[11px] text-slate-500 mt-1">We send your sign-in code to this address and save it to your account.</p>
                        </div>
                      )}

                      <button type="submit" disabled={isLoading} className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-base shadow-lg shadow-cyan-500/25 transition flex items-center justify-center space-x-2">
                        <span>{isLoading ? 'Sending the code…' : 'Continue'}</span>
                        <i className="fa-solid fa-arrow-right"></i>
                      </button>
                    </form>
                  )}

                </div>
              )}

              {/* STEP 2: VERIFY OTP SCREEN */}
              {authStep === 'OTP' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <button onClick={() => { setAuthStep('PHONE'); setAuthError(''); }} className="text-xs font-bold text-cyan-400 hover:underline flex items-center">
                      <i className="fa-solid fa-arrow-left mr-1"></i> Change mobile number
                    </button>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">OTP verification</span>
                  </div>

                  <div className="text-center space-y-1">
                    <h3 className="font-bold text-white text-base">Enter 6-Digit verification OTP</h3>
                    <p className="text-xs text-slate-400">
                      Verification code sent to <strong data-testid="otp-sent-to" className="text-cyan-400 font-mono">{otpSentTo ? otpSentTo : `+91 ${authTab === 'SIGNUP' ? signupPhone : loginPhone}`}</strong>
                    </p>
                  </div>

                  
                  {activeOtp && (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-center space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">Incoming SMS OTP</span>
                        <a href="/otp-console.html" target="_blank" className="text-[10px] text-cyan-400 hover:underline font-bold flex items-center gap-1">
                          <i className="fa-solid fa-tower-broadcast"></i> Live OTP console
                        </a>
                      </div>
                      <strong className="text-3xl font-mono font-black text-emerald-400 tracking-widest block">{activeOtp}</strong>
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <button 
                          type="button" 
                          onClick={() => setOtpCode(String(activeOtp))} 
                          className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg transition active:scale-95 shadow">
                          <i className="fa-solid fa-wand-magic-sparkles mr-1"></i> 1-Tap Auto-Fill Code
                        </button>
                      </div>
                    </div>
                  )}

                  {authError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-400 font-medium flex items-center">
                      <i className="fa-solid fa-circle-exclamation mr-2 text-base"></i> {authError}
                    </div>
                  )}

                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-400 block mb-1 text-center">Enter verification pin</label>
                      <input 
                        type="text" 
                        maxLength={6} 
                        value={otpCode} 
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))} 
                        required 
                        autoFocus
                        className="w-full bg-slate-950 border-2 border-cyan-500/50 focus:border-cyan-400 rounded-2xl px-4 py-3 text-center text-3xl text-cyan-400 font-mono font-black tracking-widest focus:outline-none" 
                        placeholder="••••••" 
                      />
                    </div>

                    <button type="submit" disabled={isLoading} className="w-full py-4 bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-black rounded-2xl text-base shadow-lg shadow-emerald-500/25 transition">
                      {isLoading ? 'VERIFYING OTP...' : 'VERIFY OTP & LOGIN ➔'}
                    </button>
                  </form>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs">
                    <button type="button" onClick={handleSendOtp} className="text-slate-400 hover:text-white font-bold">
                      Didn't receive code? <span className="text-cyan-400 underline">Resend OTP</span>
                    </button>
                    <a href="/otp-console.html" target="_blank" className="text-emerald-400 hover:underline font-bold flex items-center gap-1">
                      <i className="fa-solid fa-envelope-open-text"></i> Open OTP console
                    </a>
                  </div>
                </div>
              )}

            </div>
          </div>
          </div>
          </div>
        );
      }

      const selectedEst = estimates.find(e => e.vehicleId === selectedVehicle) || estimates[0];

      // 2. MAIN CUSTOMER APPLICATION
      return (
        <div className="min-h-screen flex flex-col bg-slate-950 relative">
          
          {/* TOP BAR: logo, Customer / Business, wallet, account */}
          <TopBar onLogo={() => { setCurrentView('BOOKING'); setBookingStep('HOME'); }} onBusiness={() => openBusinessProfile()} businessBusy={isSwitchingProfile}>
            <button type="button" data-testid="top-bar-wallet" onClick={() => setCurrentView('WALLET')} className="v2-pill" title="Vaayu wallet">
              <i className="fa-solid fa-wallet"></i><span className="lbl">Wallet</span>
              <span>₹{Number(walletBalance || 0).toLocaleString('en-IN')}</span>
            </button>
            <button type="button" data-testid="top-bar-account" onClick={() => setCurrentView('ACCOUNT')} className="v2-avatar" title={currentUser.name || 'Account'} aria-label="Account">
              {String(currentUser.name || 'V').trim().charAt(0).toUpperCase()}
            </button>
          </TopBar>
          {placePicker && (
            <PlacePicker
              title={placePicker.title}
              initialQuery=""
              refPoint={pickupCoordinatesConfirmed ? pickupCoords : { lat: 17.385, lng: 78.4867 }}
              saved={savedAddresses}
              recent={recentPlaces}
              onPick={(place) => applyPickedPlace(placePicker.target, place)}
              onClose={closePlacePicker}
              onSaved={(list) => setSavedAddresses(list)}
            />
          )}


          {/* MAIN WORKSPACE: left rail, then the screen */}
          <div className="v2-app">
          {/* LEFT RAIL (desktop) AND BOTTOM TABS (phone) instead of the menu drawer */}
          {(() => {
            const go = (view) => { setCurrentView(view); if (view === 'BOOKING') setBookingStep('HOME'); if (view === 'ORDERS_HISTORY') fetchHistory(); setIsSidebarOpen(false); };
            const items = [
              ['BOOKING', 'fa-truck-fast', 'Book'],
              ['ORDERS_HISTORY', 'fa-clock-rotate-left', 'Orders'],
              ['INCOMING', 'fa-box-open', 'Parcels for me'],
              ['WALLET', 'fa-wallet', 'Wallet'],
              ['ACCOUNT', 'fa-user', 'Account'],
              ['SUPPORT', 'fa-headset', 'Help'],
              ['SETTINGS', 'fa-sliders', 'Settings'],
            ];
            const tabs = ['BOOKING', 'ORDERS_HISTORY', 'WALLET', 'ACCOUNT', 'SUPPORT'];
            return (
              <>
                <nav className="v2-rail" aria-label="Main">
                  {items.map(([id, icon, label]) => (
                    <button key={id} type="button" data-testid={`nav-${id}`} className={currentView === id ? 'on' : ''} onClick={() => go(id)}>
                      <i className={`fa-solid ${icon}`}></i><span>{label}</span>
                      {id === 'ORDERS_HISTORY' && tripHistory.length > 0 && <span className="count">{tripHistory.length}</span>}
                    </button>
                  ))}
                  <hr />
                  <button type="button" className="out" onClick={handleLogout} data-testid="nav-logout"><i className="fa-solid fa-right-from-bracket"></i><span>Log out</span></button>
                </nav>
                <nav className="v2-tabs" aria-label="Main">
                  {tabs.map(id => { const [, icon, label] = items.find(x => x[0] === id); return (
                    <button key={id} type="button" className={currentView === id ? 'on' : ''} onClick={() => go(id)} data-testid={`tab-${id}`}>
                      <i className={`fa-solid ${icon}`}></i><span>{label}</span>
                    </button>); })}
                </nav>
              </>
            );
          })()}
          <main className="v2-main">

            {/* VIEW 1: MAIN BOOKING FUNNEL WORKSPACE */}
            {currentView === 'BOOKING' && (
              <div className="space-y-6">

                {/* ACTIVE POST-BOOKING TRACKING SCREEN (IF TRIP IS CURRENTLY ACTIVE) */}
                {activeTrip ? (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 space-y-6">
                      <div className="bg-slate-900 p-5 rounded-2xl border border-cyan-500/50 shadow-2xl space-y-4">
                        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                          <div>
                            <span data-testid="active-trip-status" className={`text-xs font-bold px-3 py-1 rounded-full border uppercase ${statusClasses(activeTrip)}`}>
                              {statusLabel(activeTrip)}
                            </span>
                            <span className="text-xs font-mono text-slate-400 ml-2">{activeTrip.id}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            {CUSTOMER_CANCELLABLE.includes(activeTrip.status) && (
                              <button data-testid="cancel-active-trip" disabled={cancellingId === activeTrip.id} onClick={() => handleCancelTrip(activeTrip)} className="text-xs font-bold text-rose-400 hover:underline disabled:opacity-50">
                                {cancellingId === activeTrip.id ? 'Cancelling…' : 'Cancel booking'}
                              </button>
                            )}
                            <button onClick={() => { setActiveTrip(null); setBookingStep('HOME'); }} className="text-xs font-bold text-cyan-400 hover:underline">
                              + New Booking
                            </button>
                          </div>
                        </div>

                        {isScheduledHold(activeTrip) && (
                          <div data-testid="scheduled-notice" className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                            <i className="fa-solid fa-calendar-check mr-1.5"></i>
                            Scheduled for <strong>{activeTrip.scheduledDate} · {activeTrip.scheduledTimeSlot}</strong>. We start finding a driver at {formatSlotTime(activeTrip.dispatchAt)}.
                          </div>
                        )}
                        {['CANCELLED', 'FAILED'].includes(activeTrip.status) && (
                          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300 flex justify-between items-center gap-3">
                            <span>{activeTrip.status === 'CANCELLED' ? `Cancelled${activeTrip.cancelReason ? `: ${activeTrip.cancelReason}` : ''}.` : 'This delivery was not completed.'}</span>
                            <button onClick={() => handleBookAgain(activeTrip)} className="px-3 py-1.5 bg-slate-950 text-cyan-400 border border-slate-800 rounded-lg font-bold">Book again</button>
                          </div>
                        )}

                        {/* DRIVER CONTACT CARD */}
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex justify-between items-center">
                          <div className="flex items-center space-x-3">
                            <div className="w-12 h-12 rounded-full bg-cyan-500/10 flex items-center justify-center text-2xl text-cyan-400 border border-cyan-500/30">
                              🚚
                            </div>
                            <div>
                              {activeTrip.driver ? (
                                <>
                                  <p className="text-sm font-bold text-white">{activeTrip.driver.name || 'Vaayu partner'}</p>
                                  <p className="text-xs text-slate-400">{activeTrip.driver.vehicleNumber || ''} ({activeTrip.vehicleName})</p>
                                  <p className="text-xs text-amber-400 font-semibold mt-0.5">
                                    {Number(activeTrip.driver.rating) > 0 ? <><i className="fa-solid fa-star"></i> {Number(activeTrip.driver.rating).toFixed(1)} rating</> : 'New partner'}
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="text-sm font-bold text-white">{isScheduledHold(activeTrip) ? 'Driver not assigned yet' : (['CANCELLED', 'FAILED'].includes(activeTrip.status) ? 'No driver' : 'Finding a driver…')}</p>
                                  <p className="text-xs text-slate-400">{activeTrip.vehicleName}: {isScheduledHold(activeTrip) ? 'a driver is assigned shortly before your slot.' : "we'll show the driver here once one accepts."}</p>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                fetchChatMessages(activeTrip.id);
                                setShowChatModal(true);
                              }}
                              className="px-3.5 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg flex items-center"
                            >
                              <i className="fa-solid fa-comments mr-1.5 text-sm"></i> Chat
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowCallModal(true)}
                              className="px-3.5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg flex items-center"
                            >
                              <i className="fa-solid fa-phone mr-1.5 text-sm"></i> Call
                            </button>
                          </div>
                        </div>

                        {/* HAND-OVER CODES: pickup code from the sender, delivery code from the receiver */}
                        {(() => {
                          const pickupDone = ['PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'DELIVERED'].includes(activeTrip.status);
                          const delivered = activeTrip.status === 'DELIVERED';
                          const receiverMasked = maskPhone(activeTrip.receiverPhone);
                          const CodeRow = ({ label, hint, code, tone }) => (
                            <div className={`p-3 rounded-xl border space-y-2 ${tone === 'cyan' ? 'bg-cyan-500/10 border-cyan-500/30' : 'bg-emerald-500/10 border-emerald-500/30'}`}>
                              <div className="flex justify-between items-center">
                                <div>
                                  <span className={`text-xs font-bold block ${tone === 'cyan' ? 'text-cyan-400' : 'text-emerald-400'}`}>{label}</span>
                                  <span className="text-[10px] text-slate-400">{hint}</span>
                                </div>
                                <span className={`text-3xl font-black font-mono tracking-widest bg-slate-950 px-3 py-1 rounded-xl border ${tone === 'cyan' ? 'text-cyan-400 border-cyan-500/30' : 'text-emerald-400 border-emerald-500/30'}`}>{code}</span>
                              </div>
                              <button onClick={() => handleCopyCode(label, code)} className="w-full py-1.5 bg-slate-950 hover:bg-slate-800 text-slate-200 text-[11px] font-bold rounded-lg border border-slate-800 transition">
                                <i className="fa-solid fa-copy mr-1"></i> {copiedCode === label ? 'COPIED!' : 'Copy code'}
                              </button>
                            </div>
                          );
                          return (
                            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
                              {!pickupDone && activeTrip.pickupOtp && (
                                <CodeRow label="PICKUP CODE" tone="cyan" code={activeTrip.pickupOtp} hint="Give this to the driver when they collect the parcel" />
                              )}
                              {!delivered && (activeTrip.intermediateStops || []).filter(st => st.stopOtp && st.stopOtp !== '****' && st.status !== 'DONE').map(st => (
                                st.contactPhone
                                  ? <p key={st.id} className="text-[11px] text-slate-300">The code for the {st.type === 'PICKUP' ? 'pickup' : 'drop'} at {st.address} was sent to {'••••••' + String(st.contactPhone).slice(-4)}. They give it to the driver there.</p>
                                  : <CodeRow key={st.id} label={`STOP ${st.id} CODE`} tone="cyan" code={st.stopOtp} hint={`${st.type === 'PICKUP' ? 'Pickup' : 'Drop'} at ${st.address}. Give this to the driver there`} />
                              ))}
                              {pickupDone && !delivered && (
                                <p className="text-[11px] text-cyan-300 font-semibold"><i className="fa-solid fa-circle-check mr-1"></i> Parcel collected with your pickup code.</p>
                              )}
                              {!delivered && activeTrip.deliveryOtp && (
                                <CodeRow label="DELIVERY CODE" tone="emerald" code={activeTrip.deliveryOtp} hint="Give this to the driver only once the parcel is in your hands" />
                              )}
                              {!delivered && !activeTrip.deliveryOtp && (
                                <div className="p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 text-[11px] text-slate-300 space-y-1">
                                  <p className="font-bold text-emerald-400">Delivery code is with the receiver</p>
                                  <p>{activeTrip.receiverName || 'The receiver'}{receiverMasked ? ` (${receiverMasked})` : ''} sees it by signing in to Vaayu with their phone number and opening "Parcels for me". The driver hands over the parcel only after they read it out.</p>
                                </div>
                              )}
                              {delivered && window.VaayuDeliveryProof && React.createElement(window.VaayuDeliveryProof, { trip: activeTrip })}
                              {!delivered && (
                                <button onClick={handleShareWhatsApp} className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg transition">
                                  <i className="fa-brands fa-whatsapp mr-1"></i> Send tracking link to receiver
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        {/* ORDER DETAILS SUMMARY */}
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2 text-xs">
                          <div className="flex justify-between items-center border-b border-slate-800 pb-1.5">
                            <h4 className="font-bold text-white text-sm">Order details</h4>
                            {activeTrip.dispatchMode === 'SCHEDULED' && (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold text-[10px] border border-amber-500/30">
                                📅 Scheduled ({activeTrip.scheduledDate} {activeTrip.scheduledTimeSlot})
                              </span>
                            )}
                          </div>
                          <p className="text-slate-400">Pickup: <span className="text-white font-medium">{activeTrip.pickupAddress}</span></p>
                          <p className="text-slate-400">Drop: <span className="text-white font-medium">{activeTrip.dropAddress}</span></p>
                          
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                            <div>
                              <span className="text-slate-400 block text-[10px]">Goods category:</span>
                              <span className="text-white font-bold inline-flex items-center space-x-1">
                                <span>{activeTrip.goodsCategory || 'General Cargo'}</span>
                                {activeTrip.isFragile && (
                                  <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[9px] font-bold rounded ml-1">
                                    ⚠️ FRAGILE
                                  </span>
                                )}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Vehicle assigned:</span>
                              <span className="text-cyan-400 font-bold">{activeTrip.vehicleName}</span>
                            </div>
                          </div>

                          {activeTrip.goodsNotes && (
                            <div className="pt-1.5 border-t border-slate-800/80">
                              <span className="text-[10px] text-slate-400 uppercase font-bold block">Driver instructions:</span>
                              <span className="text-amber-300 italic text-[11px]">"{activeTrip.goodsNotes}"</span>
                            </div>
                          )}

                          <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-slate-200 text-sm">
                            <span>Total fare:</span>
                            <span className="font-mono">₹{activeTrip.totalFare}</span>
                          </div>
                          <div className="flex justify-between text-[10px] font-semibold">
                            <span className="text-slate-400">Payment status:</span>
                            <span className={activeTrip.paymentInfo?.isPaid ? 'text-emerald-400' : 'text-amber-300'}>
                              {activeTrip.paymentInfo?.isPaid
                                ? 'Paid'
                                : activeTrip.paymentInfo?.provider === 'CASH_ON_DELIVERY'
                                  ? 'Cash due at delivery'
                                  : activeTrip.paymentInfo?.requiresPayment
                                    ? 'Online payment pending'
                                    : 'Billing confirmation pending'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 bg-slate-900 p-3 rounded-2xl border border-slate-800 shadow-2xl flex flex-col min-h-[500px]">
                      <div className="px-3 py-2 text-xs font-bold text-slate-400 uppercase flex justify-between items-center border-b border-slate-800/80 mb-2">
                        <span><i className="fa-solid fa-map-pin text-cyan-400 mr-2"></i> Real-Time Live Driver Tracking</span>
                        <span className="text-cyan-400 font-mono text-[10px]">MapLibre vector + CARTO</span>
                      </div>
                      <div className="flex-1 rounded-xl overflow-hidden relative">
                        <div ref={mapRef} id="map"></div>
                      </div>
                    </div>
                  </div>
                ) : (

                  /* --------------------------------------------------------------- */
                  /* STEP-BY-STEP PROGRESSIVE BOOKING FUNNEL (OLA/UBER/PORTER STYLE) */
                  /* --------------------------------------------------------------- */
                  <div className="space-y-6">

                    {/* STEP 0: HOME / MAIN DASHBOARD PAGE */}
                    {bookingStep === 'HOME' && (() => {
                      const ready = pickupAddress.trim() && pickupCoordinatesConfirmed && dropAddress.trim();
                      const later = dispatchMode === 'SCHEDULED';
                      const dayLabel = (ds) => ds === istDateString(0) ? 'Today' : ds === istDateString(1) ? 'Tomorrow' : new Date(`${ds}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
                      const slotLabel = (s) => s.split(' - ')[0].replace(':00', '').replace(/^0/, '');
                      const rows = [
                        { key: 'PICKUP', kind: 'pick', label: 'Pickup', value: pickupAddress, placeholder: 'Where should we pick up?', testid: 'search-pickup' },
                        ...intermediateStops.map((st, i) => ({ key: st.id, kind: 'stop', label: `Stop ${i + 1}`, value: st.address, placeholder: 'Where is this stop?', testid: `search-stop-${i}`, stop: st, index: i })),
                        { key: 'DROP', kind: 'drop', label: 'Drop', value: dropAddress, placeholder: 'Where should we deliver?', testid: 'search-drop' }
                      ];
                      const chooseLater = () => {
                        setDispatchMode('SCHEDULED');
                        if (!isSlotBookable(scheduledDate, scheduledTimeSlot)) {
                          for (let d = 0; d < 7; d++) { const ds = istDateString(d); const sl = SCHEDULE_SLOTS.find(x => isSlotBookable(ds, x)); if (sl) { setScheduledDate(ds); setScheduledTimeSlot(sl); break; } }
                        }
                      };
                      const find = () => {
                        const emptyStop = intermediateStops.findIndex(st => !st.address || st.lat === null || !Number.isFinite(Number(st.lat)));
                        if (emptyStop >= 0) { setSearchMsg(`Choose the address for stop ${emptyStop + 1}, or remove it.`); setPlacePicker({ target: intermediateStops[emptyStop].id, title: `Stop ${emptyStop + 1}` }); return; }
                        if (later && !isSlotBookable(scheduledDate, scheduledTimeSlot)) { setSearchMsg('That time is too soon. Choose another slot.'); return; }
                        setSearchMsg('');
                        fetchFareEstimates();
                        setBookingStep('VEHICLE');
                      };
                      return (
                        <div className="v2-work" data-testid="search-card">
                          <section className="v2-pane">
                            <div className="v2-pane-in">
                              <span className="v2-eyebrow">Book a vehicle</span>
                              <h1 className="v2-pane-title">Hi {String(currentUser.name || '').trim().split(/\s+/)[0] || 'there'}, where to?</h1>

                              <div className="v2-route">
                                <span className="v2-route-line" aria-hidden="true"></span>
                                {rows.map((f) => (
                                  <div key={f.key} className="v2-route-row">
                                    <span className={`v2-route-dot ${f.kind}`} aria-hidden="true"></span>
                                    <button type="button" data-testid={f.testid} className="v2-route-field" onClick={() => setPlacePicker({ target: f.key, title: f.key === 'PICKUP' ? 'Pickup location' : f.key === 'DROP' ? 'Drop location' : f.label })}>
                                      <span className="lbl">{f.label}</span>
                                      <span className={`val ${f.value ? '' : 'empty'}`}>{f.value || f.placeholder}</span>
                                    </button>
                                    {f.stop && <button type="button" className="v2-route-x" onClick={() => handleRemoveStop(f.stop.id)} aria-label={`Remove ${f.label}`} data-testid={`remove-stop-${f.index}`}><i className="fa-solid fa-xmark"></i></button>}
                                  </div>
                                ))}
                                <button type="button" className="v2-route-swap" onClick={handleSwapLocations} title="Swap pickup and drop" data-testid="search-swap"><i className="fa-solid fa-arrow-right-arrow-left rotate-90"></i></button>
                              </div>

                              <div className="v2-chips">
                                {intermediateStops.length < 3 && (
                                  <button type="button" data-testid="search-add-stop" className="v2-chip add" onClick={() => {
                                    const id = Date.now();
                                    setIntermediateStops(prev => [...prev, { id, address: '', lat: null, lng: null, type: 'DROP', contactPhone: '', searchResults: [] }]);
                                    setPlacePicker({ target: id, title: `Stop ${intermediateStops.length + 1}` });
                                  }}><i className="fa-solid fa-plus"></i>Add stop</button>
                                )}
                                {savedAddresses.slice(0, 4).map(addr => (
                                  <button key={addr.id} type="button" className="v2-chip" title={`Deliver to ${addr.address}`} onClick={() => { setDropAddress(addr.address); setDropCoords({ lat: Number(addr.lat), lng: Number(addr.lng) }); setSearchMsg(''); }}>
                                    <i className="fa-solid fa-star"></i>{addr.label}
                                  </button>
                                ))}
                              </div>

                              <div className="v2-when" role="tablist" aria-label="When">
                                <button type="button" role="tab" aria-selected={!later} className={!later ? 'on' : ''} onClick={() => setDispatchMode('NOW')} data-testid="book-now-instead"><i className="fa-solid fa-bolt"></i>Now</button>
                                <button type="button" role="tab" aria-selected={later} className={later ? 'on' : ''} onClick={chooseLater} data-testid="book-later-open"><i className="fa-regular fa-clock"></i>Book later</button>
                              </div>
                              {later && (
                                <div className="v2-later" data-testid="book-later-panel">
                                  <div className="v2-later-days">
                                    {Array.from({ length: 7 }, (_, d) => istDateString(d)).filter(ds => SCHEDULE_SLOTS.some(sl => isSlotBookable(ds, sl))).map((ds, i) => (
                                      <button key={ds} type="button" data-testid={`later-day-${i}`} className={scheduledDate === ds ? 'on' : ''} onClick={() => { setScheduledDate(ds); if (!isSlotBookable(ds, scheduledTimeSlot)) { const sl = SCHEDULE_SLOTS.find(x => isSlotBookable(ds, x)); if (sl) setScheduledTimeSlot(sl); } }}>{dayLabel(ds)}</button>
                                    ))}
                                  </div>
                                  <div className="v2-later-slots">
                                    {SCHEDULE_SLOTS.filter(sl => isSlotBookable(scheduledDate, sl)).map(sl => (
                                      <button key={sl} type="button" className={scheduledTimeSlot === sl ? 'on' : ''} onClick={() => setScheduledTimeSlot(sl)}>{slotLabel(sl)}</button>
                                    ))}
                                  </div>
                                  <p className="v2-muted" style={{ fontSize: 13, margin: 0 }}>We find your driver shortly before the slot.</p>
                                </div>
                              )}

                              {searchMsg && <p role="status" className="v2-error" style={{ margin: 0 }}>{searchMsg}</p>}
                              {ready && (
                                <button type="button" className="v2-btn wide" data-testid="find-vehicles" onClick={find}>
                                  {later ? `Find vehicles for ${dayLabel(scheduledDate).toLowerCase() === 'today' || dayLabel(scheduledDate).toLowerCase() === 'tomorrow' ? dayLabel(scheduledDate).toLowerCase() : dayLabel(scheduledDate)}, ${slotLabel(scheduledTimeSlot)}` : 'Find vehicles'}
                                  <i className="fa-solid fa-arrow-right"></i>
                                </button>
                              )}

                              <div className="v2-pane-note" data-testid="pane-codes">
                                <span className="ico"><i className="fa-solid fa-shield-halved"></i></span>
                                <div>
                                  <strong>Two codes keep every delivery safe.</strong>
                                  <small>Give the driver your pickup code when the goods are loaded. The receiver gives the delivery code at the door.</small>
                                </div>
                              </div>
                            </div>
                          </section>

                          {/* Discover: a small "Around you" map card, then services and vehicles as big cards.
                              The map no longer fills the screen; the booking stays the main thing. */}
                          <section className="v2-discover" aria-label="Discover">
                            <div className="v2-mapcard">
                              <div ref={mapRef} id="map" className="v2-map-canvas"></div>
                              <div className="v2-mapcard-tag"><strong>Around you</strong><small>Vehicles near your pickup</small></div>
                            </div>
                              <div className="v2-disc-sec svc">
                                <h2>Services</h2>
                                <button type="button" className="v2-row" data-testid="service-house" onClick={() => { setSelectedVehicle('v_14ft'); setHelperCount(1); setWaitingTimeMinutes(60); setBookingStep('LOCATION'); }}>
                                  <span className="e">🏠</span><span className="t"><strong>House and office shifting</strong><small>14 ft covered truck with a loading helper</small></span><i className="fa-solid fa-chevron-right"></i>
                                </button>
                                <button type="button" className="v2-row" data-testid="service-outstation" onClick={() => { setBookingMode('OUTSTATION'); setBookingStep('LOCATION'); }}>
                                  <span className="e">🛣️</span><span className="t"><strong>Outstation</strong><small>Out of Hyderabad on the Tata Ace and bigger</small></span><i className="fa-solid fa-chevron-right"></i>
                                </button>
                              </div>

                              <div className="v2-disc-sec">
                                <h2>Choose by vehicle</h2>
                                <div className="v2-vgrid wide">
                                  {V2_FLEET.map(v => (
                                    <button key={v.id} type="button" className="v2-vcard" data-testid={`fleet-${v.id}`} onClick={() => { setSelectedVehicle(v.id); setBookingStep('LOCATION'); }}>
                                      <span className="e">{v.e}</span><strong>{v.name}</strong><small>{v.use}</small>
                                    </button>
                                  ))}
                                </div>
                              </div>
                          </section>
                        </div>
                      );
                    })()}

                    {/* STEP 1: LOCATION SETUP PAGE (EXACT OLA / UBER / RAPIDO UX) */}
                    {bookingStep === 'LOCATION' && (
                      <div className="max-w-4xl mx-auto space-y-6">
                        
                        {/* FUNNEL STEPPER HEADER */}
                        <div className="flex justify-between items-center border-b border-slate-800 pb-4">
                          <button onClick={() => setBookingStep('HOME')} className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold text-xs rounded-xl border border-slate-800 transition flex items-center">
                            ← Back to Home
                          </button>
                          <div className="text-center">
                            <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest">STEP 1 OF 3</span>
                            <h3 className="font-bold text-white text-base">Select pickup & drop location</h3>
                          </div>
                          <button onClick={handleUseCurrentGPS} className="px-3.5 py-2 bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-xs font-bold rounded-xl transition hover:bg-cyan-500/30 flex items-center">
                            <i className={`fa-solid ${isRefiningGps ? 'fa-spinner fa-spin' : 'fa-crosshairs'} mr-1.5`}></i> {isRefiningGps ? 'Getting location...' : 'Current Location'}
                          </button>
                        </div>
                        {gpsError && <p role="status" className="text-xs text-amber-300">{gpsError}</p>}

                        {/* OLA / UBER DUAL INPUT CARD WITH VERTICAL CONNECTOR & SWAP BUTTON */}
                        <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-5">
                          
                          {/* STACKED LOCATION INPUTS WITH VERTICAL LINE CONNECTOR */}
                          <div className="relative bg-slate-950 p-4 rounded-2xl border border-slate-800 flex items-center space-x-3">
                            
                            {/* VERTICAL CONNECTOR LINE (GREEN DOT TO RED DOT) */}
                            <div className="flex flex-col items-center justify-between py-2 space-y-1 self-stretch flex-shrink-0">
                              <div className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-emerald-400 shadow-emerald-500/50 shadow flex items-center justify-center">
                                <div className="w-1 h-1 bg-slate-950 rounded-full"></div>
                              </div>
                              <div className="w-0.5 flex-1 bg-gradient-to-b from-emerald-500 via-slate-600 to-rose-500 rounded-full my-1"></div>
                              <div className="w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-rose-400 shadow-rose-500/50 shadow flex items-center justify-center">
                                <div className="w-1 h-1 bg-slate-950 rounded-full"></div>
                              </div>
                            </div>

                            {/* INPUT FIELDS COLUMN */}
                            <div className="flex-1 space-y-3 min-w-0">
                              
                              {/* PICKUP ADDRESS FIELD */}
                              <div className="relative">
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Pickup point</span>
                                  {pickupAddress && (
                                    <span className="flex items-center gap-3">
                                      {pickupCoordinatesConfirmed && (
                                        <button type="button" data-testid="save-pickup-place" onClick={() => handleSaveCurrentPlace('PICKUP')} title="Save this pickup to your addresses" className="text-[10px] text-cyan-400 hover:text-cyan-300 font-bold">
                                          <i className="fa-solid fa-bookmark mr-1"></i>Save
                                        </button>
                                      )}
                                      <button type="button" onClick={() => { setPickupAddress(''); setPickupCoordinatesConfirmed(false); setGpsAccuracy(null); setPickupSearchResults([]); }} className="text-[10px] text-slate-500 hover:text-slate-300 font-bold">
                                        Clear
                                      </button>
                                    </span>
                                  )}
                                </div>
                                <div className="relative">
                                  <input 
                                    type="text" 
                                    value={pickupAddress} 
                                    onChange={(e) => searchPickupAddress(e.target.value)} 
                                    placeholder="Enter pickup address, colony, street..." 
                                    className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-medium" 
                                  />
                                  {pickupAddress && (
                                    <button type="button" onClick={() => { setPickupAddress(''); setPickupCoordinatesConfirmed(false); setGpsAccuracy(null); setPickupSearchResults([]); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white font-bold text-xs">
                                      ✕
                                    </button>
                                  )}
                                </div>

                                {/* PICKUP SEARCH RESULTS DROPDOWN */}
                                {pickupSearchResults.length > 0 && (
                                  <div className="absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 max-h-64 overflow-y-auto">
                                    {pickupSearchResults.map((res, idx) => (
                                      <div key={idx} onClick={() => selectPickupResult(res)} className="p-3 hover:bg-slate-800 cursor-pointer border-b border-slate-800/60 transition flex justify-between items-center group">
                                        <div className="flex items-center space-x-3 min-w-0 flex-1">
                                          <div className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-sm group-hover:bg-emerald-500 transition flex-shrink-0">
                                            <span>{res.icon || '📍'}</span>
                                          </div>
                                          <div className="min-w-0 flex-1 pr-2">
                                            <p className="text-xs font-bold text-white group-hover:text-emerald-400 transition truncate">{res.title || res.name}</p>
                                            <p className="text-[11px] text-slate-400 truncate">{res.subtitle || 'Hyderabad, Telangana'}</p>
                                          </div>
                                        </div>
                                        {res.distanceKm !== undefined && (
                                          <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] font-bold text-emerald-400 flex-shrink-0">
                                            {res.distanceKm} km
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* INTERMEDIATE STOPS LIST (UBER / PORTER MULTI-STOP ROUTING) */}
                              {intermediateStops.map((stop, idx) => (
                                <div key={stop.id} className="relative pt-2 border-t border-slate-800/80">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider flex items-center">
                                      🟡 INTERMEDIATE STOP #{idx + 1}
                                    </span>
                                    <button type="button" onClick={() => handleRemoveStop(stop.id)} className="text-[10px] text-rose-400 hover:text-rose-300 font-bold flex items-center">
                                      <i className="fa-solid fa-trash-can mr-1"></i> Remove stop
                                    </button>
                                  </div>
                                  <div className="relative">
                                    <input 
                                      type="text" 
                                      value={stop.address} 
                                      onChange={(e) => handleStopAddressChange(stop.id, e.target.value)} 
                                      placeholder={`Enter stop #${idx + 1} location/landmark...`} 
                                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-medium" 
                                    />
                                    {stop.address && (
                                      <button type="button" onClick={() => handleStopAddressChange(stop.id, '')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white font-bold text-xs">
                                        ✕
                                      </button>
                                    )}
                                  </div>

                                  <div className="mt-2 flex items-center gap-2">
                                    <select value={stop.type || 'DROP'} onChange={(e) => setIntermediateStops(prev => prev.map(x => x.id === stop.id ? { ...x, type: e.target.value } : x))} className="bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white">
                                      <option value="DROP">Drop here</option>
                                      <option value="PICKUP">Pick up here</option>
                                    </select>
                                    <input type="tel" maxLength={10} value={stop.contactPhone || ''} onChange={(e) => setIntermediateStops(prev => prev.map(x => x.id === stop.id ? { ...x, contactPhone: e.target.value.replace(/\D/g, '') } : x))} placeholder="Their mobile (gets the stop code)" className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500" />
                                  </div>

                                  {/* STOP SEARCH RESULTS DROPDOWN */}
                                  {stop.searchResults && stop.searchResults.length > 0 && (
                                    <div className="absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 max-h-64 overflow-y-auto">
                                      {stop.searchResults.map((res, rIdx) => (
                                        <div key={rIdx} onClick={() => handleSelectStopResult(stop.id, res)} className="p-3 hover:bg-slate-800 cursor-pointer border-b border-slate-800/60 transition flex justify-between items-center group">
                                          <div className="flex items-center space-x-3 min-w-0 flex-1">
                                            <div className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-amber-400 group-hover:bg-amber-500 group-hover:text-slate-950 transition flex-shrink-0">
                                              <i className="fa-solid fa-location-dot"></i>
                                            </div>
                                            <div className="min-w-0 flex-1 pr-2">
                                              <p className="text-xs font-bold text-white group-hover:text-amber-400 transition truncate">{res.title || res.name}</p>
                                              <p className="text-[11px] text-slate-400 truncate">{res.subtitle || 'Hyderabad, Telangana'}</p>
                                            </div>
                                          </div>
                                          {res.distanceKm !== undefined && (
                                            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] font-bold text-amber-400 flex-shrink-0">
                                              {res.distanceKm} km
                                            </span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}

                              {/* ADD STOP BUTTON (UBER / PORTER MULTI-STOP STYLE) */}
                              {intermediateStops.length < 3 && (
                                <div className="pt-1.5 text-right">
                                  <button type="button" onClick={handleAddStop} className="px-3 py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-bold rounded-xl transition inline-flex items-center">
                                    <i className="fa-solid fa-circle-plus mr-1 text-sm"></i> + Add Waypoint Stop
                                  </button>
                                </div>
                              )}

                              <div className="border-t border-slate-800/80"></div>

                              {/* DROP ADDRESS FIELD */}
                              <div className="relative">
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Destination drop</span>
                                  {dropAddress && (
                                    <span className="flex items-center gap-3">
                                      <button type="button" data-testid="save-drop-place" onClick={() => handleSaveCurrentPlace('DROP')} title="Save this drop to your addresses" className="text-[10px] text-cyan-400 hover:text-cyan-300 font-bold">
                                        <i className="fa-solid fa-bookmark mr-1"></i>Save
                                      </button>
                                      <button type="button" onClick={() => { setDropAddress(''); setDropSearchResults([]); }} className="text-[10px] text-slate-500 hover:text-slate-300 font-bold">
                                        Clear
                                      </button>
                                    </span>
                                  )}
                                </div>
                                <div className="relative">
                                  <input 
                                    type="text" 
                                    value={dropAddress} 
                                    onChange={(e) => searchDropAddress(e.target.value)} 
                                    placeholder="Enter drop location, city, area..." 
                                    className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-medium" 
                                  />
                                  {dropAddress && (
                                    <button type="button" onClick={() => { setDropAddress(''); setDropSearchResults([]); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white font-bold text-xs">
                                      ✕
                                    </button>
                                  )}
                                </div>

                                {/* DROP SEARCH RESULTS DROPDOWN */}
                                {dropSearchResults.length > 0 && (
                                  <div className="absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 max-h-64 overflow-y-auto">
                                    {dropSearchResults.map((res, idx) => (
                                      <div key={idx} onClick={() => selectDropResult(res)} className="p-3 hover:bg-slate-800 cursor-pointer border-b border-slate-800/60 transition flex justify-between items-center group">
                                        <div className="flex items-center space-x-3 min-w-0 flex-1">
                                          <div className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-rose-400 group-hover:bg-rose-500 group-hover:text-slate-950 transition flex-shrink-0">
                                            <i className="fa-solid fa-flag-checkered"></i>
                                          </div>
                                          <div className="min-w-0 flex-1 pr-2">
                                            <p className="text-xs font-bold text-white group-hover:text-rose-400 transition truncate">{res.title || res.name}</p>
                                            <p className="text-[11px] text-slate-400 truncate">{res.subtitle || 'Telangana, India'}</p>
                                          </div>
                                        </div>
                                        {res.distanceKm !== undefined && (
                                          <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] font-bold text-emerald-400 flex-shrink-0">
                                            {res.distanceKm} km
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                            </div>

                            {/* SWAP BUTTON (↕️ OLA / UBER STYLE) */}
                            <button 
                              type="button" 
                              onClick={handleSwapLocations} 
                              title="Swap Pickup and Drop Locations"
                              className="w-10 h-10 rounded-2xl bg-slate-900 border border-slate-700 hover:border-cyan-400 text-cyan-400 hover:text-white hover:bg-cyan-500/20 flex items-center justify-center text-base transition shadow-lg flex-shrink-0"
                            >
                              <i className="fa-solid fa-arrows-up-down"></i>
                            </button>

                          </div>

                          {/* QUICK SAVED ADDRESSES CHIPS (OLA QUICK ACCESS) */}
                          <div className="space-y-2">
                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Quick saved places</span>
                            <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pb-1">
                              <button type="button" onClick={handleUseCurrentGPS} className="px-3 py-2 bg-slate-950 hover:bg-slate-800 text-emerald-400 border border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 flex-shrink-0">
                                <i className="fa-solid fa-crosshairs text-xs"></i>
                                <span>Current GPS</span>
                              </button>
                              {savedAddresses.map(addr => (
                                <button key={addr.id} type="button" onClick={() => { setDropAddress(addr.address); setDropCoords({ lat: addr.lat, lng: addr.lng }); }} className="px-3 py-2 bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 flex-shrink-0 hover:border-cyan-500">
                                  <i className="fa-solid fa-bookmark text-cyan-400 text-xs"></i>
                                  <span>{addr.label}</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* CONTACT RECIPIENT DETAILS */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                            <div>
                              <label className="text-[11px] font-bold text-slate-400 block mb-1">Recipient name at drop</label>
                              <input type="text" value={receiverName} onChange={(e) => setReceiverName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-500" placeholder="Contact Person Name" />
                            </div>
                            <div>
                              <label className="text-[11px] font-bold text-slate-400 block mb-1">Recipient mobile number</label>
                              <input type="text" value={receiverPhone} onChange={(e) => setReceiverPhone(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-cyan-500" placeholder="10-digit mobile number" />
                            </div>
                          </div>

                          {/* OPTION 3: DISPATCH TIMING & SCHEDULING SWITCHER */}
                          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
                            <div className="flex justify-between items-center">
                              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                                ⏱️ BOOKING DISPATCH TIMING
                              </label>
                              <span className="text-[10px] text-cyan-400 font-semibold">Instant vs Scheduled Dispatch</span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-900 rounded-xl border border-slate-800">
                              <button
                                type="button"
                                onClick={() => setDispatchMode('INSTANT')}
                                className={`py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                                  dispatchMode === 'INSTANT'
                                    ? 'bg-cyan-500 text-slate-950 shadow-md'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                <span>Book now (Immediate)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDispatchMode('SCHEDULED')}
                                className={`py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                                  dispatchMode === 'SCHEDULED'
                                    ? 'bg-amber-500 text-slate-950 shadow-md'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                <span>Schedule for Later</span>
                              </button>
                            </div>

                            {/* SCHEDULED DATE & TIME SLOT PICKER */}
                            {dispatchMode === 'SCHEDULED' && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80 animate-fadeIn">
                                <div>
                                  <label className="text-[10px] font-bold text-amber-400 uppercase block mb-1">Select booking date</label>
                                  <input
                                    type="date"
                                    data-testid="schedule-date"
                                    min={istDateString(0)}
                                    max={istDateString(7)}
                                    value={scheduledDate}
                                    onChange={(e) => { const d = e.target.value; setScheduledDate(d); if (!isSlotBookable(d, scheduledTimeSlot)) { const next = SCHEDULE_SLOTS.find(slot => isSlotBookable(d, slot)); if (next) setScheduledTimeSlot(next); } }}
                                    className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white focus:outline-none font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-amber-400 uppercase block mb-1">Select time slot</label>
                                  <select
                                    data-testid="schedule-slot"
                                    value={scheduledTimeSlot}
                                    onChange={(e) => setScheduledTimeSlot(e.target.value)}
                                    className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                                  >
                                    {SCHEDULE_SLOTS.map(slot => (
                                      <option key={slot} value={slot} disabled={!isSlotBookable(scheduledDate, slot)}>
                                        {slot}{isSlotBookable(scheduledDate, slot) ? '' : ' (too soon)'}
                                      </option>
                                    ))}
                                  </select>
                                  <p className="text-[10px] text-slate-400 mt-1">We start finding a driver 30 minutes before your slot. Book at least 45 minutes ahead, up to 7 days.</p>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* OPTION 2: GOODS CATEGORY & FRAGILE MATERIAL SELECTOR */}
                          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
                            <div className="flex justify-between items-center">
                              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                                📦 GOODS CATEGORY & FRAGILE MATERAIL SELECTOR
                              </label>
                              <span className="text-[10px] text-emerald-400 font-semibold">Specialized cargo handling</span>
                            </div>

                            {/* GOODS CATEGORY GRID */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {[
                                { id: 'General Cargo', label: 'General cargo', desc: 'Boxes, Packages' },
                                { id: 'Furniture', label: 'Furniture', desc: 'Tables, Sofas, Beds' },
                                { id: 'Machinery', label: 'Machinery', desc: 'Hardware, Tools' },
                                { id: 'Electronics', label: 'Electronics', desc: 'TVs, Fridge, AC' },
                                { id: 'Glassware & Fragile', label: 'Glassware', desc: 'Mirrors, Crockery' },
                                { id: 'Food & Agriculture', label: 'Agri / food', desc: 'Grains, Fruits, Milk' },
                                { id: 'Office Relocation', label: 'Office cargo', desc: 'Desks, Monitors' },
                                { id: 'Textiles & Apparel', label: 'Textiles', desc: 'Garments, Cloth' }
                              ].map((cat) => (
                                <button
                                  key={cat.id}
                                  type="button"
                                  onClick={() => {
                                    setGoodsCategory(cat.id);
                                    if (cat.id === 'Glassware & Fragile') setIsFragile(true);
                                  }}
                                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                                    goodsCategory === cat.id
                                      ? 'bg-cyan-500/10 border-cyan-500 text-white shadow-md'
                                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                                  }`}
                                >
                                  <span className="text-xs font-bold text-white block">{cat.label}</span>
                                  <span className="text-[9px] text-slate-400 block mt-0.5 truncate">{cat.desc}</span>
                                </button>
                              ))}
                            </div>

                            {/* FRAGILE TOGGLE SWITCH & NOTES INPUT */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-800/80">
                              <div
                                onClick={() => setIsFragile(!isFragile)}
                                className={`sm:col-span-5 p-3 rounded-xl border cursor-pointer transition flex items-center justify-between ${
                                  isFragile
                                    ? 'bg-rose-500/10 border-rose-500 text-rose-400 shadow-md'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                                }`}
                              >
                                <div className="flex items-center space-x-2.5">
                                  <span className="text-lg"></span>
                                  <div>
                                    <h5 className="text-xs font-bold text-white">Fragile material</h5>
                                    <p className="text-[10px] text-slate-400">Handle with extra care</p>
                                  </div>
                                </div>
                                <div className={`w-5 h-5 rounded-md flex items-center justify-center border font-bold text-xs ${isFragile ? 'bg-rose-500 border-rose-400 text-slate-950' : 'border-slate-700 bg-slate-950'}`}>
                                  {isFragile ? '✓' : ''}
                                </div>
                              </div>

                              <div className="sm:col-span-7">
                                <input
                                  type="text"
                                  value={goodsNotes}
                                  onChange={(e) => setGoodsNotes(e.target.value)}
                                  placeholder="Driver instructions (e.g. Bring ropes, double layer wrapping needed...)"
                                  className="w-full h-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none"
                                />
                              </div>
                            </div>
                          </div>

                          {/* MAP ROUTE PREVIEW BLOCK */}
                          <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 space-y-2">
                            <div className="flex justify-between items-center text-xs px-1">
                              <span className="font-bold text-slate-400"><i className="fa-solid fa-map-location-dot text-cyan-400 mr-1.5"></i> Route preview</span>
                              <span className="font-mono text-emerald-400 font-bold text-xs">{routeMetrics.distanceKm} km • ~{routeMetrics.durationMin} mins</span>
                            </div>
                            {routeMetrics.isDegraded && <p className="px-1 text-[10px] text-amber-300">Offline estimate: the line is approximate and does not follow street turns.</p>}
                            <div className="h-44 rounded-xl overflow-hidden relative">
                              <div ref={mapRef} id="map"></div>
                            </div>
                          </div>

                          {/* CONTINUE BUTTON TO VEHICLE SELECTION */}
                          <button onClick={() => {
                            if (!dropAddress || !dropAddress.trim()) {
                              alert('Please enter or select a destination drop location to proceed.');
                              return;
                            }
                            fetchFareEstimates();
                            setBookingStep('VEHICLE');
                          }} className="w-full py-4 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-base shadow-lg shadow-cyan-500/25 transition">
                            Choose Vehicle & Compare Fares ➔
                          </button>
                        </div>

                      </div>
                    )}

                    {/* STEP 2: VEHICLE SELECTION & FARE COMPARISON PAGE (UBER / PORTER STYLE) */}
                    {bookingStep === 'VEHICLE' && (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        
                        <div className="lg:col-span-6 space-y-6">
                          
                          {/* FUNNEL STEPPER HEADER */}
                          <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                            <button onClick={() => setBookingStep('LOCATION')} className="px-3 py-1.5 bg-slate-900 text-slate-300 font-bold text-xs rounded-xl border border-slate-800 transition">
                              ← Back to Locations
                            </button>
                            <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest">STEP 2 OF 3: Select vehicle</span>
                          </div>

                          {/* ROUTE SUMMARY BADGE */}
                          <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 flex justify-between items-center text-xs">
                            <div>
                              <span className="text-slate-400 block text-[10px]">Route distance & ETA</span>
                              <strong className="text-white text-sm">{routeMetrics.distanceKm} km • ~{routeMetrics.durationMin} mins duration</strong>
                            </div>
                            <span className="px-3 py-1 bg-cyan-500/20 text-cyan-400 font-bold text-[11px] rounded-lg border border-cyan-500/30">
                              {bookingMode} MODE
                            </span>
                          </div>
                            {routeMetrics.isDegraded && <p className="-mt-2 text-[10px] text-amber-300">Offline estimate: route distance and ETA are approximate.</p>}

                          {/* VEHICLE SELECTION LIST */}
                          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1 no-scrollbar">
                            {estimates.map(v => (
                              <div key={v.vehicleId} onClick={() => setSelectedVehicle(v.vehicleId)} className={`p-4 bg-slate-900 border ${v.vehicleId === selectedVehicle ? 'border-cyan-500 bg-cyan-500/10 shadow-xl' : 'border-slate-800 hover:border-slate-700'} rounded-2xl cursor-pointer transition flex justify-between items-center`}>
                                <div className="flex items-center space-x-3.5">
                                  <div className="w-12 h-12 bg-slate-950 rounded-xl flex items-center justify-center text-3xl border border-slate-800">
                                    {v.icon}
                                  </div>
                                  <div>
                                    <h4 className="font-bold text-white text-sm">{String(v.vehicleName || "").replace(/Vaayu/g, "Vaayu")}</h4>
                                    <p className="text-xs text-slate-400">Cap: <strong className="text-slate-200">{v.capacityKg} kg</strong> • {v.dimensions}</p>
                                    <span className="text-[10px] text-cyan-400 font-mono">ETA: {v.etaMinutes} mins away</span>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <span className="text-lg font-black text-emerald-400 font-mono block">₹{v.totalFare}</span>
                                  <span className="text-[10px] text-slate-500">incl taxes & fuel</span>
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* ADDONS: LOADING HELPER (extra stops are added with their own addresses; they have no price of their own) */}
                          <div className="grid grid-cols-1 gap-3 bg-slate-900 p-4 rounded-2xl border border-slate-800">
                            <div>
                              <label className="text-[11px] font-bold text-slate-400 block mb-1">Loading helper</label>
                              <select value={helperCount} onChange={(e) => setHelperCount(parseInt(e.target.value, 10))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white">
                                <option value="0">No helper (₹0)</option>
                                <option value="1">1 Helper (one person)</option>
                              </select>
                            </div>

                          </div>

                          {/* DYNAMIC DRIVER WAITING TIME CONTROL CARD */}
                          <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 space-y-3">
                            <div className="flex justify-between items-center border-b border-slate-800/80 pb-2">
                              <div>
                                <span className="text-xs font-bold text-amber-400 flex items-center">
                                  <i className="fa-solid fa-hourglass-half mr-1.5"></i> Driver waiting time at pickup / DROPS
                                </span>
                                <span className="text-[10px] text-emerald-400 font-semibold block mt-0.5">
                                  🎁 First 5 mins FREE • Extra waiting time charged at ₹3 / min
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-black text-amber-400 font-mono">
                                  {waitingTimeMinutes <= 5 ? 'FREE (0-5m)' : `+₹${(waitingTimeMinutes - 5) * 3}`}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {/* PRESET CHIPS */}
                              <div className="flex-1 flex items-center space-x-1.5 overflow-x-auto no-scrollbar">
                                {[
                                  { mins: 5, label: '5m (FREE)' },
                                  { mins: 15, label: '15m (+₹30)' },
                                  { mins: 30, label: '30m (+₹75)' },
                                  { mins: 60, label: '60m (+₹165)' },
                                  { mins: 120, label: '120m (+₹345)' }
                                ].map(chip => (
                                  <button
                                    key={chip.mins}
                                    type="button"
                                    onClick={() => setWaitingTimeMinutes(chip.mins)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex-shrink-0 border ${waitingTimeMinutes === chip.mins ? 'bg-amber-500 text-slate-950 border-amber-400 shadow' : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-amber-500/50'}`}
                                  >
                                    {chip.label}
                                  </button>
                                ))}
                              </div>

                              {/* CUSTOM MINUTE INPUT BOX */}
                              <div className="flex items-center space-x-1 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 flex-shrink-0">
                                <span className="text-[10px] text-slate-400 font-bold">Custom:</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="360"
                                  value={waitingTimeMinutes}
                                  onChange={(e) => setWaitingTimeMinutes(Math.max(0, parseInt(e.target.value, 10) || 0))}
                                  className="w-12 bg-transparent text-xs font-mono font-bold text-amber-400 focus:outline-none text-center"
                                />
                                <span className="text-[10px] text-slate-400 font-bold">mins</span>
                              </div>
                            </div>
                          </div>

                          {/* CONTINUE TO REVIEW & PAYMENT */}
                          <button onClick={() => setBookingStep('PAYMENT')} className="w-full py-4 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-base shadow-lg shadow-cyan-500/25 transition">
                            Proceed to Payment & Review ➔
                          </button>
                        </div>

                        {/* ROUTE MAP PANEL */}
                        <div className="lg:col-span-6 bg-slate-900 p-3 rounded-2xl border border-slate-800 shadow-2xl flex flex-col min-h-[480px]">
                          <div className="px-3 py-2 text-xs font-bold text-slate-400 uppercase flex justify-between items-center border-b border-slate-800/80 mb-2">
                            <span><i className="fa-solid fa-route text-cyan-400 mr-2"></i> Live calculated route & map</span>
                            <span className="text-cyan-400 font-mono text-[10px]">{routeMetrics.distanceKm} KM</span>
                          </div>
                          <div className="flex-1 rounded-xl overflow-hidden relative">
                            <div ref={mapRef} id="map"></div>
                          </div>
                        </div>

                      </div>
                    )}

                    {/* STEP 3: REVIEW & PAYMENT CONFIRMATION PAGE */}
                    {bookingStep === 'PAYMENT' && (
                      <div className="max-w-2xl mx-auto space-y-6">
                        
                        {/* FUNNEL STEPPER HEADER */}
                        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                          <button onClick={() => setBookingStep('VEHICLE')} className="px-3 py-1.5 bg-slate-900 text-slate-300 font-bold text-xs rounded-xl border border-slate-800 transition">
                            ← Back to Vehicle Selection
                          </button>
                          <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest">STEP 3 OF 3: Final review & booking</span>
                        </div>

                        {/* ORDER SUMMARY CARD */}
                        <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                          <h3 className="font-bold text-white text-base border-b border-slate-800 pb-3 flex items-center">
                            Trip summary & payment method
                          </h3>

                          <div className="space-y-3 text-xs bg-slate-950 p-4 rounded-2xl border border-slate-800">
                            <p className="text-slate-400">Pickup: <span className="text-white font-medium block mt-0.5">{pickupAddress}</span></p>
                            <p className="text-slate-400">Drop: <span className="text-white font-medium block mt-0.5">{dropAddress}</span></p>
                            
                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                              <div>
                                <span className="text-slate-400">Selected vehicle:</span>
                                <strong className="text-cyan-400 block">{selectedEst ? selectedEst.vehicleName : 'Tata Ace'}</strong>
                              </div>
                              <div>
                                <span className="text-slate-400">Recipient contact:</span>
                                <strong className="text-white block">{receiverName} ({receiverPhone})</strong>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                              <div>
                                <span className="text-slate-400">Dispatch timing:</span>
                                <strong className="text-amber-400 block flex items-center">
                                  {dispatchMode === 'SCHEDULED' ? `📅 Scheduled: ${scheduledDate}` : '⚡ Instant Dispatch'}
                                </strong>
                                {dispatchMode === 'SCHEDULED' && (
                                  <span className="text-[10px] text-slate-400 block">Slot: {scheduledTimeSlot}</span>
                                )}
                              </div>
                              <div>
                                <span className="text-slate-400">Goods category:</span>
                                <strong className="text-white block flex items-center space-x-1">
                                  <span>{goodsCategory}</span>
                                  {isFragile && (
                                    <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[9px] font-bold rounded ml-1">
                                      ⚠️ FRAGILE
                                    </span>
                                  )}
                                </strong>
                              </div>
                            </div>

                            {goodsNotes && (
                              <div className="pt-2 border-t border-slate-800/80">
                                <span className="text-slate-400 text-[10px] uppercase font-bold block">Special driver instructions:</span>
                                <p className="text-amber-300 italic text-[11px]">"{goodsNotes}"</p>
                              </div>
                            )}
                          </div>

                          {/* INTERACTIVE SLIDING DRIVER TIP BAR CARD */}
                          <div className="bg-slate-950 p-4 rounded-2xl border border-emerald-500/30 space-y-3 shadow-lg">
                            <div className="flex justify-between items-center">
                              <div className="flex items-center space-x-2">
                                <span className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-base shadow">
                                  🤝
                                </span>
                                <div>
                                  <h4 className="text-xs font-bold text-white flex items-center">
                                    Add driver partner tip <span className="text-[10px] text-emerald-400 ml-1.5 font-normal">(100% goes to driver)</span>
                                  </h4>
                                  <p className="text-[10px] text-slate-400">Slide or pick preset to thank your driver</p>
                                </div>
                              </div>
                              <span className="text-sm font-black text-emerald-400 font-mono bg-emerald-500/10 px-3 py-1 rounded-xl border border-emerald-500/30">
                                ₹{driverTip}
                              </span>
                            </div>

                            {/* DYNAMIC SLIDER RANGE INPUT */}
                            <div className="space-y-1 pt-1">
                              <input 
                                type="range" 
                                min="0" 
                                max="500" 
                                step="10" 
                                value={driverTip} 
                                onChange={(e) => setDriverTip(Number(e.target.value))} 
                                className="w-full accent-emerald-400 cursor-pointer h-2 bg-slate-900 rounded-lg"
                              />
                              <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                                <span>₹0</span>
                                <span>₹100</span>
                                <span>₹200</span>
                                <span>₹300</span>
                                <span>₹400</span>
                                <span>₹500</span>
                              </div>
                            </div>

                            {/* QUICK PRESET CHIPS */}
                            <div className="flex items-center space-x-2 pt-1 overflow-x-auto no-scrollbar">
                              {[0, 30, 50, 100, 200, 300].map(amt => (
                                <button 
                                  key={amt} 
                                  type="button" 
                                  onClick={() => setDriverTip(amt)} 
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex-shrink-0 border ${driverTip === amt ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md' : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-emerald-500/50'}`}
                                >
                                  {amt === 0 ? 'No Tip' : `₹${amt}`}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* FARE SUMMARY BREAKDOWN */}
                          {selectedEst && selectedEst.fareBreakdown && (
                            <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-xs space-y-1.5">
                              <div className="flex justify-between text-slate-400">
                                <span>Base Package ({selectedEst.fareBreakdown.includedKm} km):</span>
                                <span className="text-white font-mono">₹{selectedEst.fareBreakdown.baseFare}</span>
                              </div>
                              <div className="flex justify-between text-slate-400">
                                <span>Extra Distance ({selectedEst.fareBreakdown.extraDistanceKm} km):</span>
                                <span className="text-white font-mono">₹{selectedEst.fareBreakdown.distanceFare}</span>
                              </div>
                              {selectedEst.fareBreakdown.helperFee > 0 && (
                                <div className="flex justify-between text-cyan-400">
                                  <span>Helper Fee ({helperCount} helper):</span>
                                  <span className="font-mono">₹{selectedEst.fareBreakdown.helperFee}</span>
                                </div>
                              )}
                              <div className="flex justify-between text-amber-400">
                                <span>Loading wait ({waitingTimeMinutes} mins, free time depends on the vehicle):</span>
                                <span className="font-mono">{selectedEst.fareBreakdown.waitingFee > 0 ? `+₹${selectedEst.fareBreakdown.waitingFee}` : 'FREE'}</span>
                              </div>
                              {selectedEst.fareBreakdown.surgeAdjustment > 0 && (
                                <div className="flex justify-between text-amber-400">
                                  <span>{(selectedEst.fareBreakdown.appliedSurges || []).map(x => ({ NIGHT: 'Night', PEAK_HOURS: 'Peak hours', PEAK_DEMAND: 'High demand', RAIN: 'Rain' }[x.type] || x.type)).join(' + ') || 'Demand'} charge:</span>
                                  <span className="font-mono">+₹{selectedEst.fareBreakdown.surgeAdjustment}</span>
                                </div>
                              )}
                              {selectedEst.fareBreakdown.farPickupCharge > 0 && (
                                <div className="flex justify-between text-amber-400">
                                  <span>Far pickup (nearest driver over 3 km away):</span>
                                  <span className="font-mono">+₹{selectedEst.fareBreakdown.farPickupCharge}</span>
                                </div>
                              )}
                              {selectedEst.fareBreakdown.platformFee > 0 && (
                                <div className="flex justify-between">
                                  <span>Platform fee + GST:</span>
                                  <span className="text-white font-mono">₹{Math.round(((selectedEst.fareBreakdown.platformFee || 0) + (selectedEst.fareBreakdown.platformFeeGst || 0) + (selectedEst.fareBreakdown.fareGst || 0)) * 100) / 100}</span>
                                </div>
                              )}
                              {driverTip > 0 && (
                                <div className="flex justify-between text-emerald-400 font-bold">
                                  <span>Driver partner tip:</span>
                                  <span className="font-mono">+₹{driverTip}</span>
                                </div>
                              )}
                              <div className="flex justify-between text-emerald-400 font-bold pt-2 border-t border-slate-800 text-base">
                                <span>Total fare payable:</span>
                                <span className="font-mono text-lg">₹{selectedEst.totalFare + driverTip}</span>
                              </div>
                              <p data-testid="fare-notes" className="text-[10px] text-slate-500 leading-relaxed pt-1">Tolls are not included; pay them on the way if the route has any. At each stop the first 3 minutes of waiting are free, then a per-minute charge applies. Extra waiting is added to the final bill. This price is held for 5 minutes.</p>
                            </div>
                          )}

                          {/* PAYMENT METHOD SELECTOR WITH LOW BALANCE VALIDATION */}
                          <div className="space-y-3">
                            <label className="text-xs font-bold text-slate-300 block uppercase tracking-wider">Select payment method</label>
                            <div className="grid grid-cols-3 gap-3">
                              <button 
                                type="button" 
                                onClick={() => setPaymentMethod('UPI')} 
                                className={`py-3 rounded-xl border text-center text-xs font-bold transition ${paymentMethod === 'UPI' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-400 shadow' : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'}`}
                              >
                                💳 UPI Intent
                              </button>
                              <button 
                                type="button" 
                                onClick={() => setPaymentMethod('CASH')} 
                                className={`py-3 rounded-xl border text-center text-xs font-bold transition ${paymentMethod === 'CASH' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-400 shadow' : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'}`}
                              >
                                💵 Cash
                              </button>
                              <button 
                                type="button" 
                                onClick={() => setPaymentMethod('WALLET')} 
                                className={`py-3 rounded-xl border text-center text-xs font-bold transition ${
                                  paymentMethod === 'WALLET' 
                                    ? (walletBalance < ((selectedEst ? selectedEst.totalFare : 0) + driverTip) 
                                        ? 'border-rose-500 bg-rose-500/10 text-rose-400 shadow' 
                                        : 'border-cyan-500 bg-cyan-500/10 text-cyan-400 shadow') 
                                    : (walletBalance < ((selectedEst ? selectedEst.totalFare : 0) + driverTip)
                                        ? 'border-rose-500/40 bg-slate-950 text-rose-400/80 hover:border-rose-500'
                                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700')
                                }`}
                              >
                                👛 Wallet (₹{walletBalance})
                                {walletBalance < ((selectedEst ? selectedEst.totalFare : 0) + driverTip) && (
                                  <span className="block text-[9px] text-rose-400 font-bold mt-0.5">Short balance</span>
                                )}
                              </button>
                            </div>

                            {/* INSUFFICIENT WALLET BALANCE WARNING & 1-TAP TOP-UP BANNER */}
                            {paymentMethod === 'WALLET' && walletBalance < ((selectedEst ? selectedEst.totalFare : 0) + driverTip) && (
                              <div className="p-4 bg-rose-500/10 border-2 border-rose-500/40 rounded-2xl space-y-3 text-xs shadow-xl animate-pulse">
                                <div className="flex items-start space-x-2.5">
                                  <i className="fa-solid fa-triangle-exclamation text-rose-400 text-lg flex-shrink-0 mt-0.5"></i>
                                  <div className="space-y-1">
                                    <h3 className="v2-h">Insufficient Wallet balance</h3>
                                    <p className="text-slate-300 text-[11px] leading-relaxed">
                                      Your wallet has <strong className="text-white font-mono">₹{walletBalance}</strong>, but the total fare payable is <strong className="text-white font-mono">₹{(selectedEst ? selectedEst.totalFare : 0) + driverTip}</strong>. You are short by <strong className="text-rose-400 font-mono font-bold">₹{((selectedEst ? selectedEst.totalFare : 0) + driverTip) - walletBalance}</strong>.
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap gap-2 pt-2 border-t border-rose-500/20">
                                  <button 
                                    type="button" 
                                    onClick={() => handleAddWalletMoney(((selectedEst ? selectedEst.totalFare : 0) + driverTip) - walletBalance)} 
                                    className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl shadow-lg transition flex items-center justify-center space-x-1.5"
                                  >
                                    <i className="fa-solid fa-plus-circle text-sm"></i>
                                    <span>Add ₹{((selectedEst ? selectedEst.totalFare : 0) + driverTip) - walletBalance} Wallet Balance</span>
                                  </button>
                                  <button 
                                    type="button" 
                                    onClick={() => setPaymentMethod('UPI')} 
                                    className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-cyan-400 border border-slate-700 font-bold text-xs rounded-xl transition"
                                  >
                                    Pay via UPI Direct
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* CONFIRM BOOKING FINAL CTA */}
                          <button onClick={handleCreateBooking} className="w-full py-4 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-base shadow-lg shadow-cyan-500/25 transition mt-3">
                            ⚡ CONFIRM & ASSIGN Vaayu DRIVER
                          </button>
                        </div>

                      </div>
                    )}

                  </div>
                )}

              </div>
            )}

            {/* VIEW 2: MY ORDERS & TRIP HISTORY */}
            {currentView === 'ORDERS_HISTORY' && (
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="v2-page-head" data-testid="page-orders"><div><h2>Deliveries</h2><p>Everything you have sent, past and current.</p></div></div>
                <div className="flex justify-between items-center bg-slate-900 p-5 rounded-2xl border border-slate-800">
                  <p className="text-sm text-slate-400" data-testid="orders-history-title">All active and completed transport orders</p>
                  <button onClick={() => { setCurrentView('BOOKING'); setBookingStep('LOCATION'); }} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl transition">
                    + Book New Truck
                  </button>
                </div>

                {tripHistory.length === 0 ? (
                  <div className="bg-slate-900 p-12 rounded-2xl border border-slate-800 text-center space-y-3">
                    <div className="text-4xl text-slate-600"></div>
                    <h3 className="text-lg font-bold text-slate-300">No orders found</h3>
                    <p className="text-xs text-slate-500">You haven't placed any transport bookings yet.</p>
                    <button onClick={() => { setCurrentView('BOOKING'); setBookingStep('LOCATION'); }} className="px-6 py-2.5 bg-cyan-500 text-slate-950 font-black text-xs rounded-xl shadow-lg">
                      Book your first truck now
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {tripHistory.map((t, idx) => (
                      <div key={idx} className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-3">
                        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                            <span data-testid="history-status" className={`text-xs font-bold px-3 py-1 rounded-full border uppercase ${statusClasses(t)}`}>
                              {statusLabel(t)}
                            </span>
                            <span className="text-xs font-mono text-cyan-400 font-bold">{t.id}</span>
                            {t.isOutstation && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">Outstation</span>
                            )}
                            {t.dispatchMode === 'SCHEDULED' && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-400">
                                📅 {t.scheduledDate} ({t.scheduledTimeSlot})
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400 font-mono">
                            {new Date(t.createdAt).toLocaleDateString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                          <div className="space-y-1.5">
                            <p className="text-slate-400"><strong className="text-slate-200">Vehicle:</strong> {t.vehicleName}</p>
                            <p className="text-slate-400"><strong className="text-slate-200">Goods:</strong> <span className="text-white font-bold">{t.goodsCategory || 'General Cargo'}</span> {t.isFragile && <span className="text-rose-400 font-bold text-[10px]"> ( FRAGILE)</span>}</p>
                            <p className="text-slate-400"><strong className="text-slate-200">Pickup:</strong> {t.pickupAddress}</p>
                            <p className="text-slate-400"><strong className="text-slate-200">Drop:</strong> {t.dropAddress}</p>
                          </div>
                          <div className="space-y-1.5">
                            <p className="text-slate-400"><strong className="text-slate-200">Driver:</strong> {t.driver ? t.driver.name : 'Vaayu Partner'} ({t.driver ? t.driver.phone : 'Unassigned'})</p>
                            {t.receiverName && <p className="text-slate-400"><strong className="text-slate-200">Receiver:</strong> {t.receiverName} {maskPhone(t.receiverPhone)}</p>}
                            <p className="text-slate-400"><strong className="text-slate-200">Total fare:</strong> <span className="font-mono text-emerald-400 font-bold text-sm">₹{t.totalFare}</span></p>
                          </div>
                        </div>
                        {t.status === 'DELIVERED' && window.VaayuDeliveryProof && React.createElement(window.VaayuDeliveryProof, { trip: t })}

                        <div className="pt-2 border-t border-slate-800 flex justify-end flex-wrap gap-2">
                          {CUSTOMER_CANCELLABLE.includes(t.status) && (
                            <button data-testid="history-cancel" disabled={cancellingId === t.id} onClick={() => handleCancelTrip(t)} className="px-3.5 py-2 bg-slate-950 hover:bg-rose-500/10 text-rose-400 text-xs font-bold rounded-xl border border-slate-800 transition disabled:opacity-50">
                              {cancellingId === t.id ? 'Cancelling…' : 'Cancel'}
                            </button>
                          )}
                          {['DELIVERED', 'CANCELLED', 'FAILED'].includes(t.status) && (
                            <button data-testid="history-book-again" onClick={() => handleBookAgain(t)} className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-cyan-400 text-xs font-bold rounded-xl border border-slate-800 transition flex items-center">
                              <i className="fa-solid fa-rotate-right mr-1.5"></i> Book again
                            </button>
                          )}
                          {t.status === 'DELIVERED' && (
                            <button onClick={() => setInvoiceTrip(t)} className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-emerald-400 text-xs font-bold rounded-xl border border-slate-800 transition flex items-center">
                              <i className="fa-solid fa-file-invoice mr-1.5"></i> GST tax invoice
                            </button>
                          )}
                          <button onClick={() => { setActiveTrip(t); setCurrentView('BOOKING'); }} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-400 text-xs font-bold rounded-xl border border-slate-700 transition">
                            Track / details
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW 3: ACCOUNT & SAVED ADDRESSES */}
            {currentView === 'ACCOUNT' && (
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="v2-page-head" data-testid="page-account"><div><h2>Your account</h2><p>Your details, saved places and sign-in.</p></div></div>
                
                {/* ACCOUNT PROFILE CARD */}
                <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4">
                  <div className="flex justify-between items-center">
                    <h2 className="text-xl font-bold text-white flex items-center">
                      Profile & customer details
                    </h2>
                    {!isEditingProfile && (
                      <button data-testid="edit-profile" onClick={() => { setProfileForm({ name: currentUser.name || '', email: currentUser.email || '', city: currentUser.city || 'Hyderabad' }); setProfileMsg(''); setIsEditingProfile(true); }} className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-cyan-400 border border-slate-800 rounded-xl text-xs font-bold">
                        <i className="fa-solid fa-pen mr-1.5"></i>Edit
                      </button>
                    )}
                  </div>

                  {isEditingProfile ? (
                    <form onSubmit={handleSaveProfile} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
                      <label className="block">
                        <span className="text-slate-400 block font-medium mb-1">Full name</span>
                        <input data-testid="profile-name" value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} maxLength={80} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500" />
                      </label>
                      <label className="block">
                        <span className="text-slate-400 block font-medium mb-1">Mobile number (sign-in, cannot be changed)</span>
                        <input value={currentUser.phone || ''} disabled className="w-full bg-slate-950/50 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-500 font-mono" />
                      </label>
                      <label className="block">
                        <span className="text-slate-400 block font-medium mb-1">Email (optional)</span>
                        <input data-testid="profile-email" type="email" value={profileForm.email} onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })} maxLength={120} placeholder="you@example.com" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500" />
                      </label>
                      <label className="block">
                        <span className="text-slate-400 block font-medium mb-1">City</span>
                        <input value={profileForm.city} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} maxLength={60} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500" />
                      </label>
                      <div className="md:col-span-2 flex items-center gap-3">
                        <button data-testid="save-profile" type="submit" className="px-4 py-2 bg-cyan-500 text-slate-950 font-bold text-xs rounded-xl shadow">Save profile</button>
                        <button type="button" onClick={() => { setIsEditingProfile(false); setProfileMsg(''); }} className="px-4 py-2 bg-slate-950 text-slate-300 border border-slate-800 font-bold text-xs rounded-xl">Cancel</button>
                        {profileMsg && <span className="text-xs text-rose-400">{profileMsg}</span>}
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
                      <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                        <span className="text-slate-400 block font-medium">Full name</span>
                        <strong data-testid="profile-name-view" className="text-white text-sm block mt-0.5">{currentUser.name}</strong>
                      </div>
                      <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                        <span className="text-slate-400 block font-medium">Mobile number</span>
                        <strong className="text-emerald-400 font-mono text-sm block mt-0.5">{currentUser.phone}</strong>
                      </div>
                      <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                        <span className="text-slate-400 block font-medium">Email</span>
                        <strong data-testid="profile-email-view" className="text-white text-sm block mt-0.5">{currentUser.email || 'Not added'}</strong>
                      </div>
                      <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                        <span className="text-slate-400 block font-medium">City</span>
                        <strong className="text-cyan-400 text-sm block mt-0.5">{currentUser.city || 'Hyderabad'}</strong>
                      </div>
                      {profileMsg && <p className="md:col-span-2 text-xs text-emerald-400">{profileMsg}</p>}
                    </div>
                  )}
                </div>

                {/* SAVED ADDRESSES MANAGER (stored on the account) */}
                <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4">
                  <h3 className="text-lg font-bold text-white flex items-center">
                    Saved addresses
                  </h3>

                  {savedAddresses.length === 0 ? (
                    <p data-testid="no-saved-addresses" className="text-xs text-slate-400">No saved addresses yet. Add one below, or use the bookmark button next to a pickup or drop while booking.</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {savedAddresses.map(addr => (
                        <div key={addr.id} data-testid="saved-address" className="p-4 bg-slate-950 border border-slate-800 rounded-2xl space-y-2 relative group hover:border-cyan-500 transition">
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-cyan-400 flex items-center">
                              <i className="fa-solid fa-location-dot mr-1.5"></i> {addr.label}
                            </span>
                            <button data-testid="delete-address" onClick={() => { if (window.confirm(`Delete "${addr.label}"?`)) handleDeleteSavedAddress(addr.id); }} title="Delete address" className="text-slate-500 hover:text-rose-400 font-bold text-xs p-0.5">
                              ✕
                            </button>
                          </div>
                          <p className="text-xs text-slate-300 line-clamp-2">{addr.address}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <button onClick={() => { setPickupAddress(addr.address); setPickupCoords({ lat: addr.lat, lng: addr.lng }); setPickupCoordinatesConfirmed(true); setGpsError(''); setCurrentView('BOOKING'); setBookingStep('LOCATION'); }} className="py-1.5 bg-slate-900 hover:bg-cyan-500 hover:text-slate-950 text-slate-300 text-[11px] font-bold rounded-xl transition border border-slate-800">
                              Use as Pickup
                            </button>
                            <button onClick={() => { setDropAddress(addr.address); setDropCoords({ lat: addr.lat, lng: addr.lng }); setCurrentView('BOOKING'); setBookingStep('LOCATION'); }} className="py-1.5 bg-slate-900 hover:bg-cyan-500 hover:text-slate-950 text-slate-300 text-[11px] font-bold rounded-xl transition border border-slate-800">
                              Use as Drop
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* ADD NEW ADDRESS FORM: the address must be chosen from search so its map location is real */}
                  <form onSubmit={handleAddSavedAddress} className="pt-4 border-t border-slate-800 space-y-3">
                    <h4 className="text-xs font-bold text-slate-300">Add new address</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input data-testid="new-address-label" type="text" value={newAddrLabel} onChange={(e) => setNewAddrLabel(e.target.value)} maxLength={40} placeholder="Name (e.g. Home, Shop, Warehouse 2)" className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white" />
                      <div className="relative">
                        <input data-testid="new-address-search" type="text" value={newAddrText} onChange={(e) => searchNewAddress(e.target.value)} placeholder="Search the address..." className={`w-full bg-slate-950 border rounded-xl px-3 py-2 text-xs text-white ${newAddrPick ? 'border-emerald-500' : 'border-slate-800'}`} />
                        {newAddrResults.length > 0 && (
                          <div className="absolute z-20 left-0 right-0 mt-1 bg-slate-950 border border-slate-800 rounded-xl max-h-56 overflow-y-auto shadow-2xl">
                            {newAddrResults.map((item, i) => (
                              <button type="button" key={`${item.name}-${i}`} data-testid="new-address-result" onClick={async () => { const it = await window.vaayuPlace(item, pickupCoords); if (!it) return; setNewAddrPick({ address: it.name, lat: it.lat, lng: it.lng }); setNewAddrText(it.name); setNewAddrResults([]); }} className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 border-b border-slate-900">
                                <span className="block font-bold text-white">{item.title || item.name}</span>
                                {item.subtitle && <span className="block text-[11px] text-slate-400">{item.subtitle}</span>}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button data-testid="save-address" type="submit" className="px-4 py-2 bg-cyan-500 text-slate-950 font-bold text-xs rounded-xl shadow">
                        + Save Address
                      </button>
                      {addrMsg && <span data-testid="address-msg" className="text-xs text-slate-300">{addrMsg}</span>}
                    </div>
                  </form>
                </div>

              </div>
            )}

            {/* VIEW 4: Vaayu WALLET & PAYMENTS */}
            {currentView === 'WALLET' && (
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="v2-page-head" data-testid="page-wallet"><div><h2>Your wallet</h2><p>Your wallet pays for deliveries. Top it up any time.</p></div></div>
                
                {/* WALLET BALANCE CARD */}
                <div className="v2-wallet v2-wallet-cust">
                  <small>Wallet balance</small>
                  <div className="bal">₹{walletBalance.toLocaleString()}</div>
                  {walletMsg && (
                    <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 font-bold">
                      {walletMsg}
                    </div>
                  )}

                  {/* QUICK TOP-UP BUTTONS */}
                  <div className="space-y-2">
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {[500, 1000, 2000].map((a) => <button key={a} type="button" className="v2-btn ghost" onClick={() => handleAddWalletMoney(a)}>+ ₹{a.toLocaleString('en-IN')}</button>)}
                    </div>
                    <form onSubmit={(e) => { e.preventDefault(); handleAddWalletMoney(customTopUp); }} className="flex gap-2 pt-1">
                      <input type="number" min={walletInfo?.limits?.topUpMin || 10} max={walletInfo?.limits?.topUpMax || 10000} step="0.01" value={customTopUp} onChange={(e) => setCustomTopUp(e.target.value)} placeholder="Other amount (₹)" className="flex-1 v2-input" />
                      <button type="submit" disabled={walletBusy || !customTopUp} className="v2-btn" style={{ height: 48 }}>{walletBusy ? 'Adding…' : 'Add'}</button>
                    </form>
                    {walletInfo && (
                      <p className="text-[10px] text-slate-500">
                        {walletInfo.gateway === 'SIMULATED' ? 'Test money: no real payment is taken until a payment provider is connected. ' : ''}
                        Top-up ₹{walletInfo.limits.topUpMin}–₹{Number(walletInfo.limits.topUpMax).toLocaleString('en-IN')} at a time; wallet holds up to ₹{Number(walletInfo.limits.walletMax).toLocaleString('en-IN')}.
                      </p>
                    )}
                    {walletInfo && !walletInfo.topUpAvailable && (
                      <p className="text-[11px] text-amber-400 font-semibold">Adding money is switched off on this server.</p>
                    )}
                  </div>
                </div>

                {/* TRANSACTIONS HISTORY LOG */}
                <div className="v2-card v2-card-gap">
                  <h3 className="v2-h">Statement</h3>

                  <div className="space-y-2 text-xs">
                    {!walletInfo && <p className="text-slate-500">Loading…</p>}
                    {walletInfo && walletInfo.transactions.length === 0 && <div className="v2-empty">Nothing yet.</div>}
                    {walletInfo && walletInfo.transactions.map(tx => {
                      const label = ({ CUSTOMER_TOPUP: 'Money added', TRIP_ESCROW: 'Trip fare held', TRIP_REFUND: 'Trip fare refunded', ESCROW_EXPIRY: 'Trip fare released', TRIP_ADJUSTMENT: 'Trip adjustment', GOODWILL_CREDIT: 'Credit from Vaayu support' })[tx.type] || tx.description || 'Wallet entry';
                      const credit = tx.amountPaise > 0;
                      return (
                        <div key={tx.entryId} className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 flex justify-between items-center">
                          <div>
                            <p className="font-bold text-white">{label}{tx.tripId ? <span className="text-slate-500 font-mono font-normal"> · {tx.tripId}</span> : null}</p>
                            <p className="text-[10px] text-slate-400 font-mono">{new Date(tx.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                          </div>
                          <span className={`font-mono font-bold ${credit ? 'text-emerald-400' : 'text-rose-400'}`}>{credit ? '+' : '−'} ₹{Math.abs(Number(tx.amount)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            )}

            {/* VIEW: PARCELS OTHER PEOPLE ARE SENDING TO ME */}
            {currentView === 'INCOMING' && (
              <div className="max-w-4xl mx-auto space-y-4">
                <div className="v2-page-head">
                  <div>
                    <h2>Parcels for me</h2>
                    <p>Parcels sent to {maskPhone(currentUser?.phone) || 'your number'}. Give the delivery code to the driver only when the parcel is in your hands.</p>
                  </div>
                  <button onClick={fetchIncomingDeliveries} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-400 text-xs font-bold rounded-xl transition"><i className="fa-solid fa-rotate mr-1"></i> Refresh</button>
                </div>
                {incomingError && <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">{incomingError}</div>}
                {incomingLoading && incomingDeliveries.length === 0 && <p className="text-xs text-slate-500">Loading…</p>}
                {!incomingLoading && !incomingError && incomingDeliveries.length === 0 && (
                  <div className="p-6 bg-slate-900 rounded-2xl border border-slate-800 text-center text-xs text-slate-400">No one is sending you a parcel right now.</div>
                )}
                {incomingDeliveries.map(d => {
                  const done = ['DELIVERED', 'CANCELLED'].includes(d.status);
                  return (
                    <div key={d.id} className="p-4 bg-slate-900 rounded-2xl border border-slate-800 space-y-3 text-xs">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-bold text-white text-sm">From {d.senderName || 'a Vaayu customer'}</p>
                          <p className="text-slate-500 font-mono">{d.id} · {String(d.status).replace(/_/g, ' ')}</p>
                        </div>
                        {d.trackingToken && !done && (
                          <a href={`/public-track.html?token=${encodeURIComponent(d.trackingToken)}`} target="_blank" rel="noopener" className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-lg">Track live</a>
                        )}
                      </div>
                      <p className="text-slate-400">From: <span className="text-white">{d.pickupAddress}</span></p>
                      <p className="text-slate-400">To: <span className="text-white">{d.dropAddress}</span></p>
                      {d.driver && d.driver.name && <p className="text-slate-400">Driver: <span className="text-white">{d.driver.name}{d.driver.vehicleNumber ? ` · ${d.driver.vehicleNumber}` : ''}</span></p>}
                      {!done && d.deliveryOtp && (
                        <div className="flex justify-between items-center p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
                          <span className="font-bold text-emerald-400">Your delivery code</span>
                          <span className="text-2xl font-black font-mono tracking-widest text-emerald-400">{d.deliveryOtp}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* VIEW 5: SETTINGS & PREFERENCES */}
            {currentView === 'SETTINGS' && (
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="v2-page-head" data-testid="page-settings"><div><h2>Preferences</h2><p>Language, alerts and how Vaayu works for you.</p></div></div>
                <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-6">
                  
                  <h2 className="text-xl font-bold text-white flex items-center">
                    App settings & preferences
                  </h2>

                  {/* LANGUAGE SELECTION */}
                  <div className="space-y-3 border-b border-slate-800 pb-5">
                    <label className="text-xs font-bold text-slate-300 block">Preferred language</label>
                    <p className="text-[11px] text-slate-400 -mt-1">Saved to your account. The website and messages use this language.</p>
                    <div className="grid grid-cols-3 gap-3">
                      <button data-testid="lang-en" onClick={() => { if (window.VaayuI18n) window.VaayuI18n.set('en'); }} className={`py-3 rounded-xl border font-bold text-xs transition ${selectedLanguage === 'en' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-400' : 'border-slate-800 bg-slate-950 text-slate-400'}`}>
                        English
                      </button>
                      <button data-testid="lang-te" onClick={() => { if (window.VaayuI18n) window.VaayuI18n.set('te'); }} className={`py-3 rounded-xl border font-bold text-xs transition ${selectedLanguage === 'te' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-400' : 'border-slate-800 bg-slate-950 text-slate-400'}`}>
                        Telugu (తెలుగు)
                      </button>
                      <button data-testid="lang-hi" onClick={() => { if (window.VaayuI18n) window.VaayuI18n.set('hi'); }} className={`py-3 rounded-xl border font-bold text-xs transition ${selectedLanguage === 'hi' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-400' : 'border-slate-800 bg-slate-950 text-slate-400'}`}>
                        Hindi (हिंदी)
                      </button>
                    </div>
                  </div>

                  {/* NOTIFICATION TOGGLES */}
                  <div className="space-y-4">
                    <label className="text-xs font-bold text-slate-300 block">Notification preferences</label>

                    <div className="flex justify-between items-center p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                      <div>
                        <p className="text-xs font-bold text-white">SMS Alerts & Delivery OTPs</p>
                        <p className="text-[11px] text-slate-400">Receive SMS notifications for trip confirmation and OTPs</p>
                      </div>
                      <input data-testid="notif-sms" type="checkbox" checked={notifSms} onChange={(e) => { const v = e.target.checked; setNotifSms(v); savePreference('notifySms', v, () => setNotifSms(!v)); }} className="w-5 h-5 accent-cyan-500" />
                    </div>

                    <div className="flex justify-between items-center p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                      <div>
                        <p className="text-xs font-bold text-white">WhatsApp live tracking updates</p>
                        <p className="text-[11px] text-slate-400">Receive real-time driver tracking links on WhatsApp</p>
                      </div>
                      <input data-testid="notif-whatsapp" type="checkbox" checked={notifWhatsapp} onChange={(e) => { const v = e.target.checked; setNotifWhatsapp(v); savePreference('notifyWhatsapp', v, () => setNotifWhatsapp(!v)); }} className="w-5 h-5 accent-cyan-500" />
                    </div>
                  </div>

                  {settingsMsg && <p data-testid="settings-msg" className="text-xs text-slate-300">{settingsMsg}</p>}
                </div>
              </div>
            )}

            {/* VIEW 6: 24/7 SUPPORT & HELP CENTER */}
            {currentView === 'SUPPORT' && (
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="v2-page-head" data-testid="page-support"><div><h2>Help centre</h2><p>Ask a question or follow a request.</p></div></div>
                <div className="v2-card space-y-6">
                  
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="v2-h">24/7 customer support and help centre</h3>
                      <p className="text-sm text-slate-500">Get immediate help with trip issues, driver assistance, or billing queries</p>
                    </div>
                    <button data-testid="request-callback" disabled={callbackBusy} onClick={() => handleRequestCallback(null)} className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl shadow-lg flex items-center disabled:opacity-60">
                      <i className="fa-solid fa-phone mr-1.5"></i> {callbackBusy ? 'Sending…' : 'Request a call back'}
                    </button>
                  </div>

                  {callbackMsg && <p data-testid="callback-msg" className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300">{callbackMsg}</p>}

                  {/* RAISE A TICKET */}
                  <form onSubmit={handleRaiseTicket} className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-3">
                    <h3 className="text-sm font-bold text-slate-200">Raise a support ticket</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <select data-testid="ticket-category" value={ticketForm.category} onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white">
                        {['Delivery issue', 'Driver behaviour', 'Damaged or missing goods', 'Payment or refund', 'Wallet', 'Account', 'Other'].map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <select data-testid="ticket-trip" value={ticketForm.tripId} onChange={(e) => setTicketForm({ ...ticketForm, tripId: e.target.value })} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white">
                        <option value="">Not about a specific booking</option>
                        {tripHistory.slice(0, 20).map(t => <option key={t.id} value={t.id}>{t.id} · {statusLabel(t)} · {(t.dropAddress || '').slice(0, 30)}</option>)}
                      </select>
                    </div>
                    <textarea data-testid="ticket-subject" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} maxLength={200} rows={2} placeholder="What went wrong? (up to 200 characters)" className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white" />
                    <div className="flex items-center gap-3">
                      <button data-testid="raise-ticket" type="submit" className="px-4 py-2 bg-cyan-500 text-slate-950 font-bold text-xs rounded-xl">Raise ticket</button>
                      {ticketMsg && <span data-testid="ticket-msg" className="text-xs text-slate-300">{ticketMsg}</span>}
                    </div>
                  </form>

                  {/* MY TICKETS */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-300">My tickets</h3>
                    {ticketsLoading && myTickets.length === 0 ? (
                      <p className="text-xs text-slate-500">Loading…</p>
                    ) : myTickets.length === 0 ? (
                      <p data-testid="no-tickets" className="text-xs text-slate-500">You have not raised any tickets.</p>
                    ) : myTickets.map(t => (
                      <div key={t.id} data-testid="my-ticket" className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-2">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-xs font-bold text-white">{t.subject}</span>
                          <span data-testid="my-ticket-status" className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${t.status === 'RESOLVED' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : t.status === 'IN_PROGRESS' ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'}`}>
                            {t.status === 'RESOLVED' ? 'Resolved' : t.status === 'IN_PROGRESS' ? 'In progress' : 'Open'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">{t.category}{t.tripId ? ` · ${t.tripId}` : ''} · {new Date(t.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
                        {(t.replies || []).map((r, i) => (
                          <div key={i} className="p-2.5 bg-slate-900 rounded-lg border border-slate-800 text-xs text-slate-300">
                            <span className="font-bold text-cyan-400">Vaayu support: </span>{r.reply}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>

                  {/* FAQ ACCORDION */}
                  <div className="space-y-3 pt-2">
                    <h3 className="v2-h">Frequently asked questions</h3>

                    <div className="v2-faq space-y-1">
                      <h3 className="v2-h">How do the pickup and delivery codes work?</h3>
                      <p>Every booking has two 4-digit codes. The sender gives the pickup code to the driver when handing over the parcel. The receiver gives the delivery code to the driver only after checking the parcel has arrived safely. If you named a different receiver, they see the delivery code in their own Vaayu account under "Parcels for me".</p>
                    </div>

                    <div className="v2-faq space-y-1">
                      <h3 className="v2-h">What is the maximum load capacity of Tata Ace?</h3>
                      <p>Vaayu Ace (Tata Ace 7ft) has a payload limit of 750 kg and deck dimensions of 7ft x 4.8ft x 4.8ft.</p>
                    </div>
                  </div>

                </div>
              </div>
            )}

          </main>
          </div>

          {/* LIVE SUPPORT CHAT MODAL */}
          {showSupportModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <h3 className="font-bold text-white text-base flex items-center">
                    Vaayu support assistant
                  </h3>
                  <button onClick={() => setShowSupportModal(false)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>
                <div className="space-y-3 text-xs">
                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-slate-300">
                    <p className="font-bold text-cyan-400 mb-1">Support agent:</p>
                    How can we assist you with order #{activeTrip ? activeTrip.id : 'Vaayu'}?
                  </div>
                  <div className="grid grid-cols-1 gap-2 pt-2">
                    <button onClick={async () => {
                      try {
                        const res = await fetch('/api/support/tickets/create', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            category: 'Driver Delay Escalation',
                            subject: activeTrip?.driver?.name ? `Customer reported delay for driver ${activeTrip.driver.name}` : 'Customer requested live trip escalation',
                            tripId: activeTrip?.id || null
                          })
                        });
                        const data = await res.json();
                        setSupportTicketNotice(data.success ? `Ticket ${data.ticket?.id || ''} sent to our operations team. You can follow it under Support → My tickets.` : (data.error || 'Could not send the request. Please try again.'));
                      } catch (_) {
                        setSupportTicketNotice('Could not reach support. Check your connection and try again.');
                      }
                    }} className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-left text-slate-300 font-medium">
                      🚨 Driver is delayed / not moving
                    </button>
                    <button onClick={async () => {
                      try {
                        const res = await fetch('/api/support/tickets/create', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            category: 'Goods Loading & Safety Inquiry',
                            subject: 'Customer asked about goods loading and safety',
                            tripId: activeTrip?.id || null
                          })
                        });
                        const data = await res.json();
                        setSupportTicketNotice(data.success ? `Ticket ${data.ticket?.id || ''} sent to our team. You can follow it under Support → My tickets.` : 'Could not send the request. Please try again.');
                      } catch (_) {
                        setSupportTicketNotice('Could not reach support. Check your connection and try again.');
                      }
                    }} className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-left text-slate-300 font-medium">
                      📦 Question about goods loading & safety
                    </button>
                    <button onClick={async () => { await handleRequestCallback(activeTrip?.id || null); setSupportTicketNotice('Call-back requested. Our team will call you on your registered number.'); }} className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-left text-slate-300 font-medium">
                      📞 Please call me back
                    </button>
                  </div>
                  {supportTicketNotice && (
                    <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 font-medium">
                      {supportTicketNotice}
                    </div>
                  )}
                </div>
                <button onClick={() => { setShowSupportModal(false); setSupportTicketNotice(''); }} className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs transition">
                  Close help window
                </button>
              </div>
            </div>
          )}

          {/* REAL-TIME DRIVER DISPATCH RADAR SEARCH MODAL WITH LIVE TIP BOOSTER */}
          {isDispatching && (
            <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 z-50">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-cyan-500/40 shadow-2xl text-center space-y-5">
                <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full bg-cyan-500/20 animate-ping"></div>
                  <div className="absolute inset-2 rounded-full bg-cyan-500/30 animate-pulse"></div>
                  <div className="w-14 h-14 bg-gradient-to-tr from-cyan-500 to-blue-600 rounded-2xl flex items-center justify-center text-slate-950 font-black text-2xl shadow-xl z-10">
                    🚚
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest block">H3 Spatial dispatch in progress</span>
                  <h3 className="font-black text-white text-lg mt-1">Connecting nearby verified driver...</h3>
                  <p className="text-xs text-slate-400 mt-1">Matching closest rated driver in your dispatch zone...</p>
                </div>

                {/* OVERLAY DRIVER TIP BOOSTER SLIDER */}
                <div className="bg-slate-950 p-4 rounded-2xl border border-emerald-500/30 text-left space-y-3 shadow-inner">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-2">
                      <span className="text-base"></span>
                      <div>
                        <h4 className="text-xs font-bold text-emerald-400">Boost driver acceptance tip</h4>
                        <p className="text-[10px] text-slate-400">Slide to add/increase tip for faster driver match</p>
                      </div>
                    </div>
                    <span className="text-sm font-mono font-black text-emerald-400 bg-emerald-500/20 px-2.5 py-1 rounded-xl border border-emerald-500/30">
                      ₹{driverTip}
                    </span>
                  </div>

                  <input 
                    type="range" 
                    min="0" 
                    max="500" 
                    step="10" 
                    value={driverTip} 
                    onChange={(e) => setDriverTip(Number(e.target.value))} 
                    className="w-full accent-emerald-400 cursor-pointer h-2 bg-slate-900 rounded-lg"
                  />

                  <div className="flex items-center space-x-2 pt-0.5 overflow-x-auto no-scrollbar">
                    {[0, 30, 50, 100, 200, 300].map(amt => (
                      <button 
                        key={amt} 
                        type="button" 
                        onClick={() => setDriverTip(amt)} 
                        className={`px-2.5 py-1 rounded-xl text-xs font-bold transition flex-shrink-0 border ${driverTip === amt ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow' : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-emerald-500/50'}`}
                      >
                        {amt === 0 ? 'No Tip' : `+₹${amt}`}
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-center font-semibold text-cyan-400 pt-1">
                    {driverTip > 0 ? `⚡ Tip of ₹${driverTip} added! Driver acceptance probability boosted to 99.9%! 🚀` : `💡 Slide or tap to add tip to speed up assignment.`}
                  </p>
                </div>

                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-[11px] text-slate-300 font-mono">
                  ⚡ Dispatch Mode: <strong className="text-emerald-400">{driverTip > 0 ? `Priority H3 Boost (+₹${driverTip})` : 'Standard H3 Spatial Lock'}</strong>
                </div>
              </div>
            </div>
          )}

          {/* GST TAX INVOICE RECEIPT MODAL */}
          {invoiceTrip && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
              <div className="max-w-lg w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-white text-base flex items-center">
                      GST tax billing invoice
                    </h3>
                    <span className="text-[10px] text-slate-400 font-mono">INV-{invoiceTrip.id}</span>
                  </div>
                  <button onClick={() => setInvoiceTrip(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                {/* INVOICE CONTENT SHEET */}
                <div id="invoice-sheet" className="p-5 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-xs">
                  <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                    <div>
                      <h3 className="v2-h">Vaayu logistics Pvt Ltd</h3>
                      <p className="text-[10px] text-slate-400">GSTIN: 36AABCV1234F1Z9 • SAC Code: 996511</p>
                      <p className="text-[10px] text-slate-400">Hyderabad, Telangana, India</p>
                    </div>
                    <div className="text-right">
                      <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-400 rounded text-[10px] font-bold uppercase">Paid & verified</span>
                      <p className="text-[10px] text-slate-400 font-mono mt-1">{new Date(invoiceTrip.createdAt).toLocaleDateString()}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-[11px] bg-slate-900 p-3 rounded-xl">
                    <div>
                      <span className="text-slate-400 block font-semibold">Customer details</span>
                      <strong className="text-white block">{currentUser.name}</strong>
                      <span className="text-slate-400">{currentUser.phone}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-semibold">Assigned driver & truck</span>
                      <strong className="text-white block">{invoiceTrip.driver ? invoiceTrip.driver.name : 'Not assigned'}</strong>
                      <span className="text-slate-400 font-mono">{invoiceTrip.driver ? invoiceTrip.driver.vehicleNumber : ''} ({invoiceTrip.vehicleName})</span>
                    </div>
                  </div>

                  <div className="space-y-1 pt-1">
                    <p className="text-slate-400"><strong className="text-slate-200">Pickup address:</strong> {invoiceTrip.pickupAddress}</p>
                    <p className="text-slate-400"><strong className="text-slate-200">Drop address:</strong> {invoiceTrip.dropAddress}</p>
                  </div>

                  <div className="border-t border-slate-800 pt-3 space-y-1.5">
                    <div className="flex justify-between text-slate-400">
                      <span>Freight charges (Base + distance):</span>
                      <span className="text-white font-mono">₹{Math.round(invoiceTrip.totalFare * 0.82)}</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>CGST (9%) + SGST (9%):</span>
                      <span className="text-white font-mono">₹{Math.round(invoiceTrip.totalFare * 0.18)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-400 font-bold text-sm pt-2 border-t border-slate-800">
                      <span>Total amount paid:</span>
                      <span className="font-mono text-base">₹{invoiceTrip.totalFare}</span>
                    </div>
                  </div>
                </div>

                <div className="flex space-x-2 pt-1">
                  <button onClick={() => window.print()} className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl shadow transition flex items-center justify-center space-x-1.5">
                    <i className="fa-solid fa-print"></i>
                    <span>Print / save PDF invoice</span>
                  </button>
                  <button onClick={() => setInvoiceTrip(null)} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition">
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* LIVE IN-APP DRIVER CHAT MODAL */}
          {showChatModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
              <div className="max-w-md w-full bg-slate-900 rounded-3xl border border-slate-800 shadow-2xl flex flex-col h-[560px] overflow-hidden">
                
                {/* CHAT HEADER */}
                <div className="p-4 bg-slate-950 border-b border-slate-800 flex justify-between items-center">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-full bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 flex items-center justify-center text-xl font-bold">
                      🚚
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-sm">
                        {activeTrip?.driver?.name || 'Driver assigned soon'}
                      </h4>
                      <div className="flex items-center space-x-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                        <span className="text-[10px] text-emerald-400 font-bold">Driver online & navigating</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => { setShowChatModal(false); setShowCallModal(true); }}
                      className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500 hover:text-slate-950 flex items-center justify-center text-xs transition"
                      title="Call Driver"
                    >
                      <i className="fa-solid fa-phone"></i>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowChatModal(false)}
                      className="w-8 h-8 rounded-xl bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center text-sm"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* MESSAGES THREAD BODY */}
                <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-900/60 no-scrollbar">
                  {chatMessages.length === 0 ? (
                    <div className="text-center py-8 text-slate-500 text-xs">
                      <p>No messages yet. Send a message to your driver!</p>
                    </div>
                  ) : (
                    chatMessages.map((msg, idx) => {
                      const isMe = msg.senderRole === 'CUSTOMER';
                      return (
                        <div key={idx} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[80%] p-3 rounded-2xl text-xs space-y-1 ${isMe ? 'bg-cyan-500 text-slate-950 rounded-br-none shadow-lg' : 'bg-slate-950 text-slate-200 border border-slate-800 rounded-bl-none shadow'}`}>
                            <div className="flex justify-between items-center text-[9px] opacity-75 font-semibold">
                              <span>{isMe ? 'You' : msg.senderName}</span>
                              <span className="ml-2">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                            <p className="font-medium text-xs leading-relaxed">{msg.messageText}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* QUICK CHIP REPLIES */}
                <div className="px-3 py-2 bg-slate-950 border-t border-slate-800 flex items-center space-x-1.5 overflow-x-auto no-scrollbar">
                  {[
                    "Where are you currently?",
                    "Goods are ready at entrance",
                    "Please call when arriving",
                    "Handle fragile boxes carefully"
                  ].map((chip, cIdx) => (
                    <button
                      key={cIdx}
                      type="button"
                      onClick={() => handleSendChatMessage(chip)}
                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-cyan-400 border border-slate-800 rounded-xl text-[10px] font-bold flex-shrink-0 transition"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                {/* INPUT BAR */}
                <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center space-x-2">
                  <input
                    type="text"
                    value={newChatMessage}
                    onChange={(e) => setNewChatMessage(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSendChatMessage(); }}
                    placeholder="Type message to driver..."
                    className="flex-1 bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSendChatMessage()}
                    className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-xs transition flex items-center space-x-1"
                  >
                    <span>Send</span>
                    <i className="fa-solid fa-paper-plane text-xs"></i>
                  </button>
                </div>

              </div>
            </div>
          )}

          {/* MASKED DRIVER PHONE CALL MODAL */}
          {showCallModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
              <div className="max-w-sm w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl text-center space-y-5">
                
                <div className="w-20 h-20 mx-auto rounded-full bg-emerald-500/20 text-emerald-400 border-2 border-emerald-500/40 flex items-center justify-center text-4xl shadow-xl animate-pulse">
                  📞
                </div>

                <div>
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest block mb-1">Vaayu Secure call masking</span>
                  <h3 className="text-lg font-black text-white">
                    Calling {activeTrip?.driver?.name || 'your driver'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Virtual proxy number: <strong className="text-cyan-400 font-mono">+91 8000-VAAYU</strong>
                  </p>
                </div>

                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1 text-xs">
                  <p className="text-slate-300 font-medium">Your real mobile number is kept 100% private.</p>
                  <p className="text-[10px] text-slate-500">Connected via Vaayu Telecom Gateway</p>
                </div>

                <div className="flex justify-center space-x-3 pt-2">
                  <a
                    href={`tel:${activeTrip?.driver?.phone || ''}`}
                    className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-2xl text-xs shadow-lg transition flex items-center justify-center space-x-1.5"
                  >
                    <i className="fa-solid fa-phone text-sm"></i>
                    <span>Dial proxy number</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowCallModal(false)}
                    className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-rose-400 font-bold rounded-2xl text-xs transition border border-slate-700"
                  >
                    End Call
                  </button>
                </div>

              </div>
            </div>
          )}

          {/* FLOATING AI SUPPORT AGENT FAB BUTTON */}
          <div className="fixed bottom-6 right-6 z-50">
            <button
              type="button"
              onClick={() => setShowAiChatModal(!showAiChatModal)}
              className="w-14 h-14 bg-gradient-to-tr from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 rounded-full shadow-2xl flex items-center justify-center text-2xl transition-all duration-300 hover:scale-110 border-2 border-cyan-400/50"
              title="24/7 AI Customer Support Agent"
            >
              🤖
            </button>
          </div>

          {/* AI SUPPORT CHATBOT DRAWER MODAL */}
          {showAiChatModal && (
            <div className="fixed bottom-24 right-6 w-96 max-w-[90vw] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl z-50 flex flex-col overflow-hidden animate-fadeIn">
              <div className="bg-slate-950 p-4 border-b border-slate-800 flex justify-between items-center">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-bold text-base border border-cyan-500/30">
                    🤖
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-xs">Vaayu AI support agent</h3>
                    <span className="text-[9px] text-emerald-400 font-bold block">Online 24/7, automated</span>
                  </div>
                </div>
                <button onClick={() => setShowAiChatModal(false)} className="text-slate-400 hover:text-white font-bold text-sm">✕</button>
              </div>

              <div className="p-4 h-72 overflow-y-auto space-y-3 bg-slate-950/60 text-xs">
                {aiChatMessages.map((msg, idx) => (
                  <div key={idx} className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] p-3 rounded-2xl ${msg.sender === 'user' ? 'bg-cyan-500 text-slate-950 font-semibold rounded-tr-none' : 'bg-slate-900 text-slate-200 border border-slate-800 rounded-tl-none space-y-1'}`}>
                      <p>{msg.text}</p>
                      {msg.escalated && (
                        <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 text-[9px] font-bold rounded block w-fit mt-1 border border-emerald-500/30">
                          🎧 ESCALATED TO HUMAN AGENT NEHA SHARMA
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* QUICK ACTION CHIPS */}
              <div className="p-2 bg-slate-950 border-t border-slate-800 flex items-center space-x-1.5 overflow-x-auto no-scrollbar text-[10px]">
                <button onClick={() => handleSendAiChat('Where is my driver location?')} className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-cyan-400 font-bold rounded-lg whitespace-nowrap border border-slate-800">
                  📍 Where is my driver?
                </button>
                <button onClick={() => handleSendAiChat('Helper charges and fare rates')} className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold rounded-lg whitespace-nowrap border border-slate-800">
                  💰 Fare rates
                </button>
                <button onClick={() => handleSendAiChat('Connect me to human agent')} className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 font-bold rounded-lg whitespace-nowrap border border-emerald-500/30">
                  🎧 Talk to Human Agent
                </button>
              </div>

              <div className="p-3 bg-slate-900 border-t border-slate-800 flex items-center space-x-2">
                <input
                  type="text"
                  value={aiChatInput}
                  onChange={(e) => setAiChatInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSendAiChat(); }}
                  placeholder="Ask AI or type 'agent' for human..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <button onClick={() => handleSendAiChat()} className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-xs transition">
                  Send
                </button>
              </div>
            </div>
          )}

        </div>
      );
    }

    vaayuCustomerToken = sessionStorage.getItem('vaayu_customer_token');

    const container = document.getElementById('root');
    if (window.ReactDOM && typeof ReactDOM.createRoot === 'function') {
      const root = ReactDOM.createRoot(container);
      root.render(<CustomerApp />);
    } else if (window.ReactDOM && typeof ReactDOM.render === 'function') {
      ReactDOM.render(<CustomerApp />, container);
    }
  