'use strict';
// The in-app support assistant. It answers from the customer's own data (their orders, driver, codes,
// wallet and bills) and from the prices and rules published in the admin panel, and every answer comes with
// buttons that do the thing (track, call the driver, cancel, top up, call me back). Anything it cannot settle
// itself (refunds, damage, a complaint about a driver) becomes a support ticket tied to the right order.
//
// It is plain rules, no outside AI service: answers are always correct for this customer and never made up.
// Pure: the route passes in the data; the only effect it asks for is `ticket` (the route creates it).

const { computeVehicleFare } = require('./pricing/fareRules');
const orderPolicy = require('./orderPolicy');

const ACTIVE = new Set(['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP',
  'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER']);
const DONE = new Set(['DELIVERED', 'COMPLETED']);
const ASSIGNED = new Set(['DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER']);

const STATUS_WORDS = {
  CREATED: 'is booked; we are finding a driver',
  SEARCHING_DRIVER: 'is looking for a driver',
  DRIVER_ASSIGNED: 'has been offered to a driver; waiting for them to accept',
  DRIVER_ACCEPTED: 'has a driver, who is coming to the pickup',
  DRIVER_ARRIVING: 'has a driver on the way to the pickup',
  DRIVER_AT_PICKUP: 'has the driver at the pickup',
  PICKUP_CONFIRMED: 'is picked up and on the way to the drop',
  IN_TRANSIT: 'is on the way to the drop',
  DRIVER_AT_DROPOFF: 'has the driver at the drop',
  RETURNING_TO_SENDER: 'is coming back to the pickup',
  DELIVERED: 'was delivered',
  COMPLETED: 'was delivered',
  CANCELLED: 'was cancelled',
  FAILED: 'could not be delivered',
};

// Words people use, including common Hindi and Telugu ones typed in English letters.
const INTENTS = [
  ['emergency', /\b(sos|emergency|accident|danger|unsafe|threat|police|ambulance|help me)\b/],
  ['human', /\b(agent|human|person|executive|representative|someone|call me|callback|call back|speak|talk to|customer care|manager)\b/],
  ['refund', /\b(refund|money back|charged twice|double charge|extra charge|overcharg\w*|deducted|dispute|claim|return (my )?money|paisa wapas)\b/],
  ['damage', /\b(damag\w*|broken|broke|missing|lost|stolen|theft|spill\w*|leak\w*|wet)\b/],
  ['driver_issue', /\b(rude|misbehav\w*|abus\w*|drunk|demand\w* (more|extra)|asked (for )?(more|extra)|extra money|bad driver|complain\w*)\b/],
  ['late', /\b(late|delay\w*|slow|taking (too )?long|not (moving|coming|reached|arrived)|stuck|waiting for)\b/],
  ['code', /\b(otps?|codes?|pins?|password)\b/],
  ['cancel', /\b(cancel\w*|cancle)\b/],
  ['track', /\b(where|track\w*|status|eta|reach\w*|arriv\w*|location|kahan|ekkada|driver)\b/],
  ['wallet', /\b(wallet|balance|top ?up|add money|recharge)\b/],
  ['bill', /\b(invoice|gst|bill|receipt|breakdown|last order|my order|previous order|charged)\b/],
  ['vehicle', /\b(which vehicle|what vehicle|capacity|how much (weight|load)|kg|kilo|fit|furniture|fridge|sofa|bed|shift\w*)\b/],
  ['fare', /\b(price|fare|cost|rate|charges?|how much|rupees|rs|kitna|entha|estimate|quote)\b/],
  ['book', /\b(book|send|new order|order now|schedule|later)\b/],
  ['goods', /\b(allowed|not allowed|banned|prohibited|can i send|liquor|alcohol|gas cylinder|cash|gold|animal|pet)\b/],
  ['outstation', /\b(outstation|other city|another city|out of (hyderabad|city)|intercity)\b/],
  ['greeting', /^(hi|hii+|hello|hey|namaste|namaskar|good (morning|afternoon|evening))\b/],
  ['thanks', /\b(thanks|thank you|thx|ok(ay)?|got it|done)\b/],
];

