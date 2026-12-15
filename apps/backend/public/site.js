// Language buttons on the product pages. The texts are swapped by /vaayu-i18n.js.
(function () {
  var buttons = document.querySelectorAll('[data-lang]');
  function mark() {
    var cur = window.VaayuI18n ? window.VaayuI18n.get() : 'en';
    buttons.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-lang') === cur); b.setAttribute('aria-pressed', b.getAttribute('data-lang') === cur ? 'true' : 'false'); });
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { if (window.VaayuI18n) window.VaayuI18n.set(b.getAttribute('data-lang')); mark(); }); });
  window.addEventListener('vaayu-language', mark);
  mark();
})();
