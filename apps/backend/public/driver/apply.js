/* Vaayu Partner: apply to drive (new partners) and My application (documents and checks for signed-in partners). */
(function () {
  'use strict';
  var VP = window.VP, h = VP.h, t = VP.t, ico = VP.ico, api = VP.api;
  var PLATE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
  function errBox() { return h('div', { class: 'errtext hide', role: 'alert' }); }
  function showErr(el, m) { el.textContent = m || ''; el.classList.toggle('hide', !m); if (m) el.scrollIntoView({ block: 'nearest' }); }
  function cleanPhone(v) { var d = String(v || '').replace(/\D/g, ''), ten = d.length > 10 ? d.slice(-10) : d; return /^[6-9]\d{9}$/.test(ten) ? ten : null; }
  function photoSlot(id, label, state) {
    var file = h('input', { type: 'file', accept: 'image/*', capture: id === 'driver_selfie' ? 'user' : 'environment', class: 'hide', id: 'photo-' + id }), prev = h('img', { alt: '', class: state[id] ? '' : 'hide', src: state[id] || '' });
    var slot = h('div', { class: 'photo-slot' + (state[id] ? ' done' : ''), 'data-doc': id }, prev, h('div', { class: 'grow' }, h('b', null, label), h('div', { class: 'small muted' }, state[id] ? t('Photo added') : t('Not added yet'))), file, h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { file.click(); } }, ico('camera', 'sm'), state[id] ? t('Retake') : t('Add photo')));
    file.addEventListener('change', function () { var f = file.files && file.files[0]; if (!f) return; VP.shrinkPhoto(f).then(function (uri) { state[id] = uri; prev.src = uri; prev.classList.remove('hide'); slot.classList.add('done'); slot.querySelector('.small').textContent = t('Photo added'); }, function () { VP.toast(t('That photo could not be read.'), 'bad'); }); });
    return slot;
  }

  /* ---------- Apply ---------- */
  function applyView() {
    var A = { name: '', phone: '', email: '', city: 'Hyderabad', vehicleId: '', licenseNumber: '', referralCode: '', vehicleNumber: '', own: true, rcOwner: '', consent: false }, photos = {}, step = 0, vehicles = [], verificationId = null;
    var root = h('div', { class: 'auth' }), formside = h('section', { class: 'formside' }), inner = h('div', { class: 'inner' });
    var PH = [['vehicle_photo', t('Vehicle photo (number plate visible)')], ['rc_front', t('RC card (front)')], ['license_front', t('Driving licence (front)')], ['driver_selfie', t('Your selfie')]];
    api('/api/vehicles', { anon: true }).then(function (r) { vehicles = r.ok && Array.isArray(r.data.vehicles) ? r.data.vehicles : []; if (step === 1) draw(); });
    function bar() { return h('div', { class: 'steps-bar', 'aria-label': t('Step {n} of 4', { n: step + 1 }) }, [0, 1, 2, 3].map(function (i) { return h('i', { class: i <= step ? 'on' : '' }); })); }
    function inp(id, label, key, o) { o = o || {}; var i = h('input', { class: 'input', id: id, value: A[key], type: o.type || 'text', inputmode: o.mode, maxlength: o.max, placeholder: o.ph, autocapitalize: o.caps }); i.addEventListener('input', function () { A[key] = i.value; }); return VP.field(label2(label, o.opt), i, o.hint, id); }
    function label2(l, opt) { return opt ? l + ' (' + t('optional') + ')' : l; }
    function draw() {
      inner.replaceChildren(); var err = errBox(), next = h('button', { class: 'btn block', id: 'apply-next', type: 'button' }, step === 3 ? t('Verify and submit application') : t('Continue')), back = step > 0 ? h('button', { class: 'btn ghost block', type: 'button', onclick: function () { step--; draw(); } }, t('Back')) : null;
      inner.append(h('div', { class: 'row' }, h('button', { class: 'x', type: 'button', 'aria-label': t('Back'), onclick: function () { VP.go('/login'); } }, ico('chevL', 'sm')), h('div', { class: 'grow' }, h('h1', null, t('Apply to drive'))), VP.langSwitch()), bar());
      if (step === 0) {
        var own = h('div', { class: 'chips' }, [[true, t('I own this vehicle')], [false, t('Someone else owns it')]].map(function (o) { var c = h('button', { class: 'chip' + (A.own === o[0] ? ' on' : ''), type: 'button', onclick: function () { A.own = o[0]; draw(); } }, o[1]); return c; }));
        inner.append(h('p', { class: 'muted' }, t('Tell us about you. An admin checks every application before you can take orders.')), inp('ap-name', t('Full name (as on driving licence)'), 'name', { max: 60 }), inp('ap-phone', t('Mobile number'), 'phone', { mode: 'numeric', max: 10 }), inp('ap-email', t('Email'), 'email', { type: 'email', hint: t('Your verification code is sent here.') }), inp('ap-city', t('City'), 'city', { max: 40 }), inp('ap-ref', t('Referral code'), 'referralCode', { opt: true, max: 12, caps: 'characters', hint: t('From a Vaayu driver who told you about us') }), own);
        if (!A.own) { var cb = h('input', { type: 'checkbox', id: 'ap-consent', checked: A.consent }); cb.addEventListener('change', function () { A.consent = cb.checked; }); inner.append(inp('ap-rcowner', t('Name of the vehicle owner (as on RC)'), 'rcOwner', { max: 60 }), h('label', { class: 'row' }, cb, h('span', { class: 'small' }, t('The owner allows me to drive this vehicle for Vaayu')))); }
      } else if (step === 1) {
        var sel = h('select', { class: 'select', id: 'ap-vehicle' }, [h('option', { value: '' }, t('Choose the vehicle you will drive.'))].concat(vehicles.map(function (v) { return h('option', { value: v.id, selected: v.id === A.vehicleId }, v.name || v.id); }))); sel.addEventListener('change', function () { A.vehicleId = sel.value; });
        inner.append(h('p', { class: 'muted' }, t('Your vehicle and licence.')), VP.field(t('Vehicle type'), sel, vehicles.length ? null : t('Loading vehicle types…'), 'ap-vehicle'), inp('ap-plate', t('Vehicle number (as on RC)'), 'vehicleNumber', { max: 14, ph: 'TS09EA4589', caps: 'characters' }), inp('ap-lic', t('Driving licence number'), 'licenseNumber', { max: 20, caps: 'characters' }));
      } else if (step === 2) {
        inner.append(h('p', { class: 'muted' }, t('Take four clear photos. An admin checks them against your details.')), PH.map(function (p) { return photoSlot(p[0], p[1], photos); }));
      } else { verifyStep(err, next); }
      if (step < 3) inner.append(err, next, back); else inner.append(err, back);
      next.addEventListener('click', function () { if (step === 3) return; var m = validate(); if (m) return showErr(err, m); step++; draw(); });
      window.scrollTo(0, 0);
    }
    function validate() {
      if (step === 0) { if (A.name.trim().length < 2) return t('Enter your full name as on your driving licence.'); if (!cleanPhone(A.phone)) return t('Enter a valid 10-digit mobile number.'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(A.email.trim())) return t('Enter your email address. We send your verification code there.'); if (!A.own && (A.rcOwner.trim().length < 2 || !A.consent)) return t('Enter the owner name and confirm that the owner allows you to drive this vehicle for Vaayu.'); }
      if (step === 1) { if (!A.vehicleId) return t('Choose the vehicle you will drive.'); if (!PLATE.test(A.vehicleNumber.replace(/\s/g, '').toUpperCase())) return t('Enter the vehicle number as on the RC, for example TS09EA4589.'); if (!/^[A-Za-z0-9 -]{8,20}$/.test(A.licenseNumber.trim())) return t('Enter a valid driving licence number.'); }
      if (step === 2) { var miss = PH.filter(function (p) { return !photos[p[0]]; }); if (miss.length) return t('Add these photos first:') + ' ' + miss.map(function (p) { return p[1]; }).join(', '); }
      return null;
    }
    function verifyStep(err) {
      var phone = cleanPhone(A.phone), code = h('input', { class: 'input', id: 'ap-code', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', placeholder: '••••••' }), sendBtn = h('button', { class: 'btn ghost block', id: 'ap-send', type: 'button' }, t('Send code')), submit = h('button', { class: 'btn block', id: 'ap-submit', type: 'button' }, t('Verify and submit application')), sentTo = h('p', { class: 'muted' }, t('Your verification code is sent here.') + ' ' + A.email);
      var progress = h('div', { class: 'small muted', id: 'ap-progress' });
      sendBtn.addEventListener('click', function () { VP.busy(sendBtn, function () { return api('/api/auth/send-otp', { body: { phone: phone, appType: 'DRIVER', isSignUp: true, name: A.name.trim(), email: A.email.trim() }, anon: true }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r, t('Could not send the code. Try again.'))); showErr(err, ''); sentTo.textContent = t('Code sent to {to}', { to: r.data.maskedEmail || r.data.maskedPhone || A.email }); code.focus(); }); }); });
      submit.addEventListener('click', function () {
        if (code.value.replace(/\D/g, '').length < 4) return showErr(err, t('Enter the code we sent.')); showErr(err, '');
        VP.busy(submit, function () {
          return api('/api/driver/register/verify-phone', { body: { phone: phone, otp: code.value.trim() }, anon: true }).then(function (v) {
            if (!v.ok || !v.data.verificationId) return showErr(err, VP.errMsg(v, t('That code did not work. Please try again.')));
            verificationId = v.data.verificationId; var keys = PH.map(function (p) { return p[0]; }), i = 0;
            function nextPhoto() {
              if (i >= keys.length) return Promise.resolve(true); progress.textContent = t('Sending photos… {a} of {b}', { a: i + 1, b: keys.length }); var k = keys[i++];
              return api('/api/driver/register/document', { body: { phone: phone, verificationId: verificationId, docKey: k, image: photos[k] }, anon: true }).then(function (r) { if (!r.ok) { showErr(err, VP.errMsg(r, t('A photo could not be sent. Try again.'))); return false; } return nextPhoto(); });
            }
            return nextPhoto().then(function (ok) {
              if (!ok) return; progress.textContent = t('Submitting your application…');
              return api('/api/driver/register', { anon: true, body: { name: A.name.trim(), phone: phone, email: A.email.trim() || undefined, city: A.city.trim() || 'Hyderabad', vehicleId: A.vehicleId, licenseNumber: A.licenseNumber.trim().toUpperCase(), vehicleNumber: A.vehicleNumber.replace(/\s/g, '').toUpperCase(), referralCode: A.referralCode.trim().toUpperCase() || undefined, ownershipType: A.own ? 'SELF' : 'THIRD_PARTY', rcOwnerName: A.own ? A.name.trim() : A.rcOwner.trim(), ownerConsent: A.own ? true : A.consent, verificationId: verificationId } }).then(function (r) {
                if (!r.ok) { progress.textContent = ''; return showErr(err, VP.errMsg(r, t('The application could not be submitted.'))); }
                done((r.data.application && r.data.application.id) || '');
              });
            });
          });
        });
      });
      inner.append(h('p', { class: 'muted' }, t('Verify your number (4 of 4)')), sentTo, sendBtn, VP.field(t('Verification code'), code, null, 'ap-code'), progress, submit);
    }
    function done(ref) {
      inner.replaceChildren(h('div', { class: 'card ok', id: 'apply-done' }, ico('check', 'lg'), h('h1', null, t('Your application has been sent.')), h('p', null, t('An admin will check your details and photos. You can sign in once it is approved.')), ref ? h('p', { class: 'small muted' }, t('Reference') + ': ' + ref) : null), h('button', { class: 'btn block', type: 'button', onclick: function () { VP.go('/login'); } }, t('Back to sign in')));
    }
    formside.appendChild(inner); draw();
    root.append(h('section', { class: 'hero' }, h('div', null, h('img', { class: 'logo', src: '/brand/logo-reversed.png', alt: 'Vaayu' }), h('div', { class: 'display', style: { color: '#FE8006', fontWeight: '700', marginTop: '10px' } }, 'Vaayu Partner')),
      h('div', { class: 'col' }, h('h1', null, t('Join Vaayu.'), ' ', h('em', null, t('Start earning.'))), h('p', { style: { color: '#B9C7DD' } }, t('Apply in a few minutes. You need your vehicle papers and a clear photo.'))), h('div')), formside);
    return root;
  }
  VP.route('/apply', { auth: false, bare: true, view: applyView });

  /* ---------- My application: consent, details, documents ---------- */
  var DOCS = [['PROFILE_PHOTO', 'selfie', 'Selfie (face check)', true], ['AADHAAR', 'aadhaar', 'Aadhaar card', false], ['PAN', 'pan', 'PAN card', true], ['BANK_PASSBOOK', 'bank', 'Bank passbook', false], ['DRIVING_LICENSE', 'license', 'Driving licence', true], ['RC', 'rc', 'Vehicle RC', false], ['PUC', 'puc', 'Pollution certificate (PUC)', false], ['INSURANCE', 'insurance', 'Vehicle insurance', false], ['VEHICLE_PHOTO', 'vehicle', 'Vehicle photo (number plate visible)', true]];
  var CONSENT = 'To approve you as a driver, we check your documents and your identity, and we may run a police verification. We keep your photos and details safely and use them only for this. Do you agree?';
  function pill(status) { var s = String(status || 'MISSING'); var cls = s === 'VERIFIED' ? 'ok' : (s === 'ACTION_REQUIRED' ? 'bad' : (s === 'IN_REVIEW' ? 'warn' : '')); return h('span', { class: 'pill ' + cls }, { VERIFIED: t('Verified'), IN_REVIEW: t('In review'), ACTION_REQUIRED: t('Action needed'), MISSING: t('Not uploaded') }[s] || s); }
  function uploadDialog(doc, done) {
    var data = null, file = h('input', { type: 'file', accept: 'image/*', capture: doc[1] === 'selfie' ? 'user' : 'environment', class: 'hide', id: 'doc-file' }), prev = h('img', { alt: '', class: 'hide' }), err = errBox();
    var slot = h('div', { class: 'photo-slot' }, prev, h('div', { class: 'grow' }, h('b', null, t(doc[2])), h('div', { class: 'small muted' }, t('Keep the whole document in the photo. No glare, no blur.'))), file, h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { file.click(); } }, ico('camera', 'sm'), t('Take photo')));
    var go = h('button', { class: 'btn block', id: 'doc-upload', type: 'button', disabled: true }, t('Upload')); var d;
    file.addEventListener('change', function () { var f = file.files && file.files[0]; if (!f) return; VP.shrinkPhoto(f).then(function (uri) { data = uri; prev.src = uri; prev.classList.remove('hide'); slot.classList.add('done'); go.disabled = false; }, function () { showErr(err, t('That photo could not be read.')); }); });
    go.addEventListener('click', function () { VP.busy(go, function () { return api('/api/documents/upload', { body: { driver_id: VP.s.driverId, doc_type: doc[0], document_type: doc[0], image_data: data }, idem: 'web-doc-' + doc[0] + '-' + Date.now() }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r, t('The photo could not be uploaded. Try again.'))); d.close(); VP.toast(t('Uploaded. A team member will check it.'), 'ok'); done(); }); }); });
    d = VP.dialog(t(doc[2]), h('div', { class: 'col' }, slot, err, go));
  }
  function detailsCard(details, reload) {
    var name = h('input', { class: 'input', id: 'pd-name', value: details.fullName || '', maxlength: '60' }), line = h('input', { class: 'input', id: 'pd-line', maxlength: '120' }), city = h('input', { class: 'input', id: 'pd-city', maxlength: '40' }), pin = h('input', { class: 'input', id: 'pd-pin', inputmode: 'numeric', maxlength: '6' });
    var dob = h('input', { class: 'input', id: 'pd-dob', type: 'date' }), cn = h('input', { class: 'input', id: 'pd-cn', maxlength: '60' }), cp = h('input', { class: 'input', id: 'pd-cp', inputmode: 'numeric', maxlength: '10' });
    var holder = h('input', { class: 'input', id: 'pd-holder', maxlength: '60' }), ifsc = h('input', { class: 'input', id: 'pd-ifsc', maxlength: '11', autocapitalize: 'characters' }), acct = h('input', { class: 'input', id: 'pd-acct', inputmode: 'numeric', maxlength: '18' });
    var err = errBox(), save = h('button', { class: 'btn', id: 'pd-save', type: 'button' }, t('Save details'));
    save.addEventListener('click', function () {
      var body = { driver_id: VP.s.driverId }; showErr(err, '');
      if (name.value.trim() || line.value.trim()) { body.full_name = name.value.trim(); body.current_address = { line: line.value.trim(), city: city.value.trim(), pincode: pin.value.trim() }; }
      if (dob.value) body.date_of_birth = dob.value; if (cn.value.trim() || cp.value.trim()) body.emergency_contact = { name: cn.value.trim(), phone: cp.value.trim() };
      if (holder.value.trim() || ifsc.value.trim() || acct.value.trim()) { if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc.value.trim())) return showErr(err, t('Enter a valid IFSC code.')); body.bank = { holderName: holder.value.trim(), ifsc: ifsc.value.trim().toUpperCase(), accountNumber: acct.value.trim() }; }
      if (Object.keys(body).length < 2) return showErr(err, t('Fill in at least one section.'));
      VP.busy(save, function () { return api('/api/documents/personal-details', { body: body }).then(function (r) { if (!r.ok) return showErr(err, VP.errMsg(r, t('Could not save. Check the details and try again.'))); VP.toast(t('Saved. Thank you.'), 'ok'); reload(); }); });
    });
    return VP.card(null, h('h2', null, t('Your details')), h('p', { class: 'small muted' }, t('We keep only what we need. Only the last 4 digits of a bank account are stored.')), h('div', { class: 'sp' }),
      h('div', { class: 'grid' }, VP.field(t('Full name (as on driving licence)'), name, null, 'pd-name'), VP.field(t('Address'), line, null, 'pd-line'), VP.field(t('City'), city, null, 'pd-city'), VP.field(t('Pincode'), pin, null, 'pd-pin'), VP.field(t('Date of birth'), dob, null, 'pd-dob'), VP.field(t('Emergency contact name'), cn, null, 'pd-cn'), VP.field(t('Emergency contact phone'), cp, null, 'pd-cp'), VP.field(t('Account holder name'), holder, null, 'pd-holder'), VP.field(t('IFSC code'), ifsc, null, 'pd-ifsc'), VP.field(t('Account number'), acct, null, 'pd-acct')), h('div', { class: 'sp' }), err, save);
  }
  function documentsView() {
    var id = VP.s.driverId;
    return Promise.all([api('/api/documents', { query: { driver_id: id } }), api('/api/documents/consent', { query: { driver_id: id } }), api('/api/driver/messages', { query: { driver_id: id } })]).then(function (rs) {
      if (!rs[0].ok) return h('div', { class: 'col' }, VP.pageHead(t('My application'), null, '/account'), VP.card(null, h('div', { class: 'errtext' }, VP.errMsg(rs[0], t('Could not load your documents. Pull down to try again.'))), h('div', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onclick: function () { VP.render(); } }, t('Try again'))));
      var sum = rs[0].data.kyc_summary || {}, list = sum.checklist || {}, approved = sum.status === 'APPROVED', agreed = rs[1].ok && rs[1].data && rs[1].data.consent, msgs = (rs[2].data && rs[2].data.messages) || [], details = (rs[2].data && rs[2].data.details) || {};
      var items = DOCS.map(function (g) { var e = list[g[1]] || {}, status = e.status || (e.verified ? 'VERIFIED' : (e.uploaded ? 'IN_REVIEW' : 'MISSING')); return { g: g, status: status, msgs: e.messages || [] }; });
      var req = items.filter(function (x) { return x.g[3]; }), ver = req.filter(function (x) { return x.status === 'VERIFIED'; }).length;
      var head = approved ? t('You are verified') : (req.some(function (x) { return x.status === 'ACTION_REQUIRED'; }) ? t('Action needed') : (req.every(function (x) { return x.status !== 'MISSING'; }) ? t('Documents in review') : t('Upload your documents')));
      var sub = approved ? t('All your documents are checked. You can go online and take trips.') : t('{a} of {b} required documents are verified. Upload the rest to get approved.', { a: ver, b: req.length });
      var banner = VP.card(approved ? 'ok' : 'tint', h('div', { class: 'row' }, ico(approved ? 'check' : 'clock', 'lg'), h('div', null, h('h2', { id: 'kyc-head' }, head), h('div', { class: 'small' }, sub))));
      var consent = !agreed ? VP.card(null, h('h2', null, t('Before we start')), h('p', { class: 'muted' }, t(CONSENT)), h('div', { class: 'sp' }), h('button', { class: 'btn', id: 'consent-agree', type: 'button', onclick: function (e) { VP.busy(e.currentTarget, function () { return api('/api/documents/consent', { body: { driver_id: id, agreed: true, version: 'v1', language: VP.s.lang, channel: 'WEB' } }).then(function (r) { if (r.ok) VP.render(); else VP.toast(VP.errMsg(r), 'bad'); }); }); } }, t('I agree'))) : null;
      var docs = VP.card('tight', h('div', { class: 'list' }, items.map(function (x) { return h('div', { class: 'item', 'data-doc': x.g[0] }, h('span', { class: 'ic' }, ico(x.status === 'VERIFIED' ? 'check' : 'file')), h('div', { class: 'grow' }, h('div', { class: 't' }, t(x.g[2]) + (x.g[3] ? '' : ' (' + t('optional') + ')')), x.msgs.length ? h('div', { class: 's' }, x.msgs.join(' ')) : null, h('div', { style: { marginTop: '6px' } }, pill(x.status))), x.status !== 'VERIFIED' ? h('button', { class: 'btn ghost sm', type: 'button', disabled: !agreed, onclick: function () { uploadDialog(x.g, function () { VP.render(); }); } }, ico('upload', 'sm'), x.status === 'MISSING' ? t('Upload') : t('Upload again')) : null); })));
      var messages = msgs.length ? VP.card('tight', h('div', { class: 'list' }, msgs.map(function (m) { return VP.item({ icon: 'info', title: m.title || m.message || m.text || '', sub: m.createdAt ? VP.when(m.createdAt) : (m.timestamp ? VP.when(m.timestamp) : '') }); }))) : null;
      return h('div', { class: 'col' }, VP.pageHead(t('My application'), t('Documents and checks'), '/account'), banner, consent, h('div', { class: 'grid two' }, h('div', { class: 'col' }, VP.sect(t('Documents')), docs), h('div', { class: 'col' }, agreed ? detailsCard(details, function () { VP.render(); }) : null, messages ? VP.sect(t('Messages from Vaayu')) : null, messages)));
    });
  }
  VP.route('/documents', { title: 'My application', nav: 'documents', view: documentsView });
})();
