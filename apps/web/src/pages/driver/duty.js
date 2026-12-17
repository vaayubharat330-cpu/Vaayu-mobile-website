/* Vaayu Partner: duty, incoming offers, the live trip screen, and location sharing. */
(function () {
  'use strict';
  var VP = window.VP, h = VP.h, t = VP.t, ico = VP.ico, api = VP.api, rupees = VP.rupees;
  var ACTIVE = ['DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'PICKED_UP', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER'];

  /* ---------- Location sharing and polling (runs on every page while signed in) ---------- */
  var live = { watch: null, pingTimer: null, offerTimer: null, profileTimer: null, seen: {}, showing: null, pingBusy: false };
  function status() { return (VP.s.profile && VP.s.profile.status) || 'OFFLINE'; }
  function activeTrip() {
    var list = (VP.s.profile && VP.s.profile.activeTrips) || [];
    for (var i = 0; i < list.length; i++) if (ACTIVE.indexOf(list[i].status) >= 0) return list[i];
    return null;
  }
  VP.activeTrip = activeTrip;
  function ping() {
    var st = status(); if (st === 'OFFLINE' || !VP.pos || live.pingBusy || !VP.s.token) return Promise.resolve();
    live.pingBusy = true;
    var trip = activeTrip();
    return api('/api/telemetry/ping', { body: { driver_id: VP.s.driverId, lat: VP.pos.lat, lng: VP.pos.lng, heading: VP.pos.heading, speed: VP.pos.speed, accuracy: VP.pos.accuracy, status: trip ? 'ON_TRIP' : 'ONLINE', tripId: trip ? (trip.id || trip.orderId) : undefined, timestamp: Date.now() } }).then(function () { live.pingBusy = false; }, function () { live.pingBusy = false; });
  }
  VP.pingNow = ping;
  // How often the location goes out depends on how close the driver is to the next stop:
  // under 750 m every 5 s, up to 2.5 km every 10 s, further every 15 s (same rule as the app).
  var paceTier = 2, lastPingAt = 0, lastPingTrip = null;
  function metres(a, b, c, d) { var R = 6371000, r = Math.PI / 180, dl = (c - a) * r, dg = (d - b) * r, x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dg / 2) * Math.sin(dg / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function nextTarget(tr) {
    if (!tr) return null;
    var st = String(tr.status || '').toUpperCase();
    var pk = { lat: Number(tr.pickupLat || (tr.pickup && tr.pickup.lat)) || 0, lng: Number(tr.pickupLng || (tr.pickup && tr.pickup.lng)) || 0 };
    var dr = { lat: Number(tr.dropLat || (tr.drop && tr.drop.lat)) || 0, lng: Number(tr.dropLng || (tr.drop && tr.drop.lng)) || 0 };
    var toPickup = st === 'DRIVER_ACCEPTED' || st === 'DRIVER_ARRIVING' || st === 'DRIVER_AT_PICKUP';
    if (toPickup) return pk.lat ? pk : null;
    var open = (tr.intermediateStops || []).filter(function (x) { return !(x.status === 'DONE' || x.done === true) && Number(x.lat); });
    if (open.length) return { lat: Number(open[0].lat), lng: Number(open[0].lng) };
    return dr.lat ? dr : null;
  }
  function paceMs(m) {
    if (m === null) paceTier = 2;
    else if (paceTier === 0) { if (m > 850) paceTier = m > 2500 ? 2 : 1; }
    else if (paceTier === 1) { if (m < 750) paceTier = 0; else if (m > 2500) paceTier = 2; }
    else { if (m < 750) paceTier = 0; else if (m < 2300) paceTier = 1; }
    return [5000, 10000, 15000][paceTier];
  }
  function pingTick() {
    if (!VP.pos) return;
    var tr = activeTrip(), id = tr ? (tr.id || tr.orderId) : null, tg = nextTarget(tr);
    var m = tg ? metres(VP.pos.lat, VP.pos.lng, tg.lat, tg.lng) : null;
    var now = Date.now();
    if (id !== lastPingTrip || now - lastPingAt >= paceMs(m)) { lastPingAt = now; lastPingTrip = id; ping(); }
  }
  function startWatch() {
    if (live.watch !== null || !navigator.geolocation) return;
    try {
      live.watch = navigator.geolocation.watchPosition(function (p) {
        VP.pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed !== null && p.coords.speed !== undefined ? p.coords.speed * 3.6 : undefined };
        if (VP.onPos) VP.onPos(VP.pos);
      }, function (e) { VP.posError = e && e.code; if (VP.onPos) VP.onPos(null); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    } catch (e) {}
  }
  function pollOffers() {
    if (status() !== 'ONLINE' || live.showing || !VP.s.token) return;
    api('/api/driver/offers', { keepSession: true }).then(function (r) {
      if (!r.ok || live.showing) return;
      var offers = (r.data.offers || []).filter(function (o) { var id = o.orderId || o.id; return id && !live.seen[id]; });
      if (offers.length) showOffer(offers[0]);
    });
  }
  function pollProfile() { if (!VP.s.token) return; VP.refreshProfile().then(function () { if (VP.onProfile) VP.onProfile(); }); }
  VP.startLive = function () {
    startWatch();
    if (!live.pingTimer) live.pingTimer = setInterval(pingTick, 1000);
    if (!live.offerTimer) live.offerTimer = setInterval(pollOffers, 3000);
    if (!live.profileTimer) live.profileTimer = setInterval(pollProfile, 15000);
  };
  VP.stopLive = function () {
    ['pingTimer', 'offerTimer', 'profileTimer'].forEach(function (k) { if (live[k]) { clearInterval(live[k]); live[k] = null; } });
    if (live.watch !== null && navigator.geolocation) { try { navigator.geolocation.clearWatch(live.watch); } catch (e) {} live.watch = null; }
    live.seen = {}; live.showing = null; VP.pos = null;
  };
  VP.afterSignInHook(function () { if (VP.s.role === 'DRIVER') VP.startLive(); });

  /* ---------- Incoming offer ---------- */
  function beep() {
    try {
      try { if (localStorage.getItem('vaayu_sound') === 'off') return; } catch (e) {} var C = window.AudioContext || window.webkitAudioContext; if (!C) return; var c = new C(), o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(c.destination); o.start(); setTimeout(function () { o.stop(); c.close(); }, 450);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    } catch (e) {}
  }
  function showOffer(o) {
    var id = o.orderId || o.id; live.showing = id; live.seen[id] = true; beep();
    var expires = o.offerExpiresInMs ? Date.now() + Number(o.offerExpiresInMs) : (o.offerExpiresAt || o.expiresAt ? new Date(Number(o.offerExpiresAt || o.expiresAt) || o.offerExpiresAt || o.expiresAt).getTime() : Date.now() + 45000);
    if (!isFinite(expires)) expires = Date.now() + 45000;
    var total = Math.max(5, Math.round((expires - Date.now()) / 1000)), R = 42, C = 2 * Math.PI * R;
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 100 100');
    var bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle'), fg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    [bg, fg].forEach(function (c, i) { c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', String(R)); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '8'); c.setAttribute('stroke', i ? '#FE8006' : '#F2F5FA'); });
    fg.setAttribute('stroke-linecap', 'round'); fg.setAttribute('stroke-dasharray', String(C)); svg.append(bg, fg);
    var secs = h('div', { class: 'n' }, String(total));
    var parcel = [o.goodsCategory, o.goodsWeightKg ? t('up to {n} kg', { n: Math.round(o.goodsWeightKg) }) : null, o.isFragile ? t('fragile') : null].filter(Boolean).join(', ');
    var err = h('div', { class: 'errtext hide', role: 'alert' });
    var acceptBtn = h('button', { class: 'btn xl block', id: 'offer-accept', type: 'button' }, t('Accept order'));
    var declineBtn = h('button', { class: 'btn ghost block', id: 'offer-decline', type: 'button' }, t('Decline'));
    var earn = o.estimatedEarnings !== undefined ? o.estimatedEarnings : o.estimatedFare;
    var body = h('div', { class: 'offer' },
      h('div', { class: 'ring' }, svg, secs),
      h('div', { class: 'eyebrow' }, t('New order')),
      h('div', { class: 'huge' }, rupees(earn || 0)), h('div', { class: 'muted small' }, t('You earn (after commission and GST)')),
      h('div', { class: 'row wrap', style: { justifyContent: 'center', margin: '10px 0' } }, h('span', { class: 'pill' }, (Number(o.distanceKm) || 0).toFixed(1) + ' km'), parcel ? h('span', { class: 'pill warn' }, parcel) : null),
      h('div', { class: 'route' },
        h('div', { class: 'stop' }, h('span', { class: 'pin' }), h('div', null, h('div', { class: 'tiny muted' }, t('Pickup')), h('div', null, o.pickupAddress || '-'))),
        h('div', { class: 'stop' }, h('span', { class: 'pin drop' }), h('div', null, h('div', { class: 'tiny muted' }, t('Drop')), h('div', null, o.dropAddress || '-')))),
      err, h('div', { class: 'col' }, acceptBtn, declineBtn));
    var d = VP.dialog(null, body, { locked: true, focus: false, onClose: function () { clearInterval(tick); live.showing = null; } });
    var tick = setInterval(function () {
      var left = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
      secs.textContent = String(left); fg.setAttribute('stroke-dashoffset', String(C * (1 - left / total)));
      if (left <= 0) { d.close(); VP.toast(t('That order ran out of time.')); }
    }, 250);
    acceptBtn.addEventListener('click', function () {
      VP.busy(acceptBtn, function () {
        return api('/api/orders/accept', { body: { orderId: id, idempotencyKey: 'web-accept-' + id } }).then(function (r) {
          if (!r.ok) { err.textContent = (r.status === 403 || r.status === 409 || r.status === 410) ? t('Too late: this offer has run out or gone to another driver. New offers will show here.') : VP.errMsg(r); err.classList.remove('hide'); setTimeout(d.close, 2500); return; }
          d.close(); return VP.refreshProfile().then(function () { VP.toast(t('Order accepted'), 'ok'); VP.go('/duty'); VP.render(); });
        });
      });
    });
    declineBtn.addEventListener('click', function () {
      VP.busy(declineBtn, function () { return api('/api/dispatch/decline', { body: { orderId: id, driverId: VP.s.driverId, reason: 'Driver declined the offer' } }).then(function () { d.close(); }); });
    });
  }

  /* ---------- Duty page ---------- */
  function toggleDuty(btn) {
    var goOnline = status() === 'OFFLINE';
    return VP.busy(btn, function () {
      var body = { status: goOnline ? 'ONLINE' : 'OFFLINE' }; if (VP.pos) { body.lat = VP.pos.lat; body.lng = VP.pos.lng; }
      return api('/api/driver/update', { body: body }).then(function (r) {
        if (!r.ok) { VP.toast(VP.errMsg(r), 'bad'); return; }
        return VP.refreshProfile().then(function () { VP.render(); VP.toast(goOnline ? t('You are online. New orders will show here.') : t('You are offline.'), 'ok'); });
      });
    });
  }
  function mapView(opts) { // opts: {pickup, drop, stops, me}
    var el = h('div', { class: 'map' + (opts && opts.tall ? ' tall' : ''), id: 'map' });
    var handle = { map: null, me: null, dead: false };
    setTimeout(function () {
      if (handle.dead || !window.L || !document.body.contains(el)) return;
      var map = window.L.map(el, { zoomControl: true, attributionControl: true }).setView([VP.pos ? VP.pos.lat : 17.385, VP.pos ? VP.pos.lng : 78.4867], VP.pos ? 14 : 11);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
      handle.map = map; var pts = [];
      function dot(lat, lng, color, label) { var m = window.L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(map); if (label) m.bindTooltip(label); pts.push([lat, lng]); return m; }
      if (opts && opts.pickup && opts.pickup.lat) dot(opts.pickup.lat, opts.pickup.lng, '#082346', t('Pickup'));
      if (opts && opts.drop && opts.drop.lat) dot(opts.drop.lat, opts.drop.lng, '#FE8006', t('Drop'));
      (opts && opts.stops || []).forEach(function (s) { if (s.lat) dot(s.lat, s.lng, s.done ? '#5A6A82' : '#1B3A66', t('Stop')); });
      function meDot(p) { if (!p) return; if (handle.me) handle.me.setLatLng([p.lat, p.lng]); else { handle.me = window.L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#0B6B3A', fillOpacity: 1 }).addTo(map).bindTooltip(t('Your location')); } }
      meDot(VP.pos); if (VP.pos) pts.push([VP.pos.lat, VP.pos.lng]);
      if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 16, animate: false }); else if (pts.length === 1) map.setView(pts[0], 15);
      var prev = VP.onPos; var first = !!VP.pos;
      VP.onPos = function (p) { if (handle.dead || !document.body.contains(el)) return; meDot(p); if (p && !first && !(opts && opts.pickup)) { first = true; map.setView([p.lat, p.lng], 15, { animate: false }); } };
      VP.onLeave(function () { handle.dead = true; VP.onPos = null; try { map.off(); map.remove(); } catch (e) {} });
      setTimeout(function () { if (!handle.dead) { try { map.invalidateSize({ animate: false }); } catch (e) {} } }, 200);
    }, 0);
    return el;
  }
  VP.mapView = mapView;

  function stat(label, value) { return h('div', { class: 'stat' }, h('div', { class: 'v' }, value), h('div', { class: 'l' }, label)); }

  function dutyView() {
    var trip = activeTrip();
    if (trip) return VP.tripView(trip);
    var p = VP.s.profile || {}, st = status(), online = st === 'ONLINE';
    var locked = p.accessLocked === true;
    var power = h('button', { class: 'power' + (online ? ' on' : ''), id: 'duty-toggle', type: 'button', 'aria-pressed': online ? 'true' : 'false', disabled: locked || null, onclick: function (e) { toggleDuty(e.currentTarget); } }, ico('power'), online ? t('GO OFFLINE') : t('GO ONLINE'));
    var banners = [];
    if (locked) banners.push(h('div', { class: 'banner', id: 'access-pending' }, ico('clock'), h('div', null, h('b', null, t('Your account is being checked')), h('div', { class: 'small' }, t('You can go online once Vaayu finishes the checks. Open My application to see what is left.')), h('button', { class: 'link', type: 'button', onclick: function () { VP.go('/documents'); } }, t('Open My application')))));
    if (p.own_vehicle && p.own_vehicle.ownedByBusiness) banners.push(h('div', { class: 'banner', id: 'business-vehicle-card', 'data-key': 'business_vehicle_card' }, ico('truck'), h('div', null, h('b', null, t('This vehicle belongs to a business')), h('div', { class: 'small' }, t("Your trips are for the vehicle owner. Earnings go to the owner's Business wallet, not to you.")))));
    var gb = p.own_vehicle && p.own_vehicle.goToBase;
    if (gb) banners.push(h('div', { class: 'banner' }, ico('navigation'), h('div', null, h('b', null, t('Head back to your work place first')), h('div', { class: 'small' }, (gb.label ? gb.label + ' · ' : '') + (gb.distanceKm !== undefined ? Number(gb.distanceKm).toFixed(1) + ' km' : '') + (gb.by ? ' · ' + t('by') + ' ' + VP.when(gb.by) : '')))));
    var hero = VP.card('navy', h('div', { class: 'duty-hero' },
      h('div', { class: 'col' }, h('div', { class: 'eyebrow' }, t('Today')), h('h1', { style: { color: '#fff' } }, online ? t('You are online') : t('You are offline')),
        h('p', { class: 'muted' }, online ? t('Stay on this page. A new order pops up here with a sound.') : t('Go online to start getting orders.')),
        h('div', { class: 'grid three', style: { marginTop: '8px' } }, stat(t('Earned today'), rupees(p.today_earnings || 0)), stat(t('Trips today'), String(p.today_trips || 0)), stat(t('Rating'), p.rating ? Number(p.rating).toFixed(1) : '-'))),
      power));
    var where = VP.card(null, h('div', { class: 'row' }, h('h2', { class: 'grow' }, online ? t('Waiting for orders') : t('Your location')), online ? h('span', { class: 'row small' }, h('i', { class: 'livedot' }), t('Live location on')) : null),
      VP.posError ? h('p', { class: 'small muted' }, t('Location is off. Allow location in your browser so Vaayu can send orders near you.')) : null, h('div', { class: 'sp' }), mapView({ tall: false }));
    var tips = VP.card(null, h('h2', null, t('Tips for a good day')), h('div', { class: 'sp' }),
      h('div', { class: 'list' }, VP.item({ icon: 'shield', tone: 'cloud', title: t('Keep this page open while online'), sub: t('Orders reach you only while the page is open and you are online.') }),
        VP.item({ icon: 'pin', tone: 'cloud', title: t('Allow location'), sub: t('Pickup and drop checks use your live location.') }),
        VP.item({ icon: 'phone', tone: 'cloud', title: t('Need help?'), sub: t('Open Help for support and call-back.'), onclick: function () { VP.go('/help'); } })));
    return h('div', { class: 'col' }, banners, h('div', { class: 'grid two' }, h('div', { class: 'col' }, hero, tips), where));
  }

  /* ---------- The live trip ---------- */
  var STEPS = [['DRIVER_ACCEPTED', 'Offer Accepted'], ['DRIVER_ARRIVING', 'Arriving to Pickup'], ['DRIVER_AT_PICKUP', 'At Pickup Location'], ['PICKUP_CONFIRMED', 'Pickup Verified'], ['IN_TRANSIT', 'Trip in Transit'], ['DRIVER_AT_DROPOFF', 'At Destination'], ['DELIVERED', 'Trip completed']];
  var RETURN_REASONS = [['RECEIVER_NOT_AVAILABLE', 'Receiver not available'], ['RECEIVER_REFUSED', 'Receiver refused the parcel'], ['WRONG_ADDRESS', 'Address is wrong or cannot be reached']];
  var CANCEL_REASONS = [['VEHICLE_BREAKDOWN', 'Vehicle broke down', 'No penalty. The order goes to another driver.'], ['ACCIDENT_OR_EMERGENCY', 'Accident or emergency', 'No penalty. The order goes to another driver.'], ['UNSAFE_LOCATION', 'Pickup location feels unsafe', 'No penalty. The order goes to another driver.'], ['SENDER_NOT_AVAILABLE', 'Sender not available', 'Only after the full free waiting time at pickup. The customer pays the cancellation fee.'], ['PROHIBITED_OR_OVERSIZED_GOODS', 'Goods are prohibited or too big', 'The customer pays the cancellation fee.'], ['OTHER', 'Other reason', 'A cancellation penalty is deducted from your earnings.']];
  function norm(s) { return s === 'PICKED_UP' ? 'IN_TRANSIT' : s; }
  function hint(s) {
    return { DRIVER_ACCEPTED: 'Start the trip when you leave for the pickup.', DRIVER_ARRIVING: 'Tap Arrived when you reach the pickup point.', DRIVER_AT_PICKUP: 'Ask the sender for the pickup code.', PICKUP_CONFIRMED: 'Start the trip to the drop.', IN_TRANSIT: 'Tap Arrived when you reach the drop.', DRIVER_AT_DROPOFF: 'Ask the receiver for the delivery code.', RETURNING_TO_SENDER: 'Give the parcel back and ask the sender for their 4-digit pickup code.' }[s] || '';
  }
  function tripId(tr) { return tr.id || tr.orderId || tr.tripId; }
  function act(tr, action, extra) {
    var body = { orderId: tripId(tr), idempotencyKey: 'web-' + action + '-' + tripId(tr) + '-' + (tr.statusVersion || tr.version || Date.now()) };
    Object.keys(extra || {}).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== null) body[k] = extra[k]; });
    var arrive = action === 'arrived-pickup' || action === 'arrived-dropoff';
    return (arrive ? VP.pingNow() : Promise.resolve()).then(function () { return api('/api/orders/' + action, { body: body, idem: body.idempotencyKey }); }).then(function (r) {
      if (r.ok) return VP.refreshProfile().then(function () { return r; });
      var e = r.data && r.data.error, code = e && e.code;
      if (code === 'OTP_VERIFICATION_FAILED') r.msg = action === 'complete' ? t('Wrong delivery code. Ask the receiver to read it again from their Vaayu app or SMS.') : t('Wrong pickup code. Ask the sender to read it again from their Vaayu app.');
      else r.msg = VP.errMsg(r); return r;
    });
  }
  function codeDialog(title, sub, label, onSubmit) {
    var input = h('input', { class: 'input', id: 'code-input', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', 'aria-label': title, placeholder: '••••' });
    var err = h('div', { class: 'errtext hide', role: 'alert' });
    var btn = h('button', { class: 'btn block', id: 'code-submit', type: 'button' }, label);
    var d = VP.dialog(title, h('div', { class: 'col' }, h('p', { class: 'muted' }, sub), input, err, btn));
    function go() { var v = input.value.replace(/\D/g, ''); if (v.length < 4) { err.textContent = t('Enter the 4-digit code.'); err.classList.remove('hide'); return; } VP.busy(btn, function () { return onSubmit(v).then(function (res) { if (res && res.ok) d.close(); else { err.textContent = (res && res.msg) || t('Something went wrong. Please try again.'); err.classList.remove('hide'); } }); }); }
    btn.addEventListener('click', go); input.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    return d;
  }
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var rd = new FileReader(); rd.onerror = reject; rd.onload = function () {
        var img = new Image(); img.onerror = reject; img.onload = function () {
          var max = 1280, sc = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/jpeg', 0.72));
        }; img.src = rd.result;
      }; rd.readAsDataURL(file);
    });
  }
  VP.shrinkPhoto = shrinkPhoto;
  function completeFlow(tr) {
    var nameIn = h('input', { class: 'input', id: 'recv-name', placeholder: t('Who received it? (optional)'), maxlength: '60' });
    var fileIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'hide', id: 'pod-file' });
    var prev = h('img', { alt: '', class: 'hide' }), slotText = h('div', { class: 'grow' }, h('b', null, t('Photo of the delivered parcel')), h('div', { class: 'small muted' }, t('Optional, but it protects you if the receiver says it did not arrive.')));
    var slot = h('div', { class: 'photo-slot', id: 'pod-slot' }, prev, slotText, h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { fileIn.click(); } }, ico('camera', 'sm'), t('Take photo')));
    var photo = null, err = h('div', { class: 'errtext hide', role: 'alert' });
    fileIn.addEventListener('change', function () { var f = fileIn.files && fileIn.files[0]; if (!f) return; shrinkPhoto(f).then(function (uri) { photo = uri; prev.src = uri; prev.classList.remove('hide'); slot.classList.add('done'); }, function () { err.textContent = t('That photo could not be read.'); err.classList.remove('hide'); }); });
    var next = h('button', { class: 'btn block', id: 'pod-continue', type: 'button' }, t('Continue to delivery code'));
    var d = VP.dialog(t('Proof of delivery'), h('div', { class: 'col' }, nameIn, fileIn, slot, err, next, h('button', { class: 'link', id: 'pod-skip', type: 'button', onclick: function () { photo = null; nameIn.value = ''; next.click(); } }, t('Skip'))));
    next.addEventListener('click', function () {
      VP.busy(next, function () {
        var up = photo ? api('/api/trip/proof-photo', { body: { trip_id: tripId(tr), image_data: photo } }) : Promise.resolve(null);
        return up.then(function (u) {
          if (u && !u.ok) { err.textContent = VP.errMsg(u, t('The delivery photo could not be uploaded. Try again, or continue without it.')); err.classList.remove('hide'); return; }
          var proof = {}; if (nameIn.value.trim()) proof.receiverName = nameIn.value.trim(); if (u && u.data.proofPhotoRef) proof.podPhotoUrl = u.data.proofPhotoRef;
          d.close();
          codeDialog(t('Delivery code'), t('Ask the receiver for the 4-digit delivery code sent to their phone.'), t('Confirm delivery'), function (otp) {
            return act(tr, 'complete', { otp: otp, proof: Object.keys(proof).length ? proof : undefined }).then(function (r) { if (r.ok) { VP.toast(t('Trip completed'), 'ok'); afterTrip(tr); } return r; });
          });
        });
      });
    });
  }
  function afterTrip(tr) {
    VP.refreshProfile().then(function () {
      var earned = tr.driverEarnings;
      var tags = ['Polite', 'Ready at pickup', 'Parcel packed well', 'Hard to reach', 'Wrong address', 'Rude'], pick = {}, stars = 0;
      var starRow = h('div', { class: 'row', id: 'stars' }); var note = h('textarea', { class: 'textarea', maxlength: '300', placeholder: t('Anything else you want to tell us? (optional)') });
      function paint() { starRow.replaceChildren(); [1, 2, 3, 4, 5].forEach(function (n) { var b = h('button', { class: 'x', type: 'button', 'aria-label': n + ' ' + t('stars'), 'data-star': String(n), onclick: function () { stars = n; paint(); } }, ico('star')); if (n <= stars) { b.style.background = '#FE8006'; } starRow.appendChild(b); }); }
      paint();
      var chipRow = h('div', { class: 'chips' }, tags.map(function (g) { var c = h('button', { class: 'chip', type: 'button', onclick: function () { pick[g] = !pick[g]; c.classList.toggle('on', pick[g]); } }, t(g)); return c; }));
      var send = h('button', { class: 'btn block', id: 'rate-send', type: 'button' }, t('Send rating'));
      var d = VP.dialog(t('Trip complete'), h('div', { class: 'col' }, earned ? h('div', { class: 'card ok' }, h('div', { class: 'eyebrow' }, t('Added to your earnings')), h('div', { class: 'big' }, rupees(earned))) : null,
        h('p', { class: 'muted' }, t('How was the customer?')), starRow, chipRow, note, send, h('button', { class: 'link', id: 'rate-skip', type: 'button', onclick: function () { d.close(); } }, t('Back to duty'))), { onClose: function () { VP.go('/duty'); VP.render(); } });
      send.addEventListener('click', function () { if (!stars) { VP.toast(t('Tap a star first.'), 'bad'); return; } VP.busy(send, function () { return api('/api/feedback/submit', { body: { driver_id: VP.s.driverId, trip_id: tripId(tr), rating: stars, tags: Object.keys(pick).filter(function (k) { return pick[k]; }), notes: note.value.trim() }, idem: 'rate-' + tripId(tr) }).then(function (r) { if (r.ok) VP.toast(t('Thanks, you rated this customer.'), 'ok'); d.close(); }); }); });
    });
  }
  function cancelFlow(tr) {
    var sel = null; var note = h('div', { class: 'small muted' }); var err = h('div', { class: 'errtext hide', role: 'alert' });
    var ok = h('button', { class: 'btn danger block', id: 'cancel-confirm', type: 'button', disabled: true }, t('Cancel order'));
    var list = h('div', { class: 'list' }, CANCEL_REASONS.map(function (r) { var b = h('button', { class: 'item', type: 'button', 'data-reason': r[0], onclick: function () { sel = r[0]; note.textContent = t(r[2]); ok.disabled = false; list.querySelectorAll('button').forEach(function (x) { x.style.background = x === b ? '#F2F5FA' : ''; }); } }, h('span', { class: 'grow' }, t(r[1]))); return b; }));
    var d = VP.dialog(t('Cancel this order?'), h('div', { class: 'col' }, list, note, err, ok));
    ok.addEventListener('click', function () { VP.busy(ok, function () { return api('/api/orders/driver-cancel', { body: { orderId: tripId(tr), reasonCode: sel } }).then(function (r) { if (!r.ok) { err.textContent = VP.errMsg(r); err.classList.remove('hide'); return; } d.close(); VP.toast(t('Order cancelled. You are back online.')); VP.refreshProfile().then(function () { VP.go('/duty'); VP.render(); }); }); }); });
  }
  function returnFlow(tr) {
    var d = VP.dialog(t("Why can't you deliver?"), h('div', { class: 'col' }, h('p', { class: 'muted' }, t('Call the receiver first. The parcel goes back to the sender, who pays a return charge.')),
      h('div', { class: 'list' }, RETURN_REASONS.map(function (r) { return h('button', { class: 'item', type: 'button', 'data-return': r[0], onclick: function (e) { VP.busy(e.currentTarget, function () { return act(tr, 'return-to-sender', { reasonCode: r[0] }).then(function (res) { if (res.ok) { d.close(); VP.render(); } else VP.toast(res.msg, 'bad'); }); }); } }, h('span', { class: 'grow' }, t(r[1]))); }))));
  }
  function sosFlow(tr) {
    VP.confirm(t('SOS Emergency Alert'), t('This tells the Vaayu operations team you need help. For police call 112, for an ambulance call 108.'), { ok: t('Send SOS'), danger: true, cancel: t('Cancel') }).then(function (yes) {
      if (!yes) return; VP.where().then(function (pos) { api('/api/safety/sos-trigger', { body: { trip_id: tripId(tr), lat: pos ? pos.lat : undefined, lng: pos ? pos.lng : undefined } }).then(function (r) { VP.toast(r.ok ? (r.data.message || t('SOS sent to the Vaayu operations team.')) : t('SOS could not be sent. Call 112 for police or 108 for an ambulance.'), r.ok ? 'ok' : 'bad'); }); });
    });
  }
  function navLink(label, lat, lng) {
    if (!lat && !lng) return null;
    return h('a', { class: 'btn ghost sm', href: 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + lat + ',' + lng, target: '_blank', rel: 'noopener noreferrer' }, ico('navigation', 'sm'), label);
  }
  function tripView(tr) {
    var s = norm(tr.status), P = { address: tr.pickupAddress || (tr.pickup && tr.pickup.address), lat: Number(tr.pickupLat || (tr.pickup && tr.pickup.lat)) || 0, lng: Number(tr.pickupLng || (tr.pickup && tr.pickup.lng)) || 0 };
    var D = { address: tr.dropAddress || (tr.drop && tr.drop.address), lat: Number(tr.dropLat || (tr.drop && tr.drop.lat)) || 0, lng: Number(tr.dropLng || (tr.drop && tr.drop.lng)) || 0 };
    var stops = (tr.intermediateStops || []).map(function (x) { return { id: x.id, address: x.address, lat: Number(x.lat), lng: Number(x.lng), done: x.status === 'DONE' || x.done === true, type: x.type }; });
    var pending = stops.filter(function (x) { return !x.done; });
    var idx = STEPS.map(function (x) { return x[0]; }).indexOf(s);
    var primary = null, err = h('div', { class: 'errtext hide', role: 'alert' });
    function run(btn, action, extra) { return VP.busy(btn, function () { return act(tr, action, extra).then(function (r) { if (!r.ok) { err.textContent = r.msg; err.classList.remove('hide'); VP.toast(r.msg, 'bad'); } else { err.classList.add('hide'); VP.render(); } }); }); }
    function mk(label, id, fn) { var b = h('button', { class: 'btn xl block', id: id, type: 'button' }, label); b.addEventListener('click', function () { fn(b); }); return b; }
    if (s === 'DRIVER_ACCEPTED') primary = mk(t('START TRIP TO PICKUP'), 'btn-start-arriving', function (b) { run(b, 'start-arriving'); });
    else if (s === 'DRIVER_ARRIVING') primary = mk(t('ARRIVED AT PICKUP POINT'), 'btn-arrived-pickup', function (b) { run(b, 'arrived-pickup'); });
    else if (s === 'DRIVER_AT_PICKUP') primary = mk(t('ENTER PICKUP CODE'), 'btn-pickup-code', function () { codeDialog(t('Pickup code'), t('Ask the sender for the 4-digit pickup code shown in their Vaayu app.'), t('Confirm pickup'), function (otp) { return act(tr, 'confirm-pickup', { otp: otp }).then(function (r) { if (r.ok) VP.render(); return r; }); }); });
    else if (s === 'PICKUP_CONFIRMED') primary = mk(t('START TRANSIT TO DESTINATION'), 'btn-start-transit', function (b) { run(b, 'start-transit'); });
    else if (s === 'IN_TRANSIT') primary = mk(t('ARRIVED AT DESTINATION'), 'btn-arrived-dropoff', function (b) { run(b, 'arrived-dropoff'); });
    else if (s === 'DRIVER_AT_DROPOFF') primary = mk(t('COMPLETE TRIP & SETTLE'), 'btn-complete', function () { completeFlow(tr); });
    else if (s === 'RETURNING_TO_SENDER') primary = mk(t("ENTER SENDER'S CODE"), 'btn-returned', function () { codeDialog(t('Pickup code'), t('Give the parcel back and ask the sender for their 4-digit pickup code.'), t('Confirm return'), function (otp) { return act(tr, 'returned', { otp: otp }).then(function (r) { if (r.ok) { VP.toast(t('Parcel returned to the sender'), 'ok'); VP.go('/duty'); VP.render(); } return r; }); }); });
    var stepList = h('div', { class: 'steps' }, STEPS.map(function (x, i) { var done = i < idx, now = i === idx; return h('div', { class: 'step' + (done ? ' done' : '') + (now ? ' now' : '') }, h('span', { class: 'dot' }, done ? ico('check', 'sm') : null), h('div', null, h('div', { class: 't' }, t(x[1])), now ? h('div', { class: 's' }, t(hint(s))) : null)); }));
    var waitEl = null, arrivedAt = (tr.milestones && (s === 'DRIVER_AT_PICKUP' ? tr.milestones.DRIVER_AT_PICKUP : (s === 'DRIVER_AT_DROPOFF' ? tr.milestones.DRIVER_AT_DROPOFF : null)));
    if (arrivedAt) { waitEl = h('span', { class: 'timer', id: 'wait-timer' }); var tm = setInterval(function () { var sec = Math.max(0, Math.floor((Date.now() - new Date(arrivedAt).getTime()) / 1000)); waitEl.textContent = Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }, 1000); VP.onLeave(function () { clearInterval(tm); }); }
    var stopCards = pending.length && (s === 'IN_TRANSIT' || s === 'PICKUP_CONFIRMED') ? pending.map(function (x) { return h('div', { class: 'code-note' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, x.type === 'PICKUP' ? t('Pickup stop') : t('Drop stop')), h('div', { class: 'small' }, x.address)), navLink(t('Navigate to stop'), x.lat, x.lng)), h('div', { class: 'sp' }), h('button', { class: 'btn ghost sm', type: 'button', 'data-stop': x.id, onclick: function () { codeDialog(t('Stop code'), t('Ask the person at this stop for the 4-digit code, then confirm.'), x.type === 'PICKUP' ? t('Confirm pickup') : t('Confirm drop'), function (otp) { return act(tr, 'stop-done', { otp: otp, metadata: { stopId: x.id } }).then(function (r) { if (r.ok) VP.render(); return r; }); }); } }, t('Enter stop code'))); }) : null;
    var toDrop = s === 'IN_TRANSIT' || s === 'DRIVER_AT_DROPOFF' || s === 'PICKUP_CONFIRMED';
    var info = VP.card(null,
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, t('Your trip')), h('h2', { id: 'trip-status' }, s === 'RETURNING_TO_SENDER' ? t('Returning to sender') : t(STEPS[Math.max(0, idx)][1]))), waitEl ? h('div', { class: 'col', style: { gap: '0', textAlign: 'right' } }, h('div', { class: 'tiny muted' }, t('Waiting time')), waitEl) : null),
      h('div', { class: 'sp' }),
      h('div', { class: 'route' },
        h('div', { class: 'stop' }, h('span', { class: 'pin' }), h('div', { class: 'grow' }, h('div', { class: 'tiny muted' }, t('PICKUP POINT')), h('div', { id: 'trip-pickup' }, P.address || '-'), tr.customerName ? h('div', { class: 'small muted' }, tr.customerName) : null)),
        h('div', { class: 'stop' }, h('span', { class: 'pin drop' }), h('div', { class: 'grow' }, h('div', { class: 'tiny muted' }, t('DESTINATION DROPOFF')), h('div', { id: 'trip-drop' }, D.address || '-'), tr.receiverName ? h('div', { class: 'small muted' }, tr.receiverName) : null))),
      h('div', { class: 'row wrap' }, toDrop ? navLink(t('Navigate to drop'), D.lat, D.lng) : navLink(t('Go to the pickup'), P.lat, P.lng), (tr.customerPhone && !toDrop) ? h('a', { class: 'btn ghost sm', href: 'tel:' + tr.customerPhone }, ico('phone', 'sm'), t('Call sender')) : null, (tr.receiverPhone && toDrop) ? h('a', { class: 'btn ghost sm', href: 'tel:' + tr.receiverPhone }, ico('phone', 'sm'), t('Call receiver')) : null),
      h('div', { class: 'sp' }), h('div', { class: 'grid' }, tr.driverEarnings ? stat(t('You earn'), rupees(tr.driverEarnings)) : null, tr.totalFare ? stat(t('Order fare'), rupees(tr.totalFare)) : null, tr.goodsCategory ? stat(t('Goods'), tr.goodsCategory + (tr.goodsWeightKg ? ' · ' + tr.goodsWeightKg + ' kg' : '')) : null));
    var actions = VP.card(null, h('h3', null, t('ROUTE PROGRESSION')), h('div', { class: 'sp' }), stepList, h('div', { class: 'sp' }), stopCards ? h('div', { class: 'col' }, stopCards) : null, stopCards ? h('div', { class: 'sp' }) : null, err, primary,
      h('div', { class: 'sp' }), h('div', { class: 'row wrap' },
        (s === 'DRIVER_AT_DROPOFF') ? h('button', { class: 'btn ghost sm', id: 'btn-cannot-deliver', type: 'button', onclick: function () { returnFlow(tr); } }, t('Take the parcel back')) : null,
        (s !== 'RETURNING_TO_SENDER' && s !== 'DRIVER_AT_DROPOFF') ? h('button', { class: 'btn ghost sm', id: 'btn-cancel-order', type: 'button', onclick: function () { cancelFlow(tr); } }, t('Cannot do this order')) : null,
        h('button', { class: 'btn danger sm', id: 'btn-sos', type: 'button', onclick: function () { sosFlow(tr); } }, ico('alert', 'sm'), 'SOS')));
    var poll = setInterval(function () { api('/api/trips/' + encodeURIComponent(tripId(tr)), { keepSession: true }).then(function (r) { var st = r.ok && r.data.trip && r.data.trip.status; if (st && st !== tr.status) { VP.refreshProfile().then(function () { VP.render(); }); } }); }, 6000);
    VP.onLeave(function () { clearInterval(poll); });
    return h('div', { class: 'cockpit' }, h('div', { class: 'col' }, mapView({ pickup: P, drop: D, stops: stops, tall: true }), info), actions);
  }
  VP.tripView = tripView;

  VP.route('/duty', { title: 'Duty', nav: 'duty', view: dutyView });
  VP.onProfile = function () { VP.chipUpdate(); var m = location.hash; if ((m === '#/duty' || m === '' || m === '#') && !live.showing && document.getElementById('duty-toggle')) { var tripNow = activeTrip(); var hasCockpit = !!document.getElementById('btn-sos'); if (!!tripNow !== hasCockpit) VP.render(); } };
})();
