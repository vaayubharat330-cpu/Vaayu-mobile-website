import React from 'react';
import { bizCall, bizPost, bizRupee, useEffect, useState } from '../core.jsx';

// Money: the wallet and the GST files.
    export function BusinessMoneyPanel() {
      const thisMonth = new Date().toISOString().slice(0, 7);
      const [wallet, setWallet] = useState(null);
      const [gst, setGst] = useState(null);
      const [month, setMonth] = useState(thisMonth);
      const [msg, setMsg] = useState('');
      const [otherAmt, setOtherAmt] = useState('');
      const load = async () => { try { setWallet(await bizCall('/api/merchant/wallet')); } catch (e) { setMsg(String(e.message || e)); } };
      const loadGst = async (m) => { try { setGst(await bizCall('/api/merchant/gst/summary?month=' + m)); } catch (e) { setMsg(String(e.message || e)); } };
      useEffect(() => { load(); }, []);
      useEffect(() => { loadGst(month); }, [month]);
      const addMoney = async (amount) => {
        try { await bizPost('/api/merchant/wallet/top-up', { amount, idempotencyKey: 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) }); setMsg(bizRupee(amount) + ' added'); load(); } catch (e) { setMsg(String(e.message || e)); }
      };
      const downloadGst = async () => {
        try {
          const r = await fetch('/api/merchant/gst/export?month=' + month);
          if (!r.ok) throw new Error('Could not prepare the GST file.');
          const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = 'vaayu-gst-' + month + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (er) { setMsg(String(er.message || er)); }
      };
      const label = (t) => ({ TOP_UP: 'Money added', ORDER_PAYMENT: 'Delivery booked', ORDER_REFUND: 'Cancelled delivery, money back', EARNING: 'Earned by your vehicle', ADMIN_CREDIT: 'Credit from Vaayu support' }[t] || 'Wallet entry');
      const sm = gst && gst.summary;
      return (
        <div className="space-y-6" data-testid="biz-money">
          <div className="v2-page-head"><div><h2>Money</h2><p>Your wallet pays for deliveries. Your GST files are ready every month.</p></div></div>
          {msg && <div className="v2-card v2-toast" data-testid="biz-money-msg">{msg}</div>}
          <div className="v2-grid2">
            <div>
              <div className="v2-wallet">
                <small>Business wallet</small>
                <div className="bal" data-testid="biz-wallet-balance">{wallet ? bizRupee(wallet.balance) : '...'}</div>
                {wallet && wallet.topUpAvailable ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[500, 1000, 2000, 5000].map((a) => <button key={a} type="button" className="v2-btn ghost" onClick={() => addMoney(a)} data-testid={`biz-add-${a}`}>+ {bizRupee(a)}</button>)}
                  </div>
                ) : <small>Adding money will be available soon.</small>}
                {wallet && wallet.topUpAvailable && (
                  <form onSubmit={(e) => { e.preventDefault(); const n = Number(otherAmt); if (n > 0) { addMoney(n); setOtherAmt(''); } }} style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <input type="number" min="10" step="0.01" value={otherAmt} onChange={(e) => setOtherAmt(e.target.value)} placeholder="Other amount (₹)" className="v2-input" data-testid="biz-other-amount" style={{ flex: 1 }} />
                    <button type="submit" disabled={!otherAmt} className="v2-btn" data-testid="biz-add-other">Add</button>
                  </form>
                )}
              </div>
              <div className="v2-card" style={{ marginTop: 16 }}>
                <h3 className="v2-h">Statement</h3>
                {!(wallet && wallet.transactions && wallet.transactions.length) && <div className="v2-empty">Nothing yet.</div>}
                {(wallet && wallet.transactions || []).map((t) => (
                  <div key={t.id} className="v2-item" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{label(t.type)}<br /><small className="meta">{new Date(t.createdAt).toLocaleString('en-IN')}</small></span>
                    <strong style={{ color: t.amount >= 0 ? '#0b6b3a' : 'inherit' }}>{t.amount >= 0 ? '+' : '−'}{bizRupee(Math.abs(t.amount))}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div className="v2-card">
              <h3 className="v2-h">GST files</h3>
              <p className="v2-sub">A tax invoice for every delivered order, and a monthly summary for your accountant.</p>
              <label className="v2-label">Month</label>
              <input type="month" className="v2-input" style={{ maxWidth: 220 }} value={month} onChange={(e) => setMonth(e.target.value)} data-testid="biz-gst-month" />
              {sm && (
                <div data-testid="biz-gst-summary">
                  <div className="v2-kpis">
                    <div className="v2-kpi"><small>Delivered orders</small><b>{sm.orders}</b></div>
                    <div className="v2-kpi"><small>Value before GST</small><b>{bizRupee(sm.taxableValue)}</b></div>
                    <div className="v2-kpi"><small>GST paid</small><b>{bizRupee(sm.gst)}</b></div>
                    <div className="v2-kpi"><small>Total paid</small><b>{bizRupee(sm.total)}</b></div>
                    {sm.itcEligible && <div className="v2-kpi hot"><small>GST you can claim</small><b>{bizRupee(sm.itcAmount)}</b></div>}
                  </div>
                  <p className="v2-sub">{sm.note} Your accountant should check the figures before you file.</p>
                  {sm.orders > 0 && <button type="button" className="v2-btn" onClick={downloadGst} data-testid="biz-gst-download">Download GST file (CSV)</button>}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }
