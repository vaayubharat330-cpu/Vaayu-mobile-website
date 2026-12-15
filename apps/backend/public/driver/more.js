/* Vaayu Partner: account, help and support, incentives, refer and earn, training videos, change vehicle, My Fleet. */
(function () {
  'use strict';
  var VP = window.VP, h = VP.h, t = VP.t, ico = VP.ico, api = VP.api, rupees = VP.rupees;
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  var VEHICLES = [['v_2w', 'Vaayu Express 2W'], ['v_3w', 'Vaayu Auto Cargo'], ['v_ace', 'Vaayu Ace'], ['v_pickup_8ft', 'Vaayu Pickup 8ft'], ['v_pickup_9ft', 'Vaayu Pickup 9ft'], ['v_14ft', 'Vaayu 14ft Truck']];
  var PLATE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
  function select(id, options, value) { var s = h('select', { class: 'select', id: id }, options.map(function (o) { return h('option', { value: o[0], selected: o[0] === value }, o[1]); })); return s; }
  function errBox() { return h('div', { class: 'errtext hide', role: 'alert' }); }
  function showErr(el, m) { el.textContent = m || ''; el.classList.toggle('hide', !m); }

  /* ---------- Account ---------- */
  function accountView() {
    var p = VP.s.profile || {}, soundOn = true; try { soundOn = localStorage.getItem('vaayu_sound') !== 'off'; } catch (e) {}
    var plate = p.vehicle_plate || p.vehicle_number;
    var top = VP.card('navy', h('div', { class: 'row' }, h('div', { class: 'avatar', style: { width: '64px', height: '64px', fontSize: '24px' } }, VP.initials(p.name)),
      h('div', { class: 'grow' }, h('h1', { style: { color: '#fff' } }, p.name || t('Partner')), h('div', { class: 'muted' }, p.phone ? '+91 ' + String(p.phone).replace(/\D/g, '').slice(-10) : '')),
      p.rating ? h('div', { class: 'stat' }, h('div', { class: 'v' }, Number(p.rating).toFixed(1) + ' ★'), h('div', { class: 'l' }, t('Rating'))) : null));
    var work = VP.card('tight', h('div', { class: 'list' },
      VP.item({ icon: 'file', title: t('My application'), sub: t('Documents and checks'), onclick: function () { VP.go('/documents'); } }),
      VP.item({ icon: 'award', title: t('Incentives'), onclick: function () { VP.go('/incentives'); } }),
      VP.item({ icon: 'gift', title: t('Refer and earn'), onclick: function () { VP.go('/refer'); } }),
      VP.item({ icon: 'video', title: t('Videos for you'), onclick: function () { VP.go('/videos'); } }),
      VP.item({ icon: 'users', title: t('My Fleet'), onclick: function () { VP.go('/fleet'); } })));
    var vehicle = VP.card('tight', h('div', { class: 'list' }, VP.item({ icon: 'truck', title: plate || t('Vehicle not added'), sub: p.vehicleName || t('Vehicle'), end: null }), VP.item({ icon: 'swap', title: t('Change vehicle or area'), onclick: function () { VP.go('/vehicle'); } })));
    var sound = h('button', { class: 'chip' + (soundOn ? ' on' : ''), id: 'sound-toggle', type: 'button', 'aria-pressed': soundOn ? 'true' : 'false', onclick: function () { soundOn = !soundOn; try { localStorage.setItem('vaayu_sound', soundOn ? 'on' : 'off'); } catch (e) {} sound.classList.toggle('on', soundOn); sound.setAttribute('aria-pressed', soundOn ? 'true' : 'false'); sound.textContent = soundOn ? t('On') : t('Off'); } }, soundOn ? t('On') : t('Off'));
    var settings = VP.card(null, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, t('App language'))), VP.langSwitch()), h('div', { class: 'sp' }), h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, t('Order alert sound'))), sound));
    var help = VP.card('tight', h('div', { class: 'list' }, VP.item({ icon: 'help', title: t('Help centre'), onclick: function () { VP.go('/help'); } })));
    var out = h('button', { class: 'btn danger block', id: 'btn-signout', type: 'button', onclick: function () { VP.confirm(t('Sign out?'), t('You will need a new code to sign in again.'), { ok: t('Sign out'), cancel: t('Stay signed in'), danger: true }).then(function (y) { if (y) VP.signOut(false); }); } }, ico('logout', 'sm'), t('Sign out'));
    return h('div', { class: 'col' }, top, h('div', { class: 'grid two' }, h('div', { class: 'col' }, VP.sect(t('Your work')), work, VP.sect(t('Vehicle')), vehicle), h('div', { class: 'col' }, VP.sect(t('App settings')), settings, VP.sect(t('Support')), help, h('div', { class: 'sp' }), out)));
  }

  /* ---------- Incentives, referral, videos ---------- */
  function incentivesView() {
    return api('/api/driver/incentives').then(function (r) {
      var offers = r.ok && Array.isArray(r.data.offers) ? r.data.offers.filter(function (o) { return o && o.title; }) : [];
      return h('div', { class: 'col' }, VP.pageHead(t('Incentives'), t('Extra rewards from Vaayu for completing trips.'), '/account'),
        offers.length ? h('div', { class: 'grid' }, offers.map(function (o) { var target = num(o.target), prog = num(o.progress), done = target > 0 && prog >= target, bar = h('i'); bar.style.width = target ? Math.min(100, Math.round(100 * prog / target)) + '%' : '0%';
          return VP.card(null, h('div', { class: 'row' }, h('h3', { class: 'grow' }, o.title), done ? h('span', { class: 'pill ok' }, t('Done')) : null), h('div', { class: 'sp' }), h('div', { class: 'progress' }, bar), h('div', { class: 'row small muted', style: { marginTop: '8px' } }, h('span', { class: 'grow' }, prog + ' / ' + target), h('b', null, rupees(o.reward)), o.endsAt ? h('span', null, t('Ends') + ' ' + VP.when(o.endsAt)) : null)); }))
          : VP.card(null, VP.empty('award', t('No incentives right now.'), t('When Vaayu has a reward for you, it shows here.'))));
    });
  }
  function referView() {
    return api('/api/driver/referral', { query: { driver_id: VP.s.driverId } }).then(function (r) {
      var d = r.data || {}, code = d.code;
      if (!r.ok || !code) return h('div', { class: 'col' }, VP.pageHead(t('Refer and earn'), null, '/account'), VP.card(null, h('div', { class: 'errtext' }, t('Could not load your referral code. Please try again.')), h('div', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onclick: function () { VP.render(); } }, t('Try again'))));
      var text = t('Drive with Vaayu Partner and earn on every delivery. When you apply, enter my code {code}.', { code: code });
      var copy = h('button', { class: 'btn', id: 'ref-copy', type: 'button', onclick: function () { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { VP.toast(t('Copied. Paste it in WhatsApp or SMS.'), 'ok'); }, function () { VP.toast(text); }); } }, ico('copy', 'sm'), t('Copy message to share'));
      var wa = h('a', { class: 'btn ghost', id: 'ref-wa', href: 'https://wa.me/?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener noreferrer' }, ico('share', 'sm'), 'WhatsApp');
      return h('div', { class: 'col' }, VP.pageHead(t('Refer and earn'), t('Invite a friend to drive with Vaayu.'), '/account'),
        h('div', { class: 'grid two' }, VP.card('navy', h('div', { class: 'eyebrow' }, t('Your code')), h('div', { class: 'huge', id: 'ref-code' }, code), h('div', { class: 'sp' }), h('div', { class: 'row wrap' }, copy, wa)),
          VP.card(null, h('div', { class: 'grid' }, h('div', { class: 'stat' }, h('div', { class: 'v' }, String(num(d.applied))), h('div', { class: 'l' }, t('Friends applied'))), h('div', { class: 'stat' }, h('div', { class: 'v' }, String(num(d.approved))), h('div', { class: 'l' }, t('Friends approved')))), h('div', { class: 'sp' }), h('p', { class: 'small muted' }, d.rewardText || t('Vaayu will tell you the reward once it is set.')))));
    });
  }
  function videosView() {
    return api('/api/driver/videos').then(function (r) {
      var vids = r.ok && Array.isArray(r.data.videos) ? r.data.videos.filter(function (v) { return v && v.title && String(v.url).indexOf('https://') === 0; }) : [];
      return h('div', { class: 'col' }, VP.pageHead(t('Videos for you'), t('Short videos to help you earn more and stay safe.'), '/account'),
        vids.length ? h('div', { class: 'grid' }, vids.map(function (v) { return VP.card(null, h('div', { class: 'row' }, h('span', { class: 'ic item', style: { width: '48px', height: '48px', background: '#FFF1E0', borderRadius: '50%', display: 'grid', placeItems: 'center' } }, ico('play')), h('div', { class: 'grow' }, h('h3', null, v.title), h('div', { class: 'small muted' }, [v.duration, v.language].filter(Boolean).join(' · ')))), h('div', { class: 'sp' }), h('a', { class: 'btn ghost sm', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, t('Watch'))); }))
          : VP.card(null, VP.empty('video', t('No videos yet.'), t('Vaayu will add training videos here.'))));
    });
  }

  /* ---------- Change vehicle or area ---------- */
  function vehicleView() {
    var type = select('vc-type', [['', t('Keep my current vehicle')]].concat(VEHICLES.map(function (v) { return [v[0], v[1]]; })), '');
    var plate = h('input', { class: 'input', id: 'vc-plate', placeholder: 'TS09EA4589', autocapitalize: 'characters', maxlength: '14' }), area = h('input', { class: 'input', id: 'vc-area', maxlength: '80' }), note = h('textarea', { class: 'textarea', id: 'vc-note', maxlength: '300' });
    var err = errBox(), send = h('button', { class: 'btn', id: 'vc-send', type: 'button' }, t('Send request'));
    send.addEventListener('click', function () {
      var pl = plate.value.replace(/\s/g, '').toUpperCase(), vt = type.value, ar = area.value.trim();
      if (!vt && !pl && !ar) return showErr(err, t('Choose a new vehicle, enter a new number plate, or a new area.'));
      if (pl && !PLATE.test(pl)) return showErr(err, t('Enter a valid vehicle number, for example TS09EA4589.'));
      showErr(err, '');
      var lines = []; if (vt) lines.push('New vehicle: ' + (VEHICLES.filter(function (v) { return v[0] === vt; })[0] || [0, vt])[1]); if (pl) lines.push('New number plate: ' + pl); if (ar) lines.push('New area: ' + ar); if (note.value.trim()) lines.push('Note: ' + note.value.trim());
      VP.busy(send, function () { return api('/api/support/tickets/create', { body: { category: 'Vehicle or documents', subject: 'Change vehicle or area', description: lines.join('\n') } }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r)); VP.toast(t('Request sent. The Vaayu team will ask for the new documents and reply under Help.'), 'ok'); VP.go('/account'); }); });
    });
    return h('div', { class: 'col' }, VP.pageHead(t('Change vehicle or area'), null, '/account'), VP.card(null, h('p', { class: 'muted' }, t('Changing your vehicle needs new documents and a check, so this sends a request to the Vaayu team. Keep using your current vehicle until they confirm.')), h('div', { class: 'sp' }),
      h('div', { class: 'grid' }, VP.field(t('New vehicle (optional)'), type, null, 'vc-type'), VP.field(t('New number plate (optional)'), plate, null, 'vc-plate'), VP.field(t('New area of work (optional)'), area, null, 'vc-area'), VP.field(t('Anything else (optional)'), note, null, 'vc-note')), h('div', { class: 'sp' }), err, send));
  }

  /* ---------- Help ---------- */
  var TOPICS = ['Problem with a trip', 'Earnings or payout', 'Customer behaviour', 'Vehicle or documents', 'Account or sign-in', 'Something else'];
  function assistantDialog() {
    var log = h('div', { class: 'col', id: 'chat-log', style: { maxHeight: '45vh', overflowY: 'auto' } }), hist = [];
    var input = h('input', { class: 'input', id: 'chat-input', placeholder: t('Type your question'), maxlength: '300' }), send = h('button', { class: 'btn', id: 'chat-send', type: 'button' }, t('Send'));
    var chipsEl = h('div', { class: 'chips' });
    function bubble(who, text) { var b = h('div', { class: 'card ' + (who === 'me' ? 'tint' : 'flat'), style: { alignSelf: who === 'me' ? 'flex-end' : 'flex-start', maxWidth: '88%', padding: '12px 16px', whiteSpace: 'pre-wrap' } }, text); log.appendChild(b); log.scrollTop = log.scrollHeight; }
    function reply(d) { bubble('bot', d.reply || t('I could not find an answer. A person from Vaayu can help.')); chipsEl.replaceChildren(); (d.suggestions || []).forEach(function (s) { chipsEl.appendChild(h('button', { class: 'chip', type: 'button', onclick: function () { input.value = s; ask(); } }, s)); }); hist.push({ from: 'bot', text: d.reply || '' }); }
    function ask() { var q = input.value.trim(); if (!q) return; input.value = ''; bubble('me', q); var tr = VP.activeTrip && VP.activeTrip(); VP.busy(send, function () { return api('/api/support/ai-chat', { body: { query: q, tripId: tr ? (tr.id || tr.orderId) : undefined, history: hist.slice(-8) } }).then(function (r) { hist.push({ from: 'me', text: q }); if (r.ok) reply(r.data); else bubble('bot', VP.errMsg(r, t('The assistant is not available right now.'))); }); }); }
    send.addEventListener('click', ask); input.addEventListener('keydown', function (e) { if (e.key === 'Enter') ask(); });
    VP.dialog(t('Ask the assistant'), h('div', { class: 'col' }, log, chipsEl, h('div', { class: 'row' }, h('div', { class: 'grow' }, input), send)), { wide: true });
    api('/api/support/assistant/start').then(function (r) { if (r.ok) reply(r.data); else bubble('bot', t('Hi! Ask me about trips, earnings, documents or your account.')); });
  }
  function ticketDialog(tk) {
    VP.dialog(tk.subject || t('Help request'), h('div', { class: 'col' }, h('div', { class: 'row wrap' }, h('span', { class: 'pill' }, tk.category), h('span', { class: 'pill ' + (String(tk.status).toUpperCase() === 'RESOLVED' ? 'ok' : 'warn') }, tk.status)), tk.description ? h('p', { style: { whiteSpace: 'pre-wrap' } }, tk.description) : null,
      (tk.replies || []).length ? h('div', { class: 'col' }, tk.replies.map(function (r) { return h('div', { class: 'code-note' }, h('div', { class: 'tiny muted' }, r.timestamp ? VP.when(r.timestamp) : ''), h('div', null, r.reply || r.text || '')); })) : h('p', { class: 'small muted' }, t('No reply yet. The Vaayu team will answer here.'))));
  }
  function helpView() {
    var topic = select('hp-topic', TOPICS.map(function (x) { return [x, t(x)]; }), TOPICS[0]), subject = h('input', { class: 'input', id: 'hp-subject', maxlength: '120' }), desc = h('textarea', { class: 'textarea', id: 'hp-desc', maxlength: '800' });
    var err = errBox(), send = h('button', { class: 'btn', id: 'hp-send', type: 'button' }, t('Send request'));
    send.addEventListener('click', function () {
      if (!subject.value.trim()) return showErr(err, t('Write a short subject.')); showErr(err, '');
      VP.busy(send, function () { return api('/api/support/tickets/create', { body: { category: topic.value, subject: subject.value.trim(), description: desc.value.trim() || undefined } }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r)); VP.toast(t('Request sent.'), 'ok'); subject.value = ''; desc.value = ''; VP.render(); }); });
    });
    var call = h('button', { class: 'btn ghost', id: 'hp-callback', type: 'button', onclick: function (e) { VP.busy(e.currentTarget, function () { return api('/api/support/callback-request', { body: { reason: 'Driver asked for a call back' } }).then(function (r) { VP.toast(r.ok ? (r.data.message || t('Request sent. Our team will call you back.')) : VP.errMsg(r), r.ok ? 'ok' : 'bad'); }); }); } }, ico('phone', 'sm'), t('Request a call back'));
    return api('/api/support/tickets').then(function (r) {
      var tickets = r.ok && Array.isArray(r.data.tickets) ? r.data.tickets : [];
      var list = tickets.length ? VP.card('tight', h('div', { class: 'list' }, tickets.map(function (tk) { return VP.item({ icon: 'headset', title: tk.subject || tk.category, sub: (tk.createdAt ? VP.when(tk.createdAt) + ' · ' : '') + tk.category, end: h('span', { class: 'pill ' + (String(tk.status).toUpperCase() === 'RESOLVED' ? 'ok' : 'warn') }, tk.status), onclick: function () { ticketDialog(tk); } }); }))) : VP.card(null, VP.empty('headset', t('No help requests yet.')));
      return h('div', { class: 'col' }, VP.pageHead(t('Help centre'), t('We are here to help you.'), '/account'),
        h('div', { class: 'grid two' }, h('div', { class: 'col' },
          VP.card('bad', h('div', { class: 'row' }, ico('alert', 'lg'), h('div', { class: 'grow' }, h('h3', null, t('In an emergency')), h('div', { class: 'small' }, t('Police 112 · Ambulance 108')))), h('div', { class: 'sp' }), h('div', { class: 'row wrap' }, h('a', { class: 'btn danger sm', href: 'tel:112' }, ico('phone', 'sm'), t('Call 112')), h('a', { class: 'btn danger sm', href: 'tel:108' }, ico('phone', 'sm'), t('Call 108')))),
          VP.card(null, h('h2', null, t('Talk to us')), h('div', { class: 'sp' }), h('div', { class: 'row wrap' }, h('button', { class: 'btn', id: 'hp-assistant', type: 'button', onclick: assistantDialog }, ico('help', 'sm'), t('Ask the assistant')), call)),
          VP.card(null, h('h2', null, t('Raise a request')), h('div', { class: 'sp' }), h('div', { class: 'col' }, VP.field(t('Topic'), topic, null, 'hp-topic'), VP.field(t('Subject'), subject, null, 'hp-subject'), VP.field(t('Details (optional)'), desc, null, 'hp-desc'), err, send))),
          h('div', { class: 'col' }, VP.sect(t('Support tickets')), list)));
    });
  }

  /* ---------- My Fleet ---------- */
  function fleetTok() { return VP.s.role === 'FLEET_OWNER' ? VP.s.token : VP.s.fleetToken; }
  function fapi(path, o) { o = o || {}; o.tok = fleetTok(); o.keepSession = true; return api(path, o); }
  function openFleet() {
    if (fleetTok()) return Promise.resolve({ ok: true });
    return api('/api/auth/switch-profile', { body: { profile: 'FLEET' }, keepSession: true }).then(function (r) { if (r.ok && r.data.token) { VP.s.fleetToken = r.data.token; return { ok: true }; } return { ok: false, notRegistered: r.data && r.data.code === 'PROFILE_NOT_REGISTERED', msg: VP.errMsg(r, t('Could not open your fleet. Please try again.')) }; });
  }
  function fleetRegister() {
    var name = h('input', { class: 'input', id: 'fr-name', maxlength: '80' }), size = h('input', { class: 'input', id: 'fr-size', inputmode: 'numeric', maxlength: '4', placeholder: '5' }), city = h('input', { class: 'input', id: 'fr-city', maxlength: '40' });
    var err = errBox(), go = h('button', { class: 'btn', id: 'fr-send', type: 'button' }, t('Register my fleet'));
    go.addEventListener('click', function () {
      if (name.value.trim().length < 2) return showErr(err, t('Enter your fleet name.')); var n = parseInt(size.value, 10); if (!(n >= 1)) return showErr(err, t('Enter how many vehicles you have.')); showErr(err, '');
      VP.busy(go, function () { return api('/api/auth/register-fleet', { body: { companyName: name.value.trim(), fleetSize: n, city: city.value.trim() || undefined }, keepSession: true }).then(function (r) { if (!r.ok || !r.data.token) return showErr(err, VP.errMsg(r, t('Could not register your fleet. Please try again.'))); VP.s.fleetToken = r.data.token; VP.render(); }); });
    });
    return h('div', { class: 'col' }, VP.pageHead(t('My Fleet'), t('Manage vehicles and drivers under one account.'), VP.s.role === 'FLEET_OWNER' ? null : '/account'), VP.card(null, h('h2', null, t('No fleet is registered to this mobile number yet.')), h('div', { class: 'sp' }), h('div', { class: 'grid' }, VP.field(t('Fleet name'), name, null, 'fr-name'), VP.field(t('Number of vehicles'), size, null, 'fr-size'), VP.field(t('City'), city, null, 'fr-city')), h('div', { class: 'sp' }), err, go));
  }
  function addDriverDialog(done) {
    var name = h('input', { class: 'input', id: 'ad-name', maxlength: '60' }), phone = h('input', { class: 'input', id: 'ad-phone', inputmode: 'numeric', maxlength: '10' }), vt = select('ad-vehicle', VEHICLES, 'v_3w'), plate = h('input', { class: 'input', id: 'ad-plate', placeholder: 'TS09EA4589', maxlength: '14' }), lic = h('input', { class: 'input', id: 'ad-lic', maxlength: '24' });
    var err = errBox(), go = h('button', { class: 'btn block', id: 'ad-send', type: 'button' }, t('Add driver')); var d;
    go.addEventListener('click', function () {
      var ph = phone.value.replace(/\D/g, '').slice(-10), pl = plate.value.replace(/\s/g, '').toUpperCase();
      if (name.value.trim().length < 2) return showErr(err, t('Enter the driver name.')); if (ph.length !== 10) return showErr(err, t('Enter a 10-digit mobile number.')); if (pl && !PLATE.test(pl)) return showErr(err, t('Enter a valid vehicle number, for example TS09EA4589.')); showErr(err, '');
      VP.busy(go, function () { return fapi('/api/fleet/add-driver', { body: { name: name.value.trim(), phone: ph, vehicle_id: vt.value, vehicle_number: pl || undefined, license_number: lic.value.trim() || undefined } }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r, t('Could not add the driver. Please try again.'))); d.close(); VP.toast(r.data.message || t('Driver added.'), 'ok'); done(); }); });
    });
    d = VP.dialog(t('Add a driver'), h('div', { class: 'col' }, h('p', { class: 'small muted' }, t('They sign in with their own number and upload documents. Vaayu approves them.')), VP.field(t('Driver name'), name, null, 'ad-name'), VP.field(t('Mobile number'), phone, null, 'ad-phone'), VP.field(t('Vehicle type'), vt, null, 'ad-vehicle'), VP.field(t('Vehicle number (optional)'), plate, null, 'ad-plate'), VP.field(t('Licence number (optional)'), lic, null, 'ad-lic'), err, go));
  }
  function assignDialog(drv, done) {
    var vt = select('as-vehicle', VEHICLES, drv.vehicleId || 'v_3w'), err = errBox(), go = h('button', { class: 'btn block', id: 'as-send', type: 'button' }, t('Save')); var d;
    go.addEventListener('click', function () { VP.busy(go, function () { return fapi('/api/fleet/assign-driver', { body: { driver_id: drv.id, vehicle_id: vt.value } }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r, t('Vehicle assignment failed. Please try again.'))); d.close(); VP.toast(r.data.message || t('Vehicle assignment saved.'), 'ok'); done(); }); }); });
    d = VP.dialog(t('Assign vehicle') + ' · ' + drv.name, h('div', { class: 'col' }, VP.field(t('Vehicle type'), vt, null, 'as-vehicle'), err, go));
  }
  function fleetView() {
    return openFleet().then(function (o) {
      if (!o.ok) return o.notRegistered ? fleetRegister() : h('div', { class: 'col' }, VP.pageHead(t('My Fleet'), null, VP.s.role === 'FLEET_OWNER' ? null : '/account'), VP.card(null, h('div', { class: 'errtext' }, o.msg)));
      return Promise.all([fapi('/api/fleet/profile'), fapi('/api/fleet/summary'), fapi('/api/fleet/drivers')]).then(function (rs) {
        var blocked = rs.filter(function (r) { return r.data && r.data.error && r.data.error.code === 'FLEET_NOT_APPROVED'; })[0];
        if (blocked) return h('div', { class: 'col' }, VP.pageHead(t('My Fleet'), null, VP.s.role === 'FLEET_OWNER' ? null : '/account'), VP.card('tint', h('div', { class: 'row' }, ico('clock', 'lg'), h('div', null, h('h3', null, t('Your fleet is waiting for approval')), h('div', { class: 'small' }, blocked.data.error.message || '')))));
        if (rs.some(function (r) { return !r.ok; })) return h('div', { class: 'col' }, VP.pageHead(t('My Fleet')), VP.card(null, h('div', { class: 'errtext' }, VP.errMsg(rs.filter(function (r) { return !r.ok; })[0], t('Could not load your fleet. Please try again.'))), h('div', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onclick: function () { VP.render(); } }, t('Try again'))));
        var owner = rs[0].data.fleetOwner || {}, sm = rs[1].data.summary || {}, drivers = rs[2].data.drivers || [];
        function st(l, v) { return h('div', { class: 'stat' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l)); }
        var verified = String(owner.verificationStatus || '').toUpperCase() === 'VERIFIED';
        var list = drivers.length ? VP.card('tight', h('div', { class: 'list' }, drivers.map(function (dr) { var on = String(dr.status).toUpperCase() === 'ONLINE', kyc = ['APPROVED', 'VERIFIED'].indexOf(String(dr.kycStatus || '').toUpperCase()) >= 0; return h('div', { class: 'item', 'data-driver': dr.id }, h('span', { class: 'ic' }, ico('user')), h('div', { class: 'grow' }, h('div', { class: 't' }, dr.name), h('div', { class: 's' }, [dr.phone, dr.vehicleName, dr.vehicleNumber].filter(Boolean).join(' · ')), h('div', { class: 'row wrap', style: { marginTop: '6px', gap: '6px' } }, h('span', { class: 'pill ' + (on ? 'ok' : '') }, on ? t('Online') : t('Offline')), h('span', { class: 'pill ' + (kyc ? 'ok' : 'warn') }, kyc ? t('Verified') : t('In review')), h('span', { class: 'pill' }, rupees(dr.todayEarnings)))), h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { assignDialog(dr, function () { VP.render(); }); } }, t('Assign vehicle'))); }))) : VP.card(null, VP.empty('users', t('No drivers yet.'), t('Add your first driver to start.')));
        return h('div', { class: 'col' }, VP.pageHead(owner.companyName || t('My Fleet'), verified ? t('Verified fleet') : t('Fleet in review'), VP.s.role === 'FLEET_OWNER' ? null : '/account'),
          h('div', { class: 'grid four' }, st(t('Vehicles'), String(num(sm.totalVehicles))), st(t('Drivers'), String(num(sm.totalDrivers))), st(t('Online now'), String(num(sm.onlineDrivers))), st(t('Earnings today'), rupees(num(sm.earningsToday)))),
          h('div', { class: 'row wrap' }, h('button', { class: 'btn', id: 'fleet-add', type: 'button', onclick: function () { addDriverDialog(function () { VP.render(); }); } }, ico('plus', 'sm'), t('Add a driver')), VP.s.role === 'FLEET_OWNER' ? h('button', { class: 'btn ghost', type: 'button', onclick: function () { VP.signOut(false); } }, ico('logout', 'sm'), t('Sign out')) : null), list);
      });
    });
  }

  VP.route('/account', { title: 'Account', nav: 'account', view: accountView });
  VP.route('/incentives', { title: 'Incentives', nav: 'incentives', view: incentivesView });
  VP.route('/refer', { title: 'Refer and earn', nav: 'refer', view: referView });
  VP.route('/videos', { title: 'Videos for you', nav: 'videos', view: videosView });
  VP.route('/vehicle', { title: 'Change vehicle or area', nav: 'vehicle', view: vehicleView });
  VP.route('/help', { title: 'Help centre', nav: 'help', view: helpView });
  VP.route('/fleet', { title: 'My Fleet', nav: 'fleet', fleetOk: true, view: fleetView });
})();