const VEHICLE_WORDS = [
  ['v_2w', /\b(bike|2w|two wheeler|scooter)\b/],
  ['v_mini_3w', /\b(e-?auto|electric auto|mini)\b/],
  ['v_3w', /\b(auto|3w|three wheeler)\b/],
  ['v_ace', /\b(ace|chota hathi|tata ace|small truck)\b/],
  ['v_pickup_8ft', /\b(8 ?ft|pickup 8)\b/],
  ['v_pickup_9ft', /\b(9 ?ft|pickup 9|pickup)\b/],
  ['v_14ft', /\b(14 ?ft)\b/],
  ['v_17ft', /\b(17 ?ft|big truck|large truck|truck)\b/],
];

const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const short = (address) => String(address || '').split(',')[0].trim() || 'the address';
const shortId = (id) => String(id || '');
/** A ticket id people can read out: TICK_1a2b…9f → 9F3C2A. */
const ticketRef = (id) => String(id || '').replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
const when = (iso) => {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

function detectIntent(q) {
  for (const [name, re] of INTENTS) if (re.test(q)) return name;
  return null;
}

function vehicleIn(q) {
  for (const [id, re] of VEHICLE_WORDS) if (re.test(q)) return id;
  return null;
}

function kmIn(q) {
  const m = q.match(/(\d+(?:\.\d+)?)\s*(km|kms|kilomet\w*)\b/);
  return m ? Math.min(300, Number(m[1])) : null;
}

function kgIn(q) {
  const m = q.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilo\w*)\b/);
  if (m) return Number(m[1]);
  const t = q.match(/(\d+(?:\.\d+)?)\s*(ton|tons|tonne)\b/);
  return t ? Number(t[1]) * 1000 : null;
}

function fareFor(vehicle, km) {
  try {
    return computeVehicleFare(vehicle, { distanceKm: km, durationMin: Math.round(km * 3 + 5) }).totalFare;
  } catch (_) {
    return null;
  }
}

function suggestionsFor(active) {
  if (active.length) return ['Where is my driver?', 'Show my codes', 'Can I cancel?', 'Talk to a person'];
  return ['Price for 10 km', 'Which vehicle for 200 kg?', 'My last bill', 'Wallet balance', 'Talk to a person'];
}

/**
 * Answer one message.
 *   query    what the customer typed
 *   user     { id, name, phone, role }
 *   trips    this customer's orders (any order)
 *   vehicles the vehicle list (db.getVehicles())
 *   wallet   { balance, ... } or null
 *   openTickets this customer's unresolved tickets
 *   tripId   the order the chat was opened from, if any
 * Returns { reply, intent, actions, suggestions, ticket: { category, subject, tripId } | null, escalated }.
 */
