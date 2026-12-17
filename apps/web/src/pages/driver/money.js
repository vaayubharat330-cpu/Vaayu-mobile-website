/* Vaayu Partner: earnings, withdrawals, records (payouts, balance history, deductions, tips) and My trips. */
(function () {
  'use strict';
  var VP = window.VP, h = VP.h, t = VP.t, ico = VP.ico, api = VP.api, rupees = VP.rupees;
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  /* Monday to Sunday of the current week, local time. */
  function thisWeek() {
    var now = new Date(), d = new Date(now.getFullYear(), now.getMonth(), now.getDate()), dow = (d.getDay() + 6) % 7;
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow), end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { start: start, end: end };
  }
  function key(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function weekLabel(w) { return VP.dayLabel(w.start) + ' - ' + VP.dayLabel(w.end); }
  function load(days) {
    return Promise.all([api('/api/driver/earnings', { query: { days: days || 30 } }), api('/api/driver/wallet', { query: { driver_id: VP.s.driverId, limit: 50 } }), VP.refreshProfile()]).then(function (res) {
      return { earn: res[0].ok ? (res[0].data.earnings || {}) : null, wallet: res[1].ok ? (res[1].data.wallet || {}) : null, errE: res[0], errW: res[1] };
    });
  }
  function dayRows(earn) { return (earn && earn.days) || []; }
  function tripRows(earn) { return (earn && earn.trips) || []; }
  function isWalletTrip(tr) { return String(tr.paymentMethod || 'CASH') === 'WALLET'; }
  function deduction(tr) { if (!isWalletTrip(tr) || tr.earned === null || tr.earned === undefined) return null; var d = num(tr.fare) - num(tr.earned); return d < 0 ? 0 : d; }
  function shortId(id) { id = String(id || ''); return id.length <= 6 ? id : id.slice(-6); }

  /* ---------- Earnings ---------- */
  function hero(w, earn) {
    var rows = dayRows(earn), amounts = [], total = 0, letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    for (var i = 0; i < 7; i++) { var d = new Date(w.start.getFullYear(), w.start.getMonth(), w.start.getDate() + i), k = key(d), amt = 0; rows.forEach(function (r) { if (String(r.date).indexOf(k) === 0) amt += num(r.total); }); amounts.push(amt); total += amt; }
    var peak = Math.max.apply(null, amounts.concat([1]));
    var bars = h('div', { class: 'bars' }, amounts.map(function (a, i) { var bar = h('i', { class: a > 0 ? 'has' : '' }); bar.style.height = Math.max(6, Math.round(88 * a / peak)) + 'px'; return h('div', { class: 'b', title: rupees(a) }, bar, h('span', null, letters[i])); }));
    return h('button', { class: 'card navy', id: 'week-card', type: 'button', style: { width: '100%', textAlign: 'left', border: '0', cursor: 'pointer', font: 'inherit', color: '#fff' }, onclick: function () { weekDialog(w, rows); } },
      h('div', { class: 'eyebrow' }, t('Earnings') + ': ' + weekLabel(w) + ' →'), h('div', { class: 'huge', id: 'week-total' }, rupees(total)), h('div', { class: 'sp' }),
      total > 0 ? bars : h('p', { class: 'muted' }, t('No trips this week yet. Go online to start earning.')));
  }
  function weekDialog(w, rows) {
    var list = h('div', { class: 'list' });
    for (var i = 0; i < 7; i++) {
      var d = new Date(w.start.getFullYear(), w.start.getMonth(), w.start.getDate() + i), k = key(d), r = rows.filter(function (x) { return String(x.date).indexOf(k) === 0; })[0] || {};
      list.appendChild(VP.item({ icon: 'clock', tone: 'cloud', title: VP.dayLabel(d) + (r.isToday ? ' · ' + t('Today') : ''), sub: num(r.trips) + ' ' + (num(r.trips) === 1 ? t('trip') : t('trips')) + (num(r.cashCollected) ? ' · ' + t('Cash') + ' ' + rupees(r.cashCollected) : ''), end: rupees(num(r.total)) }));
    }
    VP.dialog(weekLabel(w), list, { wide: true });
  }
  function withdrawDialog(wallet, p) {
    var min = num(wallet.limits && wallet.limits.payoutMin) || 100, max = num(wallet.limits && wallet.limits.payoutMax) || 50000, avail = num(wallet.withdrawable);
    var amt = h('input', { class: 'input', id: 'wd-amount', inputmode: 'decimal', placeholder: String(Math.floor(avail)), 'aria-label': t('Amount') });
    var upi = h('input', { class: 'input', id: 'wd-upi', placeholder: 'name@bank', value: p.payout_upi_id || '', autocapitalize: 'none', 'aria-label': 'UPI ID' });
    var err = h('div', { class: 'errtext hide', role: 'alert' }), go = h('button', { class: 'btn block', id: 'wd-submit', type: 'button' }, t('Request withdrawal'));
    var all = h('button', { class: 'link', type: 'button', onclick: function () { amt.value = String(Math.floor(avail * 100) / 100); } }, t('Withdraw everything') + ' (' + rupees(avail) + ')');
    var d = VP.dialog(t('Withdraw'), h('div', { class: 'col' }, h('p', { class: 'muted' }, t('You can withdraw between {a} and {b}.', { a: rupees(min), b: rupees(max) })), VP.field(t('Amount'), amt, null, 'wd-amount'), all, VP.field('UPI ID', upi, t('The money goes to this UPI ID after Vaayu reviews the request.'), 'wd-upi'), err, go));
    go.addEventListener('click', function () {
      var v = num(amt.value), u = upi.value.trim(); err.classList.add('hide');
      function bad(m) { err.textContent = m; err.classList.remove('hide'); }
      if (!(v >= min)) return bad(t('The smallest withdrawal is {a}.', { a: rupees(min) })); if (v > avail) return bad(t('You can withdraw up to {a}.', { a: rupees(avail) })); if (v > max) return bad(t('The largest withdrawal is {a}.', { a: rupees(max) }));
      if (!/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(u)) return bad(t('Enter a valid UPI ID, like name@bank.'));
      VP.busy(go, function () { return api('/api/driver/wallet/withdraw', { body: { amount: v, upiId: u, idempotencyKey: 'web-wd-' + Date.now() } }).then(function (r) { if (!r.ok) return bad(VP.errMsg(r)); d.close(); VP.toast(r.data.message || t('Withdrawal requested.'), 'ok'); VP.render(); }); });
    });
  }
  function feeDialog(p) {
    var owed = p.cod_cash_in_hand;
    VP.dialog(t('Pay service fee'), h('div', { class: 'col', id: 'fee-sheet' }, owed !== undefined && owed !== null ? h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(owed)), h('div', { class: 'l' }, t('Service fee you owe Vaayu'))) : null,
      p.service_fee_parts ? h('div', { class: 'list', id: 'fee-parts' }, [['Platform fee', 'platformFee'], ['GST', 'gst'], ['TCS', 'tcs'], ['Service charge and other charges', 'serviceCharge']].map(function (r) { return h('div', { class: 'item' }, h('div', { class: 'grow' }, t(r[0])), h('b', null, rupees(p.service_fee_parts[r[1]] || 0))); })) : null,
      h('p', { class: 'muted' }, t('The service fee is what Vaayu charges for running and taking orders. Paying it in the app is not available yet. Until then, ask Vaayu support how to pay it.')),
      h('button', { class: 'btn ghost block', type: 'button', onclick: function () { VP.go('/help'); } }, t('Open Help'))));
  }
  function balanceCard(wallet, p) {
    var min = num(wallet.limits && wallet.limits.payoutMin) || 100, avail = num(wallet.withdrawable), held = num(wallet.heldForPayout);
    var owned = p.own_vehicle && p.own_vehicle.ownedByBusiness, can = avail >= min && !owned;
    var prog = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(min), 'aria-valuenow': String(Math.min(avail, min)) }, (function () { var i = h('i'); i.style.width = Math.min(100, Math.round(100 * avail / min)) + '%'; return i; })());
    var limit = p.available_cash_limit;
    return VP.card(null,
      h('button', { class: 'item', id: 'balance-open', type: 'button', style: { padding: '0', alignItems: 'flex-start' }, onclick: function () { VP.go('/records/history'); } }, h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, t('Available balance')), h('div', { class: 'big', id: 'balance' }, rupees(avail))), ico('chevR', 'sm')),
      !can && !owned ? h('div', { class: 'col', style: { gap: '6px', margin: '10px 0' } }, prog, h('div', { class: 'small muted' }, t('You can withdraw from {a}', { a: rupees(min) }))) : null,
      held > 0 ? h('div', { class: 'small muted', style: { margin: '6px 0' } }, t('{a} held for a payout in review', { a: rupees(held) })) : null,
      owned ? h('div', { class: 'banner', style: { margin: '10px 0' } }, ico('info'), h('div', { class: 'small' }, t("Earnings from this vehicle go to the owner's Business wallet."))) : null,
      h('div', { class: 'sp' }),
      h('div', { class: 'row wrap' }, h('button', { class: 'btn grow', id: 'btn-withdraw', type: 'button', disabled: !can, onclick: function () { withdrawDialog(wallet, p); } }, t('Withdraw')), h('button', { class: 'btn ghost grow', id: 'btn-fee', type: 'button', onclick: function () { feeDialog(p); } }, t('Pay service fee'))),
      limit !== undefined && limit !== null ? h('div', null, h('div', { class: 'sp' }), h('div', { style: { borderTop: '1px solid rgba(27,58,102,.14)', paddingTop: '12px' } }), h('button', { class: 'item', id: 'fee-limit', type: 'button', style: { padding: '0' }, onclick: function () { feeDialog(p); } }, h('span', { class: 'grow small muted' }, t('Service fee you can still owe')), h('b', null, rupees(limit)))) : null,
      wallet.gateway === 'SIMULATED' ? h('div', null, h('div', { class: 'sp' }), h('span', { class: 'pill warn', id: 'test-money' }, t('Test money: no real bank transfer yet'))) : null);
  }
  function earningsView() {
    return load(30).then(function (d) {
      var p = VP.s.profile || {}, w = thisWeek();
      if (!d.earn && !d.wallet) return h('div', { class: 'card' }, h('div', { class: 'errtext' }, VP.errMsg(d.errE, t('Could not load your earnings.'))), h('div', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onclick: function () { VP.render(); } }, t('Try again')));
      var wallet = d.wallet || { withdrawable: 0, heldForPayout: 0, limits: {}, payouts: [], transactions: [] }, earn = d.earn || {};
      var paid = 0, allPaid = true, any = false; (wallet.payouts || []).forEach(function (x) { var dt = new Date(x.createdAt || x.requestedAt || x.date); if (dt >= w.start && dt <= new Date(w.end.getTime() + 86400000)) { any = true; if (String(x.status).toUpperCase() === 'PAID') paid += num(x.amount); else allPaid = false; } });
      var recs = VP.card('tight', h('div', { class: 'list' },
        VP.item({ key: 'driver_payout_tile', icon: 'bank', title: t('Payouts'), sub: weekLabel(w), end: rupees(paid) + (any && allPaid ? ' ✓' : ''), onclick: function () { VP.go('/records/payouts'); } }),
        VP.item({ key: 'driver_pocket_statement', icon: 'history', title: t('Balance history'), onclick: function () { VP.go('/records/history'); } }),
        VP.item({ key: 'driver_deduction_statement', icon: 'minus', title: t('Deductions'), onclick: function () { VP.go('/records/deductions'); } }),
        VP.item({ key: 'driver_tips_statement', icon: 'gift', title: t('Tips received'), onclick: function () { VP.go('/records/tips'); } })));
      return h('div', { class: 'col' }, h('div', { class: 'grid two' }, hero(w, earn), balanceCard(wallet, p)), VP.sect(t('Records')), recs);
    });
  }

  /* ---------- Records ---------- */
  var KINDS = { payouts: 'Payouts', history: 'Balance history', deductions: 'Deductions', tips: 'Tips received' };
  var LABELS = { CUSTOMER_TOPUP: 'Money added', TOP_UP: 'Money added', TRIP_ESCROW: 'Trip fare held', TRIP_REFUND: 'Trip fare refunded', ESCROW_EXPIRY: 'Trip fare released', TRIP_ADJUSTMENT: 'Trip adjustment', GOODWILL_CREDIT: 'Credit from Vaayu support', TRIP_SETTLEMENT: 'Trip earnings', DRIVER_PAYOUT: 'Withdrawal requested', PAYOUT_REQUEST: 'Withdrawal requested', DRIVER_PAYOUT_REVERSED: 'Withdrawal returned' };
  function recordsView(ctx) {
    var kind = ctx.parts[1] in KINDS ? ctx.parts[1] : 'payouts';
    return load(30).then(function (d) {
      var head = VP.pageHead(t(KINDS[kind]), null, '/earnings'), body;
      var wallet = d.wallet || {}, trips = tripRows(d.earn);
      if (kind === 'payouts') {
        var list = wallet.payouts || [];
        body = list.length ? VP.card('tight', h('div', { class: 'list' }, list.map(function (x) { var st = String(x.status || 'PENDING').toUpperCase(); return VP.item({ icon: 'bank', title: rupees(x.amount), sub: [x.createdAt ? VP.when(x.createdAt) : '', x.upiId || x.upi_id || '', x.adminNotes || x.notes || ''].filter(Boolean).join(' · '), end: h('span', { class: 'pill ' + (st === 'PAID' ? 'ok' : (st === 'REJECTED' ? 'bad' : 'warn')) }, st === 'PAID' ? t('Paid') : (st === 'REJECTED' ? t('Rejected') : t('In review'))) }); }))) : VP.card(null, VP.empty('bank', t('No payouts yet.')));
      } else if (kind === 'history') {
        var tx = wallet.transactions || [];
        body = tx.length ? VP.card('tight', h('div', { class: 'list' }, tx.map(function (x) { var amt = x.amount !== undefined ? num(x.amount) : num(x.amountPaise) / 100; return VP.item({ icon: amt >= 0 ? 'plus' : 'minus', title: LABELS[x.type] ? t(LABELS[x.type]) : (x.description || t('Wallet entry')), sub: [x.createdAt ? VP.when(x.createdAt) : '', x.tripId ? '#' + shortId(x.tripId) : ''].filter(Boolean).join(' · '), end: (amt >= 0 ? '+' : '-') + rupees(Math.abs(amt)) }); }))) : VP.card(null, VP.empty('history', t('Nothing here yet.')));
      } else if (kind === 'deductions') {
        var rows = trips.filter(function (x) { return deduction(x) !== null; }), sum = rows.reduce(function (a, x) { return a + deduction(x); }, 0);
        body = h('div', { class: 'col' }, VP.card(null, h('div', { class: 'eyebrow' }, t('Commission and GST kept')), h('div', { class: 'big' }, rupees(sum)), h('div', { class: 'small muted' }, t('Wallet trips are credited after Vaayu commission and GST.'))),
          rows.length ? VP.card('tight', h('div', { class: 'list' }, rows.map(function (x) { return VP.item({ icon: 'minus', title: '#' + shortId(x.tripId), sub: (x.completedAt ? VP.when(x.completedAt) : '') + ' · ' + t('Fare') + ' ' + rupees(x.fare), end: '-' + rupees(deduction(x)) }); }))) : VP.card(null, VP.empty('minus', t('No deductions yet.'))));
      } else {
        var tt = trips.filter(function (x) { return num(x.tip) > 0; }), tsum = tt.reduce(function (a, x) { return a + num(x.tip); }, 0);
        body = h('div', { class: 'col' }, VP.card(null, h('div', { class: 'eyebrow' }, t('Tips received')), h('div', { class: 'big' }, rupees(tsum))), tt.length ? VP.card('tight', h('div', { class: 'list' }, tt.map(function (x) { return VP.item({ icon: 'gift', title: '#' + shortId(x.tripId), sub: x.completedAt ? VP.when(x.completedAt) : '', end: '+' + rupees(x.tip) }); }))) : VP.card(null, VP.empty('gift', t('No tips yet.'))));
      }
      return h('div', { class: 'col' }, head, body);
    });
  }

  /* ---------- My trips ---------- */
  var tripsDays = 7;
  function tripDialog(x, reload) {
    var ded = deduction(x), moneyLine = isWalletTrip(x) ? (x.earned === null || x.earned === undefined ? t('Wallet payment, crediting soon') : t('Wallet {a} earned', { a: rupees(x.earned) })) : t('Cash {a} collected', { a: rupees(x.cashCollected) }) + (x.earned !== null && x.earned !== undefined ? ' · ' + t('Your share {a}', { a: rupees(x.earned) }) : '');
    var body = h('div', { class: 'col' }, h('div', { class: 'route' },
      h('div', { class: 'stop' }, h('span', { class: 'pin' }), h('div', null, h('div', { class: 'tiny muted' }, t('Pickup')), h('div', null, x.pickupAddress || '-'))),
      h('div', { class: 'stop' }, h('span', { class: 'pin drop' }), h('div', null, h('div', { class: 'tiny muted' }, t('Drop')), h('div', null, x.dropAddress || '-')))),
      h('div', { class: 'grid' }, h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(x.fare)), h('div', { class: 'l' }, t('Order fare'))), h('div', { class: 'stat' }, h('div', { class: 'v' }, moneyLine), h('div', { class: 'l' }, t('Payment'))),
        ded !== null ? h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(ded)), h('div', { class: 'l' }, t('Commission and GST'))) : null, num(x.tip) > 0 ? h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(x.tip)), h('div', { class: 'l' }, t('Tip'))) : null),
      x.rated ? h('span', { class: 'pill ok' }, t('Thanks, you rated this customer.')) : null);
    VP.dialog(t('Trip') + ' #' + shortId(x.tripId), body);
  }
  function tripsView() {
    return load(tripsDays === 30 ? 30 : 7).then(function (d) {
      var e = d.earn; if (!e) return h('div', { class: 'card' }, h('div', { class: 'errtext' }, VP.errMsg(d.errE, t('Could not load your trips.'))), h('div', { class: 'sp' }), h('button', { class: 'btn', id: 'trips-retry', type: 'button', onclick: function () { VP.render(); } }, t('Try again')));
      var today = e.today || {}, period = e.period || {}, rows = tripRows(e), ded = rows.reduce(function (a, x) { return a + (deduction(x) || 0); }, 0), tips = rows.reduce(function (a, x) { return a + num(x.tip); }, 0);
      var chips = h('div', { class: 'chips', id: 'trips-range' }, [7, 30].map(function (n) { return h('button', { class: 'chip' + (tripsDays === n ? ' on' : ''), type: 'button', 'data-days': String(n), onclick: function () { tripsDays = n; VP.render(); } }, n + ' ' + t('days')); }));
      var list = rows.length ? VP.card('tight', h('div', { class: 'list' }, rows.map(function (x) { return VP.item({ icon: 'box', title: (x.pickupAddress || '-') + ' → ' + (x.dropAddress || '-'), sub: (x.completedAt ? VP.when(x.completedAt) : '') + ' · #' + shortId(x.tripId) + ' · ' + (isWalletTrip(x) ? (x.earned === null || x.earned === undefined ? t('Wallet payment, crediting soon') : t('Wallet {a} earned', { a: rupees(x.earned) })) : t('Cash {a} collected', { a: rupees(x.cashCollected) }) + (x.earned !== null && x.earned !== undefined ? ' · ' + t('Your share {a}', { a: rupees(x.earned) }) : '')), end: rupees(x.fare), onclick: function () { tripDialog(x); } }); }))) : VP.card(null, VP.empty('list', t('No trips in this period.'), t('Go online to start getting orders.')));
      return h('div', { class: 'col' }, VP.pageHead(t('My trips'), t('What you earned and every recent trip.')), chips,
        h('div', { class: 'grid four' }, h('div', { class: 'stat', id: 'trips-today' }, h('div', { class: 'v' }, rupees(num(today.total))), h('div', { class: 'l' }, t('Earned today') + ' · ' + num(today.trips) + ' ' + (num(today.trips) === 1 ? t('trip') : t('trips')))),
          h('div', { class: 'stat', id: 'trips-period' }, h('div', { class: 'v' }, rupees(num(period.total))), h('div', { class: 'l' }, t('Earned, last {n} days', { n: tripsDays }) + ' · ' + num(period.trips) + ' ' + (num(period.trips) === 1 ? t('trip') : t('trips')))),
          h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(ded)), h('div', { class: 'l' }, t('Commission and GST'))), h('div', { class: 'stat' }, h('div', { class: 'v' }, rupees(tips)), h('div', { class: 'l' }, t('Tips received')))),
        list);
    });
  }

  VP.route('/earnings', { title: 'Earnings', nav: 'earnings', view: earningsView });
  VP.route('/records', { title: 'Earnings', nav: 'earnings', view: recordsView });
  VP.route('/trips', { title: 'My trips', nav: 'trips', view: tripsView });
})();
