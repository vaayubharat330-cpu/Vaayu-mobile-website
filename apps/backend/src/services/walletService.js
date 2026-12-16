// VAAYU in-app wallet: the stand-in for a real payment provider during development.
//
// Every rupee moves through the same double-entry ledger a real provider would use:
//   top-up        cash:external        -> customer:<id>:wallet      (simulated gateway)
//   book (WALLET) customer wallet      -> trip escrow                (tripBookingRoutes)
//   deliver       escrow               -> driver earnings + commission + GST (orderRoutes)
//   cancel        escrow               -> customer wallet            (orderRoutes)
//   payout ask    driver earnings      -> payout:clearing            (money held)
//   payout ok     payout:clearing      -> cash:external              (simulated bank transfer)
//   payout no     payout:clearing      -> driver earnings            (money returned)
//
// Switching to a real provider later replaces only the two "simulated" edges (top-up and
// bank transfer); balances, escrow, settlement and refunds stay as they are.
'use strict';

const { splitTripPaise } = require('./pricing/basicFareSplit');
const crypto = require('crypto');
const { settleForDriver } = require('./driverAdjustmentSettlement');

const LIMITS = Object.freeze({
  topUpMinPaise: 1000,          // ₹10
  topUpMaxPaise: 1000000,       // ₹10,000 per top-up
  walletMaxPaise: 5000000,      // ₹50,000 maximum wallet balance
  payoutMinPaise: 10000,        // ₹100
  payoutMaxPaise: 5000000,      // ₹50,000 per payout request
  tipMinPaise: 1000,            // ₹10
  tipMaxPaise: 50000,           // ₹500 per trip
  tipWindowMs: 7 * 86400000     // a trip can be tipped for 7 days after delivery
});

class WalletError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

function gatewayMode() {
  return String(process.env.WALLET_GATEWAY || 'SIMULATED').toUpperCase();
}

/** Simulated money-in is never allowed on a production server unless explicitly switched on. */
function simulatedGatewayAllowed() {
  if (gatewayMode() !== 'SIMULATED') return false;
  if (process.env.NODE_ENV === 'production') return process.env.ALLOW_SIMULATED_WALLET_IN_PRODUCTION === 'true';
  return true;
}

function toPaise(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n <= 0) return null;
  const paise = Math.round(n * 100);
  return Math.abs(paise - n * 100) < 1e-6 ? paise : null; // at most 2 decimal places
}

const rupees = paise => +(Number(paise) / 100).toFixed(2);

