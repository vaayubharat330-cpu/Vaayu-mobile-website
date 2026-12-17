import React from 'react';
import { ppClone, useState } from '../core.jsx';
import { PPField } from './PPField.jsx';

export function PPListEditor({ items, liveItems, spec, onChange, disabled, vehicles, addLabel, newItem, emptyText }) {
      const [openVehicles, setOpenVehicles] = useState({});
      const update = (i, path, v) => { const nv = ppClone(items); nv[i] = { ...nv[i], [path]: v }; onChange(nv); };
      return (
        <div className="space-y-4">
          {!items.length && <p className="text-slate-500">{emptyText}</p>}
          {items.map((item, i) => {
            const live = (liveItems || []).find((x) => x.id === item.id);
            const pctUnit = item.unit === 'PERCENT_OF_DRIVER_FARE' || item.priceType === 'PERCENT_OF_DRIVER_FARE';
            return (
              <div key={item.id} className={`bg-slate-950 border rounded-2xl p-4 ${live ? 'border-slate-800' : 'border-emerald-500/40'}`}>
                <div className="flex justify-between items-center mb-1">
                  <p className="text-white font-bold">{item.name || 'New item'} <span className="text-slate-600 font-mono text-[10px] ml-2">{item.id}</span>{!live && <span className="ml-2 text-emerald-400 text-[10px] font-bold">NEW</span>}</p>
                  {!disabled && <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-red-400 font-bold"><i className="fa-solid fa-trash mr-1"></i>Remove</button>}
                </div>
                {spec.fields.map((f) => f.type === 'amount'
                  ? <PPField key={f.path} f={{ ...f, type: pctUnit ? 'percent' : 'number', unit: pctUnit ? '%' : '₹', label: pctUnit ? 'Share of the driver fare' : 'Amount', min: 0 }} value={item.amount} live={live ? live.amount : undefined} disabled={disabled} onChange={(v) => update(i, 'amount', v)} vehicles={vehicles} />
                  : <PPField key={f.path} f={f} value={item[f.path]} live={live ? live[f.path] : undefined} disabled={disabled} onChange={(v) => update(i, f.path, v)} vehicles={vehicles} />)}
                <button type="button" onClick={() => setOpenVehicles({ ...openVehicles, [item.id]: !openVehicles[item.id] })} className="mt-3 text-cyan-400 font-bold">
                  <i className={`fa-solid ${openVehicles[item.id] ? 'fa-chevron-up' : 'fa-chevron-down'} mr-1`}></i>Different amount for some vehicles{item.perVehicle && Object.keys(item.perVehicle).length ? ` (${Object.keys(item.perVehicle).length})` : ''}
                </button>
                {openVehicles[item.id] && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
                    {vehicles.map((v) => {
                      const pv = item.perVehicle && item.perVehicle[v.code];
                      return (
                        <label key={v.code} className="block"><span className="text-slate-400">{v.name}</span>
                          <input type="number" disabled={disabled} placeholder={`same (${pctUnit ? `${Math.round(item.amount * 10000) / 100}%` : `₹${item.amount}`})`}
                            value={pv === undefined ? '' : (pctUnit ? Math.round(pv * 100000) / 1000 : pv)}
                            onChange={(e) => { const per = { ...(item.perVehicle || {}) }; if (e.target.value === '') delete per[v.code]; else per[v.code] = pctUnit ? Number(e.target.value) / 100 : Number(e.target.value); update(i, 'perVehicle', per); }}
                            className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2 py-1.5 text-white font-mono" /></label>);
                    })}
                  </div>)}
              </div>);
          })}
          {!disabled && <button type="button" onClick={() => onChange([...items, newItem(items.map((x) => x.id))])} className="px-4 py-2.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold rounded-xl"><i className="fa-solid fa-plus mr-1"></i>{addLabel}</button>}
        </div>
      );
    }
