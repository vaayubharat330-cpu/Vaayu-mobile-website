// Loads the Google Maps JavaScript library for a page, only when the server says Google is on and within today's limit.
// Not used by any page yet: the website maps still draw with Leaflet until Google's Maps JavaScript API is confirmed on the key.
//   VaayuMaps.config()  -> { provider: 'google' | 'osm', key?, message? }   (counts as one map load on the server)
//   VaayuMaps.google()  -> google.maps once loaded, or null (use the Leaflet map)
(function () {
  const V = (window.VaayuMaps = window.VaayuMaps || {});
  let cfgPromise = null;
  let libPromise = null;
  V.config = function () {
    if (!cfgPromise) {
      cfgPromise = fetch('/api/maps/config', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => (d && d.success ? d : { provider: 'osm' }))
        .catch(() => ({ provider: 'osm' }));
    }
    return cfgPromise;
  };
  V.google = function () {
    if (libPromise) return libPromise;
    libPromise = V.config().then((cfg) => {
      if (cfg.provider !== 'google' || !cfg.key) return null;
      if (window.google && window.google.maps) return window.google.maps;
      return new Promise((resolve) => {
        window.__vaayuGmapsReady = () => resolve(window.google && window.google.maps ? window.google.maps : null);
        window.gm_authFailure = () => resolve(null); // key refused: the page keeps its Leaflet map
        const s = document.createElement('script');
        s.async = true;
        s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(cfg.key) + '&v=weekly&callback=__vaayuGmapsReady';
        s.onerror = () => resolve(null);
        document.head.appendChild(s);
      });
    });
    return libPromise;
  };
})();