function createWalletService({ paymentService, db }) {
  if (!paymentService) throw new Error('walletService requires paymentService');

  async function customerWallet(customerId, { limit = 30 } = {}) {
    const balancePaise = await paymentService.getCustomerBalancePaise(customerId);
    const statement = await paymentService.getAccountStatement(paymentService.customerAccountId(customerId), { limit });
    return {
      balance: rupees(balancePaise),
      balancePaise,
      currency: 'INR',
      gateway: gatewayMode(),
      topUpAvailable: simulatedGatewayAllowed() || gatewayMode() === 'LIVE',
      limits: { topUpMin: rupees(LIMITS.topUpMinPaise), topUpMax: rupees(LIMITS.topUpMaxPaise), walletMax: rupees(LIMITS.walletMaxPaise) },
      transactions: statement.map(t => ({ ...t, amount: rupees(t.amountPaise) }))
    };
  }

  async function topUp({ customerId, amount, idempotencyKey }) {
    if (gatewayMode() === 'LIVE') throw new WalletError('GATEWAY_NOT_CONNECTED', 'Live payment gateway is not connected yet.', 503);
    if (!simulatedGatewayAllowed()) throw new WalletError('SIMULATED_WALLET_DISABLED', 'Wallet top-up is not available on this server.', 503);
    if (!idempotencyKey || !/^[\w:.-]{8,128}$/.test(String(idempotencyKey))) throw new WalletError('IDEMPOTENCY_KEY_REQUIRED', 'idempotencyKey (8-128 characters) is required.');
    const amountPaise = toPaise(amount);
    if (!amountPaise) throw new WalletError('INVALID_AMOUNT', 'Enter an amount in rupees, up to 2 decimal places.');
    if (amountPaise < LIMITS.topUpMinPaise || amountPaise > LIMITS.topUpMaxPaise) {
      throw new WalletError('AMOUNT_OUT_OF_RANGE', `Top-up must be between ₹${rupees(LIMITS.topUpMinPaise)} and ₹${rupees(LIMITS.topUpMaxPaise)}.`);
    }
    // Scope the key to the customer so two users can never collide on one key.
    const scopedKey = `WALLET_TOPUP:${customerId}:${idempotencyKey}`;
    await assertUnderCap(customerId, amount);
    const result = await paymentService.topUpCustomerWallet({
      customerId,
      amountPaise,
      idempotencyKey: scopedKey,
      referenceId: `TOPUP_SIM_${crypto.createHash('sha256').update(scopedKey).digest('hex').slice(0, 24)}`
    });
    if (!result.success) throw new WalletError(result.error?.code || 'TOPUP_FAILED', result.error?.message || 'Top-up failed.', 500);
    const balancePaise = await paymentService.getCustomerBalancePaise(customerId);
    return { transactionId: result.transactionId, idempotentReplay: result.idempotentReplay, amount: rupees(amountPaise), balance: rupees(balancePaise), gateway: 'SIMULATED' };
  }

  async function assertUnderCap(customerId, amount) {
    const amountPaise = toPaise(amount);
    if (!amountPaise) return;
    const before = await paymentService.getCustomerBalancePaise(customerId);
    if (before + amountPaise > LIMITS.walletMaxPaise) {
      throw new WalletError('WALLET_LIMIT_EXCEEDED', `Wallet balance cannot exceed ₹${rupees(LIMITS.walletMaxPaise)}. Current balance ₹${rupees(before)}.`);
    }
  }

  function findDriverProfile(userOrDriverId) {
    const drivers = db && db.getDrivers ? db.getDrivers() : [];
    return drivers.find(d => d.id === userOrDriverId || d.userId === userOrDriverId) || null;
  }

  function payoutsFor(driverId) {
    const store = db.getDb();
    return (store.payouts || []).filter(p => p.driverId === driverId);
  }

  async function driverWallet(driverId, { limit = 30 } = {}) {
    // Pay out any cancellation / return share whose fee has been collected but never reached his earnings.
    try { await settleForDriver({ db, paymentService, driverId }); } catch (_) { /* never blocks the wallet */ }
    const balancePaise = await paymentService.getDriverBalancePaise(driverId);
    const statement = await paymentService.getAccountStatement(paymentService.driverAccountId(driverId), { limit });
    const payouts = payoutsFor(driverId).slice(-20).reverse();
    const heldPaise = payouts.filter(p => p.status === 'PENDING' && p.ledgerHeld).reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
    return {
      withdrawable: rupees(balancePaise),
      withdrawablePaise: balancePaise,
      heldForPayout: rupees(heldPaise),
      currency: 'INR',
      gateway: gatewayMode(),
      limits: { payoutMin: rupees(LIMITS.payoutMinPaise), payoutMax: rupees(LIMITS.payoutMaxPaise) },
      note: 'Withdrawable balance is earnings from wallet-paid trips after commission and GST. Cash trips are paid to you directly by the customer.',
      transactions: statement.map(t => ({ ...t, amount: rupees(t.amountPaise) })),
      payouts
    };
  }

  // Earnings by day (India time) from the driver's delivered trips. Wallet-paid trips show what the ledger
  // actually credited after commission and GST; cash trips show the cash the driver collected from the customer.
  const IST_OFFSET_MS = 330 * 60000;
  const istDay = (iso) => new Date(new Date(iso).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

  async function driverEarnings(driverId, { days = 7, now = Date.now() } = {}) {
    const span = Math.max(1, Math.min(31, Math.floor(Number(days) || 7)));
    const today = istDay(new Date(now).toISOString());
    const dayList = [];
    for (let i = span - 1; i >= 0; i--) dayList.push(istDay(new Date(now - i * 86400000).toISOString()));
    const first = dayList[0];

    const trips = (db.getTrips ? db.getTrips() : (db.getDb().trips || []))
      .filter(t => t && t.status === 'DELIVERED' && t.driver && String(t.driver.id) === String(driverId) && t.completedAt)
      .filter(t => istDay(t.completedAt) >= first);

    const credited = new Map();
    try {
      const statement = await paymentService.getAccountStatement(paymentService.driverAccountId(driverId), { limit: 200 });
      for (const entry of statement) {
        if (entry.tripId && entry.amountPaise > 0) credited.set(entry.tripId, (credited.get(entry.tripId) || 0) + entry.amountPaise);
      }
    } catch (_) { /* ledger unavailable: wallet earnings show as pending */ }

    const byDay = new Map(dayList.map(d => [d, { date: d, isToday: d === today, trips: 0, walletEarningsPaise: 0, cashCollectedPaise: 0, cashEarnedPaise: 0, tipsPaise: 0, pendingTrips: 0 }]));
    const tripRows = [];
    const ratedTrips = new Set(((db.getDb && db.getDb().feedback) || []).filter(f => String(f.driverId) === String(driverId)).map(f => f.tripId));
    for (const t of trips.sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))) {
      const day = byDay.get(istDay(t.completedAt));
      if (!day) continue;
      const farePaise = Math.round(Number(t.totalFare ?? t.fareBreakdown?.total ?? 0) * 100);
      const method = String(t.paymentInfo?.paymentMethod || 'CASH_ON_DELIVERY').toUpperCase();
      const isWallet = method === 'WALLET' || t.paymentInfo?.provider === 'VAAYU_WALLET';
      // Wallet order: what the ledger credited. Cash order: the driver's own share of the fare (the rest is Vaayu's fee, owed separately).
      const earnedPaise = isWallet ? (credited.has(t.id) ? credited.get(t.id) : null) : splitTripPaise(t, farePaise).driverNetPaise;
      const tipPaise = Number(t.tip && t.tip.amountPaise) > 0 ? Math.round(t.tip.amountPaise) : 0;
      day.trips += 1;
      day.tipsPaise += tipPaise;
      if (isWallet) { if (earnedPaise === null) day.pendingTrips += 1; else day.walletEarningsPaise += earnedPaise; }
      else { day.cashCollectedPaise += farePaise; day.cashEarnedPaise += earnedPaise; }
      tripRows.push({
        tripId: t.id, completedAt: t.completedAt, date: istDay(t.completedAt),
        pickupAddress: t.pickupAddress || null, dropAddress: t.dropAddress || null,
        fare: rupees(farePaise), paymentMethod: isWallet ? 'WALLET' : 'CASH',
        earned: earnedPaise === null ? null : rupees(earnedPaise),
        cashCollected: isWallet ? 0 : rupees(farePaise),
        tip: rupees(tipPaise),
        customerRating: Number(t.customerRating && t.customerRating.rating) || null,
        rated: ratedTrips.has(t.id)
      });
    }
    const daysOut = dayList.map(d => byDay.get(d)).reverse().map(d => ({
      date: d.date, isToday: d.isToday, trips: d.trips, pendingTrips: d.pendingTrips,
      walletEarnings: rupees(d.walletEarningsPaise), cashEarnings: rupees(d.cashEarnedPaise), cashCollected: rupees(d.cashCollectedPaise), tips: rupees(d.tipsPaise),
      total: rupees(d.walletEarningsPaise + d.cashEarnedPaise + d.tipsPaise)
    }));
    const sum = (k) => daysOut.reduce((s, d) => s + Math.round(d[k] * 100), 0);
    const todayRow = daysOut.find(d => d.isToday) || { trips: 0, walletEarnings: 0, cashCollected: 0, tips: 0, total: 0 };
    return {
      currency: 'INR',
      from: first, to: today, days: daysOut,
      today: { trips: todayRow.trips, walletEarnings: todayRow.walletEarnings, cashEarnings: todayRow.cashEarnings, cashCollected: todayRow.cashCollected, tips: todayRow.tips, total: todayRow.total },
      period: { trips: daysOut.reduce((s, d) => s + d.trips, 0), walletEarnings: rupees(sum('walletEarnings')), cashEarnings: rupees(sum('cashEarnings')), cashCollected: rupees(sum('cashCollected')), tips: rupees(sum('tips')), total: rupees(sum('total')) },
      trips: tripRows.slice(0, 100),
      note: 'What you earned: wallet orders as credited after commission and GST, cash orders as your share of the fare. The service fee on cash orders is owed to Vaayu separately.'
    };
  }

  async function requestPayout({ driverId, amount, upiId, idempotencyKey }) {
    const amountPaise = toPaise(amount);
    const cleanUpi = String(upiId || '').trim();
    if (!amountPaise) throw new WalletError('INVALID_AMOUNT', 'Enter an amount in rupees, up to 2 decimal places.');
    if (amountPaise < LIMITS.payoutMinPaise || amountPaise > LIMITS.payoutMaxPaise) {
      throw new WalletError('AMOUNT_OUT_OF_RANGE', `Payout must be between ₹${rupees(LIMITS.payoutMinPaise)} and ₹${rupees(LIMITS.payoutMaxPaise)}.`);
    }
    if (!/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(cleanUpi)) throw new WalletError('INVALID_UPI', 'Enter a valid UPI ID, for example name@bank.');
    if (!idempotencyKey || !/^[\w:.-]{8,128}$/.test(String(idempotencyKey))) throw new WalletError('IDEMPOTENCY_KEY_REQUIRED', 'idempotencyKey (8-128 characters) is required.');

    const payoutId = `PO_${crypto.createHash('sha256').update(`${driverId}:${idempotencyKey}`).digest('hex').slice(0, 20)}`;
    const store = db.getDb();
    if (!store.payouts) store.payouts = [];
    const existing = store.payouts.find(p => p.id === payoutId);
    if (existing) return { payout: existing, idempotentReplay: true };

    const balancePaise = await paymentService.getDriverBalancePaise(driverId);
    if (amountPaise > balancePaise) {
      throw new WalletError('INSUFFICIENT_EARNINGS', `You can withdraw up to ₹${rupees(balancePaise)}.`, 402);
    }
    // Hold the money in the ledger first; the payout record follows only if that succeeds.
    const held = await paymentService.reserveDriverPayout({ driverId, amountPaise, payoutId, idempotencyKey: `PAYOUT_HOLD_${payoutId}` });
    if (!held.success) {
      const insufficient = /INSUFFICIENT/i.test(held.error?.code || '') || /insufficient/i.test(held.error?.message || '');
      throw new WalletError(insufficient ? 'INSUFFICIENT_EARNINGS' : 'PAYOUT_HOLD_FAILED', insufficient ? `You can withdraw up to ₹${rupees(balancePaise)}.` : (held.error?.message || 'Payout could not be started.'), insufficient ? 402 : 500);
    }
    const driver = findDriverProfile(driverId);
    const payout = {
      id: payoutId,
      driverId,
      driverName: driver?.name || null,
      driverPhone: driver?.phone || null,
      upiId: cleanUpi,
      amount: rupees(amountPaise),
      paymentGateway: gatewayMode() === 'SIMULATED' ? 'VAAYU_SIMULATED_BANK' : null,
      status: 'PENDING',
      ledgerHeld: true,
      ledgerHoldTransactionId: held.transactionId,
      transactionId: null,
      transferInitiated: false,
      requestedAt: new Date().toISOString()
    };
    const fresh = db.getDb();
    if (!fresh.payouts) fresh.payouts = [];
    fresh.payouts.push(payout);
    db.saveDb(fresh);
    return { payout, idempotentReplay: Boolean(held.idempotentReplay) };
  }

  /** Admin decision on a ledger-held payout. APPROVE = simulated bank transfer; REJECT = money back to earnings. */
  async function reviewPayout({ payoutId, action, notes, reviewerId }) {
    const store = db.getDb();
    const payout = (store.payouts || []).find(p => p.id === payoutId);
    if (!payout) throw new WalletError('PAYOUT_NOT_FOUND', 'Payout not found.', 404);
    if (!payout.ledgerHeld) return null; // legacy request with no ledger hold: caller keeps the old flow
    if (payout.status !== 'PENDING') throw new WalletError('PAYOUT_ALREADY_REVIEWED', `Payout is already ${payout.status}.`, 409);
    const amountPaise = Math.round(Number(payout.amount) * 100);
    if (action === 'APPROVE') {
      if (gatewayMode() !== 'SIMULATED') throw new WalletError('GATEWAY_NOT_CONNECTED', 'Live payout rail is not connected yet.', 503);
      const r = await paymentService.disburseDriverPayout({ payoutId, amountPaise, idempotencyKey: `PAYOUT_DISBURSE_${payoutId}` });
      if (!r.success) throw new WalletError('PAYOUT_DISBURSE_FAILED', r.error?.message || 'Transfer failed.', 500);
      payout.status = 'PAID';
      payout.transferInitiated = true;
      payout.transactionId = `SIMTXN_${payoutId.slice(3)}`;
      payout.ledgerDisburseTransactionId = r.transactionId;
      payout.adminNotes = notes || 'Approved. Simulated bank transfer completed (no real money moved).';
    } else {
      const r = await paymentService.reverseDriverPayout({ driverId: payout.driverId, payoutId, amountPaise });
      if (!r.success) throw new WalletError('PAYOUT_REVERSAL_FAILED', r.error?.message || 'Reversal failed.', 500);
      payout.status = 'REJECTED';
      payout.ledgerReversalTransactionId = r.transactionId;
      payout.adminNotes = notes || 'Declined. Amount returned to driver earnings.';
    }
    payout.reviewedAt = new Date().toISOString();
    payout.reviewedBy = reviewerId || null;
    db.saveDb(store);
    return payout;
  }

  /** Customer tips the driver of a delivered trip from the wallet. One tip per trip; the driver gets all of it. */
  async function tipDriver({ customerId, tripId, amount, now = Date.now() }) {
    const amountPaise = toPaise(amount);
    if (!amountPaise) throw new WalletError('INVALID_AMOUNT', 'Enter a tip in rupees, up to 2 decimal places.');
    if (amountPaise < LIMITS.tipMinPaise || amountPaise > LIMITS.tipMaxPaise) {
      throw new WalletError('AMOUNT_OUT_OF_RANGE', `A tip must be between ₹${rupees(LIMITS.tipMinPaise)} and ₹${rupees(LIMITS.tipMaxPaise)}.`);
    }
    if (!tripId) throw new WalletError('TRIP_REQUIRED', 'trip_id is required.');
    const trip = (db.getTrips ? db.getTrips() : []).find(t => t && String(t.id) === String(tripId));
    if (!trip || String(trip.customerId) !== String(customerId)) throw new WalletError('TRIP_NOT_FOUND', 'Trip not found.', 404);
    if (trip.status !== 'DELIVERED') throw new WalletError('TRIP_NOT_DELIVERED', 'You can tip once the trip is delivered.', 409);
    const driverId = trip.driver && (trip.driver.id || trip.driver.userId);
    if (!driverId) throw new WalletError('NO_DRIVER', 'This trip has no driver to tip.', 409);
    if (trip.tip) {
      if (trip.tip.amountPaise === amountPaise) return { tripId, amount: rupees(amountPaise), idempotentReplay: true, balance: rupees(await paymentService.getCustomerBalancePaise(customerId)) };
      throw new WalletError('ALREADY_TIPPED', `You already tipped ₹${rupees(trip.tip.amountPaise)} for this trip.`, 409);
    }
    const doneAt = Date.parse(trip.completedAt || '');
    if (Number.isFinite(doneAt) && now - doneAt > LIMITS.tipWindowMs) throw new WalletError('TIP_WINDOW_CLOSED', 'Tips can be added within 7 days of delivery.', 409);
    const r = await paymentService.tipDriver({ customerId, driverId, amountPaise, tripId, idempotencyKey: String(tripId) });
    if (!r.success) {
      const short = /INSUFFICIENT/i.test(r.error?.code || '') || /insufficient/i.test(r.error?.message || '');
      if (short) {
        const bal = await paymentService.getCustomerBalancePaise(customerId);
        throw new WalletError('INSUFFICIENT_WALLET_BALANCE', `Wallet balance ₹${rupees(bal)} is less than the tip. Top up your wallet first.`, 402);
      }
      throw new WalletError('TIP_FAILED', r.error?.message || 'The tip could not be sent.', 500);
    }
    if (db.saveTrip) db.saveTrip({ ...trip, tip: { amountPaise, at: new Date(now).toISOString(), transactionId: r.transactionId } });
    return { tripId, amount: rupees(amountPaise), idempotentReplay: Boolean(r.idempotentReplay), balance: rupees(await paymentService.getCustomerBalancePaise(customerId)) };
  }

  /** Support/admin goodwill credit, booked as a platform expense (not new money from nowhere). */
  async function adminCredit({ customerId, amount, reason, adminId, idempotencyKey }) {
    const amountPaise = toPaise(amount);
    if (!amountPaise || amountPaise > 500000) throw new WalletError('AMOUNT_OUT_OF_RANGE', 'Credit must be from ₹0.01 to ₹5,000.');
    if (!String(reason || '').trim()) throw new WalletError('REASON_REQUIRED', 'A reason is required.');
    const store = db.getDb();
    const customer = (store.users || []).find(u => u.id === customerId && (u.role === 'CUSTOMER' || !u.role));
    if (!customer) throw new WalletError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404);
    await assertUnderCap(customerId, amount);
    const key = idempotencyKey || crypto.randomUUID();
    const r = await paymentService.creditCustomerGoodwill({ customerId, amountPaise, reason: String(reason).trim(), adminId, idempotencyKey: `${customerId}:${key}` });
    if (!r.success) throw new WalletError('CREDIT_FAILED', r.error?.message || 'Credit failed.', 500);
    const balancePaise = await paymentService.getCustomerBalancePaise(customerId);
    return { transactionId: r.transactionId, idempotentReplay: r.idempotentReplay, amount: rupees(amountPaise), balance: rupees(balancePaise), customer: { id: customer.id, name: customer.name || null, phone: customer.phone || null } };
  }

  return { adminCredit, tipDriver, customerWallet, topUp, assertUnderCap, driverWallet, driverEarnings, requestPayout, reviewPayout, findDriverProfile, LIMITS, gatewayMode, simulatedGatewayAllowed };
}

module.exports = { createWalletService, WalletError, LIMITS, toPaise };
