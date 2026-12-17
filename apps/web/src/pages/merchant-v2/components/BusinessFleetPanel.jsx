import React from 'react';
import { bizCall, bizPost, useEffect, useState } from '../core.jsx';

// Fleet: own vehicles that can earn when they are free.
    export function BusinessFleetPanel() {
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
