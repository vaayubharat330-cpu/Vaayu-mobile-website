import React from 'react';
import { PPToggle } from './PPToggle.jsx';
import { ppClone, ppHour, ppShow } from '../core.jsx';
import { PPNumber } from './PPNumber.jsx';

export function PPField({ f, value, onChange, disabled, live, vehicles }) {
      const changed = live !== undefined && JSON.stringify(live) !== JSON.stringify(value);
      let input = null;
      if (f.type === 'bool') input = <PPToggle value={Boolean(value)} onChange={onChange} disabled={disabled} />;
      else if (f.type === 'hour') input = (
        <select disabled={disabled} value={value} onChange={(e) => onChange(Number(e.target.value))} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white">
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{ppHour(h)}</option>)}
        </select>);
      else if (f.type === 'select' && f.multiple) input = (
        <div className="flex flex-wrap gap-2">{f.options.map((o) => {
          const on = (value || []).includes(o.value);
          return <button type="button" key={o.value} disabled={disabled} onClick={() => onChange(on ? (value || []).filter((x) => x !== o.value) : [...(value || []), o.value])} className={`px-3 py-1.5 rounded-xl border ${on ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300' : 'border-slate-700 text-slate-400'}`}>{o.label}</button>;
        })}</div>);
      else if (f.type === 'select') input = (
        <select disabled={disabled} value={value} onChange={(e) => { const o = f.options.find((x) => String(x.value) === e.target.value); onChange(o ? o.value : e.target.value); }} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white">
          {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>);
      else if (f.type === 'text') input = <input disabled={disabled} value={value || ''} onChange={(e) => onChange(e.target.value)} className="w-full max-w-md bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white" />;
      else if (f.type === 'vehicles') input = (
        <div className="flex flex-wrap gap-2">{vehicles.map((v) => {
          const on = (value || []).includes(v.code);
          return <button type="button" key={v.code} disabled={disabled} onClick={() => onChange(on ? (value || []).filter((x) => x !== v.code) : [...(value || []), v.code])} className={`px-3 py-1.5 rounded-xl border ${on ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300' : 'border-slate-700 text-slate-400'}`}>{v.name}</button>;
        })}</div>);
      else if (f.type === 'hours') input = (
        <div className="space-y-2">
          {(value || []).map((w, i) => (
            <div key={i} className="flex items-center space-x-2">
              <select disabled={disabled} value={w[0]} onChange={(e) => { const nv = ppClone(value); nv[i][0] = Number(e.target.value); onChange(nv); }} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{ppHour(h)}</option>)}</select>
              <span className="text-slate-500">to</span>
              <select disabled={disabled} value={w[1]} onChange={(e) => { const nv = ppClone(value); nv[i][1] = Number(e.target.value); onChange(nv); }} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white">{Array.from({ length: 24 }, (_, h) => h + 1).map((h) => <option key={h} value={h}>{ppHour(h)}</option>)}</select>
              {!disabled && <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="text-red-400 px-2"><i className="fa-solid fa-trash"></i></button>}
            </div>))}
          {!disabled && (value || []).length < 6 && <button type="button" onClick={() => onChange([...(value || []), [12, 14]])} className="text-cyan-400 font-bold"><i className="fa-solid fa-plus mr-1"></i>Add a time window</button>}
        </div>);
      else if (f.type === 'slabs') input = (
        <div className="space-y-2">
          {(value || []).map((s, i) => {
            const last = i === value.length - 1;
            return (
              <div key={i} className="flex items-center space-x-2 font-mono">
                <span className="text-slate-500 w-12">{i === 0 ? 'From' : 'Then'}</span>
                {last ? <span className="w-28 text-slate-400">and beyond</span> : (
                  <span className="flex items-center space-x-1"><span className="text-slate-500">up to</span>
                    <input type="number" disabled={disabled} value={s.uptoKm ?? ''} onChange={(e) => { const nv = ppClone(value); nv[i].uptoKm = Number(e.target.value); onChange(nv); }} className="w-20 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-white" /><span className="text-slate-500">km</span></span>)}
                <span className="text-slate-500">₹</span>
                <input type="number" step="0.25" disabled={disabled} value={s.ratePerKm} onChange={(e) => { const nv = ppClone(value); nv[i].ratePerKm = Number(e.target.value); onChange(nv); }} className="w-24 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-white" />
                <span className="text-slate-500">/km</span>
                {!disabled && value.length > 1 && <button type="button" onClick={() => { const nv = value.filter((_, j) => j !== i); nv[nv.length - 1] = { ...nv[nv.length - 1], uptoKm: null }; onChange(nv); }} className="text-red-400 px-2"><i className="fa-solid fa-trash"></i></button>}
              </div>);
          })}
          {!disabled && (value || []).length < 8 && <button type="button" onClick={() => {
            const nv = ppClone(value || []); const prev = nv.length > 1 ? nv[nv.length - 2].uptoKm || 0 : 0;
            nv.splice(nv.length - 1, 0, { uptoKm: prev + 10, ratePerKm: nv.length ? nv[nv.length - 1].ratePerKm : 10 }); onChange(nv);
          }} className="text-cyan-400 font-bold"><i className="fa-solid fa-plus mr-1"></i>Add a distance band</button>}
        </div>);
      else if (f.type === 'outstation') input = (
        <div className="space-y-3">
          <div className="flex items-center space-x-3"><PPToggle disabled={disabled} value={value !== null && value !== undefined} onChange={(on) => onChange(on ? { driverAllowancePer12h: 400, emptyReturnFreeKm: 50, emptyReturnRatePerKm: 15, maxOutstationKm: 300 } : null)} /><span className="text-slate-300">{value ? 'Takes outstation trips' : 'City trips only'}</span></div>
          {value && f.fields.map((g) => (
            <div key={g.path} className="flex items-center justify-between max-w-xl"><span className="text-slate-400">{g.label}</span>
              <PPNumber f={g} value={value[g.path]} disabled={disabled} onChange={(v) => onChange({ ...value, [g.path]: v })} /></div>))}
        </div>);
      else input = <PPNumber f={f} value={value} onChange={onChange} disabled={disabled} was={changed ? live : undefined} />;
      return (
        <div className={`py-3 border-b border-slate-800/70 ${f.type === 'slabs' || f.type === 'outstation' || f.type === 'hours' ? '' : 'md:flex md:items-center md:justify-between'}`}>
          <div className="mb-2 md:mb-0 md:pr-4">
            <p className="text-slate-200 font-semibold">{f.label}</p>
            {f.help && <p className="text-slate-500 text-[11px]">{f.help}</p>}
            {changed && <p className="text-amber-400 text-[11px]">Live now: {ppShow(f, live)}</p>}
          </div>
          {input}
        </div>
      );
    }
