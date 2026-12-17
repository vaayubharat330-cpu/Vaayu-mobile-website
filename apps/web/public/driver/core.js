/* Vaayu Partner: core. Tiny helpers, translations, server calls, sign-in, page shell and routing.
   Every screen is built with h() (no innerHTML for text), so nothing a person types can run as code. */
(function () {
  'use strict';
  var VP = window.VP = { s: { token: null, role: 'DRIVER', profile: null, lang: 'en', driverId: null }, routes: {}, leave: [], after: [] };
  var STR = window.DRV_STR || { hi: {}, te: {} };

  /* ---------- DOM helper ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') Object.keys(v).forEach(function (p) { el.style[p] = v[p]; });
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required') { if (v) el[k] = true; }
        else el.setAttribute(k, v === true ? '' : v);
      });
    } else if (attrs !== undefined && attrs !== null) kids.unshift(attrs);
    (function add(list) {
      list.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        if (Array.isArray(c)) return add(c);
        el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
      });
    })(kids);
    return el;
  }
  var ICONS = {
    power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/>',
    truck: '<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
    wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
    play: '<polygon points="5 3 19 12 5 21 5 3"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    navigation: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    upload: '<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    chevR: '<polyline points="9 18 15 12 9 6"/>',
    chevL: '<polyline points="15 18 9 12 15 6"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    bank: '<line x1="3" y1="21" x2="21" y2="21"/><line x1="3" y1="10" x2="21" y2="10"/><polyline points="5 6 12 3 19 6"/><line x1="4" y1="10" x2="4" y2="21"/><line x1="20" y1="10" x2="20" y2="21"/><line x1="8" y1="14" x2="8" y2="17"/><line x1="12" y1="14" x2="12" y2="17"/><line x1="16" y1="14" x2="16" y2="17"/>',
    history: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/><polyline points="12 7 12 12 15 14"/>',
    minus: '<circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
    trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
    headset: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>'
  };
  function ico(name, cls) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name] || ''; return s;
  }

  /* ---------- Language ---------- */
  var LANGS = [['en', 'EN'], ['te', 'తె'], ['hi', 'हि']];
  try { VP.s.lang = localStorage.getItem('vaayu_lang') || 'en'; } catch (e) {}
  if (!STR[VP.s.lang]) VP.s.lang = 'en';
  function t(key, vars) {
    var table = STR[VP.s.lang] || {};
    var out = (table[key] !== undefined && table[key] !== '') ? table[key] : key;
    if (vars) Object.keys(vars).forEach(function (k) { out = out.split('{' + k + '}').join(vars[k]); });
    return out;
  }
  function setLang(l) {
    VP.s.lang = l; try { localStorage.setItem('vaayu_lang', l); } catch (e) {}
    document.documentElement.lang = l; VP.render();
  }
  document.documentElement.lang = VP.s.lang;
  function authTop() {
    return h('header', { class: 'ptop' }, h('div', { class: 'ptop-in' }, h('a', { class: 'plogo', href: '/', 'aria-label': 'Vaayu home' }, h('img', { src: '/brand/logo.png', alt: 'Vaayu Fleet Services' })), h('div', { class: 'grow' }), langSwitch()));
  }
  function langSwitch() {
    return h('div', { class: 'lang', role: 'group', 'aria-label': 'Language' }, LANGS.map(function (p) {
      return h('button', { type: 'button', class: p[0] === VP.s.lang ? 'on' : '', 'data-lang': p[0], onclick: function () { setLang(p[0]); } }, p[1]);
    }));
  }

  /* ---------- Formatting ---------- */
  function rupees(n) {
    var v = Number(n); if (!isFinite(v)) v = 0;
    var whole = Math.abs(v - Math.round(v)) < 0.005;
    return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function when(iso) {
    var d = iso instanceof Date ? iso : new Date(iso); if (isNaN(d)) return '';
    var hr = d.getHours() % 12 || 12, mi = ('0' + d.getMinutes()).slice(-2);
    return d.getDate() + ' ' + MON[d.getMonth()] + ', ' + hr + ':' + mi + ' ' + (d.getHours() >= 12 ? 'pm' : 'am');
  }
  function dayLabel(d) { return d.getDate() + ' ' + MON[d.getMonth()]; }

  /* ---------- Toasts and dialogs ---------- */
  function toast(msg, kind) {
    var box = document.getElementById('toasts'); if (!box) return;
    var el = h('div', { class: 'toast' + (kind ? ' ' + kind : '') }, msg); box.appendChild(el);
    setTimeout(function () { el.remove(); }, kind === 'bad' ? 6000 : 3800);
  }
  function dialog(title, body, opts) {
    opts = opts || {};
    var layer = document.getElementById('layer');
    var scrim = h('div', { class: 'scrim', role: 'presentation' });
    var closed = false;
    function close() { if (closed) return; closed = true; scrim.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); }
    function onKey(e) { if (e.key === 'Escape' && !opts.locked) close(); }
    var box = h('div', { class: 'dialog' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
      title ? h('div', { class: 'hd' }, h('h2', null, title), opts.locked ? null : h('button', { class: 'x', type: 'button', 'aria-label': t('Close'), onclick: close }, ico('x', 'sm'))) : null,
      body);
    scrim.appendChild(box);
    if (!opts.locked) scrim.addEventListener('mousedown', function (e) { if (e.target === scrim) close(); });
    layer.appendChild(scrim); document.addEventListener('keydown', onKey);
    var first = box.querySelector('input,select,textarea,button.btn'); if (first && opts.focus !== false) setTimeout(function () { try { first.focus(); } catch (e) {} }, 30);
    return { close: close, box: box };
  }
  function confirmBox(title, text, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var d;
      var body = h('div', { class: 'col' }, text ? h('p', { class: 'muted' }, text) : null,
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn' + (opts.danger ? ' danger' : ''), type: 'button', onclick: function () { resolve(true); d.close(); } }, opts.ok || t('Yes')),
          h('button', { class: 'btn ghost', type: 'button', onclick: function () { d.close(); } }, opts.cancel || t('Not now'))));
      d = dialog(title, body, { onClose: function () { resolve(false); } });
    });
  }
  function busy(btn, fn) {
    if (btn.disabled) return Promise.resolve();
    btn.disabled = true;
    var done = function () { btn.disabled = false; };
    var p; try { p = Promise.resolve(fn()); } catch (e) { p = Promise.reject(e); }
    return p.then(function (v) { done(); return v; }, function (e) { done(); throw e; });
  }

  /* ---------- Server calls ---------- */
  function errMsg(r, fallback) {
    var d = r && r.data, e = d && d.error;
    if (e && typeof e === 'object' && e.message) return e.message;
    if (typeof e === 'string' && e) return e;
    if (d && d.message && !d.success) return d.message;
    return fallback || t('Something went wrong. Please try again.');
  }
  function api(path, o) {
    o = o || {};
    var url = path;
    if (o.query) { var q = Object.keys(o.query).filter(function (k) { return o.query[k] !== undefined && o.query[k] !== null && o.query[k] !== ''; }).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o.query[k]); }).join('&'); if (q) url += (url.indexOf('?') < 0 ? '?' : '&') + q; }
    var headers = { Accept: 'application/json' };
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    var tok = o.tok || VP.s.token; if (tok && !o.anon) headers.Authorization = 'Bearer ' + tok;
    if (o.idem) headers['X-Idempotency-Key'] = o.idem;
    return fetch(url, { method: o.method || (o.body !== undefined ? 'POST' : 'GET'), headers: headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined, cache: 'no-store' }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && VP.s.token && !o.keepSession) { VP.signOut(true); }
        return { ok: res.ok && data.success !== false, status: res.status, data: data };
      });
    }, function () { return { ok: false, status: 0, data: { error: t('No internet. Check your connection and try again.') } }; });
  }

  /* ---------- Session ---------- */
  function saveToken(tok, role) {
    VP.s.token = tok; VP.s.role = role || 'DRIVER';
    try { sessionStorage.setItem(role === 'FLEET_OWNER' ? 'vaayu_fleet_token' : 'vaayu_driver_token', tok); } catch (e) {}
  }
  function readToken() {
    try {
      var d = sessionStorage.getItem('vaayu_driver_token'); if (d) { VP.s.token = d; VP.s.role = 'DRIVER'; return true; }
      var f = sessionStorage.getItem('vaayu_fleet_token'); if (f) { VP.s.token = f; VP.s.role = 'FLEET_OWNER'; return true; }
    } catch (e) {}
    return false;
  }
  VP.signOut = function (expired) {
    VP.leave.splice(0).forEach(function (f) { try { f(); } catch (e) {} });
    (VP.stopLive || function () {})();
    VP.s.token = null; VP.s.profile = null; VP.shellBuilt = false;
    try { sessionStorage.removeItem('vaayu_driver_token'); sessionStorage.removeItem('vaayu_fleet_token'); } catch (e) {}
    if (expired) toast(t('Please sign in again.'));
    go('/login');
  };
  VP.refreshProfile = function () {
    return api('/api/driver/profile').then(function (r) {
      if (r.ok && r.data) { VP.s.profile = r.data; VP.s.driverId = r.data.id || (r.data.profile && r.data.profile.id) || VP.s.driverId; chipUpdate(); }
      return r;
    });
  };

  /* ---------- Routing ---------- */
  function go(path) { if (location.hash === '#' + path) VP.render(); else location.hash = '#' + path; }
  function route(path, def) { VP.routes[path] = def; }
  function parse() { var p = (location.hash || '').replace(/^#/, '') || '/'; var parts = p.split('/').filter(Boolean); return { path: p, parts: parts, head: '/' + (parts[0] || '') }; }
  var renderToken = 0;
  VP.render = function () {
    var loc = parse(), def = VP.routes[loc.head];
    VP.leave.splice(0).forEach(function (f) { try { f(); } catch (e) {} });
    if (!def) { go(VP.s.token ? (VP.s.role === 'FLEET_OWNER' ? '/fleet' : '/duty') : '/login'); return; }
    if (def.auth !== false && !VP.s.token) { go('/login'); return; }
    if (def.auth === false && VP.s.token && def.redirectIfIn) { go(VP.s.role === 'FLEET_OWNER' ? '/fleet' : '/duty'); return; }
    if (VP.s.role === 'FLEET_OWNER' && def.auth !== false && !def.fleetOk) { go('/fleet'); return; }
    var mine = ++renderToken;
    var ctx = { parts: loc.parts, path: loc.path };
    if (def.bare) {
      VP.shellBuilt = false; var app = document.getElementById('app'); app.replaceChildren(); window.scrollTo(0, 0);
      Promise.resolve(def.view(ctx)).then(function (node) { if (mine === renderToken && node) app.appendChild(node); });
      return;
    }
    buildShell(); setNav(def.nav || def.title, def.title);
    var page = document.getElementById('page'); page.replaceChildren(h('div', { class: 'empty' }, t('Loading…')));
    Promise.resolve(def.view(ctx)).then(function (node) {
      if (mine !== renderToken) return; page.replaceChildren(); if (node) page.appendChild(node); window.scrollTo(0, 0);
    }, function (e) { if (mine === renderToken) page.replaceChildren(h('div', { class: 'card' }, t('Something went wrong. Please try again.'))); if (window.console) console.warn(e); });
  };

  /* ---------- Shell: rail on wide screens, tabs on phones ---------- */
  var NAV_MAIN = [['duty', 'Duty', 'power'], ['trips', 'My trips', 'list'], ['earnings', 'Earnings', 'wallet'], ['account', 'Account', 'user']];
  var NAV_MORE = [['incentives', 'Incentives', 'award'], ['refer', 'Refer and earn', 'gift'], ['videos', 'Training videos', 'video'], ['help', 'Help', 'help'], ['documents', 'My application', 'file'], ['vehicle', 'Change vehicle', 'swap'], ['fleet', 'My fleet', 'users']];
  VP.navMain = NAV_MAIN; VP.navMore = NAV_MORE;
  function navItemsFor() {
    if (VP.s.role === 'FLEET_OWNER') return { main: [['fleet', 'My fleet', 'users']], more: [] };
    return { main: NAV_MAIN, more: NAV_MORE };
  }
  function initials(name) { var p = String(name || 'V').trim().split(/\s+/); return (p[0][0] + (p[1] ? p[1][0] : '')).toUpperCase(); }
  function buildShell() {
    if (VP.shellBuilt && document.getElementById('page')) { retitleRail(); return; }
    var app = document.getElementById('app'); app.replaceChildren();
    var nav = navItemsFor();
    var rail = h('aside', { class: 'rail', 'aria-label': t('Menu') }, h('nav', { class: 'nav', id: 'railnav' }));
    var top = h('header', { class: 'dtop' }, h('div', { class: 'dtop-in' },
      h('button', { class: 'plogo', type: 'button', onclick: function () { go(VP.s.role === 'FLEET_OWNER' ? '/fleet' : '/duty'); }, 'aria-label': 'Vaayu Partner' }, h('img', { class: 'full', src: '/brand/logo.png', alt: 'Vaayu Fleet Services' }), h('img', { class: 'monoimg', src: '/brand/monogram.png', alt: 'Vaayu' })),
      h('span', { class: 'ptag' }, 'Vaayu Partner'),
      h('div', { class: 'grow' }), langSwitch(),
      h('span', { id: 'chip', class: 'duty-chip' }, h('i'), h('span', { id: 'chiptext' }, '')),
      h('div', { class: 'me', id: 'me' })));
    var main = h('main', { class: 'main' }, h('div', { class: 'phead' }, h('h2', { class: 'ttl', id: 'ttl' })), h('div', { class: 'page', id: 'page' }));
    var tabs = h('nav', { class: 'tabs', id: 'tabs', 'aria-label': t('Menu') });
    app.appendChild(h('div', { class: 'shell' }, top, h('div', { class: 'dbody' }, rail, main))); app.appendChild(tabs);
    VP.shellBuilt = true; retitleRail(); chipUpdate();
    (VP.after.shell || []).forEach(function (f) { f(); });
  }
  function retitleRail() {
    var nav = navItemsFor(), rn = document.getElementById('railnav'), tabs = document.getElementById('tabs'); if (!rn) return;
    rn.replaceChildren(); tabs.replaceChildren();
    function btn(it) { return h('button', { type: 'button', 'data-nav': it[0], onclick: function () { go('/' + it[0]); } }, ico(it[2]), t(it[1])); }
    nav.main.forEach(function (it) { rn.appendChild(btn(it)); });
    if (nav.more.length) { rn.appendChild(h('div', { class: 'grp' }, t('More'))); nav.more.forEach(function (it) { rn.appendChild(btn(it)); }); }
    nav.main.slice(0, 4).forEach(function (it) { tabs.appendChild(h('button', { type: 'button', 'data-nav': it[0], onclick: function () { go('/' + it[0]); } }, h('span', { class: 'pillbox' }, ico(it[2])), t(it[1]))); });
    if (nav.main.length === 1) tabs.classList.add('hide'); else tabs.classList.remove('hide');
    var me = document.getElementById('me'), p = VP.s.profile || {}; me.replaceChildren(h('div', { class: 'avatar' }, initials(p.name)), h('div', { class: 'grow' }, h('div', { class: 'nm' }, p.name || t('Partner')), h('div', { class: 'sub' }, p.vehicle_plate || p.vehicle_number || p.phone || '')));
  }
  function setNav(key, title) {
    document.querySelectorAll('[data-nav]').forEach(function (b) { var on = b.getAttribute('data-nav') === key; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    var el = document.getElementById('ttl'); if (el) el.textContent = t(title || '');
    document.title = (title ? t(title) + ' · ' : '') + 'Vaayu Partner';
  }
  function chipUpdate() {
    var chip = document.getElementById('chip'); if (!chip) return;
    var st = (VP.s.profile && VP.s.profile.status) || 'OFFLINE';
    chip.className = 'duty-chip' + (st === 'ONLINE' ? ' on' : (st === 'ON_TRIP' ? ' trip' : ''));
    document.getElementById('chiptext').textContent = st === 'ONLINE' ? t('Online') : (st === 'ON_TRIP' ? t('On a trip') : t('Offline'));
    if (VP.s.role === 'FLEET_OWNER') chip.classList.add('hide'); else chip.classList.remove('hide');
  }
  VP.chipUpdate = chipUpdate;

  /* ---------- Shared small widgets ---------- */
  function card(cls) { var kids = Array.prototype.slice.call(arguments, 1); return h.apply(null, ['div', { class: 'card' + (cls ? ' ' + cls : '') }].concat(kids)); }
  function sect(text) { return h('div', { class: 'sect' }, text); }
  function empty(icon, text, sub) { return h('div', { class: 'empty' }, ico(icon || 'info'), h('div', null, text), sub ? h('div', { class: 'small' }, sub) : null); }
  function item(o) { // o: {icon,title,sub,end,onclick,chev,tone}
    var kids = [o.icon ? h('span', { class: 'ic' + (o.tone === 'cloud' ? ' cloud' : '') }, ico(o.icon)) : null,
      h('span', { class: 'grow' }, h('div', { class: 't' }, o.title), o.sub ? h('div', { class: 's' }, o.sub) : null),
      o.end !== undefined && o.end !== null ? h('span', { class: 'end' }, o.end) : null, o.onclick && o.chev !== false ? ico('chevR', 'sm') : null];
    return o.onclick ? h('button', { class: 'item', type: 'button', onclick: o.onclick, 'data-key': o.key || null }, kids) : h('div', { class: 'item', 'data-key': o.key || null }, kids);
  }
  function field(label, input, hint, id) { return h('div', { class: 'field' }, h('label', { for: id || input.id }, label), input, hint ? h('div', { class: 'hint' }, hint) : null); }
  function pageHead(title, sub, back) {
    return h('div', { class: 'row wrap', style: { marginBottom: '20px' } },
      back ? h('button', { class: 'x', type: 'button', 'aria-label': t('Back'), onclick: function () { go(back); } }, ico('chevL', 'sm')) : null,
      h('div', { class: 'grow' }, dupTitle(title), sub ? h('div', { class: 'muted' }, sub) : null));
  }
  /* The shell already shows the screen's name as the page heading; a second copy of it is removed once the view is on screen. */
  function dupTitle(title) {
    var el = h('h1', null, title);
    setTimeout(function () { var tt = document.getElementById('ttl'); if (tt && tt.textContent === el.textContent && el.parentNode) { el.remove(); } }, 0);
    return el;
  }
  /* The driver's last known place, for arrival checks and the map. */
  VP.where = function () {
    return new Promise(function (res) {
      if (VP.pos) return res(VP.pos);
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { VP.pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }; res(VP.pos); }, function () { res(null); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
    });
  };

  /* ---------- Sign in ---------- */
  function loginView() {
    var phoneIn = h('input', { class: 'input', id: 'lphone', type: 'tel', inputmode: 'numeric', maxlength: '10', placeholder: '98765 43210', autocomplete: 'tel-national', 'aria-label': t('Mobile number') });
    var emailIn = h('input', { class: 'input', id: 'lemail', type: 'email', placeholder: 'name@email.com', autocomplete: 'email' });
    var emailWrap = h('div', { class: 'hide' }, field(t('Email'), emailIn, t('We send your sign-in code to this email and save it to your account.')));
    var otpIn = h('input', { class: 'input', id: 'lotp', type: 'text', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', placeholder: '••••', 'aria-label': t('Sign-in code') });
    var err = h('div', { class: 'errtext hide', role: 'alert' });
    var step1 = h('div', { class: 'col' }), step2 = h('div', { class: 'col hide' });
    var phone = '';
    function showErr(m) { err.textContent = m || ''; err.classList.toggle('hide', !m); }
    var sendBtn = h('button', { class: 'btn block', id: 'lsend', type: 'button' }, t('Send code'));
    var verifyBtn = h('button', { class: 'btn block', id: 'lverify', type: 'button' }, t('Sign in'));
    function send() {
      showErr(''); phone = phoneIn.value.replace(/\D/g, '').slice(-10);
      if (phone.length !== 10) { showErr(t('Enter your 10-digit mobile number.')); return Promise.resolve(); }
      var body = { phone: phone, appType: 'DRIVER' }; if (emailIn.value.trim()) body.email = emailIn.value.trim();
      return api('/api/auth/send-otp', { body: body, anon: true }).then(function (r) {
        if (!r.ok) {
          var code = r.data && r.data.code;
          if (code === 'EMAIL_REQUIRED' || code === 'INVALID_EMAIL') { emailWrap.classList.remove('hide'); emailIn.focus(); }
          showErr(errMsg(r, t('Could not send the code. Try again.'))); return;
        }
        step1.classList.add('hide'); step2.classList.remove('hide');
        document.getElementById('lsentto').textContent = t('Code sent to {to}', { to: r.data.maskedEmail || r.data.maskedPhone || ('+91 ' + phone) });
        otpIn.focus();
      });
    }
    function verify() {
      showErr(''); var otp = otpIn.value.replace(/\D/g, '');
      if (otp.length < 4) { showErr(t('Enter the code we sent.')); return Promise.resolve(); }
      return api('/api/auth/verify-otp', { body: { phone: phone, otp: otp, appType: 'DRIVER' }, anon: true }).then(function (r) {
        if (!r.ok) { showErr(errMsg(r, t('That code did not work. Check it and try again.'))); return; }
        var d = r.data;
        if (d.user && d.user.role === 'FLEET_OWNER') { saveToken(d.token, 'FLEET_OWNER'); afterSignIn(); return; }
        if (!d.user || d.user.role !== 'DRIVER') {
          return api('/api/driver/application-status', { query: { phone: phone }, anon: true }).then(function (s) {
            var st = s.data && s.data.status;
            if (st === 'PENDING') showErr(t('Your application is waiting for approval. You can sign in once it is approved.'));
            else if (st === 'REJECTED') showErr(t('Your application was not approved.') + (s.data.reason ? ' ' + s.data.reason : ''));
            else showErr(t('This number is not a Vaayu Partner yet. Use Apply to join.'));
          });
        }
        if (d.driverProfileId) VP.s.driverId = d.driverProfileId;
        saveToken(d.token, 'DRIVER'); afterSignIn();
      });
    }
    sendBtn.addEventListener('click', function () { busy(sendBtn, send); });
    verifyBtn.addEventListener('click', function () { busy(verifyBtn, verify); });
    phoneIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') sendBtn.click(); });
    otpIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') verifyBtn.click(); });
    step1.append(h('div', { class: 'field' }, h('label', { for: 'lphone' }, t('Mobile number')), h('div', { class: 'phone' }, h('span', null, '+91'), phoneIn)), emailWrap, sendBtn);
    step2.append(h('p', { class: 'muted', id: 'lsentto' }), field(t('Sign-in code'), otpIn, null, 'lotp'), verifyBtn,
      h('button', { class: 'link', type: 'button', onclick: function () { step2.classList.add('hide'); step1.classList.remove('hide'); otpIn.value = ''; showErr(''); } }, t('Use a different number')));
    var pts = [['shield', 'Safe and verified', 'Every partner is checked before getting orders.'], ['wallet', 'Clear earnings', 'See what you earned on every trip, with no surprises.'], ['clock', 'Work when you want', 'Go online when you are ready, offline when you are done.']];
    return h('div', { class: 'auth' }, authTop(),
      h('section', { class: 'hero' }, h('div', { class: 'col' }, h('span', { class: 'peyebrow' }, 'Vaayu Partner'), h('h1', null, t('Drive with Vaayu.'), ' ', h('em', null, t('Earn on your terms.'))), h('p', { class: 'plead' }, t('Take delivery orders in your city, keep track of every rupee, and get paid.')),
        h('div', { class: 'pts' }, pts.map(function (p) { return h('div', { class: 'pt' }, h('span', { class: 'ic' }, ico(p[0])), h('div', null, h('b', null, t(p[1])), h('span', null, t(p[2])))); }))), h('p', { class: 'made' }, 'Made proudly in Bharath')),
      h('section', { class: 'formside' },
        h('div', { class: 'inner' }, h('h1', null, t('Sign in')), h('p', { class: 'muted' }, t('Use the mobile number you registered with.')), step1, step2, err,
          h('div', { class: 'card flat' }, h('h3', null, t('New to Vaayu Partner?')), h('div', { class: 'small muted' }, t('Apply in a few minutes. You need your vehicle papers and a clear photo.')), h('div', { class: 'sp' }), h('button', { class: 'btn ghost block', id: 'lapply', type: 'button', onclick: function () { go('/apply'); } }, t('Apply to drive'))))));
  }
  function afterSignIn() {
    VP.shellBuilt = false;
    var run = function () { (VP.after.signIn || []).forEach(function (f) { try { f(); } catch (e) {} }); go(VP.s.role === 'FLEET_OWNER' ? '/fleet' : '/duty'); };
    if (VP.s.role === 'FLEET_OWNER') run(); else VP.refreshProfile().then(run);
  }
  route('/login', { auth: false, bare: true, redirectIfIn: true, title: 'Sign in', view: loginView });

  /* ---------- Export shared helpers ---------- */
  VP.h = h; VP.ico = ico; VP.t = t; VP.rupees = rupees; VP.when = when; VP.dayLabel = dayLabel; VP.toast = toast; VP.dialog = dialog; VP.confirm = confirmBox; VP.busy = busy;
  VP.api = api; VP.errMsg = errMsg; VP.go = go; VP.route = route; VP.card = card; VP.sect = sect; VP.empty = empty; VP.item = item; VP.field = field; VP.pageHead = pageHead;
  VP.langSwitch = langSwitch; VP.authTop = authTop; VP.initials = initials; VP.saveToken = saveToken; VP.afterSignIn = afterSignIn;
  VP.onLeave = function (f) { VP.leave.push(f); };
  VP.afterShell = function (f) { (VP.after.shell = VP.after.shell || []).push(f); };
  VP.afterSignInHook = function (f) { (VP.after.signIn = VP.after.signIn || []).push(f); };

  /* ---------- Start ---------- */
  window.addEventListener('hashchange', function () { VP.render(); });
  window.addEventListener('load', function () {
    var have = readToken();
    if (have) {
      if (VP.s.role === 'FLEET_OWNER') { (VP.after.signIn || []).forEach(function (f) { try { f(); } catch (e) {} }); VP.render(); return; }
      VP.refreshProfile().then(function (r) { if (r.ok) (VP.after.signIn || []).forEach(function (f) { try { f(); } catch (e) {} }); VP.render(); });
    } else VP.render();
  });
})();
