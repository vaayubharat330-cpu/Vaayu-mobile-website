import React from 'react';
import { useEffect, useState } from '../core.jsx';

// Home strip: wallet first, then what to do next, then the fleet at a glance. Real data only.
    export function BusinessHomeStrip({ goTab }) {
      const [wallet, setWallet] = useState(null);
      const [vehicles, setVehicles] = useState(null);
      useEffect(() => {
        fetch('/api/merchant/wallet').then(r => r.json()).then(d => { if (d && d.success !== false) setWallet(d); }).catch(() => {});
        fetch('/api/merchant/vehicles').then(r => r.json()).then(d => { if (d && d.vehicles) setVehicles(d.vehicles); }).catch(() => {});
      }, []);
      const rupee = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
      const v = vehicles || [];
      const free = v.filter(x => x.status === 'ACTIVE' && !x.keepForOwnUse).length;
      const own = v.filter(x => x.status === 'ACTIVE' && x.keepForOwnUse).length;
      const checking = v.filter(x => x.status !== 'ACTIVE' && x.status !== 'REJECTED').length;
      return (
        <div className="grid md:grid-cols-2 gap-4" data-testid="biz-home-strip">
          <div className="v2-wallet">
            <small>Business wallet</small>
            <div className="bal" data-testid="biz-home-balance">{wallet ? rupee(wallet.balance) : '...'}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="v2-btn" onClick={() => goTab('money')} data-testid="biz-home-add-money">Add money</button>
              <button type="button" className="v2-btn ghost" onClick={() => goTab('money')}>GST files</button>
            </div>
          </div>
          <div className="v2-card">
            <h3 className="v2-h">Your vehicles</h3>
            <div style={{ fontSize: 15, margin: '8px 0' }} data-testid="biz-home-fleet">
              {v.length === 0 ? 'Own a vehicle? Add it. When it is free it can earn from Vaayu deliveries.' : `${v.length} vehicle${v.length === 1 ? '' : 's'}: ${free} free for Vaayu orders${own ? ', ' + own + ' kept for your work' : ''}${checking ? ', ' + checking + ' being checked' : ''}`}
            </div>
            <button type="button" className="v2-btn ghost" onClick={() => goTab('fleet')} data-testid="biz-home-manage">Manage vehicles</button>
          </div>
        </div>
      );
    }
