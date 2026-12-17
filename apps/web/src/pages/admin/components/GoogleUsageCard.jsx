import React from 'react';
import { useEffect, useState } from '../core.jsx';

// Today's Google Maps calls against the test limits (admin only).
    export function GoogleUsageCard() {
      const [u, setU] = useState(null);
      const [err, setErr] = useState('');
      const load = async () => {
        try {
          const res = await fetch('/api/admin/google-usage');
          const d = await res.json();
          if (d && d.success) { setU(d.usage); setErr(''); } else setErr((d && d.error) || 'Could not load Google usage.');
        } catch (_) { setErr('Could not load Google usage.'); }
      };
      useEffect(() => { load(); }, []);
      const names = { search: 'Address search (whole address)', details: 'Picked places', autocomplete: 'Typing suggestions', routes: 'Routes and traffic time', matrix: 'Driver road times', geocode: 'Pin to address', maploads: 'Map loads' };
      return (
        <div data-testid="google-usage" className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-black text-white">Google Maps usage today</h3>
              <p className="text-xs text-slate-400 mt-1">{u ? (u.configured ? 'Google is on.' : 'Google is off (no key, or switched off in .env).') : ''} Test limits reset every day (India time).</p>
            </div>
            <button onClick={load} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-bold">Refresh</button>
          </div>
          {err && <p className="text-xs text-amber-300">{err}</p>}
          {u && (
            <div className="space-y-2">
              <p className="text-xs text-slate-300">Paid calls: <b className="text-white">{u.total.used}</b> of {u.total.cap}. Saved answers reused: {u.cacheHitsToday}. Refused at the limit: {u.blockedToday}. At the limit: {u.atCap === 'fallback' ? 'free providers carry on' : 'Google features stop and show a message'}.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.entries(u.services).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
                    <span className="text-slate-300">{names[k] || k}</span>
                    <span className="font-bold text-white">{v.used} / {v.cap}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }
