import React, { useEffect } from 'react';

// The page logic is in legacy.js; it starts once this markup is on screen.
export default function OtpConsole() {
  useEffect(() => { import('./legacy.js'); }, []);
  return (
    <>
<div className="max-w-6xl mx-auto px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-bold">OTP Console</h1>
        <p className="text-sm text-slate-400">Login codes for the customer, merchant, driver and fleet portals.</p>
      </div>
      <div id="session" className="hidden items-center gap-3 text-sm">
        <span id="adminName" className="text-slate-300"></span>
        <button id="signOut" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Sign out</button>
      </div>
    </header>

    <section id="loginPanel" className="max-w-sm mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6">
      <h2 className="text-lg font-semibold mb-4">Admin sign in</h2>
      <form id="loginForm" className="space-y-3">
        <input id="username" autoComplete="username" required placeholder="Username" className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
        <input id="password" type="password" autoComplete="current-password" required placeholder="Password" className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
        <button type="submit" className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 font-semibold">Sign in</button>
        <p id="loginError" className="text-sm text-rose-400 min-h-[1.25rem]"></p>
      </form>
    </section>

    <section id="console" className="hidden">
      <div id="modeBanner" className="mb-4 rounded-lg border px-4 py-3 text-sm"></div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3"><div className="text-xs text-slate-400">Total</div><div id="sTotal" className="text-xl font-bold">0</div></div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3"><div className="text-xs text-slate-400">Pending</div><div id="sPending" className="text-xl font-bold text-amber-300">0</div></div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3"><div className="text-xs text-slate-400">Verified</div><div id="sVerified" className="text-xl font-bold text-emerald-300">0</div></div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3"><div className="text-xs text-slate-400">Expired / locked</div><div id="sExpired" className="text-xl font-bold text-slate-300">0</div></div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3"><div className="text-xs text-slate-400">Delivery failed</div><div id="sFailed" className="text-xl font-bold text-rose-300">0</div></div>
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <select id="appFilter" className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-sm">
          <option value="">All apps</option>
          <option value="CUSTOMER">Customer</option>
          <option value="MERCHANT">Merchant</option>
          <option value="DRIVER">Driver</option>
          <option value="FLEET_OWNER">Fleet owner</option>
        </select>
        <select id="statusFilter" className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-sm">
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="VERIFIED">Verified</option>
          <option value="EXPIRED">Expired</option>
          <option value="LOCKED">Locked</option>
          <option value="INVALIDATED">Invalidated</option>
        </select>
        <span id="updated" className="text-xs text-slate-500 self-center"></span>
      </div>

      <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-xl">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-3 py-2">Requested</th>
              <th className="px-3 py-2">App</th>
              <th className="px-3 py-2">Phone</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Attempts</th>
              <th className="px-3 py-2">Delivery</th>
              <th className="px-3 py-2">Code</th>
              <th className="px-3 py-2">Expires</th>
            </tr>
          </thead>
          <tbody id="rows"></tbody>
        </table>
        <p id="empty" className="hidden p-6 text-center text-slate-500">No login codes have been requested yet.</p>
      </div>
    </section>
  </div>
    </>
  );
}
