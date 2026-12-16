// Shows the website in Telugu or Hindi. The pages are written in English; this swaps each text it has a
// translation for, as the page draws it, and puts the English back when the person picks English again.
// A text with no translation stays in English, so nothing is ever blank.
(function () {
  var KEY = 'vaayu_lang';
  var STR = window.VAAYU_STRINGS || { te: {}, hi: {} };
  var lang = 'en';
  try { lang = localStorage.getItem(KEY) || 'en'; } catch (e) {}
  if (!/^(en|te|hi)$/.test(lang)) lang = 'en';

  // Texts that carry a name or a number: [pattern, Telugu, Hindi].
  var PATTERNS = [
    [/^Hi (.+), where to\?$/, '$1 గారు, ఎక్కడికి?', 'नमस्ते $1, कहाँ भेजना है?'],
    [/^Good (morning|afternoon|evening), (.+)$/, 'నమస్తే, $2', 'नमस्ते, $2'],
    [/^Wallet ₹(.+)$/, 'వాలెట్ ₹$1', 'वॉलेट ₹$1'],
    [/^Step (\d+) of (\d+)$/, 'దశ $1 / $2', 'चरण $1 / $2'],
    [/^(\d+) min$/, '$1 నిమి', '$1 मिनट'],
    [/^(\d+(?:\.\d+)?) km$/, '$1 కి.మీ.', '$1 किमी'],
    [/^Carries up to (.+)$/, '$1 వరకు తీసుకువెళ్తుంది', '$1 तक ले जाता है'],
  ];

  var ORIGINAL = typeof WeakMap === 'function' ? new WeakMap() : null; // text node -> English
  var MINE = typeof WeakMap === 'function' ? new WeakMap() : null;     // text node -> what we wrote
  var ATTRS = ['placeholder', 'aria-label', 'title'];
  var SKIP = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, TEXTAREA: 1, NOSCRIPT: 1 };

  var LOWER = {};
  function lowerDict(code) {
    if (LOWER[code]) return LOWER[code];
    var out = {}, d = STR[code] || {};
    for (var k in d) if (Object.prototype.hasOwnProperty.call(d, k)) { var lk = k.toLowerCase(); if (!Object.prototype.hasOwnProperty.call(out, lk)) out[lk] = d[k]; }
    return (LOWER[code] = out);
  }

  function lookup(text) {
    if (lang === 'en' || !text) return null;
    var dict = STR[lang] || {};
    if (Object.prototype.hasOwnProperty.call(dict, text)) return dict[text];
    var low = lowerDict(lang), lt = text.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(low, lt)) return low[lt];
    // Keep leading emoji, arrows or marks as they are: "📍 Where is my driver?" or "Track live ➔".
    var m = text.match(/^([^A-Za-z0-9]*?)([A-Za-z0-9][\s\S]*?)([\s➔→›»:.!?…]*)$/);
    if (m && (m[1] || m[3])) {
      if (Object.prototype.hasOwnProperty.call(dict, m[2])) return m[1] + dict[m[2]] + m[3];
      if (Object.prototype.hasOwnProperty.call(dict, m[2] + m[3])) return m[1] + dict[m[2] + m[3]];
      if (Object.prototype.hasOwnProperty.call(low, m[2].toLowerCase())) return m[1] + low[m[2].toLowerCase()] + m[3];
    }
    for (var i = 0; i < PATTERNS.length; i++) {
      var p = PATTERNS[i];
      if (p[0].test(text)) return text.replace(p[0], lang === 'te' ? p[1] : p[2]);
    }
    return null;
  }

  function doText(node) {
    var parent = node.parentNode;
    if (!parent || SKIP[parent.nodeName] || (parent.closest && parent.closest('[data-no-translate]'))) return;
    var now = node.nodeValue;
    var english;
    if (MINE && MINE.get(node) === now) english = ORIGINAL.get(node); // still our own translation
    else { english = now; if (ORIGINAL) ORIGINAL.set(node, now); }   // new English from the page
    var trimmed = english.trim();
    if (!trimmed || !/[A-Za-z]/.test(trimmed)) return;
    var t = lookup(trimmed);
    var want = t == null ? english : english.replace(trimmed, t);
    if (want !== now) { node.nodeValue = want; }
    if (MINE) MINE.set(node, want);
  }

  // A sentence split across several text nodes by the page (for example "Hi ", name, ", where to?").
  // The English parts are kept so they can be put back.
  function doJoined(el) {
    if (!el || el.children.length || el.childNodes.length < 2) return false;
    var nodes = el.childNodes;
    for (var k = 0; k < nodes.length; k++) if (nodes[k].nodeType !== 3) return false;
    var whole = el.textContent;
    if (!(el._vParts && el._vMine === whole)) {
      el._vParts = [];
      for (var i = 0; i < nodes.length; i++) el._vParts.push(nodes[i].nodeValue);
    }
    var english = el._vParts.join('');
    var t = lang === 'en' ? null : lookup(english.trim());
    if (t == null) {
      if (el._vMine === whole) for (var r = 0; r < nodes.length; r++) nodes[r].nodeValue = el._vParts[r] || '';
      el._vMine = null;
      return lang === 'en' ? false : false;
    }
    nodes[0].nodeValue = t;
    for (var j = 1; j < nodes.length; j++) nodes[j].nodeValue = '';
    el._vMine = el.textContent;
    return true;
  }

  function doAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      var store = 'data-en-' + a;
      var now = el.getAttribute(a);
      var english = el.getAttribute(store) !== null && el._vAttr && el._vAttr[a] === now ? el.getAttribute(store) : now;
      el.setAttribute(store, english);
      var t = lookup(english.trim());
      var want = t == null ? english : t;
      if (want !== now) el.setAttribute(a, want);
      (el._vAttr || (el._vAttr = {}))[a] = want;
    }
  }

  var busy = false;
  function walk(root) {
    if (!root) return;
    busy = true;
    try {
      if (root.nodeType === 3) { doText(root); return; }
      if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
      var els = [root].concat(Array.prototype.slice.call(root.querySelectorAll('*')));
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (SKIP[el.nodeName]) continue;
        doAttrs(el);
        if (doJoined(el)) continue;
        for (var j = 0; j < el.childNodes.length; j++) if (el.childNodes[j].nodeType === 3) doText(el.childNodes[j]);
      }
    } finally { busy = false; }
  }

  var queued = [];
  var timer = null;
  function flush() {
    timer = null;
    var list = queued; queued = [];
    for (var i = 0; i < list.length; i++) walk(list[i]);
  }
  var observer = new MutationObserver(function (records) {
    if (busy) return;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'childList') for (var j = 0; j < r.addedNodes.length; j++) queued.push(r.addedNodes[j]);
      else queued.push(r.target);
    }
    if (!timer) timer = (window.requestAnimationFrame || setTimeout)(flush);
  });

  function start() {
    document.documentElement.lang = lang === 'te' ? 'te' : lang === 'hi' ? 'hi' : 'en';
    walk(document.body);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  window.VaayuI18n = {
    get: function () { return lang; },
    // Pick a language: 'en', 'te' or 'hi'. Remembered on this browser.
    set: function (next) {
      if (!/^(en|te|hi)$/.test(next) || next === lang) return;
      lang = next;
      try { localStorage.setItem(KEY, next); } catch (e) {}
      document.documentElement.lang = next;
      walk(document.body);
      try { window.dispatchEvent(new CustomEvent('vaayu-language', { detail: next })); } catch (e) {}
    },
    t: function (text) { var t = lookup(text); return t == null ? text : t; },
  };

  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
