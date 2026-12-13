'use strict';
(function () {
  var app = document.getElementById('app');
  var who = document.getElementById('who');
  var signout = document.getElementById('signout');
  var token = null; var user = null; var statusFilter = 'ALL'; var notice = null;
  try { token = sessionStorage.getItem('vaayu_legal_token'); user = JSON.parse(sessionStorage.getItem('vaayu_legal_user') || 'null'); } catch (e) {}

  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'class') el.className = props[k]; else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), props[k]); else if (k === 'text') el.textContent = props[k]; else el.setAttribute(k, props[k]);
    });
    function add(c) { if (c == null || c === false) return; if (Array.isArray(c)) { c.forEach(add); return; } el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    for (var i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function api(method, url, body) {
    return fetch(url, { method: method, headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { signOut(); throw new Error('Please sign in again.'); } return r; });
  }
  function jsonApi(method, url, body) { return api(method, url, body).then(function (r) { return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.error || ('Error ' + r.status)); return d; }); }); }
  function fmt(t) { if (!t) return '-'; var d = new Date(t); return isNaN(d) ? t : d.toLocaleString(); }
  function label(s) { return String(s || '').replace(/_/g, ' ').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }); }
  function pill(s) { return h('span', { class: 'pill ' + s, text: label(s) }); }

  function signOut() { token = null; user = null; try { sessionStorage.clear(); } catch (e) {} render(); }
  signout.addEventListener('click', signOut);

  function loginView() {
    var u = h('input', { id: 'u', autocomplete: 'username' }); var p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password' });
    var r = h('select', { id: 'r' }, h('option', { value: 'LEGAL', text: 'Legal team' }), h('option', { value: 'ADMIN', text: 'Administrator' }));
    var err = h('div');
    var go = h('button', { text: 'Sign in', onclick: function () {
      clear(err); go.disabled = true;
      fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u.value, password: p.value, role: r.value }) })
        .then(function (res) { return res.json().then(function (d) { if (!res.ok || !d.token) throw new Error(d.error || 'Could not sign in.'); return d; }); })
        .then(function (d) { token = d.token; user = d.adminUser; try { sessionStorage.setItem('vaayu_legal_token', token); sessionStorage.setItem('vaayu_legal_user', JSON.stringify(user)); } catch (e) {} render(); })
        .catch(function (e) { err.appendChild(h('div', { class: 'msg err', text: e.message })); go.disabled = false; });
    } });
    return h('div', { class: 'card', style: 'max-width:420px;margin:60px auto' }, h('h2', { text: 'Sign in' }), h('label', { text: 'Username' }), u, h('label', { text: 'Password' }), p, h('label', { text: 'Role' }), r, err, go);
  }

  var TABS = [['ALL', 'All'], ['POLICE_PENDING', 'Waiting to send to police'], ['POLICE_SUBMITTED', 'Sent, waiting for answer'], ['CLEARED', 'Cleared'], ['ADVERSE', 'Adverse'], ['NEEDS_ATTENTION', 'Needs attention'], ['ACTIVE', 'Active']];

  function listView() {
    var box = h('div');
    var tabs = h('div', { class: 'tabs' }, TABS.map(function (t) { return h('button', { class: 'tab' + (statusFilter === t[0] ? ' on' : ''), text: t[1], onclick: function () { statusFilter = t[0]; render(); } }); }));
    var table = h('div', { class: 'card' }, h('div', { class: 'muted', text: 'Loading...' }));
    box.appendChild(tabs); box.appendChild(table);
    jsonApi('GET', '/api/legal/cases?status=' + encodeURIComponent(statusFilter)).then(function (d) {
      clear(table);
      if (!d.cases.length) { table.appendChild(h('div', { class: 'muted', text: 'No drivers here.' })); return; }
      var t = h('table', {}, h('tr', {}, ['Driver', 'Phone', 'Status', 'Police reference', 'Updated'].map(function (x) { return h('th', { text: x }); })));
      d.cases.forEach(function (c) {
        t.appendChild(h('tr', { class: 'row', onclick: function () { location.hash = '#/' + encodeURIComponent(c.driverId); } }, h('td', { text: c.name || c.driverId }), h('td', { text: c.phone || '-' }), h('td', {}, pill(c.status)), h('td', { text: c.policeReference || '-' }), h('td', { text: fmt(c.updatedAt) })));
      });
      table.appendChild(t);
    }).catch(function (e) { clear(table); table.appendChild(h('div', { class: 'msg err', text: e.message })); });
    return box;
  }

  function openDoc(driverId, doc) {
    api('GET', '/api/legal/documents/file?driver_id=' + encodeURIComponent(driverId) + '&doc_id=' + encodeURIComponent(doc.id)).then(function (r) { if (!r.ok) throw new Error('The document file could not be opened.'); return r.blob(); })
      .then(function (b) { window.open(URL.createObjectURL(b), '_blank'); }).catch(function (e) { notice = { err: e.message }; render(); });
  }
  function download(driverId) {
    api('GET', '/api/legal/cases/' + encodeURIComponent(driverId) + '/package').then(function (r) { return r.blob(); }).then(function (b) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'vaayu-verification-' + driverId + '.json'; a.click();
    }).catch(function (e) { notice = { err: e.message }; render(); });
  }
  function act(driverId, path, body, okText) {
    return jsonApi('POST', '/api/legal/cases/' + encodeURIComponent(driverId) + '/' + path, body).then(function () { notice = { ok: okText }; render(); }).catch(function (e) { notice = { err: e.message }; render(); });
  }

  function detailView(driverId) {
    var box = h('div', {}, h('button', { class: 'back', text: '← All drivers', onclick: function () { location.hash = ''; } }));
    jsonApi('GET', '/api/legal/cases/' + encodeURIComponent(driverId)).then(function (d) {
      var c = d.case, p = c.police;
      if (notice) { box.appendChild(h('div', { class: 'msg ' + (notice.ok ? 'ok' : 'err'), text: notice.ok || notice.err })); notice = null; }
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'row2', style: 'justify-content:space-between;align-items:center' }, h('h2', { text: d.driver.name || driverId }), pill(c.status)),
        h('div', { class: 'kv' }, h('b', { text: 'Phone' }), h('span', { text: d.driver.phone || '-' }), h('b', { text: 'City' }), h('span', { text: d.driver.city || '-' }), h('b', { text: 'Vehicle number' }), h('span', { text: d.driver.vehicleNumber || '-' }),
          h('b', { text: 'Name given' }), h('span', { text: c.details.fullName || '-' }),
          h('b', { text: 'Current address' }), h('span', { text: c.details.currentAddress ? c.details.currentAddress.line + ', ' + c.details.currentAddress.city + ' ' + c.details.currentAddress.pincode : '-' }),
          h('b', { text: 'Bank (typed)' }), h('span', { text: c.details.bank ? c.details.bank.holderName + ' · ' + c.details.bank.ifsc + ' · ****' + c.details.bank.accountLast4 : '-' }),
          h('b', { text: 'Date of birth' }), h('span', { text: c.details.dateOfBirth || '-' }),
          h('b', { text: 'Emergency contact' }), h('span', { text: c.details.emergencyContact ? c.details.emergencyContact.name + ' · ' + c.details.emergencyContact.phone : '-' }),
          h('b', { text: 'Agreed to checks' }), h('span', { text: d.consent ? fmt(d.consent.agreedAt) + ' (' + d.consent.language + ', ' + d.consent.version + ')' : 'Not recorded' })),
        h('div', { class: 'row2', style: 'margin-top:12px' }, h('button', { class: 'alt', text: 'Download verification package', onclick: function () { download(driverId); } }))));

      var docs = h('div', { class: 'card' }, h('h2', { text: 'Documents' }));
      if (!d.documents.length) docs.appendChild(h('div', { class: 'muted', text: 'No documents verified yet.' }));
      d.documents.forEach(function (doc) {
        var checks = (doc.checks || []).map(function (k) { return h('span', { class: k.ok ? '' : 'f', text: (k.ok ? '✓ ' : '✗ ') + (k.detail || k.code) + '  ' }); });
        var fields = Object.keys(doc.fields || {}).filter(function (k) { return typeof doc.fields[k] !== 'object'; }).map(function (k) { return k + ': ' + doc.fields[k]; }).join(' · ');
        docs.appendChild(h('div', { class: 'doc' }, h('div', { class: 'top' }, h('div', {}, h('b', { text: label(doc.type) }), ' ', pill(doc.status), doc.number ? h('span', { class: 'muted', text: '  ' + doc.number }) : null), h('button', { class: 'alt', text: 'View', onclick: function () { openDoc(driverId, doc); } })),
          fields ? h('div', { class: 'chk', text: fields }) : null, h('div', { class: 'chk' }, checks)));
      });

      var police = h('div', { class: 'card' }, h('h2', { text: 'Police verification' }),
        h('div', { class: 'kv' }, h('b', { text: 'Status' }), h('span', { text: label(p.status) }), h('b', { text: 'Agency' }), h('span', { text: p.agency || '-' }), h('b', { text: 'Reference' }), h('span', { text: p.reference || '-' }), h('b', { text: 'Sent' }), h('span', { text: fmt(p.submittedAt) }), h('b', { text: 'Answer' }), h('span', { text: p.outcome ? label(p.outcome) + ' · ' + fmt(p.outcomeAt) : '-' }), h('b', { text: 'Valid until' }), h('span', { text: p.validUntil || '-' })));
      if (c.status === 'POLICE_PENDING') {
        var ref = h('input', { placeholder: 'Reference or acknowledgement number' }), ag = h('input', { placeholder: 'Police station or agency' }), nt = h('textarea', { rows: '2', placeholder: 'Notes (optional)' });
        police.appendChild(h('h3', { text: 'Mark as sent to the police' })); police.appendChild(ref); police.appendChild(ag); police.appendChild(nt);
        police.appendChild(h('button', { text: 'Mark as sent', onclick: function () { act(driverId, 'police/submit', { reference: ref.value, agency: ag.value, notes: nt.value }, 'Marked as sent. The driver has been told.'); } }));
      } else if (c.status === 'POLICE_SUBMITTED') {
        var vu = h('input', { type: 'date' }), on = h('textarea', { rows: '2', placeholder: 'Notes (optional)' });
        police.appendChild(h('h3', { text: 'Record the answer' })); police.appendChild(h('label', { text: 'Clearance valid until (optional)' })); police.appendChild(vu); police.appendChild(on);
        police.appendChild(h('div', { class: 'row2' }, h('button', { class: 'good', text: 'Cleared', onclick: function () { act(driverId, 'police/outcome', { outcome: 'CLEARED', validUntil: vu.value, notes: on.value }, 'Recorded as cleared. The driver has been told.'); } }),
          h('button', { class: 'bad', text: 'Adverse', onclick: function () { if (confirm('Record this driver as adverse? They will be told they are not approved.')) act(driverId, 'police/outcome', { outcome: 'ADVERSE', notes: on.value }, 'Recorded as adverse.'); } })));
      } else if (c.status === 'CLEARED') {
        police.appendChild(h('div', { style: 'margin-top:12px' }, h('button', { class: 'good', text: 'Give access (make active)', onclick: function () { act(driverId, 'access', { status: 'ACTIVE' }, 'The driver is now active.'); } })));
      } else if (c.status === 'ACTIVE') {
        police.appendChild(h('div', { style: 'margin-top:12px' }, h('button', { class: 'bad', text: 'Suspend access', onclick: function () { if (confirm('Suspend this driver?')) act(driverId, 'access', { status: 'SUSPENDED' }, 'The driver is suspended.'); } })));
      }
      box.appendChild(h('div', { class: 'grid' }, docs, police));

      var hist = h('div', { class: 'card' }, h('h2', { text: 'History' }));
      c.history.slice().reverse().forEach(function (e) { hist.appendChild(h('div', { class: 'hist', text: fmt(e.at) + ' · ' + label(e.to) + (e.note ? ' · ' + e.note : '') + ' · ' + (e.by || 'system') })); });
      box.appendChild(hist);
    }).catch(function (e) { box.appendChild(h('div', { class: 'msg err', text: e.message })); });
    return box;
  }

  function render() {
    clear(app);
    who.textContent = user ? (user.name || user.username) + ' · ' + label(user.role) : '';
    signout.hidden = !token;
    if (!token) { app.appendChild(loginView()); return; }
    var m = location.hash.match(/^#\/(.+)$/);
    app.appendChild(m ? detailView(decodeURIComponent(m[1])) : listView());
  }
  window.addEventListener('hashchange', render);
  render();
})();
