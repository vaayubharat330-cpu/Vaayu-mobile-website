import React from 'react';
import { PP_TABS, ppClone, ppDiff, ppGet, ppSet, ppShow, ppSlug, useEffect, useState } from '../core.jsx';
import { PPField } from './PPField.jsx';
import { PPListEditor } from './PPListEditor.jsx';

export function PricingPolicyPanel({ adminUser }) {
      const [state, setState] = useState(null);
      const [work, setWork] = useState(null);
      const [tab, setTab] = useState('vehicles');
      const [vehicle, setVehicle] = useState('V_TATA_ACE');
      const [msg, setMsg] = useState(null);
      const [busy, setBusy] = useState(false);
      const [preview, setPreview] = useState(null);
      const [trip, setTrip] = useState({ distanceKm: '12', durationMin: '35', at: '14:30', helperCount: false, isRaining: false, isOutstation: false, stopsCount: '0', nearestDriverKm: '' });
      const [note, setNote] = useState('');
      const [confirmPublish, setConfirmPublish] = useState(false);
      const [versionView, setVersionView] = useState(null);

      const load = async () => {
        try {
          const r = await fetch('/api/admin/pricing-policy'); const d = await r.json();
          if (!r.ok || !d.success) { setMsg({ kind: 'error', text: d.error || 'Could not load pricing.' }); return; }
          setState(d); setWork(ppClone(d.draft ? d.draft.policy : d.published.policy));
        } catch (_) { setMsg({ kind: 'error', text: 'Could not reach the server.' }); }
      };
      useEffect(() => { load(); }, []);
      if (!state || !work) return <div className="text-slate-400 p-6">{msg ? msg.text : 'Loading pricing…'}</div>;

      const spec = state.spec; const canEdit = state.canEdit; const disabled = !canEdit;
      const live = state.published.policy;
      const saved = state.draft ? state.draft.policy : live;
      const unsaved = JSON.stringify(work) !== JSON.stringify(saved);
      const changes = ppDiff(live, work);
      const vehicles = spec.vehicles;
      const set = (path, v) => setWork(ppSet(work, path, v));

      // Plain names for changed paths
      const labelFor = (path) => {
        for (const s of spec.sections) for (const f of s.fields) if (f.path === path) return { label: `${s.title}: ${f.label}`, f };
        const parts = path.split('.');
        if (parts[0] === 'vehicles') {
          const v = vehicles.find((x) => x.code === parts[1]); const f = spec.vehicleFields.find((x) => x.path === parts[2]);
          const sub = f && f.fields && parts[3] ? f.fields.find((g) => g.path === parts[3]) : null;
          return { label: `${v ? v.name : parts[1]}: ${f ? f.label : parts[2]}${sub ? ` — ${sub.label}` : ''}`, f: sub || f };
        }
        if (parts[0] === 'cancellation' && parts[1] === 'customer') {
          const v = vehicles.find((x) => x.code === parts[2]); const f = spec.cancelVehicleFields.find((x) => x.path === parts[3]);
          return { label: `${v ? v.name : parts[2]} cancellation: ${f ? f.label : parts[3]}`, f };
        }
        if (path === 'platform.costs') return { label: 'Platform fee: running costs list' };
        if (path === 'addOns') return { label: 'Paid features list' };
        return { label: path };
      };
      const describe = (c) => {
        const { label, f } = labelFor(c.path);
        if (c.path === 'platform.costs' || c.path === 'addOns') {
          const a = c.from || []; const b = c.to || [];
          const added = b.filter((x) => !a.some((y) => y.id === x.id)).map((x) => `added ${x.name}`);
          const removed = a.filter((x) => !b.some((y) => y.id === x.id)).map((x) => `removed ${x.name}`);
          const edited = b.filter((x) => { const y = a.find((z) => z.id === x.id); return y && JSON.stringify(y) !== JSON.stringify(x); }).map((x) => `changed ${x.name}`);
          return `${label}: ${[...added, ...removed, ...edited].join(', ')}`;
        }
        if (f && (f.type === 'slabs' || f.type === 'hours' || f.type === 'outstation')) return `${label} changed`;
        return `${label}: ${ppShow(f, c.from)} → ${ppShow(f, c.to)}`;
      };

      const call = async (method, path, body) => {
        setBusy(true); setMsg(null);
        try {
          const r = await fetch(`/api/admin/pricing-policy${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
          const d = await r.json(); setBusy(false); return { ok: r.ok && d.success !== false, d };
        } catch (_) { setBusy(false); return { ok: false, d: { error: 'Could not reach the server.' } }; }
      };
      const errorsText = (d) => (d.errors && d.errors.length ? d.errors.map((e) => e.message) : [d.error || 'Something went wrong.']);
      const saveDraft = async () => {
        const { ok, d } = await call('PUT', '/draft', { policy: work });
        if (!ok) { setMsg({ kind: 'error', lines: errorsText(d) }); return; }
        setMsg(d.errors.length ? { kind: 'warn', text: 'Draft saved. Fix these before publishing:', lines: d.errors.map((e) => e.message) } : { kind: 'ok', text: 'Draft saved. Nothing changes for customers until you publish.' });
        await load();
      };
      const discard = async () => { const { ok, d } = await call('DELETE', '/draft'); if (ok) { setMsg({ kind: 'ok', text: 'Draft thrown away.' }); setPreview(null); await load(); } else setMsg({ kind: 'error', lines: errorsText(d) }); };
      const runPreview = async () => {
        const t = { ...trip, helperCount: trip.helperCount ? 1 : 0, nearestDriverKm: trip.nearestDriverKm === '' ? undefined : Number(trip.nearestDriverKm) };
        const { ok, d } = await call('POST', '/preview', { policy: work, trip: t });
        if (!ok) { setPreview(null); setMsg({ kind: 'error', text: 'Fix these first:', lines: errorsText(d) }); return; }
        setPreview(d);
      };
      const publish = async () => {
        const { ok, d } = await call('POST', '/publish', { policy: work, note });
        setConfirmPublish(false);
        if (!ok) { setMsg({ kind: 'error', text: 'Not published. Fix these first:', lines: errorsText(d) }); return; }
        setMsg({ kind: 'ok', text: `Version ${d.version} is live. New quotes use it now.` }); setNote(''); setPreview(null); await load();
      };
      const restore = async (version) => {
        const { ok, d } = await call('POST', '/rollback', { version });
        if (!ok) { setMsg({ kind: 'error', lines: errorsText(d) }); return; }
        setMsg({ kind: 'ok', text: `Restored. Version ${d.version} is live.` }); setVersionView(null); await load();
      };
      const viewVersion = async (version) => {
        const r = await fetch(`/api/admin/pricing-policy/version/${version}`); const d = await r.json();
        if (d.success) setVersionView(d);
      };

      const card = 'bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-1 text-xs';
      const sectionBlock = (id) => {
        const s = spec.sections.find((x) => x.id === id);
        return (
          <div className={card}>
            <h3 className="text-base font-bold text-white">{s.title}</h3>
            {s.help && <p className="text-slate-400 pb-2">{s.help}</p>}
            {s.fields.map((f) => <PPField key={f.path} f={f} value={ppGet(work, f.path)} live={ppGet(live, f.path)} disabled={disabled} vehicles={vehicles} onChange={(v) => set(f.path, v)} />)}
          </div>);
      };
      const vname = (code) => (vehicles.find((v) => v.code === code) || {}).name || code;

      return (
        <div className="space-y-5 max-w-6xl mx-auto text-xs" data-testid="pricing-policy-panel">
          <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center"><i className="fa-solid fa-sliders text-cyan-400 mr-2.5"></i> Pricing & features</h2>
              <p className="text-slate-400">Live: <span className="text-white font-bold">{state.published.version ? `version ${state.published.version}` : 'built-in defaults'}</span>
                {state.published.publishedAt ? ` · published ${new Date(state.published.publishedAt).toLocaleString()} by ${state.published.publishedBy || 'unknown'}` : ''}</p>
              <p className={changes.length ? 'text-amber-400 font-semibold' : 'text-slate-500'}>
                {changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'} not live yet${unsaved ? ' (not saved)' : ' (saved as draft)'}` : 'No changes waiting'}
              </p>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <button disabled={busy || !unsaved} onClick={saveDraft} className="px-4 py-2.5 bg-slate-800 border border-slate-700 text-white font-bold rounded-xl disabled:opacity-40"><i className="fa-solid fa-floppy-disk mr-1"></i>Save draft</button>
                <button disabled={busy || !changes.length} onClick={() => { setTab('publish'); runPreview(); }} className="px-4 py-2.5 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-bold rounded-xl disabled:opacity-40"><i className="fa-solid fa-eye mr-1"></i>Preview & publish</button>
                <button disabled={busy || (!state.draft && !unsaved)} onClick={() => { if (state.draft) discard(); else { setWork(ppClone(live)); setMsg({ kind: 'ok', text: 'Changes undone.' }); } }} className="px-4 py-2.5 border border-red-500/30 text-red-300 font-bold rounded-xl disabled:opacity-40"><i className="fa-solid fa-rotate-left mr-1"></i>Undo all changes</button>
              </div>
            ) : <p className="text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">View only. A super admin can change pricing.</p>}
          </div>

          {msg && (
            <div className={`rounded-2xl px-4 py-3 border ${msg.kind === 'error' ? 'bg-red-500/10 border-red-500/30 text-red-200' : msg.kind === 'warn' ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'}`}>
              {msg.text && <p className="font-semibold">{msg.text}</p>}
              {msg.lines && <ul className="list-disc ml-5 mt-1 space-y-0.5">{msg.lines.slice(0, 15).map((l, i) => <li key={i}>{l}</li>)}</ul>}
            </div>)}

          <div className="flex flex-wrap gap-2">
            {PP_TABS.map(([id, label, icon]) => (
              <button key={id} onClick={() => setTab(id)} className={`px-3.5 py-2 rounded-xl font-bold border transition ${tab === id ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'}`}>
                <i className={`fa-solid ${icon} mr-1.5`}></i>{label}
              </button>))}
          </div>

          {tab === 'vehicles' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {vehicles.map((v) => {
                  const n = changes.filter((c) => c.path.startsWith(`vehicles.${v.code}.`)).length;
                  return <button key={v.code} onClick={() => setVehicle(v.code)} className={`px-3 py-2 rounded-xl border font-bold ${vehicle === v.code ? 'bg-white text-slate-900 border-white' : 'bg-slate-900 border-slate-800 text-slate-300'}`}>{v.name}{n ? <span className="ml-1.5 text-amber-500">•{n}</span> : ''}</button>;
                })}
              </div>
              <div className={card}>
                <h3 className="text-base font-bold text-white">{vname(vehicle)} — driver fare</h3>
                <p className="text-slate-400 pb-2">The driver keeps all of the driver fare. The platform fee and GST are added on top.</p>
                {spec.vehicleFields.map((f) => <PPField key={f.path} f={f} value={work.vehicles[vehicle][f.path]} live={live.vehicles[vehicle][f.path]} disabled={disabled} vehicles={vehicles} onChange={(v) => set(`vehicles.${vehicle}.${f.path}`, v)} />)}
              </div>
            </div>)}

          {tab === 'surges' && sectionBlock('surges')}
          {tab === 'trip' && sectionBlock('trip')}
          {tab === 'tax' && sectionBlock('tax')}
          {tab === 'operations' && sectionBlock('operations')}

          {tab === 'platform' && (
            <div className="space-y-4">
              {sectionBlock('platform')}
              <div className={card}>
                <h3 className="text-base font-bold text-white">Running costs per order</h3>
                <p className="text-slate-400 pb-2">What the platform spends to run one order: maps, SMS, servers, a new service you add. Their sum (with support per vehicle and the gateway) is the platform fee, up to each vehicle's cap.</p>
                <PPListEditor items={work.platform.costs} liveItems={live.platform.costs} spec={spec.costItem} disabled={disabled} vehicles={vehicles}
                  addLabel="Add a running cost" emptyText="No running costs: the platform fee is only support, the gateway and the minimum."
                  newItem={(taken) => ({ id: ppSlug(`cost_${Date.now().toString(36)}`, taken), name: 'New cost', unit: 'PER_ORDER', amount: 0.5, enabled: true })}
                  onChange={(v) => set('platform.costs', v)} />
              </div>
            </div>)}

          {tab === 'addons' && (
            <div className={card}>
              <h3 className="text-base font-bold text-white">Paid features</h3>
              <p className="text-slate-400 pb-2">Extras on the customer's bill, such as goods insurance, fragile handling or express pickup. "Customer picks it" features are offered in booking; "Always added" ones go on every bill they apply to. Set the driver's share and GST for each.</p>
              <PPListEditor items={work.addOns} liveItems={live.addOns} spec={spec.addOnItem} disabled={disabled} vehicles={vehicles}
                addLabel="Add a paid feature" emptyText="No paid features yet."
                newItem={(taken) => ({ id: ppSlug(`feature_${Date.now().toString(36)}`, taken), name: 'New feature', description: '', enabled: false, mode: 'OPTIONAL', priceType: 'FLAT', amount: 49, driverShare: 0, gstRate: 0.18, vehicles: [], customerTypes: [], outstationOnly: false })}
                onChange={(v) => set('addOns', v)} />
            </div>)}

          {tab === 'cancellation' && (
            <div className="space-y-4">
              {sectionBlock('cancellation')}
              <div className={`${card} overflow-x-auto`}>
                <h3 className="text-base font-bold text-white pb-2">Per vehicle</h3>
                <table className="w-full text-left">
                  <thead className="text-slate-400"><tr><th className="py-2 pr-3">Vehicle</th>{spec.cancelVehicleFields.map((f) => <th key={f.path} className="pr-3">{f.label}{f.unit ? ` (${f.unit})` : ''}</th>)}</tr></thead>
                  <tbody>
                    {vehicles.map((v) => (
                      <tr key={v.code} className="border-t border-slate-800">
                        <td className="py-2 pr-3 text-white font-bold">{v.name}</td>
                        {spec.cancelVehicleFields.map((f) => {
                          const val = work.cancellation.customer[v.code][f.path]; const lv = live.cancellation.customer[v.code][f.path];
                          return <td key={f.path} className="pr-3"><input type="number" disabled={disabled} value={val} onChange={(e) => set(`cancellation.customer.${v.code}.${f.path}`, Number(e.target.value))} className={`w-20 bg-slate-950 border rounded-xl px-2 py-1.5 text-white font-mono ${val !== lv ? 'border-amber-500/60' : 'border-slate-800'}`} /></td>;
                        })}
                      </tr>))}
                  </tbody>
                </table>
              </div>
            </div>)}

          {tab === 'publish' && (
            <div className="space-y-4">
              <div className={card}>
                <h3 className="text-base font-bold text-white">What will change</h3>
                {!changes.length ? <p className="text-slate-500">Nothing: these are the live prices.</p> : (
                  <ul className="list-disc ml-5 space-y-1 text-slate-200">{changes.map((c) => <li key={c.path}>{describe(c)}</li>)}</ul>)}
              </div>
              <div className={card}>
                <h3 className="text-base font-bold text-white">Sample fares: live vs. your changes</h3>
                <p className="text-slate-400 pb-2">Customer totals for every vehicle on a few typical trips, and one of your own.</p>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pb-3">
                  {[['distanceKm', 'Distance (km)'], ['durationMin', 'Time (min)'], ['stopsCount', 'Stops'], ['nearestDriverKm', 'Nearest driver (km)']].map(([k, l]) => (
                    <label key={k} className="block"><span className="text-slate-400">{l}</span><input type="number" value={trip[k]} onChange={(e) => setTrip({ ...trip, [k]: e.target.value })} className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white" /></label>))}
                  <label className="block"><span className="text-slate-400">Time of day</span><input type="time" value={trip.at} onChange={(e) => setTrip({ ...trip, at: e.target.value })} className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white" /></label>
                  {[['helperCount', 'Helper'], ['isRaining', 'Raining'], ['isOutstation', 'Outstation']].map(([k, l]) => (
                    <label key={k} className="flex items-center space-x-2"><input type="checkbox" checked={trip[k]} onChange={(e) => setTrip({ ...trip, [k]: e.target.checked })} /><span className="text-slate-300">{l}</span></label>))}
                </div>
                <button disabled={busy} onClick={runPreview} className="px-4 py-2.5 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-bold rounded-xl disabled:opacity-40">{busy ? 'Working…' : 'Show sample fares'}</button>
                {preview && preview.trips.map((t) => (
                  <div key={t.id} className="pt-4">
                    <p className="text-white font-bold pb-1">{t.label}</p>
                    <table className="w-full text-left font-mono">
                      <thead className="text-slate-500"><tr><th className="py-1 pr-3">Vehicle</th><th className="pr-3">Live</th><th className="pr-3">New</th><th className="pr-3">Change</th><th className="pr-3">Driver gets</th><th>Platform fee</th></tr></thead>
                      <tbody>{preview.rows.filter((r) => r.trip === t.id).map((r) => (
                        <tr key={r.vehicle} className="border-t border-slate-800/60">
                          <td className="py-1.5 pr-3 text-white">{r.vehicleName}</td><td className="pr-3">₹{r.now.total}</td><td className="pr-3 text-white font-bold">₹{r.next.total}</td>
                          <td className={`pr-3 font-bold ${r.change > 0 ? 'text-amber-400' : r.change < 0 ? 'text-emerald-400' : 'text-slate-500'}`}>{r.change > 0 ? '+' : ''}{r.change === 0 ? '—' : `₹${r.change}`}</td>
                          <td className="pr-3 text-emerald-300">₹{r.next.driverPayout}</td><td>₹{r.next.platformFee}</td>
                        </tr>))}</tbody>
                    </table>
                  </div>))}
              </div>
              {canEdit && (
                <div className={card}>
                  <h3 className="text-base font-bold text-white">Publish</h3>
                  <p className="text-slate-400 pb-2">New quotes use the published prices at once. Prices already shown to a customer stay held for their few minutes; booked orders keep their price.</p>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed and why (shown in History)" className="w-full max-w-xl bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white mb-3" />
                  {!confirmPublish
                    ? <button disabled={busy || !changes.length} onClick={() => setConfirmPublish(true)} className="px-5 py-2.5 bg-emerald-500 text-slate-950 font-black rounded-xl disabled:opacity-40"><i className="fa-solid fa-rocket mr-1"></i>Publish {changes.length} change{changes.length === 1 ? '' : 's'}</button>
                    : <div className="flex items-center gap-2"><span className="text-amber-300 font-semibold">Make these prices live for everyone?</span>
                        <button disabled={busy} onClick={publish} className="px-4 py-2 bg-emerald-500 text-slate-950 font-black rounded-xl">Yes, publish</button>
                        <button onClick={() => setConfirmPublish(false)} className="px-4 py-2 border border-slate-700 text-slate-300 rounded-xl">Cancel</button></div>}
                </div>)}
            </div>)}

          {tab === 'history' && (
            <div className={card}>
              <h3 className="text-base font-bold text-white pb-2">Published versions</h3>
              {!state.history.length && <p className="text-slate-500">Nothing published yet: the built-in defaults are live.</p>}
              {[...state.history, { version: 0, note: 'Built-in defaults', publishedAt: null, publishedBy: null }].map((h) => (
                <div key={h.version} className="flex flex-col md:flex-row md:items-center md:justify-between py-2.5 border-b border-slate-800/70 gap-2">
                  <div>
                    <p className="text-white font-bold">{h.version ? `Version ${h.version}` : 'Built-in defaults'}{h.version === state.published.version ? <span className="ml-2 text-emerald-400 text-[10px]">LIVE</span> : ''}</p>
                    <p className="text-slate-400">{h.note || 'No note'}{h.publishedAt ? ` · ${new Date(h.publishedAt).toLocaleString()} · ${h.publishedBy || ''}` : ''}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => viewVersion(h.version)} className="px-3 py-1.5 border border-slate-700 text-slate-300 rounded-xl font-bold">See differences</button>
                    {canEdit && h.version !== state.published.version && <button disabled={busy} onClick={() => restore(h.version)} className="px-3 py-1.5 border border-amber-500/40 text-amber-300 rounded-xl font-bold">Restore</button>}
                  </div>
                </div>))}
              {versionView && (
                <div className="mt-4 bg-slate-950 border border-slate-800 rounded-2xl p-4">
                  <div className="flex justify-between"><p className="text-white font-bold">{versionView.version ? `Version ${versionView.version}` : 'Built-in defaults'} compared with the live prices</p><button onClick={() => setVersionView(null)} className="text-slate-400"><i className="fa-solid fa-xmark"></i></button></div>
                  {!versionView.changesFromLive.length ? <p className="text-slate-500 pt-2">Same as live.</p> : (
                    <ul className="list-disc ml-5 pt-2 space-y-1 text-slate-300">{versionView.changesFromLive.map((c) => <li key={c.path}>{describe({ ...c, from: c.from, to: c.to })}</li>)}</ul>)}
                </div>)}
            </div>)}
        </div>
      );
    }
