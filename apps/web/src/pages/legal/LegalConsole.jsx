import React, { useCallback, useEffect, useState } from 'react';

const TABS = [['ALL', 'All'], ['POLICE_PENDING', 'Waiting to send to police'], ['POLICE_SUBMITTED', 'Sent, waiting for answer'], ['CLEARED', 'Cleared'], ['ADVERSE', 'Adverse'], ['NEEDS_ATTENTION', 'Needs attention'], ['ACTIVE', 'Active']];

const fmt = t => { if (!t) return '-'; const d = new Date(t); return isNaN(d) ? t : d.toLocaleString(); };
const label = s => String(s || '').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());
const Pill = ({ s }) => <span className={`pill ${s}`}>{label(s)}</span>;
const Msg = ({ ok, children }) => <div className={`msg ${ok ? 'ok' : 'err'}`}>{children}</div>;

function readSession() {
  try { return { token: sessionStorage.getItem('vaayu_legal_token'), user: JSON.parse(sessionStorage.getItem('vaayu_legal_user') || 'null') }; } catch (e) { return { token: null, user: null }; }
}

// All calls carry the signed-in token; a 401 signs the person out.
function useApi(token, signOut) {
  const api = useCallback(async (method, url, body) => {
    const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { signOut(); throw new Error('Please sign in again.'); }
    return r;
  }, [token, signOut]);
  const jsonApi = useCallback(async (method, url, body) => {
    const r = await api(method, url, body);
    const d = await r.json();
    if (!r.ok || d.success === false) throw new Error(d.error || ('Error ' + r.status));
    return d;
  }, [api]);
  return { api, jsonApi };
}

function LoginView({ onSignedIn }) {
  const [form, setForm] = useState({ u: '', p: '', r: 'LEGAL' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setErr(''); setBusy(true);
    try {
      const res = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: form.u, password: form.p, role: form.r }) });
      const d = await res.json();
      if (!res.ok || !d.token) throw new Error(d.error || 'Could not sign in.');
      try { sessionStorage.setItem('vaayu_legal_token', d.token); sessionStorage.setItem('vaayu_legal_user', JSON.stringify(d.adminUser)); } catch (e) { /* storage blocked */ }
      onSignedIn(d.token, d.adminUser);
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <div className="card" style={{ maxWidth: '420px', margin: '60px auto' }}>
      <h2>Sign in</h2>
      <label>Username</label>
      <input id="u" autoComplete="username" value={form.u} onChange={e => setForm({ ...form, u: e.target.value })} />
      <label>Password</label>
      <input id="p" type="password" autoComplete="current-password" value={form.p} onChange={e => setForm({ ...form, p: e.target.value })} />
      <label>Role</label>
      <select id="r" value={form.r} onChange={e => setForm({ ...form, r: e.target.value })}>
        <option value="LEGAL">Legal team</option>
        <option value="ADMIN">Administrator</option>
      </select>
      <div>{err && <Msg>{err}</Msg>}</div>
      <button disabled={busy} onClick={go}>Sign in</button>
    </div>
  );
}

