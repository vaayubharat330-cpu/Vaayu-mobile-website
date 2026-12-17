import React, { useCallback, useEffect, useRef, useState } from 'react';

const STATUS_STYLE = {
  PENDING: 'text-amber-300',
  VERIFIED: 'text-emerald-300',
  EXPIRED: 'text-slate-400',
  LOCKED: 'text-rose-300',
  INVALIDATED: 'text-slate-500',
};

const BANNERS = {
  CONSOLE: ['border-amber-700 bg-amber-950/40 text-amber-200', 'Test mode: no SMS provider is connected. Codes are shown here so you can sign in to the portals. Turn this off by connecting OTP_DELIVERY_WEBHOOK_URL.'],
  WEBHOOK: ['border-emerald-800 bg-emerald-950/40 text-emerald-200', 'SMS delivery is live through the configured provider. Codes are sent to users\u2019 phones and are not shown here.'],
  OTHER: ['border-rose-800 bg-rose-950/40 text-rose-200', 'OTP delivery is not configured. Login codes cannot be sent until an SMS provider or the test mode is enabled.'],
};

const formatTime = iso => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');

function Stat({ label, value, valueClass = '' }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`text-xl font-bold ${valueClass}`}>{value}</div>
    </div>
  );
}

function Row({ r }) {
  const delivery = r.deliveryStatus === 'FAILED'
    ? <span className="text-rose-300" title={r.deliveryError || ''}>Failed</span>
    : (r.deliveryStatus === 'CONSOLE' ? 'Test mode' : r.deliveryStatus === 'SENT' ? 'Sent' : r.deliveryStatus);
  return (
    <tr className="border-b border-slate-800/60">
      <td className="px-3 py-2 whitespace-nowrap">{formatTime(r.createdAt)}</td>
      <td className="px-3 py-2">{r.app}{r.signedInRole ? <> <span className="text-xs text-slate-500">({r.signedInRole})</span></> : null}</td>
      <td className="px-3 py-2 font-mono">{r.maskedPhone}</td>
      <td className={`px-3 py-2 ${STATUS_STYLE[r.status] || ''}`}>{r.status}</td>
      <td className="px-3 py-2">{r.attempts} / {r.maxAttempts}</td>
      <td className="px-3 py-2">{delivery}</td>
      <td className="px-3 py-2">
        {r.code ? <span className="font-mono text-lg font-bold text-emerald-300 tracking-widest">{r.code}</span> : <span className="text-slate-600">hidden</span>}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{r.status === 'PENDING' ? `${r.remainingSeconds}s left` : formatTime(r.expiresAt)}</td>
    </tr>
  );
}

export default function OtpConsole() {
  const [token, setToken] = useState(null);
  const [adminName, setAdminName] = useState('');
  const [loginError, setLoginError] = useState('');
  const [creds, setCreds] = useState({ username: '', password: '' });
  const [appFilter, setAppFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [data, setData] = useState(null);
  const [updated, setUpdated] = useState('');
  const timer = useRef(null);

  const signOut = useCallback(() => {
    setToken(null);
    setData(null);
    setCreds(c => ({ ...c, password: '' }));
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    const params = new URLSearchParams();
    if (appFilter) params.set('app', appFilter);
    if (statusFilter) params.set('status', statusFilter);
    try {
      const res = await fetch(`/api/admin/otp/requests?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (res.status === 401 || res.status === 403) return signOut();
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || 'Could not load OTP requests.');
      setData(body);
      setUpdated(`Updated ${formatTime(new Date().toISOString())}`);
    } catch (error) {
      setUpdated(error.message);
    }
  }, [token, appFilter, statusFilter, signOut]);

  useEffect(() => {
    if (!token) return undefined;
    load();
    timer.current = setInterval(load, 4000);
    return () => clearInterval(timer.current);
  }, [token, load]);

  const submit = async event => {
    event.preventDefault();
    setLoginError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: creds.username, password: creds.password }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || 'Sign in failed.');
      setAdminName(body.adminUser.name);
      setToken(body.token);
    } catch (error) {
      setLoginError(error.message);
    }
  };

  const s = data && data.summary;
  const [bannerClass, bannerText] = data ? (BANNERS[data.mode] || BANNERS.OTHER) : BANNERS.OTHER;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">OTP Console</h1>
          <p className="text-sm text-slate-400">Login codes for the customer, merchant, driver and fleet portals.</p>
        </div>
        {token && (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-300">{adminName}</span>
            <button className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700" onClick={signOut}>Sign out</button>
          </div>
        )}
      </header>

      {!token && (
        <section className="max-w-sm mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6">
          <h2 className="text-lg font-semibold mb-4">Admin sign in</h2>
          <form className="space-y-3" onSubmit={submit}>
            <input autoComplete="username" required placeholder="Username" value={creds.username}
              onChange={e => setCreds({ ...creds, username: e.target.value })}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
            <input type="password" autoComplete="current-password" required placeholder="Password" value={creds.password}
              onChange={e => setCreds({ ...creds, password: e.target.value })}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
            <button type="submit" className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 font-semibold">Sign in</button>
            <p className="text-sm text-rose-400 min-h-[1.25rem]">{loginError}</p>
          </form>
        </section>
      )}

      {token && (
        <section>
          <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${bannerClass}`}>{bannerText}</div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
            <Stat label="Total" value={s ? s.total : 0} />
            <Stat label="Pending" value={s ? s.pending : 0} valueClass="text-amber-300" />
            <Stat label="Verified" value={s ? s.verified : 0} valueClass="text-emerald-300" />
            <Stat label="Expired / locked" value={s ? s.expired + s.locked : 0} valueClass="text-slate-300" />
            <Stat label="Delivery failed" value={s ? s.deliveryFailed : 0} valueClass="text-rose-300" />
          </div>
          <div className="flex flex-wrap gap-3 mb-4">
            <select value={appFilter} onChange={e => setAppFilter(e.target.value)} className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-sm">
              <option value="">All apps</option>
              <option value="CUSTOMER">Customer</option>
              <option value="MERCHANT">Merchant</option>
              <option value="DRIVER">Driver</option>
              <option value="FLEET_OWNER">Fleet owner</option>
            </select>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-sm">
              <option value="">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="VERIFIED">Verified</option>
              <option value="EXPIRED">Expired</option>
              <option value="LOCKED">Locked</option>
              <option value="INVALIDATED">Invalidated</option>
            </select>
            <span className="text-xs text-slate-500 self-center">{updated}</span>
          </div>
          <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-xl">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-400 border-b border-slate-800">
                <tr>
                  {['Requested', 'App', 'Phone', 'Status', 'Attempts', 'Delivery', 'Code', 'Expires'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
                </tr>
              </thead>
              <tbody>{data && data.requests.map((r, i) => <Row key={i} r={r} />)}</tbody>
            </table>
            {data && data.requests.length === 0 && <p className="p-6 text-center text-slate-500">No login codes have been requested yet.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
