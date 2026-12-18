import React from 'react';
import { useEffect, useRef, useState } from '../core.jsx';

export function PlacePicker({ title, initialQuery, refPoint, saved, recent, onPick, onClose, onSaved }) {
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
            <i className={`fa-solid ${icon} w-5 shrink-0 text-center text-cyan-400`}></i>
            <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-white truncate">{main}</span>{sub && <span className="block text-xs text-slate-400 truncate">{sub}</span>}</span>
          </button>
          {!place && <span className="w-[52px] shrink-0" aria-hidden="true"></span>}
          {place && <button type="button" title="Save this place" onClick={() => { setSaving(place); setNote(''); }} className="w-[52px] shrink-0 px-4 py-3 text-slate-400 hover:text-amber-400"><i className="fa-regular fa-star"></i></button>}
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
