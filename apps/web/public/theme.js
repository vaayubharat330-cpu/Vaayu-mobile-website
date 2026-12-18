/* Light or dark: "auto" follows the device, or the person picks one in Settings. Loaded first so the page never flashes the wrong theme. */
(function () {
  var K = 'vaayu_theme';
  function pref() { try { var v = localStorage.getItem(K); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function apply() { var r = document.documentElement, p = pref(); if (p === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', p); }
  function isDark() { var p = pref(); if (p === 'dark') return true; if (p === 'light') return false; try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; } }
  window.VaayuTheme = {
    get: pref, isDark: isDark,
    set: function (v) { try { if (v === 'auto') localStorage.removeItem(K); else localStorage.setItem(K, v); } catch (e) {} apply(); try { window.dispatchEvent(new Event('vaayu-theme')); } catch (e) {} }
  };
  apply();
})();