function answer({ query, user = {}, trips = [], vehicles = [], wallet = null, openTickets = [], tripId = null, now = Date.now() }) {
  const q = String(query || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const name = String(user.name || '').trim().split(/\s+/)[0] || '';
  const mine = [...trips].filter(Boolean).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const active = mine.filter((t) => ACTIVE.has(t.status));
  const focus = (tripId && mine.find((t) => t.id === tripId)) || active[0] || null;
  const lastDone = mine.find((t) => DONE.has(t.status)) || null;
  const latest = focus || mine[0] || null;
  const intent = detectIntent(q) || (kmIn(q) ? 'fare' : kgIn(q) ? 'vehicle' : null);

  const actions = [];
  const track = (t, label = 'Track live') => actions.push({ type: 'open_tracking', label, tripId: t.id });
  let ticket = null;
  let reply;

  const tripLine = (t) => {
    const v = t.vehicleName ? `${t.vehicleName} ` : '';
    return `Your ${v}order ${shortId(t.id)} (${short(t.pickupAddress)} → ${short(t.dropAddress)}) ${STATUS_WORDS[t.status] || `is ${String(t.status).toLowerCase().replace(/_/g, ' ')}`}.`;
  };
  const driverLine = (t) => {
    const d = t.driver || {};
    if (!ASSIGNED.has(t.status) || !d.name) return '';
    return ` Driver: ${d.name}${d.vehicleNumber ? `, ${d.vehicleNumber}` : ''}.`;
  };
  const addDriverButtons = (t) => {
    const d = t.driver || {};
    if (!ASSIGNED.has(t.status)) return;
    if (d.phone) actions.push({ type: 'call', label: 'Call driver', phone: String(d.phone) });
    actions.push({ type: 'message_driver', label: 'Message driver', tripId: t.id });
  };
  // A ticket once per problem and order: a second ask points at the open one.
  const raise = (category, subject, t) => {
    const already = openTickets.find((x) => x.issueCategory === category && (x.tripId || null) === (t ? t.id : null));
    if (already) return { existing: already };
    ticket = { category, subject: subject.slice(0, 200), tripId: t ? t.id : null };
    return null;
  };

  switch (intent) {
    case 'emergency': {
      reply = 'If anyone is in danger, call 112 now. Then tell us here what happened and we will call you straight away.';
      actions.push({ type: 'call', label: 'Call 112', phone: '112' });
      actions.push({ type: 'call_back', label: 'Call me back', tripId: latest ? latest.id : null });
      const existing = raise('Safety', `Safety concern: ${query}`, latest);
      if (existing) reply += ` Your safety request #${ticketRef(existing.existing.id)} is already with the team.`;
      break;
    }
    case 'human': {
      reply = 'You can talk to our team: tap "Call me back" and someone will call you on your registered number, or write to support and get the reply in the app.';
      actions.push({ type: 'call_back', label: 'Call me back', tripId: latest ? latest.id : null });
      actions.push({ type: 'open_support', label: 'Write to support' });
      break;
    }
    case 'refund': {
      const t = (tripId && mine.find((x) => x.id === tripId)) || mine.find((x) => x.status === 'CANCELLED' || x.status === 'FAILED') || lastDone || latest;
      if (!t) {
        // No order to tie it to (money may have left the wallet anyway): the team still looks at it.
        const existing = raise('Refund request', `Refund asked: ${query}`, null);
        reply = existing
          ? `Your refund request is already open (#${ticketRef(existing.existing.id)}). Our team will reply in Help & support.`
          : 'I could not find an order on your account, so I have sent your refund request to our team to check your payments. They will reply in Help & support.';
        actions.push({ type: 'open_support', label: 'See my requests' });
        break;
      }
      const existing = raise('Refund request', `Refund asked for order ${t.id}: ${query}`, t);
      reply = existing
        ? `Your refund request for order ${shortId(t.id)} is already open (#${ticketRef(existing.existing.id)}). Our team will reply in Help & support.`
        : `I have sent a refund request for order ${shortId(t.id)} (${rupees(t.totalFare)}, ${STATUS_WORDS[t.status] || t.status}). Our team checks the order and replies in Help & support. Approved refunds go back to your Vaayu wallet.`;
      actions.push({ type: 'open_support', label: 'See my requests' });
      break;
    }
    case 'damage':
    case 'driver_issue': {
      const t = focus || lastDone || latest;
      const category = intent === 'damage' ? 'Goods damaged or missing' : 'Driver behaviour';
      const existing = raise(category, `${category}${t ? ` on order ${t.id}` : ''}: ${query}`, t);
      reply = existing
        ? `This is already with our team (request #${ticketRef(existing.existing.id)}). We will reply in Help & support.`
        : `Sorry about that. I have reported it to our team${t ? ` for order ${shortId(t.id)}` : ''}. They will look into it and get back to you. If you want to talk now, tap "Call me back".`;
      if (intent === 'driver_issue') reply += ' Never pay the driver more than the fare shown in the app.';
      actions.push({ type: 'call_back', label: 'Call me back', tripId: t ? t.id : null });
      if (t && ACTIVE.has(t.status)) track(t);
      break;
    }
    case 'late': {
      if (!focus) {
        reply = 'You have no delivery on the way right now.' + (lastDone ? ` Your last order ${shortId(lastDone.id)} was delivered ${when(lastDone.updatedAt || lastDone.createdAt)}.` : '');
        break;
      }
      reply = tripLine(focus) + driverLine(focus);
      const quote = orderPolicy.customerCancellationQuote(focus, { now });
      if (orderPolicy.driverIsLate(focus, now)) reply += ' The driver is running late, so you can cancel for free if you want to.';
      else if (quote.allowed && quote.free) reply += ` If you no longer want it: ${quote.why}`;
      track(focus);
      addDriverButtons(focus);
      break;
    }
    case 'code': {
      if (!focus) {
        reply = 'Codes are made for each order. You have no order on right now; you get a pickup code and a delivery code as soon as you book.';
        break;
      }
      const parts = [];
      if (focus.pickupOtp && !['PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF'].includes(focus.status)) parts.push(`Pickup code: ${focus.pickupOtp} (give it to the driver when the goods are loaded)`);
      if (focus.deliveryOtp) parts.push(`Delivery code: ${focus.deliveryOtp} (the receiver gives it at the door${focus.receiverPhone ? '; we have also sent it to them' : ''})`);
      reply = parts.length ? `For order ${shortId(focus.id)}:\n${parts.join('\n')}\nNever share these codes on a call.` : `The codes for order ${shortId(focus.id)} are shown on the tracking screen.`;
      track(focus, 'Open order');
      break;
    }
    case 'cancel': {
      if (!focus) {
        const rule = orderPolicy.customerCancelRule('v_ace');
        const freeLine = orderPolicy.customerCancellationQuote({ status: 'DRIVER_ACCEPTED', milestones: { DRIVER_ACCEPTED: new Date(now).toISOString() } }, { now }).why;
        reply = `You have no order to cancel right now. How cancelling works: free until a driver accepts. ${freeLine} After that there is a small charge (for a Tata Ace ₹${rule.baseRupees} plus ₹${rule.perKm}/km the driver has driven, at most ₹${rule.capRupees}). It is free if the driver is running late.`;
        break;
      }
      const quote = orderPolicy.customerCancellationQuote(focus, { now });
      reply = quote.allowed
        ? `${tripLine(focus)} ${quote.why} To cancel, open the order and tap Cancel.`
        : `${tripLine(focus)} ${quote.why}`;
      if (quote.allowed) track(focus, quote.free ? 'Cancel for free' : 'Open order to cancel');
      else actions.push({ type: 'call_back', label: 'Call me back', tripId: focus.id });
      break;
    }
    case 'track': {
      if (!active.length) {
        reply = 'You have no delivery on the way right now.';
        if (mine[0]) reply += ` Your last order ${shortId(mine[0].id)} ${STATUS_WORDS[mine[0].status] || mine[0].status}${mine[0].updatedAt || mine[0].createdAt ? ` (${when(mine[0].updatedAt || mine[0].createdAt)})` : ''}.`;
        actions.push({ type: 'open_orders', label: 'My orders' });
        break;
      }
      const list = focus ? [focus, ...active.filter((t) => t !== focus)] : active;
      reply = list.slice(0, 3).map((t) => tripLine(t) + driverLine(t)).join('\n');
      if (active.length > 3) reply += `\nAnd ${active.length - 3} more in My orders.`;
      track(list[0]);
      addDriverButtons(list[0]);
      break;
    }
    case 'wallet': {
      if (!wallet) {
        reply = 'I could not read your wallet just now. Open Wallet to see your balance.';
      } else {
        reply = `Your wallet balance is ${rupees(wallet.balance)}.`;
        const last = (wallet.transactions || [])[0];
        if (last) reply += ` Last entry: ${last.description || last.type || 'payment'} ${rupees(Math.abs(Number(last.amount) || 0))}${last.createdAt ? `, ${when(last.createdAt)}` : ''}.`;
        if (wallet.isTestMoney) reply += ' (Test money: no real payments are taken yet.)';
      }
      actions.push({ type: 'open_wallet', label: 'Open wallet' });
      break;
    }
    case 'bill': {
      const t = (tripId && mine.find((x) => x.id === tripId)) || lastDone || mine[0];
      if (!t) { reply = 'You have no orders yet, so there is no bill to show.'; break; }
      const b = t.fareBreakdown || {};
      const lines = [];
      if (b.driverFare !== undefined) lines.push(`Trip fare ${rupees(b.driverFare)}`);
      if (b.helperFee) lines.push(`Helper ${rupees(b.helperFee)}`);
      if (b.waitingFee) lines.push(`Waiting ${rupees(b.waitingFee)}`);
      if (b.platformFee !== undefined) lines.push(`Platform fee ${rupees(b.platformFee)}`);
      const gst = (Number(b.fareGst) || 0) + (Number(b.platformFeeGst) || 0);
      if (gst) lines.push(`GST ${rupees(gst)}`);
      reply = `Order ${shortId(t.id)}, ${when(t.createdAt)}: ${short(t.pickupAddress)} → ${short(t.dropAddress)}${t.vehicleName ? `, ${t.vehicleName}` : ''}.\n${lines.length ? `${lines.join(' · ')}\n` : ''}Total ${rupees(t.totalFare)}. Tolls, if any, are paid on the way and are not in this bill.`;
      actions.push({ type: 'open_orders', label: 'All my orders' });
      break;
    }
    case 'vehicle': {
      const kg = kgIn(q);
      const sorted = [...vehicles].sort((a, b) => (Number(a.capacityKg) || 0) - (Number(b.capacityKg) || 0));
      if (kg) {
        const fit = sorted.find((v) => (Number(v.capacityKg) || 0) >= kg);
        reply = fit
          ? `For ${kg} kg, the smallest vehicle that takes it is ${fit.name} (up to ${fit.capacityKg} kg${fit.dimensions ? `, ${fit.dimensions}` : ''}).`
          : `${kg} kg is more than our biggest vehicle takes. Split it into two bookings, or tap "Call me back" and we will plan it with you.`;
        if (!fit) actions.push({ type: 'call_back', label: 'Call me back' });
      } else if (/\bshift\w*|house|home|flat|office|furniture|fridge|sofa|bed\b/.test(q)) {
        reply = 'For moving a home or office, use House shifting: a 14 ft truck with one helper to load and unload. For a few pieces of furniture, a Tata Ace is usually enough.';
        actions.push({ type: 'book', label: 'Book house shifting', start: 'houseShifting' });
      } else {
        reply = 'Our vehicles, smallest first:\n' + sorted.map((v) => `${v.icon || ''} ${v.name}: up to ${v.capacityKg} kg`).join('\n');
      }
      actions.push({ type: 'book', label: 'Book now', start: 'drop' });
      break;
    }
    case 'fare': {
      const km = kmIn(q);
      const only = vehicleIn(q);
      const list = vehicles.filter((v) => !only || v.id === only);
      if (km) {
        const rows = list.map((v) => [v, fareFor(v, km)]).filter(([, f]) => f);
        reply = `About ${km} km, with GST, at today's rates:\n` + rows.map(([v, f]) => `${v.icon || ''} ${v.name}: ${rupees(f)}`).join('\n') + '\nThe exact price shows when you choose pickup and drop; it can be a little higher at peak time or in rain.';
      } else {
        const rows = list.map((v) => [v, fareFor(v, 3), fareFor(v, 10)]).filter(([, a, b]) => a && b);
        reply = 'Prices with GST at today\'s rates (3 km · 10 km):\n' + rows.map(([v, a, b]) => `${v.icon || ''} ${v.name}: ${rupees(a)} · ${rupees(b)}`).join('\n') + '\nAsk "price for 15 km" for another distance. Tolls are not included.';
      }
      actions.push({ type: 'book', label: 'Get exact price', start: 'drop' });
      break;
    }
    case 'book': {
      reply = 'Tap "Book now", choose pickup and drop, then the vehicle. You see the exact price before you book. To book for later, use "Book later" and pick a day and time.';
      actions.push({ type: 'book', label: 'Book now', start: 'drop' });
      actions.push({ type: 'book', label: 'Book later', start: 'later' });
      break;
    }
    case 'goods': {
      reply = 'You can send parcels, documents, shop stock, furniture and household goods. Not allowed: cash, jewellery, liquor, gas cylinders, fuel, drugs, weapons, animals and anything illegal. If you are not sure about an item, ask here or tap "Call me back".';
      break;
    }
    case 'outstation': {
      reply = 'Outstation trips leave Hyderabad and are for a Tata Ace or bigger. Bikes and autos stay within the city. The price includes the driver\'s allowance and the empty ride back.';
      actions.push({ type: 'book', label: 'Book outstation', start: 'outstation' });
      break;
    }
    case 'thanks': {
      reply = `Happy to help${name ? `, ${name}` : ''}. Anything else?`;
      break;
    }
    case 'greeting':
    default: {
      if (intent === 'greeting' || !q) {
        reply = `Hi${name ? ` ${name}` : ''}. ` + (focus ? tripLine(focus) + driverLine(focus) + ' Ask me anything about it.' : 'I can tell you where your driver is, your codes, prices, cancel charges, your wallet and bills, or get our team to call you.');
        if (focus) track(focus);
      } else {
        reply = 'I did not understand that. Try one of the options below, or tap "Call me back" and our team will call you.';
        actions.push({ type: 'call_back', label: 'Call me back', tripId: latest ? latest.id : null });
      }
    }
  }

  return {
    reply,
    intent: intent || 'unknown',
    actions: actions.slice(0, 4),
    suggestions: suggestionsFor(active),
    ticket,
    escalated: Boolean(ticket),
  };
}

module.exports = { answer, detectIntent, kmIn, kgIn, ticketRef, ACTIVE };
