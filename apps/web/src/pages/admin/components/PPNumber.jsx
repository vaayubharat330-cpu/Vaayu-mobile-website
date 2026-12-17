import React from 'react';


export function PPNumber({ f, value, onChange, disabled, was }) {
      const pct = f.type === 'percent';
      const shown = value === null || value === undefined ? '' : (pct ? Math.round(value * 100000) / 1000 : value);
      return (
        <div className="flex items-center space-x-2">
          {f.unit === '₹' && <span className="text-slate-500">₹</span>}
          <input type="number" disabled={disabled} step={pct ? 0.1 : (f.step || 'any')} value={shown}
            placeholder={f.nullable ? 'off' : ''}
            onChange={(e) => { const raw = e.target.value; if (raw === '') { onChange(f.nullable ? null : 0); return; } const n = Number(raw); onChange(pct ? Math.round(n * 1000) / 100000 : n); }}
            className={`w-32 bg-slate-950 border rounded-xl px-3 py-2 font-mono text-white disabled:opacity-60 ${was !== undefined ? 'border-amber-500/60' : 'border-slate-800'}`} />
          {f.unit && f.unit !== '₹' && <span className="text-slate-500">{f.unit}</span>}
        </div>
      );
    }
