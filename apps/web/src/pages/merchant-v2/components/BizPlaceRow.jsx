import React from 'react';
import { useRef, useState } from '../core.jsx';

// Shared helpers for the Business money and fleet pages.
    // One address row with suggestions as you type (the same search the customer page and the app use).
    export function BizPlaceRow({ label, drop, value, onChange, onPick, placeholder, testId, onOpenPicker }) {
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