function ListView({ jsonApi, statusFilter, setStatusFilter }) {
  const [state, setState] = useState({ loading: true, cases: [], error: null });
  useEffect(() => {
    let live = true;
    setState({ loading: true, cases: [], error: null });
    jsonApi('GET', '/api/legal/cases?status=' + encodeURIComponent(statusFilter))
      .then(d => { if (live) setState({ loading: false, cases: d.cases, error: null }); })
      .catch(e => { if (live) setState({ loading: false, cases: [], error: e.message }); });
    return () => { live = false; };
  }, [jsonApi, statusFilter]);
  return (
    <div>
      <div className="tabs">
        {TABS.map(t => <button key={t[0]} className={'tab' + (statusFilter === t[0] ? ' on' : '')} onClick={() => setStatusFilter(t[0])}>{t[1]}</button>)}
      </div>
      <div className="card">
        {state.loading && <div className="muted">Loading...</div>}
        {state.error && <Msg>{state.error}</Msg>}
        {!state.loading && !state.error && !state.cases.length && <div className="muted">No drivers here.</div>}
        {!state.loading && !state.error && state.cases.length > 0 && (
          <table>
            <tbody>
              <tr>{['Driver', 'Phone', 'Status', 'Police reference', 'Updated'].map(x => <th key={x}>{x}</th>)}</tr>
              {state.cases.map(c => (
                <tr key={c.driverId} className="row" onClick={() => { location.hash = '#/' + encodeURIComponent(c.driverId); }}>
                  <td>{c.name || c.driverId}</td><td>{c.phone || '-'}</td><td><Pill s={c.status} /></td><td>{c.policeReference || '-'}</td><td>{fmt(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Kv({ rows }) {
  return <div className="kv">{rows.map(([k, v]) => <React.Fragment key={k}><b>{k}</b><span>{v}</span></React.Fragment>)}</div>;
}

function PolicePanel({ c, driverId, act }) {
  const p = c.police;
  const [f, setF] = useState({ reference: '', agency: '', notes: '', validUntil: '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  return (
    <div className="card">
      <h2>Police verification</h2>
      <Kv rows={[['Status', label(p.status)], ['Agency', p.agency || '-'], ['Reference', p.reference || '-'], ['Sent', fmt(p.submittedAt)], ['Answer', p.outcome ? label(p.outcome) + ' · ' + fmt(p.outcomeAt) : '-'], ['Valid until', p.validUntil || '-']]} />
      {c.status === 'POLICE_PENDING' && (
        <>
          <h3>Mark as sent to the police</h3>
          <input placeholder="Reference or acknowledgement number" value={f.reference} onChange={set('reference')} />
          <input placeholder="Police station or agency" value={f.agency} onChange={set('agency')} />
          <textarea rows={2} placeholder="Notes (optional)" value={f.notes} onChange={set('notes')} />
          <button onClick={() => act('police/submit', { reference: f.reference, agency: f.agency, notes: f.notes }, 'Marked as sent. The driver has been told.')}>Mark as sent</button>
        </>
      )}
      {c.status === 'POLICE_SUBMITTED' && (
        <>
          <h3>Record the answer</h3>
          <label>Clearance valid until (optional)</label>
          <input type="date" value={f.validUntil} onChange={set('validUntil')} />
          <textarea rows={2} placeholder="Notes (optional)" value={f.notes} onChange={set('notes')} />
          <div className="row2">
            <button className="good" onClick={() => act('police/outcome', { outcome: 'CLEARED', validUntil: f.validUntil, notes: f.notes }, 'Recorded as cleared. The driver has been told.')}>Cleared</button>
            <button className="bad" onClick={() => { if (confirm('Record this driver as adverse? They will be told they are not approved.')) act('police/outcome', { outcome: 'ADVERSE', notes: f.notes }, 'Recorded as adverse.'); }}>Adverse</button>
          </div>
        </>
      )}
      {c.status === 'CLEARED' && <div style={{ marginTop: '12px' }}><p className="muted">Cleared. Your part is done: an admin now decides on access to the driver app (Admin panel, Driver Access).</p></div>}
      {c.status === 'ACTIVE' && <div style={{ marginTop: '12px' }}><button className="bad" onClick={() => { if (confirm('Suspend this driver?')) act('access', { status: 'SUSPENDED' }, 'The driver is suspended.'); }}>Suspend access</button></div>}
    </div>
  );
}

function DetailView({ driverId, api, jsonApi }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion(v => v + 1);

  useEffect(() => {
    let live = true;
    setD(null); setError(null);
    jsonApi('GET', '/api/legal/cases/' + encodeURIComponent(driverId))
      .then(x => { if (live) setD(x); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [jsonApi, driverId, version]);

  const act = (path, body, okText) => jsonApi('POST', '/api/legal/cases/' + encodeURIComponent(driverId) + '/' + path, body)
    .then(() => { setNotice({ ok: okText }); reload(); }).catch(e => { setNotice({ err: e.message }); reload(); });
  const openDoc = doc => api('GET', '/api/legal/documents/file?driver_id=' + encodeURIComponent(driverId) + '&doc_id=' + encodeURIComponent(doc.id))
    .then(r => { if (!r.ok) throw new Error('The document file could not be opened.'); return r.blob(); })
    .then(b => { window.open(URL.createObjectURL(b), '_blank'); }).catch(e => { setNotice({ err: e.message }); });
  const download = () => api('GET', '/api/legal/cases/' + encodeURIComponent(driverId) + '/package').then(r => r.blob()).then(b => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'vaayu-verification-' + driverId + '.json'; a.click();
  }).catch(e => { setNotice({ err: e.message }); });

  return (
    <div>
      <button className="back" onClick={() => { location.hash = ''; }}>← All drivers</button>
      {error && <Msg>{error}</Msg>}
      {d && (() => {
        const c = d.case; const det = c.details;
        return (
          <>
            {notice && <Msg ok={!!notice.ok}>{notice.ok || notice.err}</Msg>}
            <div className="card">
              <div className="row2" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h2>{d.driver.name || driverId}</h2><Pill s={c.status} /></div>
              <Kv rows={[
                ['Phone', d.driver.phone || '-'], ['City', d.driver.city || '-'], ['Vehicle number', d.driver.vehicleNumber || '-'],
                ['Name given', det.fullName || '-'],
                ['Current address', det.currentAddress ? det.currentAddress.line + ', ' + det.currentAddress.city + ' ' + det.currentAddress.pincode : '-'],
                ['Bank (typed)', det.bank ? det.bank.holderName + ' · ' + det.bank.ifsc + ' · ****' + det.bank.accountLast4 : '-'],
                ['Date of birth', det.dateOfBirth || '-'],
                ['Emergency contact', det.emergencyContact ? det.emergencyContact.name + ' · ' + det.emergencyContact.phone : '-'],
                ['Agreed to checks', d.consent ? fmt(d.consent.agreedAt) + ' (' + d.consent.language + ', ' + d.consent.version + ')' : 'Not recorded'],
              ]} />
              <div className="row2" style={{ marginTop: '12px' }}><button className="alt" onClick={download}>Download verification package</button></div>
            </div>
            <div className="grid">
              <div className="card">
                <h2>Documents</h2>
                {!d.documents.length && <div className="muted">No documents verified yet.</div>}
                {d.documents.map(doc => {
                  const fields = Object.keys(doc.fields || {}).filter(k => typeof doc.fields[k] !== 'object').map(k => k + ': ' + doc.fields[k]).join(' · ');
                  return (
                    <div className="doc" key={doc.id}>
                      <div className="top">
                        <div><b>{label(doc.type)}</b> <Pill s={doc.status} />{doc.number ? <span className="muted">{'  ' + doc.number}</span> : null}</div>
                        <button className="alt" onClick={() => openDoc(doc)}>View</button>
                      </div>
                      {fields ? <div className="chk">{fields}</div> : null}
                      <div className="chk">{(doc.checks || []).map((k, i) => <span key={i} className={k.ok ? '' : 'f'}>{(k.ok ? '✓ ' : '✗ ') + (k.detail || k.code) + '  '}</span>)}</div>
                    </div>
                  );
                })}
              </div>
              <PolicePanel c={c} driverId={driverId} act={act} />
            </div>
            <div className="card">
              <h2>History</h2>
              {c.history.slice().reverse().map((e, i) => <div className="hist" key={i}>{fmt(e.at) + ' · ' + label(e.to) + (e.note ? ' · ' + e.note : '') + ' · ' + (e.by || 'system')}</div>)}
            </div>
          </>
        );
      })()}
    </div>
  );
}

export default function LegalConsole() {
  const [{ token, user }, setSession] = useState(readSession);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const on = () => setHash(location.hash); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  const signOut = useCallback(() => { try { sessionStorage.clear(); } catch (e) { /* ignore */ } setSession({ token: null, user: null }); }, []);
  const { api, jsonApi } = useApi(token, signOut);
  const m = hash.match(/^#\/(.+)$/);

  return (
    <>
      <header className="bar">
        <span className="logo">Vaayu</span><span className="sub">Legal team · driver verification</span>
        <span id="who" className="who">{user ? (user.name || user.username) + ' · ' + label(user.role) : ''}</span>
        <button id="signout" className="ghost" hidden={!token} onClick={signOut}>Sign out</button>
      </header>
      <main id="app">
        {!token ? <LoginView onSignedIn={(t, u) => setSession({ token: t, user: u })} />
          : m ? <DetailView driverId={decodeURIComponent(m[1])} api={api} jsonApi={jsonApi} />
            : <ListView jsonApi={jsonApi} statusFilter={statusFilter} setStatusFilter={setStatusFilter} />}
      </main>
    </>
  );
}
