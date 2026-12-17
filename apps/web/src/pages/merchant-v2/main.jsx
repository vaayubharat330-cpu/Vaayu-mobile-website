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
    let vaayuMerchantToken = null;
    try { vaayuMerchantToken = sessionStorage.getItem('vaayu_merchant_token'); } catch (_) {}
    const nativeMerchantFetch = window.fetch.bind(window);


    // Home strip: wallet first, then what to do next, then the fleet at a glance. Real data only.
    function BusinessHomeStrip({ goTab }) {
      const [wallet, setWallet] = useState(null);
      const [vehicles, setVehicles] = useState(null);
      useEffect(() => {
        fetch('/api/merchant/wallet').then(r => r.json()).then(d => { if (d && d.success !== false) setWallet(d); }).catch(() => {});
        fetch('/api/merchant/vehicles').then(r => r.json()).then(d => { if (d && d.vehicles) setVehicles(d.vehicles); }).catch(() => {});
      }, []);
      const rupee = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
      const v = vehicles || [];
      const free = v.filter(x => x.status === 'ACTIVE' && !x.keepForOwnUse).length;
      const own = v.filter(x => x.status === 'ACTIVE' && x.keepForOwnUse).length;
      const checking = v.filter(x => x.status !== 'ACTIVE' && x.status !== 'REJECTED').length;
      return (
        <div className="grid md:grid-cols-2 gap-4" data-testid="biz-home-strip">
          <div className="v2-wallet">
            <small>Business wallet</small>
            <div className="bal" data-testid="biz-home-balance">{wallet ? rupee(wallet.balance) : '...'}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="v2-btn" onClick={() => goTab('money')} data-testid="biz-home-add-money">Add money</button>
              <button type="button" className="v2-btn ghost" onClick={() => goTab('money')}>GST files</button>
            </div>
          </div>
          <div className="v2-card">
            <h3 className="v2-h">Your vehicles</h3>
            <div style={{ fontSize: 15, margin: '8px 0' }} data-testid="biz-home-fleet">
              {v.length === 0 ? 'Own a vehicle? Add it. When it is free it can earn from Vaayu deliveries.' : `${v.length} vehicle${v.length === 1 ? '' : 's'}: ${free} free for Vaayu orders${own ? ', ' + own + ' kept for your work' : ''}${checking ? ', ' + checking + ' being checked' : ''}`}
            </div>
            <button type="button" className="v2-btn ghost" onClick={() => goTab('fleet')} data-testid="biz-home-manage">Manage vehicles</button>
          </div>
        </div>
      );
    }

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

    // Shared helpers for the Business money and fleet pages.
    // One address row with suggestions as you type (the same search the customer page and the app use).
    function BizPlaceRow({ label, drop, value, onChange, onPick, placeholder, testId, onOpenPicker }) {
      const [results, setResults] = useState([]);
      const [open, setOpen] = useState(false);
      const timer = useRef(null);
      const type = (q) => {
        onChange(q);
        if (timer.current) clearTimeout(timer.current);
        if (!q.trim() || q.trim().length < 3) { setResults([]); return; }
        timer.current = setTimeout(async () => {
          try { const r = await fetch('/api/geocoding/search?suggest=1&q=' + encodeURIComponent(q.trim())); const d = await r.json(); setResults(d.success ? (d.results || []).slice(0, 5) : []); setOpen(true); } catch (_) { setResults([]); }
        }, 250);
      };
      return (
        <div className="v2-route-row" style={{ position: 'relative' }}>
          <span className={'v2-route-dot' + (drop ? ' drop' : '')}></span>
          <label className="v2-route-input-wrap"><span className="lbl">{label}</span>
            <input type="text" value={value} onChange={(e) => type(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} className="v2-route-input" placeholder={placeholder} data-testid={testId} autoComplete="off" required />
          </label>
          {onOpenPicker && <button type="button" onClick={onOpenPicker} data-testid={testId ? testId + '-places' : undefined} style={{ position: 'absolute', right: 12, top: 12, background: 'none', border: 0, color: '#B05804', font: '700 13px/18px var(--body, inherit)', cursor: 'pointer' }}>Saved and map</button>}
          {open && results.length > 0 && (
            <ul className="v2-suggest">
              {results.map((r, i) => (
                <li key={i}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={async () => { const it = await window.vaayuPlace(r); if (!it) return; onChange(it.name || it.address || it.title); if (it.lat != null) onPick({ lat: Number(it.lat), lng: Number(it.lng) }); setOpen(false); }}>{r.name || r.address || r.title}</button></li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    // Saved and recent places belong to the person, so they use the customer sign-in, not the business token.
    function custFetch(url, opts) {
      let t = null; try { t = sessionStorage.getItem('vaayu_customer_token'); } catch (_) {}
      const o = opts || {};
      return nativeMerchantFetch(url, { ...o, headers: { ...(o.headers || {}), ...(t ? { Authorization: 'Bearer ' + t } : {}) } });
    }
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
          const res = await custFetch('/api/customer/addresses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label, address: saving.address, lat: saving.lat, lng: saving.lng }) });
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
    const bizRupee = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    async function bizCall(url, opts) {
      const r = await fetch(url, opts);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) throw new Error((d && (d.error && (d.error.message || d.error))) || 'Something went wrong. Please try again.');
      return d;
    }
    const bizPost = (url, body) => bizCall(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    // Fleet: own vehicles that can earn when they are free.
    function BusinessFleetPanel() {
      const [vehicles, setVehicles] = useState(null);
      const [msg, setMsg] = useState('');
      const [open, setOpen] = useState(null);
      const [plan, setPlan] = useState({ start: '', end: '', label: '' });
      const [form, setForm] = useState({ registrationNumber: '', vehicleId: 'v_ace', gstin: '', baseAddress: '', driverName: '', driverPhone: '' });
      const load = async () => { try { setVehicles((await bizCall('/api/merchant/vehicles')).vehicles || []); } catch (e) { setMsg(String(e.message || e)); setVehicles([]); } };
      useEffect(() => { load(); }, []);
      const addVehicle = async (e) => {
        e.preventDefault();
        try {
          await bizPost('/api/merchant/vehicles', { registrationNumber: form.registrationNumber, vehicleId: form.vehicleId, gstin: form.gstin, baseAddress: form.baseAddress, driver: { name: form.driverName, phone: form.driverPhone } });
          setForm({ registrationNumber: '', vehicleId: 'v_ace', gstin: '', baseAddress: '', driverName: '', driverPhone: '' }); setMsg('Vehicle added. It will be approved after a check.'); load();
        } catch (er) { setMsg(String(er.message || er)); }
      };
      const keep = async (v, on) => { try { await bizPost('/api/merchant/vehicles/own-use', { vehicleId: v.id, keepForOwnUse: on }); load(); } catch (er) { setMsg(String(er.message || er)); } };
      const addJob = async (v) => {
        try {
          if (!plan.start || !plan.end) throw new Error('Choose a start and an end time.');
          await bizPost('/api/merchant/vehicles/schedule', { vehicleId: v.id, start: new Date(plan.start).toISOString(), end: new Date(plan.end).toISOString(), label: plan.label });
          setPlan({ start: '', end: '', label: '' }); setMsg('Job added. Vaayu will not send orders that clash with it.'); load();
        } catch (er) { setMsg(String(er.message || er)); }
      };
      const dropJob = async (s) => { try { await bizPost('/api/merchant/vehicles/schedule/remove', { scheduleId: s.id }); load(); } catch (er) { setMsg(String(er.message || er)); } };
      const chip = (v) => v.status === 'ACTIVE' ? (v.keepForOwnUse ? ['off', 'Kept for your own work'] : ['ok', 'Free for Vaayu orders']) : v.status === 'REJECTED' ? ['off', 'Not approved'] : v.status === 'SUSPENDED' ? ['off', 'On hold'] : ['', 'Being checked'];
      const list = vehicles || [];
      const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      return (
        <div className="space-y-6" data-testid="biz-fleet">
          <div className="v2-page-head">
            <div><h2>Your fleet</h2><p>Add your own vehicles. When one is free it takes Vaayu deliveries and the money goes to your wallet.</p></div>
          </div>
          {msg && <div className="v2-card v2-toast" data-testid="biz-fleet-msg">{msg}</div>}
          <div className="v2-grid2">
            <div className="v2-card">
              <h3 className="v2-h">Vehicles</h3>
              <p className="v2-sub">You choose the driver. Vaayu only checks their driving licence.</p>
              {vehicles && list.length === 0 && <div className="v2-empty" data-testid="biz-no-vehicles">No vehicles yet. Add your first one.</div>}
              {list.map((v) => {
                const [cls, text] = chip(v);
                return (
                  <div key={v.id} className="v2-item" data-testid={`biz-vehicle-${v.id}`}>
                    <div className="top"><span className="plate">{v.registrationNumber}</span><span className={`v2-chip ${cls}`}>{text}</span></div>
                    <div className="meta">{v.driver && v.driver.name ? v.driver.name : 'Driver not added'} · {v.gstin ? 'GST ' + v.gstin : 'No GST number'}</div>
                    {(v.driverStatus === 'CHECKING' || v.driverStatus === 'READY') && <div className="meta" data-testid={`biz-driver-${v.id}`}>{v.driverStatus === 'READY' ? 'Driver can sign in to the Vaayu Partner app and take orders.' : 'Driver can sign in to the Vaayu Partner app. Orders start after Vaayu checks the driving licence.'}</div>}
                    {v.status === 'ACTIVE' && (
                      <>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, fontSize: 14 }}>
                          <input type="checkbox" checked={!!v.keepForOwnUse} onChange={(e) => keep(v, e.target.checked)} /> Keep for my own work
                        </label>
                        {(v.schedules || []).map((s) => (
                          <div key={s.id} className="meta" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                            <span>{s.label || 'My job'} · {fmt(s.start)} to {fmt(s.end)}</span>
                            <button type="button" className="v2-btn ghost" style={{ height: 32, padding: '0 10px', fontSize: 13 }} onClick={() => dropJob(s)}>Remove</button>
                          </div>
                        ))}
                        <button type="button" className="v2-btn ghost" style={{ height: 38, marginTop: 8 }} onClick={() => setOpen(open === v.id ? null : v.id)} data-testid={`biz-plan-${v.id}`}>Plan my own job</button>
                        {open === v.id && (
                          <div className="v2-form" style={{ marginTop: 10 }}>
                            <div><label className="v2-label">From</label><input type="datetime-local" className="v2-input" value={plan.start} onChange={(e) => setPlan({ ...plan, start: e.target.value })} data-testid="biz-plan-start" /></div>
                            <div><label className="v2-label">Until</label><input type="datetime-local" className="v2-input" value={plan.end} onChange={(e) => setPlan({ ...plan, end: e.target.value })} data-testid="biz-plan-end" /></div>
                            <div className="wide"><label className="v2-label">What is it for? (optional)</label><input className="v2-input" value={plan.label} onChange={(e) => setPlan({ ...plan, label: e.target.value })} /></div>
                            <div className="wide"><button type="button" className="v2-btn" onClick={() => addJob(v)} data-testid="biz-plan-save">Save my job</button></div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <form className="v2-card" onSubmit={addVehicle}>
              <h3 className="v2-h">Add a vehicle</h3>
              <p className="v2-sub">It is approved after a quick check.</p>
              <div className="v2-form">
                <div><label className="v2-label">Registration number</label><input required className="v2-input" placeholder="TS09AB1234" value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} data-testid="biz-veh-plate" /></div>
                <div><label className="v2-label">Vehicle</label>
                  <select className="v2-input" value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                    <option value="v_2w">Bike</option><option value="v_3w">Auto</option><option value="v_ace">Tata Ace</option><option value="v_pickup">Pickup</option>
                  </select></div>
                <div className="wide"><label className="v2-label">GST number (only if the vehicle has one)</label><input className="v2-input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
                <div className="wide"><label className="v2-label">Where it stays (work place)</label><input className="v2-input" value={form.baseAddress} onChange={(e) => setForm({ ...form, baseAddress: e.target.value })} /></div>
                <div><label className="v2-label">Driver name</label><input className="v2-input" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} data-testid="biz-veh-driver-name" /></div>
                <div><label className="v2-label">Driver mobile</label><input className="v2-input" inputMode="numeric" value={form.driverPhone} onChange={(e) => setForm({ ...form, driverPhone: e.target.value })} data-testid="biz-veh-driver-phone" /></div>
                <div className="wide"><button type="submit" className="v2-btn" data-testid="biz-veh-add">Add vehicle</button></div>
              </div>
            </form>
          </div>
        </div>
      );
    }

    // Money: the wallet and the GST files.
    function BusinessMoneyPanel() {
      const thisMonth = new Date().toISOString().slice(0, 7);
      const [wallet, setWallet] = useState(null);
      const [gst, setGst] = useState(null);
      const [month, setMonth] = useState(thisMonth);
      const [msg, setMsg] = useState('');
      const [otherAmt, setOtherAmt] = useState('');
      const load = async () => { try { setWallet(await bizCall('/api/merchant/wallet')); } catch (e) { setMsg(String(e.message || e)); } };
      const loadGst = async (m) => { try { setGst(await bizCall('/api/merchant/gst/summary?month=' + m)); } catch (e) { setMsg(String(e.message || e)); } };
      useEffect(() => { load(); }, []);
      useEffect(() => { loadGst(month); }, [month]);
      const addMoney = async (amount) => {
        try { await bizPost('/api/merchant/wallet/top-up', { amount, idempotencyKey: 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) }); setMsg(bizRupee(amount) + ' added'); load(); } catch (e) { setMsg(String(e.message || e)); }
      };
      const downloadGst = async () => {
        try {
          const r = await fetch('/api/merchant/gst/export?month=' + month);
          if (!r.ok) throw new Error('Could not prepare the GST file.');
          const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = 'vaayu-gst-' + month + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (er) { setMsg(String(er.message || er)); }
      };
      const label = (t) => ({ TOP_UP: 'Money added', ORDER_PAYMENT: 'Delivery booked', ORDER_REFUND: 'Cancelled delivery, money back', EARNING: 'Earned by your vehicle', ADMIN_CREDIT: 'Credit from Vaayu support' }[t] || 'Wallet entry');
      const sm = gst && gst.summary;
      return (
        <div className="space-y-6" data-testid="biz-money">
          <div className="v2-page-head"><div><h2>Money</h2><p>Your wallet pays for deliveries. Your GST files are ready every month.</p></div></div>
          {msg && <div className="v2-card v2-toast" data-testid="biz-money-msg">{msg}</div>}
          <div className="v2-grid2">
            <div>
              <div className="v2-wallet">
                <small>Business wallet</small>
                <div className="bal" data-testid="biz-wallet-balance">{wallet ? bizRupee(wallet.balance) : '...'}</div>
                {wallet && wallet.topUpAvailable ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[500, 1000, 2000, 5000].map((a) => <button key={a} type="button" className="v2-btn ghost" onClick={() => addMoney(a)} data-testid={`biz-add-${a}`}>+ {bizRupee(a)}</button>)}
                  </div>
                ) : <small>Adding money will be available soon.</small>}
                {wallet && wallet.topUpAvailable && (
                  <form onSubmit={(e) => { e.preventDefault(); const n = Number(otherAmt); if (n > 0) { addMoney(n); setOtherAmt(''); } }} style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <input type="number" min="10" step="0.01" value={otherAmt} onChange={(e) => setOtherAmt(e.target.value)} placeholder="Other amount (₹)" className="v2-input" data-testid="biz-other-amount" style={{ flex: 1 }} />
                    <button type="submit" disabled={!otherAmt} className="v2-btn" data-testid="biz-add-other">Add</button>
                  </form>
                )}
              </div>
              <div className="v2-card" style={{ marginTop: 16 }}>
                <h3 className="v2-h">Statement</h3>
                {!(wallet && wallet.transactions && wallet.transactions.length) && <div className="v2-empty">Nothing yet.</div>}
                {(wallet && wallet.transactions || []).map((t) => (
                  <div key={t.id} className="v2-item" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{label(t.type)}<br /><small className="meta">{new Date(t.createdAt).toLocaleString('en-IN')}</small></span>
                    <strong style={{ color: t.amount >= 0 ? '#0b6b3a' : 'inherit' }}>{t.amount >= 0 ? '+' : '−'}{bizRupee(Math.abs(t.amount))}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div className="v2-card">
              <h3 className="v2-h">GST files</h3>
              <p className="v2-sub">A tax invoice for every delivered order, and a monthly summary for your accountant.</p>
              <label className="v2-label">Month</label>
              <input type="month" className="v2-input" style={{ maxWidth: 220 }} value={month} onChange={(e) => setMonth(e.target.value)} data-testid="biz-gst-month" />
              {sm && (
                <div data-testid="biz-gst-summary">
                  <div className="v2-kpis">
                    <div className="v2-kpi"><small>Delivered orders</small><b>{sm.orders}</b></div>
                    <div className="v2-kpi"><small>Value before GST</small><b>{bizRupee(sm.taxableValue)}</b></div>
                    <div className="v2-kpi"><small>GST paid</small><b>{bizRupee(sm.gst)}</b></div>
                    <div className="v2-kpi"><small>Total paid</small><b>{bizRupee(sm.total)}</b></div>
                    {sm.itcEligible && <div className="v2-kpi hot"><small>GST you can claim</small><b>{bizRupee(sm.itcAmount)}</b></div>}
                  </div>
                  <p className="v2-sub">{sm.note} Your accountant should check the figures before you file.</p>
                  {sm.orders > 0 && <button type="button" className="v2-btn" onClick={downloadGst} data-testid="biz-gst-download">Download GST file (CSV)</button>}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    window.fetch = (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : input.url;
      const requestPath = new URL(requestUrl, window.location.href).pathname;
      if (vaayuMerchantToken && requestPath.startsWith('/api/')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('Authorization', `Bearer ${vaayuMerchantToken}`);
        init = { ...init, headers };
      }
      return nativeMerchantFetch(input, init);
    };

    const defaultMerchant = {
      id: '',
      businessName: '',
      contactName: '',
      phone: '',
      category: '',
      gstin: '',
      city: '',
      address: ''
    };

    const defaultSavedLocations = [];

    const initialVehicles = [
      { id: 'v_ace', name: 'Vaayu Ace (Tata Ace 7ft)', cap: '750 kg', icon: '🚚', fare: 350, desc: 'Suitable for furniture, boxes & retail goods' },
      { id: 'v_pickup_8ft', name: 'Vaayu Pickup (8ft Bolero)', cap: '1200 kg', icon: '🚛', fare: 450, desc: 'Heavy hardware, construction materials & machinery' },
      { id: 'v_3w', name: 'Vaayu 3W Auto (Piaggio Ape)', cap: '500 kg', icon: '🛺', fare: 250, desc: 'Express commercial deliveries & Kirana restock' },
      { id: 'v_14ft', name: 'Vaayu 14ft Truck (3.5T)', cap: '3500 kg', icon: '🚛', fare: 850, desc: 'Full bulk warehouse transfers & heavy industrial loads' }
    ];

    function formatHumanStatus(status) {
      switch (status) {
        case 'CREATED':
        case 'SEARCHING_DRIVER':
          return '🔎 Matching nearby driver...';
        case 'DRIVER_ASSIGNED':
          return '🚚 Driver assigned';
        case 'DRIVER_ACCEPTED':
          return '🚚 Driver heading to pickup';
        case 'DRIVER_ARRIVING':
          return '🚚 Driver arriving at pickup';
        case 'DRIVER_AT_PICKUP':
          return '📍 Driver arrived at pickup location';
        case 'PICKUP_CONFIRMED':
          return '📦 Goods loaded & pickup verified';
        case 'IN_TRANSIT':
          return '🚚 On the way to destination';
        case 'DRIVER_AT_DROPOFF':
          return '🎯 Driver arrived at drop location';
        case 'DELIVERED':
        case 'COMPLETED':
          return '✅ Delivered successfully';
        case 'CANCELLED':
          return '❌ Delivery cancelled';
        default:
          return '🚚 Delivery in progress';
      }
    }

    function EnterprisePortalApp() {
      const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'new-booking', 'deliveries', 'schedule', 'money', 'account'
      const [merchant, setMerchant] = useState(defaultMerchant);
      const [savedLocations, setSavedLocations] = useState(defaultSavedLocations);

      // Dedicated Booking Workspace State (3 Steps)
      const [bookingStep, setBookingStep] = useState(1);
      const [pickupLoc, setPickupLoc] = useState(defaultSavedLocations[0]?.address || '');
      const [dropLoc, setDropLoc] = useState(defaultSavedLocations[1]?.address || '');
      const [pickupCoords, setPickupCoords] = useState({ lat: 17.4850, lng: 78.4041 });
      const [placePicker, setPlacePicker] = useState(null);
      const [savedAddr, setSavedAddr] = useState([]);
      const [recentAddr, setRecentAddr] = useState([]);
      useEffect(() => {
        if (!placePicker) return;
        custFetch('/api/customer/addresses').then(r => r.json()).then(d => { if (d && d.success) setSavedAddr(d.addresses || []); }).catch(() => {});
        custFetch('/api/customer/addresses/recent').then(r => r.json()).then(d => { if (d && d.success) setRecentAddr(d.recent || []); }).catch(() => {});
      }, [Boolean(placePicker)]);
      const [dropCoords, setDropCoords] = useState({ lat: 17.4401, lng: 78.3489 });

      const [selectedCategory, setSelectedCategory] = useState('Furniture');
      const [goodsDesc, setGoodsDesc] = useState('Sofa Set & Hardware Goods');
      const [weightKg, setWeightKg] = useState('350');
      const [packageCount, setPackageCount] = useState('6');
      const [instructions, setInstructions] = useState('Call customer before arrival');
      
      // Feature 5: Helper / Labor Request & Floor Details State
      const [helperCount, setHelperCount] = useState(1); // 0 or 1: one helper at most
      const [hasElevator, setHasElevator] = useState(true);
      const [floorLevel, setFloorLevel] = useState('1st–3rd Floor');

      // Feature 1: Delivery Templates State
      const [templatesList, setTemplatesList] = useState([]);

      // Feature 2: Saved Customers Manager State
      const [savedCustomers, setSavedCustomers] = useState([]);
      const [selectedSavedCustomer, setSelectedSavedCustomer] = useState('');

      // Feature 3 & 8: Business Order ID, PO Reference & SLA Target State
      const [businessOrderId, setBusinessOrderId] = useState('');
      const [poReference, setPoReference] = useState('');
      const [requiredSlaTime, setRequiredSlaTime] = useState('17:00');

      // Feature 4: Advanced Search & Multi-Filter Query
      const [searchQuery, setSearchQuery] = useState('');

      // Feature 5: Multi-Branch Selector State
      const [selectedBranch, setSelectedBranch] = useState('All Branches');

      // Feature 12: Dispute / Support Issue Modal State
      const [disputeModalOrder, setDisputeModalOrder] = useState(null);
      const [disputeReason, setDisputeReason] = useState('Package Damaged');
      const [disputeNotes, setDisputeNotes] = useState('');
      const [disputeSuccessMsg, setDisputeSuccessMsg] = useState('');
      const [merchantActionError, setMerchantActionError] = useState('');

      const [vehicleCounts, setVehicleCounts] = useState({});

      // Feature 4: Sub-Account Staff Members State
      const [staffList, setStaffList] = useState([]);
      const [showAddStaffModal, setShowAddStaffModal] = useState(false);
      const [newStaffName, setNewStaffName] = useState('');
      const [newStaffPhone, setNewStaffPhone] = useState('');
      const [newStaffRole, setNewStaffRole] = useState('STORE_MANAGER');
      const [newStaffBranch, setNewStaffBranch] = useState('Kukatpally Depot');

      // Feature 3: Live Customer WhatsApp / Link Share Notification State
      const [copiedTrackMsg, setCopiedTrackMsg] = useState('');
      const [wsConnected, setWsConnected] = useState(false);
      const [scheduleSavedBanner, setScheduleSavedBanner] = useState('');

      // B2B Enterprise Login & Registration Auth State
      const [authMode, setAuthMode] = useState('LOGIN'); // 'LOGIN' (opening), 'REGISTER', 'ERROR', 'AUTHENTICATED'
      const [authError, setAuthError] = useState('');
      const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

      // Registration Form State
      const [regBusinessName, setRegBusinessName] = useState('');
      const [regContactName, setRegContactName] = useState('');
      const [regPhone, setRegPhone] = useState('');
      const [regEmail, setRegEmail] = useState('');
      const [regCategory, setRegCategory] = useState('Furniture & Interior Supplies');
      const [regAddress, setRegAddress] = useState('');
      const [regGstin, setRegGstin] = useState('');

      // Bulk Excel Import Side Panel State
      const [showExcelPanel, setShowExcelPanel] = useState(false);
      const [excelInput, setExcelInput] = useState("")
      const [excelValidation, setExcelValidation] = useState(null);

      const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
      const [bookingSuccessMsg, setBookingSuccessMsg] = useState('');

      // Operational Dashboard & Deliveries Tab State
      const [ordersData, setOrdersData] = useState([]);
      const [ordersFilter, setOrdersFilter] = useState('ALL');
      const [trackingModalOrder, setTrackingModalOrder] = useState(null);
      const [selectedTrackingDriverIndex, setSelectedTrackingDriverIndex] = useState(0);

      // Schedule & SLA State
      const [schedulesList, setSchedulesList] = useState([]);
      const [slaMetrics, setSlaMetrics] = useState({
        slaComplianceRate: 0,
        onTimePickupRate: 0,
        onTimeDeliveryRate: 0,
        avgPickupTimeMins: 0,
        avgDeliveryDurationMins: 0,
        totalBreaches: 0,
        slaTier: 'NO_DATA'
      });
      const [schedPickup, setSchedPickup] = useState(defaultSavedLocations[0]?.address || '');
      const [schedDrop, setSchedDrop] = useState(defaultSavedLocations[1]?.address || '');
      const [schedDate, setSchedDate] = useState(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()));
      const [schedTime, setSchedTime] = useState('09:00');
      const [schedVehicle, setSchedVehicle] = useState('v_ace');
      const [schedRepeat, setSchedRepeat] = useState('Mon–Sat');
      const [isSubmittingSched, setIsSubmittingSched] = useState(false);

      // Leaflet Map Refs
      const dashboardMapRef = useRef(null);
      const bookingMapRef = useRef(null);
      const trackingMapRef = useRef(null);

      // One customer app: the business profile opens from the customer sign-in on the same phone number.
      useEffect(() => {
        let cancelled = false;
        const customerToken = (() => { try { return sessionStorage.getItem('vaayu_customer_token'); } catch (_) { return null; } })();
        const wantsRegister = new URLSearchParams(window.location.search).get('register') === '1';
        const goSignIn = () => { window.location.replace('/?profile=business'); };
        const openWithMerchantToken = async () => {
          const res = await fetch('/api/merchant/profile');
          const data = await res.json();
          if (!res.ok || !data.success || !data.merchant) throw new Error('profile');
          if (cancelled) return;
          setMerchant(data.merchant);
          setAuthMode('AUTHENTICATED');
        };
        (async () => {
          if (vaayuMerchantToken && !wantsRegister) {
            try { await openWithMerchantToken(); return; } catch (_) {
              vaayuMerchantToken = null;
              sessionStorage.removeItem('vaayu_merchant_token');
            }
          }
          if (!customerToken) return goSignIn();
          try {
            const res = await nativeMerchantFetch('/api/auth/switch-profile', {
              method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
              body: JSON.stringify({ profile: 'BUSINESS' })
            });
            const data = await res.json();
            if (res.ok && data.success) {
              vaayuMerchantToken = data.token;
              sessionStorage.setItem('vaayu_merchant_token', data.token);
              await openWithMerchantToken();
              return;
            }
            if (res.status === 401) return goSignIn();
            if (data.code !== 'PROFILE_NOT_REGISTERED') throw new Error(typeof data.error === 'string' ? data.error : 'Could not open the business profile.');
            // No business on this number yet: register one with the signed-in session.
            const profileRes = await nativeMerchantFetch('/api/customer/profile', { headers: { Authorization: `Bearer ${customerToken}` } });
            const profile = await profileRes.json();
            if (cancelled) return;
            if (profile && profile.success && profile.profile) {
              setRegContactName(profile.profile.name || '');
              setRegPhone(String(profile.profile.phone || '').replace(/\D/g, '').slice(-10));
            }
            setAuthMode('REGISTER');
          } catch (err) {
            if (!cancelled) { setAuthError(err.message || 'Could not open the business profile.'); setAuthMode('ERROR'); }
          }
        })();
        return () => { cancelled = true; };
      }, []);

      const fetchSlaMetrics = () => {
        fetch('/api/merchant/sla-metrics?merchant_id=' + (merchant ? merchant.id : ''))
          .then(r => r.json())
          .then(d => { if (d.success && d.metrics) setSlaMetrics(d.metrics); })
          .catch(e => console.error(e));
      };

      useEffect(() => {
        if (authMode !== 'AUTHENTICATED' || !vaayuMerchantToken) {
          setWsConnected(false);
          return;
        }
        let cancelled = false;
        let ws = null;
        let reconnectTimer = null;
        const connectWs = () => {
          if (cancelled || !vaayuMerchantToken) return;
          try {
            const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws?token=${encodeURIComponent(vaayuMerchantToken)}`);
            ws.onopen = () => {
              if (cancelled) return;
              setWsConnected(true);
              if (merchant?.id) {
                try { ws.send(JSON.stringify({ action: 'join', room: `tenant:${merchant.id}` })); } catch (_) {}
              }
            };
            ws.onmessage = (event) => {
              try {
                const msg = JSON.parse(event.data);
                if (msg.event === 'delivery:state_changed' || msg.event === 'LIVE_TRIP_LOCATION') {
                  fetchOrders();
                  fetchSlaMetrics();
                }
              } catch (_) {}
            };
            ws.onclose = () => {
              if (cancelled) return;
              setWsConnected(false);
              reconnectTimer = window.setTimeout(connectWs, 4000);
            };
          } catch (_) {
            setWsConnected(false);
          }
        };
        connectWs();
        const refresh = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            fetchOrders();
            fetchSlaMetrics();
          }
        }, 10000);
        return () => {
          cancelled = true;
          window.clearInterval(refresh);
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          if (ws) try { ws.close(); } catch (_) {}
        };
      }, [authMode, merchant?.id]);

      useEffect(() => {
        if (!trackingModalOrder?.id || !vaayuMerchantToken) return;
        let cancelled = false;
        const refreshTracking = async () => {
          try {
            const response = await fetch('/api/merchant/orders?merchant_id=' + encodeURIComponent(merchant.id));
            const result = await response.json();
            if (!cancelled && response.ok && result.success) {
              setOrdersData(result.orders || []);
              const latest = (result.orders || []).find(order => order.id === trackingModalOrder.id);
              if (latest) setTrackingModalOrder(latest);
            }
          } catch (_) {}
        };
        const timer = window.setInterval(refreshTracking, 5000);
        return () => { cancelled = true; window.clearInterval(timer); };
      }, [trackingModalOrder?.id, merchant?.id]);

      useEffect(() => {
        if (authMode !== 'AUTHENTICATED' || !vaayuMerchantToken) return;
        fetchProfile();
        fetchOrders();
        fetchSchedules();
        fetchSlaMetrics();
      }, [authMode, merchant?.id]);

      const handleRegisterBusiness = async (e) => {
        e.preventDefault();
        setAuthError('');
        const customerToken = sessionStorage.getItem('vaayu_customer_token');
        if (!customerToken) { window.location.replace('/?profile=business'); return; }
        if (!regBusinessName.trim()) { setAuthError('Enter your business name.'); return; }
        setIsAuthSubmitting(true);
        try {
          const res = await nativeMerchantFetch('/api/merchant/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
            body: JSON.stringify({
              businessName: regBusinessName.trim(),
              contactName: regContactName.trim(),
              phone: regPhone,
              email: regEmail,
              category: regCategory,
              address: regAddress,
              gstin: regGstin
            })
          });
          const data = await res.json();
          if (!res.ok || !data.success || !data.merchant) throw new Error(typeof data.error === 'string' ? data.error : 'Registration failed. Please try again.');
          vaayuMerchantToken = data.token;
          sessionStorage.setItem('vaayu_merchant_token', data.token);
          window.history.replaceState(null, '', '/merchant.html');
          setMerchant(data.merchant);
          setAuthMode('AUTHENTICATED');
        } catch (err) {
          setAuthError(err.message || 'Registration failed. Please try again.');
        } finally {
          setIsAuthSubmitting(false);
        }
      };

      // Back to the personal profile of the same customer app.
      const switchToPersonal = async () => {
        setAuthError('');
        document.documentElement.classList.add('v2-leaving'); // fade the page while the switch is made
        try {
          const res = await fetch('/api/auth/switch-profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: 'PERSONAL' }) });
          const data = await res.json();
          if (res.ok && data.success) sessionStorage.setItem('vaayu_customer_token', data.token);
        } catch (_) {}
        window.location.href = '/';
      };

      const handleLogout = () => {
        vaayuMerchantToken = null;
        sessionStorage.removeItem('vaayu_merchant_token');
        sessionStorage.removeItem('vaayu_customer_token');
        localStorage.removeItem('vaayu_enterprise_merchant');
        window.location.href = '/';
      };

      // Initialize Dashboard Live Interactive Leaflet Map
      useEffect(() => {
        if (activeTab === 'dashboard' && window.L) {
          setTimeout(() => {
            const mapContainer = document.getElementById('dashboard-map-container');
            if (mapContainer) {
              if (dashboardMapRef.current) dashboardMapRef.current.remove();

              const map = L.map('dashboard-map-container', { zoomControl: false }).setView([17.4625, 78.3765], 12);
              
              if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
                window.VaayuMapEngine.attachBaseLayer(map, { style: 'street' });
              } else {
                L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                  maxZoom: 20,
                  subdomains: 'abcd',
                  attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
                }).addTo(map);
              }

              // Render Saved Business Locations
              savedLocations.forEach(loc => {
                const locIcon = L.divIcon({
                  html: `<div style="font-size:18px; background:#082346; padding:4px; border-radius:8px; border:1px solid #FE8006;">${loc.icon}</div>`,
                  className: 'saved-loc-pin'
                });
                L.marker([loc.lat, loc.lng], { icon: locIcon }).addTo(map).bindPopup(`<b>${loc.name}</b><br/>${loc.address}`);
              });

              // Render Active Location-to-Location Orders on Map
              const activeRoutes = ordersData.filter(order =>
                Number.isFinite(Number(order.pickupLat)) && Number.isFinite(Number(order.pickupLng)) &&
                Number.isFinite(Number(order.dropLat)) && Number.isFinite(Number(order.dropLng))
              );

              activeRoutes.forEach((route, idx) => {
                const pickup = [Number(route.pickupLat), Number(route.pickupLng)];
                const drop = [Number(route.dropLat), Number(route.dropLng)];
                const pickupIcon = L.divIcon({
                  html: '<div style="font-size:20px; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.5));">📍</div>',
                  className: 'map-pin'
                });
                L.marker(pickup, { icon: pickupIcon }).addTo(map).bindPopup('Pickup: ' + (route.pickupAddress || route.id));

                const dropIcon = L.divIcon({
                  html: '<div style="font-size:20px; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.5));">🎯</div>',
                  className: 'map-pin'
                });
                L.marker(drop, { icon: dropIcon }).addTo(map).bindPopup('Drop: ' + (route.dropAddress || route.id));

                window.VaayuMapEngine.drawRoute(map, [pickup, drop], {
                  color: idx % 2 === 0 ? '#FE8006' : '#1B3A66', weight: 4, fitBounds: false
                }).catch(() => {});

                if (route.driver && Number.isFinite(Number(route.driver.currentLat)) && Number.isFinite(Number(route.driver.currentLng))) {
                  const truckIcon = L.divIcon({ html: '<div style="font-size:22px;">🚚</div>', className: 'truck-pin' });
                  L.marker([Number(route.driver.currentLat), Number(route.driver.currentLng)], { icon: truckIcon }).addTo(map).bindPopup(route.driver.name || 'Assigned driver');
                }
              });

              dashboardMapRef.current = map;
            }
          }, 150);
        }
      }, [activeTab, ordersData]);

      // Initialize Step 1 Clean Booking Map
      useEffect(() => {
        if (activeTab === 'new-booking' && bookingStep === 1 && window.L) {
          setTimeout(() => {
            const mapContainer = document.getElementById('booking-map-container');
            if (mapContainer) {
              if (bookingMapRef.current) bookingMapRef.current.remove();

              const map = L.map('booking-map-container', { zoomControl: false }).setView([17.4625, 78.3765], 12);
              if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
                window.VaayuMapEngine.attachBaseLayer(map, { style: 'street' });
              } else {
                L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                  maxZoom: 20,
                  subdomains: 'abcd',
                  attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
                }).addTo(map);
              }

              L.marker([pickupCoords.lat, pickupCoords.lng]).addTo(map).bindPopup('Pickup: ' + pickupLoc);
              L.marker([dropCoords.lat, dropCoords.lng]).addTo(map).bindPopup('Destination: ' + dropLoc);

              window.VaayuMapEngine.drawRoute(map, [
                [pickupCoords.lat, pickupCoords.lng],
                [dropCoords.lat, dropCoords.lng]
              ], { color: '#FE8006', weight: 4, padding: [30, 30] }).catch(() => {});
              bookingMapRef.current = map;
            }
          }, 100);
        }
      }, [activeTab, bookingStep, pickupCoords, dropCoords]);

      // Initialize Tracking Modal Leaflet Map
      useEffect(() => {
        if (trackingModalOrder && window.L) {
          setTimeout(() => {
            const mapContainer = document.getElementById('tracking-map-container');
            if (mapContainer) {
              if (trackingMapRef.current) trackingMapRef.current.remove();

              const map = L.map('tracking-map-container', { zoomControl: false }).setView([17.4625, 78.3765], 13);
              if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
                window.VaayuMapEngine.attachBaseLayer(map, { style: 'street' });
              } else {
                L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                  maxZoom: 20,
                  subdomains: 'abcd',
                  attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
                }).addTo(map);
              }

              const order = trackingModalOrder;
              const pickup = [Number(order.pickupLat), Number(order.pickupLng)];
              const drop = [Number(order.dropLat), Number(order.dropLng)];
              const hasPickup = pickup.every(Number.isFinite);
              const hasDrop = drop.every(Number.isFinite);
              const points = [];
              if (hasPickup) { L.marker(pickup).addTo(map).bindPopup(order.pickupAddress || 'Pickup'); points.push(pickup); }
              if (hasDrop) { L.marker(drop).addTo(map).bindPopup(order.dropAddress || 'Drop destination'); points.push(drop); }
              const driverLat = Number(order.driver?.currentLat ?? order.driverLat);
              const driverLng = Number(order.driver?.currentLng ?? order.driverLng);
              if (Number.isFinite(driverLat) && Number.isFinite(driverLng)) {
                const truckIcon = L.divIcon({
                  html: '<div style="font-size:24px;">🚚</div>',
                  className: 'truck-pin'
                });
                const marker = L.marker([driverLat, driverLng], { icon: truckIcon }).addTo(map).bindPopup(order.driver?.name || 'Assigned driver');
                marker.openPopup();
                points.push([driverLat, driverLng]);
              }
              if (hasPickup && hasDrop) {
                window.VaayuMapEngine.drawRoute(map, [pickup, drop], {
                  color: '#FE8006', fitBounds: false, weight: 4
                }).catch(() => {});
              }
              if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [24, 24] });

              trackingMapRef.current = map;
            }
          }, 150);
        }
      }, [trackingModalOrder, selectedTrackingDriverIndex]);

      const fetchProfile = () => {
        fetch('/api/merchant/profile')
          .then(r => r.json())
          .then(d => { if (d.success && d.merchant) setMerchant(d.merchant); })
          .catch(() => {});
        fetch('/api/merchant/staff')
          .then(r => r.json())
          .then(d => { if (d.success && Array.isArray(d.staff)) setStaffList(current => d.staff.length ? d.staff : current); })
          .catch(() => {});
      };

      const fetchOrders = () => {
        fetch('/api/merchant/orders?merchant_id=' + (merchant ? merchant.id : ''))
          .then(r => r.json())
          .then(d => { if (d.success && d.orders) setOrdersData(d.orders); })
          .catch(() => {});
      };

      const fetchSchedules = () => {
        fetch('/api/merchant/schedules?merchant_id=' + (merchant ? merchant.id : ''))
          .then(r => r.json())
          .then(d => { if (d.success && d.schedules) setSchedulesList(d.schedules); })
          .catch(() => {});
      };

      const updateVehicleCount = (vId, delta) => {
        setVehicleCounts(prev => ({
          ...prev,
          [vId]: Math.max(0, (prev[vId] || 0) + delta)
        }));
      };

      const getTotalSelectedVehiclesCount = () => {
        return Object.values(vehicleCounts).reduce((sum, count) => sum + count, 0);
      };

      const getTotalEstimatedFare = () => {
        let total = 0;
        initialVehicles.forEach(v => {
          total += (vehicleCounts[v.id] || 0) * v.fare;
        });
        return total + (helperCount * 200 * getTotalSelectedVehiclesCount());
      };

      const resolveMerchantAddress = async (address, fallback) => {
        try {
          const response = await fetch(`/api/geocoding/search?q=${encodeURIComponent(address)}`);
          const result = await response.json();
          const match = result.results?.[0];
          if (Number.isFinite(Number(match?.lat)) && Number.isFinite(Number(match?.lng))) return { lat: Number(match.lat), lng: Number(match.lng) };
        } catch (_) {}
        return fallback;
      };

      const handleAddStaff = async (e) => {
        e.preventDefault();
        if (!newStaffName || !newStaffPhone) return;
        setMerchantActionError('');
        try {
          const response = await fetch('/api/merchant/staff', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newStaffName, phone: newStaffPhone, role: newStaffRole, branch: newStaffBranch })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error || 'Staff member could not be saved.');
          setStaffList(current => [...current, result.staff]);
          setNewStaffName('');
          setNewStaffPhone('');
          setShowAddStaffModal(false);
        } catch (error) { setMerchantActionError(error.message || 'Staff member could not be saved.'); }
      };

      const handleParseExcel = async () => {
        try {
          const res = await fetch('/api/merchant/parse-csv', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ csvContent: excelInput })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            setExcelValidation(data);
            setMerchantActionError('');
          } else {
            setMerchantActionError(data.error || 'Could not parse this CSV. Check its column names and values.');
          }
        } catch(err) {
          setMerchantActionError(err.message || 'Could not connect to the import service.');
        }
      };

      const handleImportParsedRows = async () => {
        const rows = excelValidation?.validRows || [];
        if (!rows.length) return;
        setIsBookingSubmitting(true);
        setMerchantActionError('');
        try {
          const bookings = await Promise.all(rows.map(async row => {
            const vehicle = initialVehicles.find(item => item.id === row.vehicleCategory) || initialVehicles[0];
            const [pickupPoint, dropPoint] = await Promise.all([
              resolveMerchantAddress(row.pickupAddress, pickupCoords),
              resolveMerchantAddress(row.dropAddress, dropCoords)
            ]);
            return {
              merchantName: merchant.businessName, pickupAddress: row.pickupAddress, dropAddress: row.dropAddress,
              recipientPhone: row.recipientPhone, vehicleName: vehicle.name, vehicleId: vehicle.id, fare: vehicle.fare,
              pickupLat: pickupPoint.lat, pickupLng: pickupPoint.lng, dropLat: dropPoint.lat, dropLng: dropPoint.lng,
              goodsCategory: row.itemDescription || 'Commercial Goods', helperCount: Number(row.helperCount) || 0
            };
          }));
          const response = await fetch('/api/merchant/batch-booking', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ merchant_id: merchant.id, businessOrderId, poReference, requiredSlaTime, bookings })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error || 'CSV deliveries could not be imported.');
          setBookingSuccessMsg(`${result.count} CSV deliveries created (₹${Number(result.totalFare || 0).toLocaleString()}) and sent to driver dispatch. Tolls not included.`);
          setExcelValidation(null);
          fetchOrders();
        } catch (error) { setMerchantActionError(error.message || 'CSV import failed.'); }
        finally { setIsBookingSubmitting(false); }
      };

      const handleBookAllVehicles = async (e) => {
        e.preventDefault();
        setIsBookingSubmitting(true);
        setBookingSuccessMsg('');
        setMerchantActionError('');

        const [bookingPickup, bookingDrop] = await Promise.all([
          resolveMerchantAddress(pickupLoc, pickupCoords),
          resolveMerchantAddress(dropLoc, dropCoords)
        ]);

        let allBookings = [];
        initialVehicles.forEach(v => {
          const cnt = vehicleCounts[v.id] || 0;
          for (let i = 0; i < cnt; i++) {
            allBookings.push({
              merchantName: merchant.businessName,
              pickupAddress: pickupLoc,
              dropAddress: dropLoc,
              vehicleName: v.name,
              vehicleId: v.id,
              fare: v.fare,
              pickupLat: bookingPickup.lat,
              pickupLng: bookingPickup.lng,
              dropLat: bookingDrop.lat,
              dropLng: bookingDrop.lng,
              helperCount,
              businessOrderId,
              poReference,
              requiredSlaTime
            });
          }
        });

        if (allBookings.length === 0) {
          setMerchantActionError('Select at least one vehicle before booking.');
          setIsBookingSubmitting(false);
          return;
        }

        try {
          const res = await fetch('/api/merchant/batch-booking', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              merchant_id: merchant ? merchant.id : '',
              businessOrderId,
              poReference,
              requiredSlaTime,
              bookings: allBookings
            })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            const assignedCount = (data.dispatch || []).filter(result => result.success).length;
            setBookingSuccessMsg(`🚚 ${data.count} deliveries created (₹${Number(data.totalFare || 0).toLocaleString()}); ${assignedCount} driver offers sent and the rest remain in the dispatch queue. Billed to Monthly Corporate Invoice.`);
            setMerchantActionError('');
            fetchOrders();
            setBookingStep(1);
            setActiveTab('dashboard');
          } else {
            throw new Error(data.error || 'Bulk booking failed.');
          }
        } catch(err) {
          setMerchantActionError(err.message || 'Bulk booking failed.');
        } finally {
          setIsBookingSubmitting(false);
        }
      };

      const handleScheduleSubmit = async (e) => {
        e.preventDefault();
        setIsSubmittingSched(true);
        try {
          const resolveScheduleLocation = async (address, fallback) => {
            try {
              const response = await fetch(`/api/geocoding/search?q=${encodeURIComponent(address)}`);
              const result = await response.json();
              const match = result.results?.[0];
              if (Number.isFinite(Number(match?.lat)) && Number.isFinite(Number(match?.lng))) return { lat: Number(match.lat), lng: Number(match.lng) };
            } catch (_) {}
            return fallback;
          };
          const [schedulePickup, scheduleDrop] = await Promise.all([
            resolveScheduleLocation(schedPickup, pickupCoords),
            resolveScheduleLocation(schedDrop, dropCoords)
          ]);
          const res = await fetch('/api/merchant/schedules', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              merchant_id: merchant ? merchant.id : '',
              type: schedRepeat === 'No' ? 'ONE_TIME' : 'RECURRING',
              timeOfDay: schedTime,
              futureDate: schedDate,
              vehicleType: schedVehicle,
              pickupLat: schedulePickup.lat,
              pickupLng: schedulePickup.lng,
              dropLat: scheduleDrop.lat,
              dropLng: scheduleDrop.lng,
              pickupAddress: schedPickup,
              dropAddress: schedDrop,
              daysOfWeek: [schedRepeat]
            })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            fetchSchedules();
            setMerchantActionError('');
            setScheduleSavedBanner('Schedule saved. Vaayu scheduler will automatically dispatch shipments on schedule.');
            window.setTimeout(() => setScheduleSavedBanner(''), 5000);
          } else {
            throw new Error(data.error || 'Schedule could not be saved.');
          }
        } catch(err) {
          setMerchantActionError(err.message || 'Schedule could not be saved.');
        } finally {
          setIsSubmittingSched(false);
        }
      };

      const handleCancelSchedule = async (scheduleId) => {
        try {
          const response = await fetch('/api/merchant/schedules/cancel', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ schedule_id: scheduleId })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error || 'Schedule could not be cancelled.');
          fetchSchedules();
        } catch (error) { setMerchantActionError(error.message || 'Schedule could not be cancelled.'); }
      };

      const handleMerchantDisputeSubmit = async (e) => {
        e.preventDefault();
        setMerchantActionError('');
        try {
          const response = await fetch('/api/support/tickets/create', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tripId: disputeModalOrder.id, category: disputeReason, subject: disputeNotes.trim() })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.message || result.error || 'Support ticket could not be created.');
          setDisputeSuccessMsg(`Ticket ${result.ticket?.id || ''} logged. The Control Tower team will review this delivery.`);
          setDisputeNotes('');
          window.setTimeout(() => { setDisputeSuccessMsg(''); setDisputeModalOrder(null); }, 3500);
        } catch (error) {
          setMerchantActionError(error.message || 'Support ticket could not be created.');
        }
      };

      const handleDownloadReport = async () => {
        try {
          const response = await fetch(`/api/merchant/export/orders?merchant_id=${encodeURIComponent(merchant.id)}`);
          if (!response.ok) throw new Error('Could not download the authenticated merchant report.');
          const objectUrl = URL.createObjectURL(await response.blob());
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = 'vaayu_monthly_report.csv';
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        } catch (error) { setMerchantActionError(error.message || 'Could not download the report.'); }
      };

      const activeDashboardOrders = ordersData.filter(o => o.status !== 'DELIVERED' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED');

      // BUSINESS PROFILE: OPENING / REGISTRATION VIEW
      if (authMode !== 'AUTHENTICATED') {
        return (
          <div className="min-h-screen flex flex-col">
          <header className="v2-top"><div className="v2-top-in">
            <a className="v2-logo" href="/"><img className="full" src="/brand/logo.png" alt="Vaayu Fleet Services" /><img className="mono" src="/brand/monogram.png" alt="Vaayu" /></a>
          </div></header>
          <div className="v2-auth">
            <aside className="v2-auth-side">
              <span className="v2-eyebrow" style={{ color: 'var(--orange)' }}>Vaayu for business</span>
              <h1 style={{ marginTop: 10 }}>Send goods every day, without the phone calls.</h1>
              <p>Book many deliveries at once, set up repeat runs and follow every vehicle on one map.</p>
              <ul className="v2-auth-points">
                <li><i className="fa-solid fa-file-csv"></i>Upload a sheet of orders</li>
                <li><i className="fa-solid fa-calendar-days"></i>Daily and weekly schedules</li>
                <li><i className="fa-solid fa-receipt"></i>GST files and a Business wallet</li>
              </ul>
              <p className="made">Made proudly in Bharath</p>
            </aside>
            <div className="v2-auth-main">
            <div className="max-w-md w-full v2-card space-y-6" style={{ padding: 28 }}>
              <div className="space-y-1">
                <h2 style={{ font: "700 22px/28px var(--display)", margin: 0 }}>Your business profile</h2>
                <p className="v2-muted" style={{ margin: 0, fontSize: 15 }}>On the same sign-in as your personal deliveries.</p>
              </div>

              {authError && (
                <div data-testid="business-auth-error" className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-bold rounded-xl text-center">{authError}</div>
              )}

              {(authMode === 'LOGIN' || authMode === 'ERROR') && (
                <div className="space-y-4 text-center text-xs">
                  {authMode === 'LOGIN' && <p className="text-slate-400" data-testid="business-opening">Opening your business profile…</p>}
                  <button type="button" onClick={() => { window.location.href = '/'; }} className="text-slate-400 hover:text-white font-bold">← Back to personal</button>
                </div>
              )}

              {authMode === 'REGISTER' && (
                <form onSubmit={handleRegisterBusiness} className="space-y-4 text-xs" data-testid="business-register-form">
                  <div className="border-b border-slate-800 pb-2">
                    <h2 className="font-bold text-white text-sm">Register your business</h2>
                    <p className="text-[11px] text-slate-400">It is linked to your verified number {regPhone ? `+91 ${regPhone}` : ''}. You can switch between Personal and Business any time.</p>
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Business name</label>
                    <input data-testid="business-register-name" type="text" value={regBusinessName} onChange={(e) => setRegBusinessName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white" placeholder="e.g. Sri Lakshmi Traders" required />
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Owner name</label>
                    <input type="text" value={regContactName} onChange={(e) => setRegContactName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Business category</label>
                      <select value={regCategory} onChange={(e) => setRegCategory(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-amber-400 font-bold">
                        <option value="Furniture & Interior Supplies">Furniture & interior</option>
                        <option value="Kirana & FMCG Wholesaler">Kirana & FMCG</option>
                        <option value="Hardware & Building Materials">Hardware & tiles</option>
                        <option value="Electronics & Appliances">Consumer electronics</option>
                        <option value="Other Commercial Goods">Other commercial</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">GSTIN (optional)</label>
                      <input type="text" value={regGstin} onChange={(e) => setRegGstin(e.target.value.toUpperCase())} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-cyan-400 font-mono" placeholder="15 characters" maxLength="15" />
                    </div>
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Email (optional)</label>
                    <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white" />
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Pickup / depot address</label>
                    <input type="text" value={regAddress} onChange={(e) => setRegAddress(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white" placeholder="Where drivers collect parcels" />
                  </div>
                  <p data-testid="business-register-fee" className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">One-time registration fee: ₹250 (GST included), added to your first business booking.</p>
                  <button data-testid="business-register-submit" type="submit" disabled={isAuthSubmitting} className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 text-slate-950 font-black rounded-2xl transition text-xs uppercase disabled:opacity-50">
                    {isAuthSubmitting ? 'Creating business profile…' : 'Create business profile'}
                  </button>
                  <div className="text-center pt-2 border-t border-slate-800">
                    <button type="button" onClick={() => { window.location.href = '/'; }} className="text-xs text-slate-400 hover:text-white font-bold">← Back to personal</button>
                  </div>
                </form>
              )}
            </div>
            </div>
          </div>
          </div>
        );
      }

      return (
        <div className="min-h-screen flex flex-col">
          
          {scheduleSavedBanner && (
            <div className="bg-emerald-500/15 border-b border-emerald-500/30 text-emerald-300 text-xs font-bold px-6 py-2.5 text-center">
              OK {scheduleSavedBanner}
            </div>
          )}
          {/* TOP BAR */}
          <header className="v2-top"><div className="v2-top-in">
            <button type="button" className="v2-logo" onClick={() => setActiveTab('dashboard')} aria-label="Vaayu for business home">
              <img className="full" src="/brand/logo.png" alt="Vaayu Fleet Services" /><img className="mono" src="/brand/monogram.png" alt="Vaayu" />
            </button>
            <div className="v2-switch" role="tablist" data-testid="business-profile-switch">
              <button type="button" role="tab" aria-selected="false" data-testid="switch-to-personal" onClick={switchToPersonal}><i className="fa-regular fa-user"></i>Customer</button>
              <button type="button" role="tab" aria-selected="true" className="on" disabled><i className="fa-solid fa-briefcase"></i>Business</button>
            </div>
            <div className="v2-top-actions">
              <LangSwitch />
              <span className={`v2-live ${wsConnected ? 'on' : ''}`} title={wsConnected ? 'Live updates on' : 'Reconnecting'}><span></span>{wsConnected ? 'Live' : 'Syncing'}</span>
              <label className="v2-select" title="Branch">
                <i className="fa-solid fa-store"></i>
                <select value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)}>
                  <option value="All Branches">All branches</option>
                  <option value="Kukatpally Depot">Kukatpally depot</option>
                  <option value="Hitec City Store #1">Hitec city store #1</option>
                  <option value="Gachibowli Site #4">Gachibowli site #4</option>
                </select>
              </label>
              <button type="button" className="v2-avatar" onClick={() => setActiveTab('account')} title={merchant.businessName || 'Account'} aria-label="Account">
                {String(merchant.businessName || merchant.contactName || 'B').trim().charAt(0).toUpperCase()}
              </button>
            </div>
          </div></header>

          <div className="v2-app">
          {(() => {
            const items = [['dashboard', 'fa-house', 'Home'], ['new-booking', 'fa-plus', 'Book'], ['deliveries', 'fa-boxes-stacked', 'Deliveries'], ['fleet', 'fa-truck', 'Fleet'], ['money', 'fa-wallet', 'Money'], ['schedule', 'fa-calendar-days', 'Repeat runs'], ['account', 'fa-building', 'Account']];
            const phoneItems = items.filter(([id]) => id !== 'schedule' && id !== 'account');
            const go = (id) => { setActiveTab(id); if (id === 'new-booking') setBookingStep(1); };
            return (
              <>
                <nav className="v2-rail" aria-label="Main">
                  {items.map(([id, icon, label]) => (
                    <button key={id} type="button" className={activeTab === id ? 'on' : ''} onClick={() => go(id)} data-testid={`biz-nav-${id}`}><i className={`fa-solid ${icon}`}></i><span>{label}</span></button>
                  ))}
                  <button type="button" className="out" onClick={handleLogout}><i className="fa-solid fa-right-from-bracket"></i><span>Log out</span></button>
                </nav>
                <nav className="v2-tabs" aria-label="Main">
                  {phoneItems.map(([id, icon, label]) => (
                    <button key={id} type="button" className={activeTab === id ? 'on' : ''} onClick={() => go(id)}><i className={`fa-solid ${icon}`}></i><span>{label}</span></button>
                  ))}
                </nav>
              </>
            );
          })()}
          <main className="v2-main space-y-6">
            
            {/* SUCCESS BANNER */}
            {bookingSuccessMsg && (
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold rounded-2xl flex justify-between items-center">
                <span>{bookingSuccessMsg}</span>
                <button onClick={() => setBookingSuccessMsg('')} className="text-slate-400 hover:text-white font-bold">✕</button>
              </div>
            )}
            {merchantActionError && (
              <div role="alert" className="p-4 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold rounded-2xl flex justify-between items-center">
                <span>{merchantActionError}</span>
                <button onClick={() => setMerchantActionError('')} className="text-slate-400 hover:text-white font-bold">✕</button>
              </div>
            )}

            {/* TAB 1: OPERATIONAL DASHBOARD (LIVE MAP + LOCATION-TO-LOCATION ACTIVE ORDERS) */}
            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                
                <div className="v2-dash-head">
                  <div>
                    <span className="v2-eyebrow">{merchant.businessName}</span>
                    <h1>{(() => { const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; })()}, {String(merchant.contactName || '').split(' ')[0] || 'there'}</h1>
                    <p className="v2-muted">Here is what needs your attention.</p>
                  </div>
                  <div className="v2-dash-actions">
                    <button type="button" className="v2-btn ghost" onClick={() => setActiveTab('schedule')}><i className="fa-solid fa-calendar-days"></i>Repeat runs</button>
                    <button type="button" className="v2-btn ghost" onClick={() => setActiveTab('deliveries')}><i className="fa-solid fa-boxes-stacked"></i>All deliveries</button>
                    <button type="button" className="v2-btn" onClick={() => { setActiveTab('new-booking'); setBookingStep(1); }}><i className="fa-solid fa-plus"></i>New booking</button>
                  </div>
                </div>
                <BusinessHomeStrip goTab={(t) => { setActiveTab(t); if (t === 'new-booking') setBookingStep(1); }} />
                {/* DELIVERY PERFORMANCE: real numbers only; nothing is shown until there are deliveries */}
                <div className="v2-card" data-testid="biz-performance">
                  <h3 className="v2-h">Delivery performance</h3>
                  {slaMetrics.slaTier === 'NO_DATA' ? (
                    <p className="v2-muted" data-testid="biz-performance-none">No deliveries yet. Performance appears after your first orders.</p>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      {[['Within promise', slaMetrics.slaComplianceRate, '%'], ['On-time pickup', slaMetrics.onTimePickupRate, '%'], ['On-time delivery', slaMetrics.onTimeDeliveryRate, '%'], ['Late orders', slaMetrics.totalBreaches, '']].map(([k, v, u]) => (
                        <div key={k} className="v2-card" style={{ padding: 14 }}><span className="v2-muted" style={{ fontSize: 12 }}>{k}</span><div style={{ fontSize: 22, fontWeight: 800 }}>{v == null ? '-' : Math.round(Number(v)) + u}</div></div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="v2-dash-grid">
                  <div>
                {/* LIVE MAP CONTAINER ON DASHBOARD */}
                <div className="bg-slate-900 rounded-3xl border border-slate-800 shadow-2xl overflow-hidden relative">
                  <div className="p-4 bg-slate-900/90 border-b border-slate-800 flex justify-between items-center">
                    <h3 className="v2-h">Your vehicles on the map</h3>
                  </div>
                  
                  {/* DASHBOARD LEAFLET MAP */}
                  <div id="dashboard-map-container" className="w-full z-10" style={{ height: 460 }}></div>
                </div>

                  </div>
                  <div className="v2-dash-side">
                {/* ACTIVE DISPATCHES SNAPSHOT LIST */}
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="v2-h">On the road now ({activeDashboardOrders.length})</h3>
                  </div>

                  {activeDashboardOrders.map((order, idx) => (
                    <div key={order.id || idx} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl space-y-3 flex items-center justify-between hover:border-slate-700 transition">
                      <div className="space-y-1">
                        <div className="flex items-center space-x-3">
                          <span className="font-mono font-bold text-amber-400 text-xs">{order.id}</span>
                          <span className="text-white font-black text-sm">{order.goodsDesc || 'Goods'}</span>
                        </div>

                        <div className="text-xs text-slate-300 flex items-center space-x-2">
                          <span>📍 {order.pickupAddress} ➔ <span className="text-cyan-400 font-semibold">{order.dropAddress}</span></span>
                        </div>

                        <div className="text-xs text-emerald-400 font-bold flex items-center space-x-2 pt-1">
                          <span>{formatHumanStatus(order.status)}</span>
                        </div>
                      </div>

                      <button
                        onClick={() => setTrackingModalOrder(order)}
                        className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold rounded-2xl transition text-xs border border-slate-700 flex items-center space-x-1.5"
                      >
                        <i className="fa-solid fa-location-dot"></i>
                        <span>Track</span>
                      </button>
                    </div>
                  ))}

                  {activeDashboardOrders.length === 0 && (
                    <div className="bg-slate-900 p-8 rounded-3xl border border-slate-800 text-center text-slate-500 text-xs space-y-3">
                      <p>Nothing on the road right now.</p>
                      <button onClick={() => { setActiveTab('new-booking'); setBookingStep(1); }} className="px-5 py-2.5 bg-amber-500 text-slate-950 font-black rounded-xl text-xs">
                        Book a delivery
                      </button>
                    </div>
                  )}
                </div>

                  </div>
                </div>
                {/* FEATURE 9: UNIFIED DELIVERY EXCEPTION CENTER */}
                <div className="bg-slate-900 p-6 rounded-3xl border border-rose-500/30 shadow-2xl space-y-4">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                    <h3 className="v2-h"><span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse"></span> <span>Unified exception center — attention required (2)</span></h3>
                    <span className="text-[10px] text-slate-400 font-mono font-bold">Auto-Monitored 24/7</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {/* EXCEPTION 1: VEHICLE BREAKDOWN */}
                    <div className="bg-slate-950 p-4 rounded-2xl border border-rose-500/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-rose-400 font-black flex items-center space-x-1 text-[11px]">
                          <span></span><span>Vehicle breakdown</span>
                        </span>
                        <span className="text-[9px] bg-rose-500/20 text-rose-300 font-bold px-2 py-0.5 rounded-full">High priority</span>
                      </div>
                      <p className="text-slate-300 text-[11px]">Tata Ace (TS 09 EA 4589) engine issue at Kukatpally Flyover. Emergency replacement truck dispatched.</p>
                      <button onClick={() => ordersData[0] && setTrackingModalOrder(ordersData[0])} className="px-3 py-1.5 bg-rose-500 text-slate-950 font-black rounded-xl text-[10px] uppercase tracking-wider">
                        ⚡ Resolve Exception & Track
                      </button>
                    </div>

                    {/* EXCEPTION 2: SLA DELAY */}
                    <div className="bg-slate-950 p-4 rounded-2xl border border-amber-500/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-amber-400 font-black flex items-center space-x-1 text-[11px]">
                          <span>⏰</span><span>SLA Delay Warning (TRIP_104)</span>
                        </span>
                        <span className="text-[9px] bg-amber-500/20 text-amber-300 font-bold px-2 py-0.5 rounded-full">ETA 04:30 05:15 PM</span>
                      </div>
                      <p className="text-slate-300 text-[11px]">Heavy commercial traffic near Hitec City junction. Driver notified recipient via SMS.</p>
                      <button onClick={() => ordersData[1] && setTrackingModalOrder(ordersData[1])} className="px-3 py-1.5 bg-amber-500 text-slate-950 font-black rounded-xl text-[10px] uppercase tracking-wider">
                        💬 Contact Recipient & Update
                      </button>
                    </div>
                  </div>
                </div>

              </div>
            )}

            {/* TAB 2: DEDICATED NEW BOOKING WORKSPACE (3-STEPS + SIDE EXCEL PANEL) */}
            {activeTab === 'new-booking' && (
              <div className="space-y-6">
                
                <div className="flex justify-between items-center border-b border-slate-800 pb-4">
                  <div className="flex items-center space-x-3">
                    <button onClick={() => setActiveTab('dashboard')} className="p-2 bg-slate-900 hover:bg-slate-800 text-slate-400 rounded-xl font-bold">
                      ←
                    </button>
                    <div>
                      <h2 className="text-xl font-black text-white">Book a delivery</h2>
                      <p className="text-xs text-slate-400">Step {bookingStep} of 3</p>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowExcelPanel(!showExcelPanel)}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold rounded-xl transition text-xs border border-slate-800 flex items-center space-x-2"
                  >
                    <i className="fa-solid fa-file-excel"></i>
                    <span>{showExcelPanel ? 'Hide Bulk Excel' : 'Bulk Import Excel'}</span>
                  </button>
                </div>

                {/* STEPPER PROGRESS */}
                <div className="flex justify-between items-center text-xs font-bold bg-slate-900 p-4 rounded-2xl border border-slate-800">
                  <div className="flex space-x-2 items-center">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs ${bookingStep >= 1 ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-800 text-slate-400'}`}>1</span>
                    <span className={bookingStep >= 1 ? 'text-white' : 'text-slate-500'}>Pickup and drop</span>
                  </div>
                  <div className="text-slate-700">──</div>
                  <div className="flex space-x-2 items-center">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs ${bookingStep >= 2 ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-800 text-slate-400'}`}>2</span>
                    <span className={bookingStep >= 2 ? 'text-white' : 'text-slate-500'}>Parcel details</span>
                  </div>
                  <div className="text-slate-700">──</div>
                  <div className="flex space-x-2 items-center">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs ${bookingStep >= 3 ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-800 text-slate-400'}`}>3</span>
                    <span className={bookingStep >= 3 ? 'text-white' : 'text-slate-500'}>Vehicle and pay</span>
                  </div>
                </div>

                {/* SIDE EXCEL PANEL */}
                {showExcelPanel && (
                  <div className="bg-slate-900 p-6 rounded-3xl border border-amber-500/30 space-y-4 text-xs">
                    <h3 className="v2-h">Bulk Excel / CSV Order Import Side Panel</h3>
                    <textarea
                      rows="3"
                      value={excelInput}
                      onChange={(e) => setExcelInput(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-xs font-mono text-slate-200"
                    />
                    <button onClick={handleParseExcel} className="px-5 py-2.5 bg-amber-500 text-slate-950 font-black rounded-xl text-xs">
                      Parse & import Excel file
                    </button>

                    {excelValidation && (
                      <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold rounded-xl space-y-3">
                        <div>✓ Found {excelValidation.summary.validCount} valid delivery rows and {excelValidation.summary.invalidCount} invalid rows.</div>
                        {excelValidation.summary.validCount > 0 && <button type="button" disabled={isBookingSubmitting} onClick={handleImportParsedRows} className="px-4 py-2 bg-emerald-500 text-slate-950 rounded-lg font-black disabled:opacity-50">{isBookingSubmitting ? 'Importing…' : 'Create and Dispatch Valid Rows'}</button>}
                        {excelValidation.invalidRows?.length > 0 && <ul className="text-rose-300 font-medium max-h-24 overflow-auto">{excelValidation.invalidRows.slice(0, 5).map(row => <li key={row.rowNumber}>Row {row.rowNumber}: {(row.errors || []).join(', ')}</li>)}</ul>}
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 1: LOCATION + CLEAN BOOKING MAP */}
                {bookingStep === 1 && (
                  <div className="v2-book-split">
                    <div className="v2-card v2-book-left space-y-6">
                      <div>
                        <p className="v2-eyebrow">Book a delivery</p>
                        <h3 style={{ font: '800 26px/32px var(--display)', margin: 0 }}>Where are you sending from and to?</h3>
                      </div>
                      <div className="v2-route">
                        <div className="v2-route-line"></div>
                        <BizPlaceRow label="Pickup" testId="biz-pickup" value={pickupLoc} onChange={setPickupLoc} onPick={setPickupCoords} onOpenPicker={() => setPlacePicker({ target: 'PICKUP', title: 'Pickup address' })} placeholder="Where should we pick up?" />
                        <BizPlaceRow label="Drop" testId="biz-drop" drop value={dropLoc} onChange={setDropLoc} onPick={setDropCoords} onOpenPicker={() => setPlacePicker({ target: 'DROP', title: 'Drop address' })} placeholder="Where should we deliver?" />
                        {placePicker && (
                          <PlacePicker title={placePicker.title} initialQuery="" refPoint={placePicker.target === 'DROP' ? pickupCoords : { lat: 17.385, lng: 78.4867 }} saved={savedAddr} recent={recentAddr}
                            onPick={(pl) => { if (placePicker.target === 'PICKUP') { setPickupLoc(pl.address); setPickupCoords({ lat: pl.lat, lng: pl.lng }); } else { setDropLoc(pl.address); setDropCoords({ lat: pl.lat, lng: pl.lng }); } setPlacePicker(null); }}
                            onClose={() => setPlacePicker(null)} onSaved={(list) => setSavedAddr(list)} />
                        )}
                      </div>
                    {/* FEATURE 1: QUICK DELIVERY TEMPLATES */}
                    <div className="space-y-2">
                      <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider block">Quick rebooking templates</span>
                      <div className="flex flex-wrap gap-2">
                        {templatesList.map(tmpl => (
                          <button
                            key={tmpl.id}
                            type="button"
                            onClick={() => {
                              setPickupLoc(tmpl.pickup);
                              setDropLoc(tmpl.drop);
                              setSelectedCategory(tmpl.category);
                              setHelperCount(Math.min(1, Number(tmpl.helpers) || 0));
                              setInstructions(tmpl.instructions);
                            }}
                            className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/50 rounded-xl text-xs font-bold text-slate-200 transition flex items-center space-x-2"
                          >
                            <span>{tmpl.name}</span>
                            <span className="text-[10px] text-amber-400 font-mono">Use →</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* FEATURE 2: SAVED CUSTOMERS QUICK SELECT */}
                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] text-cyan-400 font-bold uppercase tracking-wider block">Saved recipients and customers</span>
                        <span className="text-[10px] text-slate-500 font-bold">{savedCustomers.length} Saved</span>
                      </div>
                      <select
                        value={selectedSavedCustomer}
                        onChange={(e) => {
                          const custId = e.target.value;
                          setSelectedSavedCustomer(custId);
                          const cust = savedCustomers.find(c => c.id === custId);
                          if (cust) {
                            setDropLoc(cust.address);
                            setInstructions(cust.instructions);
                          }
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white text-xs font-semibold outline-none focus:border-cyan-500"
                      >
                        <option value="">Select a saved customer / delivery location...</option>
                        {savedCustomers.map(c => (
                          <option key={c.id} value={c.id}>{c.name} ({c.phone}) — {c.address}</option>
                        ))}
                      </select>
                    </div>
                      <button onClick={() => setBookingStep(2)} className="v2-btn v2-book-next">
                      Next: parcel details →
                    </button>
                    </div>
                    <div id="booking-map-container" className="v2-book-map"></div>
                  </div>
                )}

                {/* STEP 2: DELIVERY DETAILS */}
                {bookingStep === 2 && (
                  <div className="bg-slate-900 p-6 md:p-8 rounded-3xl border border-slate-800 shadow-2xl space-y-6 text-xs">
                    <h3 style={{ font: '800 20px/28px var(--display)', margin: 0 }}>Tell us about the delivery</h3>

                    <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                      {[
                        { id: 'Furniture', icon: '🛋️', label: 'Furniture' },
                        { id: 'Kirana', icon: '🛒', label: 'Kirana' },
                        { id: 'Hardware', icon: '🔧', label: 'Hardware' },
                        { id: 'Building', icon: '🧱', label: 'Building' },
                        { id: 'Appliances', icon: '📺', label: 'Appliances' },
                        { id: 'Other', icon: '📦', label: 'Other' }
                      ].map(cat => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`p-3 rounded-2xl border text-center transition font-bold ${selectedCategory === cat.id ? 'bg-amber-500/20 border-amber-500 text-amber-400' : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'}`}
                        >
                          <div className="text-lg mb-1">{cat.icon}</div>
                          <span className="text-[11px]">{cat.label}</span>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Goods description</label>
                        <input type="text" value={goodsDesc} onChange={(e) => setGoodsDesc(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white" required />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Approx weight (KG)</label>
                          <input type="number" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-mono" required />
                        </div>

                        <div>
                          <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Packages count</label>
                          <input type="number" value={packageCount} onChange={(e) => setPackageCount(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-mono" required />
                        </div>
                      </div>

                      {/* FEATURE 3 & 8: BUSINESS ORDER ID, PO REFERENCE & REQUIRED SLA TIME */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <div>
                          <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Business order / Invoice ID</label>
                          <input type="text" value={businessOrderId} onChange={(e) => setBusinessOrderId(e.target.value)} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono text-xs" placeholder="INV-2026-004821" />
                        </div>
                        <div>
                          <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">PO Reference number</label>
                          <input type="text" value={poReference} onChange={(e) => setPoReference(e.target.value)} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-cyan-400 font-mono text-xs" placeholder="PO-77821" />
                        </div>
                        <div>
                          <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Required sla delivery time</label>
                          <input type="time" value={requiredSlaTime} onChange={(e) => setRequiredSlaTime(e.target.value)} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-amber-400 font-mono text-xs" />
                        </div>
                      </div>

                      <div>
                        <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Special instructions</label>
                        <input type="text" value={instructions} onChange={(e) => setInstructions(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white" />
                      </div>

                      {/* FEATURE 5: HELPER / LABOR REQUEST & LOADING DETAILS */}
                      <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 space-y-4">
                        <div className="flex justify-between items-center">
                          <h3 className="v2-h">Labor / helper unloading assistance</h3>
                          <span className="text-[10px] text-slate-400 font-bold">₹200 per helper</span>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { count: 0, label: 'Driver only', price: '₹0' },
                            { count: 1, label: '+ 1 Helper', price: '+₹200' }
                          ].map(h => (
                            <button
                              key={h.count}
                              type="button"
                              onClick={() => setHelperCount(h.count)}
                              className={`p-3 rounded-2xl border text-center transition font-bold ${helperCount === h.count ? 'bg-amber-500/20 border-amber-500 text-amber-400' : 'bg-slate-900 border-slate-800 text-slate-400'}`}
                            >
                              <div className="text-xs font-bold text-white">{h.label}</div>
                              <div className="text-[10px] text-emerald-400 font-mono mt-0.5">{h.price}</div>
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-900">
                          <div>
                            <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Elevator or lift</label>
                            <select value={hasElevator ? 'true' : 'false'} onChange={(e) => setHasElevator(e.target.value === 'true')} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white">
                              <option value="true">Elevator / lift available</option>
                              <option value="false">No elevator (Staircase unloading)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Floor level</label>
                            <select value={floorLevel} onChange={(e) => setFloorLevel(e.target.value)} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white">
                              <option value="Ground">Ground floor</option>
                              <option value="1st–3rd Floor">1st–3rd Floor</option>
                              <option value="4th+ Floor">4th+ Floor</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex space-x-4">
                      <button onClick={() => setBookingStep(1)} className="w-1/3 py-3.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-2xl text-xs">Back</button>
                      <button onClick={() => setBookingStep(3)} className="w-2/3 py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black rounded-2xl text-xs uppercase">Continue to Vehicles →</button>
                    </div>
                  </div>
                )}

                {/* STEP 3: VEHICLE & CONFIRMATION */}
                {bookingStep === 3 && (
                  <form onSubmit={handleBookAllVehicles} className="bg-slate-900 p-6 md:p-8 rounded-3xl border border-slate-800 shadow-2xl space-y-6 text-xs">
                    <h3 style={{ font: '800 20px/28px var(--display)', margin: 0 }}>Choose vehicles and confirm</h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {initialVehicles.map(v => {
                        const count = vehicleCounts[v.id] || 0;
                        return (
                          <div key={v.id} className={`p-4 rounded-2xl border transition flex items-center justify-between ${count > 0 ? 'bg-amber-500/10 border-amber-500/50' : 'bg-slate-950 border-slate-800'}`}>
                            <div className="flex items-center space-x-3">
                              <div className="text-2xl p-2 bg-slate-900 rounded-xl">{v.icon}</div>
                              <div>
                                <h4 className="font-bold text-white text-xs">{v.name}</h4>
                                <span className="text-[10px] text-slate-400 block">Cap: {v.cap}</span>
                                <span className="font-mono text-emerald-400 font-bold text-xs">₹{v.fare}</span>
                              </div>
                            </div>

                            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl overflow-hidden text-xs">
                              <button type="button" onClick={() => updateVehicleCount(v.id, -1)} className="px-3 py-1.5 text-slate-400 hover:text-white font-black hover:bg-slate-800">-</button>
                              <span className="px-3 py-1.5 font-mono font-bold text-amber-400">{count}</span>
                              <button type="button" onClick={() => updateVehicleCount(v.id, 1)} className="px-3 py-1.5 text-slate-400 hover:text-white font-black hover:bg-slate-800">+</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 flex justify-between items-center">
                      <div>
                        <span className="text-slate-400 font-bold block uppercase text-[10px]">Selected fleet total</span>
                        <span className="text-white font-bold text-sm">{getTotalSelectedVehiclesCount()} Vehicles</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-400 font-bold block uppercase text-[10px]">Estimated fare</span>
                        <span className="text-emerald-400 font-mono font-black text-lg">₹{getTotalEstimatedFare().toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex space-x-4">
                      <button type="button" onClick={() => setBookingStep(2)} className="w-1/3 py-4 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-2xl text-xs">Back</button>
                      <button type="submit" disabled={isBookingSubmitting} className="w-2/3 py-4 bg-gradient-to-r from-emerald-500 to-emerald-600 text-slate-950 font-black rounded-2xl text-xs uppercase">
                        {isBookingSubmitting ? 'Dispatching...' : `Book ${getTotalSelectedVehiclesCount()} Vehicles Now`}
                      </button>
                    </div>
                  </form>
                )}

              </div>
            )}

            {/* TAB 3: DELIVERIES (ALL / ACTIVE / SCHEDULED / COMPLETED / EXCEPTIONS / POD VAULT) */}
            {activeTab === 'deliveries' && (
              <div className="space-y-6">
                
                <div className="v2-page-head" data-testid="page-deliveries"><div><h2>Deliveries</h2><p>Everything you have booked, past and current.</p></div></div>

                {/* FEATURE 4: ADVANCED SEARCH BAR & MULTI-FILTER CHIPS */}
                <div className="flex flex-col md:flex-row gap-3 items-center justify-between bg-slate-900 p-4 rounded-2xl border border-slate-800">
                  <div className="relative w-full md:w-80">
                    <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-500 text-xs"></i>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by Order ID, PO#, Goods, Location..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-500 font-mono"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800 text-xs w-full md:w-auto">
                    {[
                      { id: 'ALL', label: 'All orders' },
                      { id: 'ACTIVE', label: 'Active' },
                      { id: 'EXCEPTIONS', label: 'Exceptions' },
                      { id: 'COMPLETED', label: 'Completed' },
                      { id: 'POD_VAULT', label: 'POD vault' }
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => setOrdersFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg transition font-bold text-xs ${ordersFilter === f.id ? 'bg-amber-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* FEATURE 11: PROOF OF DELIVERY (POD) VAULT VIEW */}
                {ordersFilter === 'POD_VAULT' ? (
                  <div className="space-y-4">
                    <div className="bg-slate-900 p-5 rounded-3xl border border-amber-500/30 flex justify-between items-center text-xs">
                      <div>
                        <h3 className="v2-h">Digital proof-of-delivery (POD) Archive vault</h3>
                        <p className="text-slate-400 text-[11px] mt-0.5">Secure, tamper-proof repository of customer signatures, timestamps, and unloading photos.</p>
                      </div>
                      <span className="bg-amber-500/10 text-amber-400 font-mono font-bold px-3 py-1 rounded-full border border-amber-500/30">{ordersData.filter(order => order.pod).length} POD records</span>
                    </div>

                    {ordersData.filter(order => order.pod).length === 0 && <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-sm text-slate-400">Proof of delivery appears here after a driver records shipment evidence.</div>}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {ordersData.filter(order => order.pod).slice(0, 4).map((order, idx) => (
                        <div key={order.id || idx} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-3 text-xs">
                          <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                            <span className="font-mono text-amber-400 font-bold">{order.id}</span>
                            <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">Evidence recorded</span>
                          </div>

                          <div className="text-slate-300 space-y-1">
                            <div className="font-bold text-white">{order.goodsDesc || order.goodsCategory || 'Shipment'}</div>
                            <div className="text-[11px] text-slate-400">Recipient: {order.pod.receiverName || 'Not recorded'} ({order.dropAddress || 'Drop address not recorded'})</div>
                            {(order.poReference || order.businessOrderId) && <div className="text-[10px] font-mono text-cyan-400">PO Ref: {order.poReference || '—'} • Business Order ID: {order.businessOrderId || '—'}</div>}
                          </div>

                          {window.VaayuDeliveryProof && React.createElement(window.VaayuDeliveryProof, { trip: { ...order, status: 'DELIVERED', proofOfDelivery: order.pod } })}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  /* ORDERS LIST */
                  <div className="space-y-4">
                    {ordersData
                      .filter(o => {
                        if (ordersFilter === 'ACTIVE') return o.status !== 'DELIVERED' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED';
                        if (ordersFilter === 'COMPLETED') return o.status === 'DELIVERED' || o.status === 'COMPLETED';
                        if (ordersFilter === 'EXCEPTIONS') return o.status === 'BREAKDOWN_ALERT' || o.status === 'SLA_WARNING';
                        return true;
                      })
                      .filter(o => {
                        if (!searchQuery) return true;
                        const q = searchQuery.toLowerCase();
                        return (o.id || '').toLowerCase().includes(q) ||
                               (o.goodsDesc || '').toLowerCase().includes(q) ||
                               (o.pickupAddress || '').toLowerCase().includes(q) ||
                               (o.dropAddress || '').toLowerCase().includes(q);
                      })
                      .map((order, idx) => (
                        <div key={order.id || idx} className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-4 hover:border-slate-700 transition">
                          <div className="flex justify-between items-start border-b border-slate-800/80 pb-3">
                            <div>
                              <div className="flex items-center space-x-2">
                                <span className="font-mono font-bold text-amber-400 text-xs">{order.id}</span>
                                <span className="text-[10px] bg-cyan-500/10 text-cyan-400 font-mono font-bold px-2 py-0.5 rounded-full border border-cyan-500/30">PO: {poReference}</span>
                              </div>
                              <h3 className="font-black text-white text-sm mt-0.5">{order.goodsDesc || 'Sofa Set & Hardware Supplies'}</h3>
                            </div>
                            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              {formatHumanStatus(order.status)}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-300">
                            <div><span className="text-slate-500 text-[10px] uppercase font-bold block">Pickup</span><span>{order.pickupAddress}</span></div>
                            <div><span className="text-slate-500 text-[10px] uppercase font-bold block">Destination</span><span className="text-cyan-400 font-semibold">{order.dropAddress}</span></div>
                          </div>

                          <div className="flex justify-between items-center pt-2 border-t border-slate-950">
                            <div className="flex items-center space-x-3">
                              <span className="font-mono text-emerald-400 font-bold text-sm">Fare: ₹{order.totalFare}</span>
                              <span className="text-[10px] text-slate-500">Tolls not included{order.fareBreakdown && order.fareBreakdown.businessRegistrationFee ? ` · includes ₹${order.fareBreakdown.businessRegistrationFee} registration fee` : ''}</span>
                              <span className="text-[10px] text-amber-400 font-mono font-bold bg-amber-500/10 px-2 py-0.5 rounded-md">SLA Target: {requiredSlaTime} (On-Time ✓)</span>
                            </div>

                            <div className="flex space-x-2">
                              <button
                                onClick={() => setDisputeModalOrder(order)}
                                className="px-3 py-2 bg-slate-950 hover:bg-rose-500/20 text-rose-400 font-bold rounded-xl text-xs border border-rose-500/30 transition flex items-center space-x-1"
                              >
                                <i className="fa-solid fa-triangle-exclamation"></i>
                                <span>Report issue</span>
                              </button>
                              <button
                                onClick={() => setTrackingModalOrder(order)}
                                className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold rounded-xl text-xs border border-slate-700 flex items-center space-x-1.5"
                              >
                                <i className="fa-solid fa-map"></i>
                                <span>Track delivery</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: SCHEDULE (INTERACTIVE RECURRING DELIVERY CALENDAR) */}
            {activeTab === 'schedule' && (
              <div className="space-y-6">
                <div className="v2-page-head"><div><h2>Repeat runs</h2><p>Set up deliveries that repeat every day or week, so you do not have to book them each time.</p></div>
                </div>

                {/* INTERACTIVE WEEKLY CALENDAR GRID */}
                <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                  <h3 className="v2-h">Weekly scheduled runs overview</h3>

                  <div className="grid grid-cols-2 md:grid-cols-7 gap-2 text-xs">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => {
                      const daySchedules = schedulesList.filter(s => s.status === 'ACTIVE' && (s.daysOfWeek || []).some(d => d.includes(day) || d.includes('Mon–Sat') || d === 'Daily'));
                      return (
                        <div key={day} className="bg-slate-950 p-3 rounded-2xl border border-slate-800 min-h-[110px] flex flex-col justify-between">
                          <span className="font-extrabold text-white text-xs block text-center border-b border-slate-900 pb-1">{day}</span>
                          <div className="space-y-1 my-2">
                            {daySchedules.length > 0 ? (
                              daySchedules.map((s, idx) => (
                                <div key={idx} className="bg-amber-500/10 border border-amber-500/30 p-1.5 rounded-lg text-[9px] text-amber-400 font-bold">
                                  <span>⏰ {s.timeOfDay || '08:00'}</span>
                                  <span className="block truncate text-slate-300">{s.vehicleType || 'v_ace'}</span>
                                  <button type="button" onClick={() => handleCancelSchedule(s.id)} className="text-rose-300 mt-1">Cancel run</button>
                                </div>
                              ))
                            ) : (
                              <span className="text-[9px] text-slate-600 block text-center italic py-2">No runs</span>
                            )}
                          </div>
                          <span className="text-[9px] text-slate-500 font-mono text-center">{daySchedules.length} scheduled</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* SCHEDULE CREATION FORM */}
                <form onSubmit={handleScheduleSubmit} className="bg-slate-900 p-6 md:p-8 rounded-3xl border border-slate-800 shadow-2xl space-y-6 text-xs">
                  <h3 className="v2-h">Add new recurring or one-time schedule</h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Pickup location</label>
                      <input type="text" value={schedPickup} onChange={(e) => setSchedPickup(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white" required />
                    </div>
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Drop destination</label>
                      <input type="text" value={schedDrop} onChange={(e) => setSchedDrop(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white" required />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Recurring pattern</label>
                      <select value={schedRepeat} onChange={(e) => setSchedRepeat(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-amber-400 font-bold">
                        <option value="Mon & Thu">Mon & Thu (2x / week)</option>
                        <option value="Mon–Sat">Mon–Sat (Daily Commercial)</option>
                        <option value="Every Mon">Every Monday</option>
                        <option value="Every Fri">Every Friday</option>
                        <option value="No">One-Time Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Date</label>
                      <input type="date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-mono" required />
                    </div>
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Dispatch time</label>
                      <input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-mono" required />
                    </div>
                    <div>
                      <label className="text-slate-400 font-bold block mb-2 uppercase text-[10px]">Vehicle type</label>
                      <select value={schedVehicle} onChange={(e) => setSchedVehicle(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-bold">
                        <option value="v_ace">Vaayu Ace (Tata Ace 7ft)</option>
                        <option value="v_pickup_8ft">Vaayu Pickup (8ft Bolero)</option>
                        <option value="v_3w">Vaayu auto (Piaggio Ape)</option>
                        <option value="v_14ft">Vaayu 14ft Truck (3.5T)</option>
                      </select>
                    </div>
                  </div>

                  <button type="submit" disabled={isSubmittingSched} className="w-full py-4 bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black rounded-2xl text-xs uppercase shadow-xl shadow-amber-500/20">
                    {isSubmittingSched ? 'Saving Schedule...' : 'Save & Automate Recurring Delivery'}
                  </button>
                </form>
              </div>
            )}

            {/* TAB 5: ACCOUNT & B2B ANALYTICS */}
            {activeTab === 'fleet' && <BusinessFleetPanel />}
            {activeTab === 'money' && <BusinessMoneyPanel />}
            {activeTab === 'account' && (
              <div className="space-y-6">
                <div className="v2-page-head" data-testid="page-account"><div><h2>Your business</h2><p>Your business details, team and this month at a glance.</p></div></div>
                
                {/* FEATURE 6: BUSINESS DELIVERY ANALYTICS PANEL */}
                <div className="v2-card" data-testid="biz-month-summary">
                  <h3 className="v2-h">This month</h3>
                  {(() => {
                    const key = new Date().toISOString().slice(0, 7);
                    const mine = ordersData.filter(o => String(o.createdAt || '').startsWith(key) && o.status !== 'CANCELLED');
                    const done = mine.filter(o => o.status === 'DELIVERED' || o.status === 'COMPLETED');
                    const spend = mine.reduce((t, o) => t + (Number(o.totalFare) || 0), 0);
                    const byVehicle = {};
                    mine.forEach(o => { const k = o.vehicleName || 'Vehicle'; byVehicle[k] = (byVehicle[k] || 0) + 1; });
                    return (
                      <div>
                        <div className="grid grid-cols-3 gap-3" style={{ margin: '10px 0' }}>
                          <div><span className="v2-muted" style={{ fontSize: 12 }}>Orders</span><div style={{ fontSize: 22, fontWeight: 800 }}>{mine.length}</div></div>
                          <div><span className="v2-muted" style={{ fontSize: 12 }}>Delivered</span><div style={{ fontSize: 22, fontWeight: 800 }}>{done.length}</div></div>
                          <div><span className="v2-muted" style={{ fontSize: 12 }}>Spend</span><div style={{ fontSize: 22, fontWeight: 800 }}>₹{spend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div></div>
                        </div>
                        {mine.length === 0 ? <p className="v2-muted">No orders this month yet.</p> : Object.entries(byVehicle).map(([k, n]) => (
                          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', padding: '6px 0', fontSize: 14 }}><span>{k}</span><strong>{n}</strong></div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-6">
                  <div className="v2-card">
                    <h3 className="v2-h">{merchant.businessName}</h3>
                    <p className="v2-sub">{merchant.category || 'Business account'}</p>
                  </div>

                  <div className="v2-card" data-testid="biz-profile">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 className="v2-h">Business details</h3>
                      {merchant.verificationStatus === 'VERIFIED' ? <span className="v2-chip ok" data-testid="biz-verification">Verified by Vaayu</span>
                        : merchant.verificationStatus === 'REJECTED' ? <span className="v2-chip off" data-testid="biz-verification">Not approved</span>
                        : <span className="v2-chip" data-testid="biz-verification">Being reviewed</span>}
                    </div>
                    <div className="v2-item"><span className="meta">Owner</span><div>{merchant.contactName || '-'}</div></div>
                    <div className="v2-item"><span className="meta">Mobile</span><div>{merchant.phone || '-'}</div></div>
                    <div className="v2-item"><span className="meta">GST number</span><div>{merchant.gstin || 'Not added'}</div></div>
                    {merchant.storefrontPhotoUrl && <div className="v2-item"><span className="meta">Shop photo</span><div><img src={merchant.storefrontPhotoUrl} alt="Shop" style={{ maxHeight: 120, borderRadius: 12 }} /></div></div>}
                  </div>

                  {/* FEATURE 4: STORE MANAGERS & BRANCH STAFF SUB-ACCOUNTS */}
                  <div className="v2-card space-y-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <h3 className="v2-h">Branch staff and store managers ({staffList.length})</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">Manage sub-accounts for store managers & warehouse dispatchers.</p>
                      </div>
                      <button onClick={() => setShowAddStaffModal(true)} className="px-4 py-2 bg-amber-500 text-slate-950 font-black rounded-xl text-xs">
                        Add staff member
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                      {staffList.map(stf => (
                        <div key={stf.id} className="bg-slate-900 p-4 rounded-xl border border-slate-800 flex items-center justify-between">
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="font-bold text-white text-xs">{stf.name}</span>
                              <span className="text-[9px] bg-amber-500/10 text-amber-400 font-bold px-2 py-0.5 rounded-full border border-amber-500/20">{stf.role}</span>
                            </div>
                            <span className="text-[11px] text-slate-400 block mt-1">📞 {stf.phone} • {stf.branch}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="v2-card flex justify-between items-center">
                    <div>
                      <h3 className="v2-h">Monthly reports</h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">Download monthly deliveries ledger.</p>
                    </div>
                    <button type="button" onClick={handleDownloadReport} className="px-5 py-2.5 bg-emerald-500 text-slate-950 font-black rounded-2xl text-xs">
                      Download report (.CSV)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ADD STAFF MEMBER MODAL */}
            {showAddStaffModal && (
              <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
                <form onSubmit={handleAddStaff} className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                    <h3 className="font-black text-white text-sm">Add Branch Staff Sub-Account</h3>
                    <button type="button" onClick={() => setShowAddStaffModal(false)} className="text-slate-400 hover:text-white font-bold">✕</button>
                  </div>

                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Full name</label>
                    <input type="text" value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white" placeholder="e.g. Srinivas Rao" required />
                  </div>

                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Mobile phone</label>
                    <input type="text" value={newStaffPhone} onChange={(e) => setNewStaffPhone(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white font-mono" placeholder="9849112233" required />
                  </div>

                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Role</label>
                    <select value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-amber-400 font-bold">
                      <option value="STORE_MANAGER">Store manager</option>
                      <option value="DISPATCHER">Warehouse dispatcher</option>
                      <option value="ACCOUNTANT">Accountant</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Assigned branch</label>
                    <select value={newStaffBranch} onChange={(e) => setNewStaffBranch(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white">
                      <option value="Kukatpally Depot">Kukatpally depot</option>
                      <option value="Hitec City Store #1">Hitec city store #1</option>
                      <option value="Gachibowli Site #4">Gachibowli site #4</option>
                      <option value="All Branches">All branches</option>
                    </select>
                  </div>

                  <div className="flex space-x-3 pt-2">
                    <button type="button" onClick={() => setShowAddStaffModal(false)} className="w-1/3 py-2.5 bg-slate-800 text-white font-bold rounded-xl">Cancel</button>
                    <button type="submit" className="w-2/3 py-2.5 bg-amber-500 text-slate-950 font-black rounded-xl uppercase">Save Sub-Account</button>
                  </div>
                </form>
              </div>
            )}

            {/* FEATURE 12: DISPUTE / SUPPORT ISSUE MODAL */}
            {disputeModalOrder && (
              <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
                <form onSubmit={handleMerchantDisputeSubmit} className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                    <div>
                      <span className="text-[10px] text-rose-400 font-mono font-bold block">{disputeModalOrder.id}</span>
                      <h3 className="font-black text-white text-sm">Report issue / dispute ticket</h3>
                    </div>
                    <button type="button" onClick={() => setDisputeModalOrder(null)} className="text-slate-400 hover:text-white font-bold">✕</button>
                  </div>

                  {disputeSuccessMsg ? (
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-center font-bold rounded-2xl space-y-1">
                      <div className="text-xl"></div>
                      <div>{disputeSuccessMsg}</div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Issue category</label>
                        <select value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-amber-400 font-bold">
                          <option value="Package Damaged">Package / cargo damaged</option>
                          <option value="Missing Item">Missing items / partial delivery</option>
                          <option value="Wrong Delivery Location">Delivered to Wrong Address</option>
                          <option value="Driver Conduct / Delay">Unreasonable driver delay</option>
                          <option value="Incorrect Charge">Billing / fare dispute</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-slate-400 font-bold block mb-1 uppercase text-[10px]">Issue details & comments</label>
                        <textarea
                          rows="3"
                          value={disputeNotes}
                          onChange={(e) => setDisputeNotes(e.target.value)}
                          placeholder="Describe damage, missing items, or delivery discrepancy..."
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white text-xs outline-none focus:border-rose-500"
                          required
                        />
                      </div>

                      <div className="p-3 bg-slate-950 rounded-xl border border-dashed border-slate-800 text-center text-slate-400">
                        <i className="fa-solid fa-camera mb-1 block text-slate-500"></i>
                        <span className="text-[10px] font-bold text-amber-400">Attach photo evidence (Optional)</span>
                      </div>

                      <div className="flex space-x-3 pt-2">
                        <button type="button" onClick={() => setDisputeModalOrder(null)} className="w-1/3 py-2.5 bg-slate-800 text-slate-300 font-bold rounded-xl">Cancel</button>
                        <button type="submit" className="w-2/3 py-2.5 bg-rose-500 text-slate-950 font-black rounded-xl uppercase tracking-wider">Submit Ticket to Control Tower</button>
                      </div>
                    </>
                  )}
                </form>
              </div>
            )}

          </main>
          </div>

          {/* DEDICATED MULTI-VEHICLE TRACKING MODAL */}
          {trackingModalOrder && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
              <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-3xl w-full p-6 space-y-6 shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div>
                    <span className="text-[10px] text-amber-400 font-mono font-bold block">{trackingModalOrder.id}</span>
                    <h3 className="font-black text-white text-sm">Live Multi-Vehicle Tracking Map</h3>
                  </div>
                  <button onClick={() => setTrackingModalOrder(null)} className="text-slate-400 hover:text-white font-black text-lg">✕</button>
                </div>

                <div className="h-64 w-full rounded-2xl overflow-hidden border border-slate-800 relative">
                  <div id="tracking-map-container" className="h-full w-full"></div>
                </div>

                <div className="space-y-3 text-xs">
                  <h3 className="v2-h">Assigned driver & live location</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {trackingModalOrder.driver ? (
                      <div className="p-3 rounded-2xl border border-amber-500 bg-amber-500/10 text-left">
                        <span className="font-bold text-white block">{trackingModalOrder.driver.vehicleNumber || trackingModalOrder.driver.vehicleType || 'Assigned vehicle'}</span>
                        <span className="text-[11px] text-slate-300 block mt-1">{trackingModalOrder.driver.name || 'Assigned driver'}{trackingModalOrder.driver.phone ? ` • ${trackingModalOrder.driver.phone}` : ''}</span>
                        <span className="text-[10px] text-emerald-400 font-semibold block">{trackingModalOrder.status || 'Assignment active'}{trackingModalOrder.eta ? ` • ETA ${trackingModalOrder.eta}` : ''}</span>
                      </div>
                    ) : <p className="text-slate-400 p-3">No driver has been assigned to this delivery yet.</p>}
                  </div>
                </div>

                {/* FEATURE 3: SHARE LIVE CUSTOMER TRACKING LINK */}
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-bold text-white block flex items-center space-x-1.5">
                      <span></span><span>Share Live Tracking Link with Buyer</span>
                    </span>
                    <span className="text-[11px] text-slate-400">Send customer a live map tracking link without requiring login.</span>
                  </div>
                  <div className="flex items-center space-x-2 w-full md:w-auto">
                    {trackingModalOrder.trackingToken ? (() => {
                      const trackUrl = new URL(`/t/${encodeURIComponent(trackingModalOrder.trackingToken)}`, window.location.origin).toString();
                      return <>
                        <a href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`Your delivery is on its way. Track it here: ${trackUrl}`)}`} target="_blank" rel="noopener noreferrer" className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs flex items-center space-x-1.5 shadow-lg shadow-emerald-500/20">
                          <i className="fa-brands fa-whatsapp text-sm"></i><span>WhatsApp link</span>
                        </a>
                        <button onClick={() => { navigator.clipboard.writeText(trackUrl); setCopiedTrackMsg('Link Copied to Clipboard!'); setTimeout(() => setCopiedTrackMsg(''), 3000); }} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold rounded-xl text-xs border border-slate-700">{copiedTrackMsg || '📋 Copy URL'}</button>
                      </>;
                    })() : <span className="text-slate-400">A public tracking link is unavailable for this delivery.</span>}
                  </div>
                </div>

                {/* Proof of delivery is shown only when the backend has stored evidence. */}
                <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 space-y-3 text-xs">
                  <div className="flex justify-between items-center border-b border-slate-900 pb-2">
                    <h3 className="v2-h">Proof of Delivery</h3>
                    <span className="text-[10px] text-slate-400">{trackingModalOrder.pod ? 'Evidence recorded' : 'No evidence recorded'}</span>
                  </div>
                  {trackingModalOrder.pod && window.VaayuDeliveryProof
                    ? React.createElement(window.VaayuDeliveryProof, { trip: { ...trackingModalOrder, status: 'DELIVERED', proofOfDelivery: trackingModalOrder.pod } })
                    : <p className="text-slate-400">The driver has not submitted proof of delivery for this trip.</p>}
                </div>

                <button onClick={() => setTrackingModalOrder(null)} className="w-full py-3 bg-slate-800 text-white font-bold rounded-2xl text-xs">Close tracking screen</button>
              </div>
            </div>
          )}


        </div>
      );
    }

    ReactDOM.createRoot(document.getElementById('merchant-root')).render(<EnterprisePortalApp />);
  