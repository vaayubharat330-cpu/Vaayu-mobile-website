(function attachVaayuMapEngine(global) {
  const apiPath = '/api/routing/calculate';

  function ensureMapStyles() {}

  const LAYER_STYLES = {
    dark: {
      label: 'Dark',
      type: 'raster',
      url: '/api/map/tiles/osm/{z}/{x}/{y}.png',
      proxyUrl: '/api/map/tiles/street/{z}/{x}/{y}.png',
      darkFilter: true,
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    },
    street: {
      label: 'Street',
      type: 'raster',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      proxyUrl: '/api/map/tiles/street/{z}/{x}/{y}.png',
      darkFilter: false,
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri &amp; OpenStreetMap contributors'
    },
    vector: {
      label: 'Vector',
      type: 'vector',
      styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
      fallbackTheme: 'street',
      attribution: '&copy; OpenFreeMap &copy; OpenStreetMap contributors'
    }
  };


  // Google basemap. The Leaflet map stays (markers, routes, pins); Google draws the map underneath and follows it.
  let cfgPromise = null;
  let libPromise = null;
  function mapsConfig() {
    if (!cfgPromise) {
      cfgPromise = fetch('/api/maps/config', { cache: 'no-store' }).then(r => r.json())
        .then(d => (d && d.success ? d : { provider: 'osm' })).catch(() => ({ provider: 'osm' }));
    }
    return cfgPromise;
  }
  function loadGoogle() {
    if (libPromise) return libPromise;
    libPromise = mapsConfig().then(cfg => {
      if (cfg.provider !== 'google' || !cfg.key) return null;
      if (global.google && global.google.maps && global.google.maps.Map) return global.google.maps;
      return new Promise(resolve => {
        global.__vaayuGmapsReady = () => resolve(global.google && global.google.maps ? global.google.maps : null);
        global.gm_authFailure = () => { global.__vaayuGoogleFailed = true; resolve(null); };
        const sc = document.createElement('script');
        sc.async = true;
        sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(cfg.key) + '&v=weekly&callback=__vaayuGmapsReady';
        sc.onerror = () => resolve(null);
        document.head.appendChild(sc);
      });
    });
    return libPromise;
  }
  let darkStylePromise = null;
  function darkMapStyle() {
    if (!darkStylePromise) darkStylePromise = fetch('/map-dark-style.json').then(r => r.json()).catch(() => null);
    return darkStylePromise;
  }
  function buildGoogleLayer(gm) {
    return global.L.Layer.extend({
      onAdd(map) {
        this._m = map;
        const div = global.L.DomUtil.create('div', 'vaayu-google-base');
        div.style.cssText = 'position:absolute;top:0;left:0;right:0;bottom:0;z-index:0;';
        map.getContainer().insertBefore(div, map.getContainer().firstChild);
        this._div = div;
        const c = map.getCenter();
        this._g = new gm.Map(div, { center: { lat: c.lat, lng: c.lng }, zoom: map.getZoom(), disableDefaultUI: true,
          gestureHandling: 'none', keyboardShortcuts: false, clickableIcons: false, isFractionalZoomEnabled: true });
        // Follow the browser's light or dark setting with the dark Google map style.
        this._mq = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
        this._applyStyle = () => darkMapStyle().then(st => { if (this._g) this._g.setOptions({ styles: isDarkScheme() && st ? st : null }); });
        this._applyStyle();
        if (this._mq && this._mq.addEventListener) this._mq.addEventListener('change', this._applyStyle);
        global.addEventListener('vaayu-theme', this._applyStyle);
        this._sync = () => { const k = map.getCenter(); this._g.moveCamera({ center: { lat: k.lat, lng: k.lng }, zoom: map.getZoom() }); };
        this._anim = (e) => { this._g.moveCamera({ center: { lat: e.center.lat, lng: e.center.lng }, zoom: e.zoom }); };
        map.on('move zoom moveend zoomend resize viewreset', this._sync, this);
        map.on('zoomanim', this._anim, this);
        setTimeout(this._sync, 50);
      },
      onRemove(map) {
        map.off('move zoom moveend zoomend resize viewreset', this._sync, this);
        map.off('zoomanim', this._anim, this);
        if (this._mq && this._mq.removeEventListener) this._mq.removeEventListener('change', this._applyStyle);
        global.removeEventListener('vaayu-theme', this._applyStyle);
        if (this._div && this._div.parentNode) this._div.parentNode.removeChild(this._div);
      }
    });
  }

  function hasWebGlSupport() {
    try {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch (_) {
      return false;
    }
  }

  function buildRasterLayer(themeKey) {
    ensureMapStyles();
    const spec = LAYER_STYLES[themeKey] || LAYER_STYLES.dark;
    const layer = global.L.tileLayer(spec.url, {
      maxZoom: spec.maxZoom || 19,
      attribution: spec.attribution
    });
    layer.on('add', () => {
      try {
        const c = layer.getContainer && layer.getContainer();
        if (c) {
          c.classList.toggle('vaayu-dark-tiles', Boolean(spec.darkFilter));
        }
      } catch (_) {}
    });
    let errorCount = 0;
    let switchedToProxy = false;
    layer.on('tileerror', (evt) => {
      errorCount += 1;
      if (evt && evt.tile && !evt.tile.dataset.vaayuProxyTried && evt.coords && spec.proxyUrl) {
        evt.tile.dataset.vaayuProxyTried = '1';
        const { z, x, y } = evt.coords;
        evt.tile.src = spec.proxyUrl
          .replace('{z}', String(z))
          .replace('{x}', String(x))
          .replace('{y}', String(y));
      }
      if (!switchedToProxy && errorCount >= 3 && layer.setUrl && spec.proxyUrl) {
        switchedToProxy = true;
        layer.setUrl(spec.proxyUrl);
      }
    });
    return layer;
  }

  function buildLayerForStyle(styleKey) {
    ensureMapStyles();
    const key = LAYER_STYLES[styleKey] ? styleKey : 'dark';
    const spec = LAYER_STYLES[key];
    if (spec.type === 'vector' && global.L && typeof global.L.maplibreGL === 'function' && hasWebGlSupport()) {
      try {
        return global.L.maplibreGL({
          style: spec.styleUrl,
          attribution: spec.attribution,
          interactive: false
        });
      } catch (_) {
        return buildRasterLayer(spec.fallbackTheme || 'dark');
      }
    }
    return buildRasterLayer(key);
  }

  function attachBaseLayer(map, options = {}) {
    if (!map || !global.L) return null;
    ensureMapStyles();
    const defaultStyle = options.style && LAYER_STYLES[options.style] ? options.style : (global.document && global.document.body && global.document.body.classList.contains('vx-light') && LAYER_STYLES.street ? 'street' : 'dark');
    let currentKey = defaultStyle;
    let currentLayer = buildLayerForStyle(currentKey).addTo(map);
    map._vaayuBaseLayer = currentLayer;

    // Google first: when the server says Google is on (and within today's limit), swap the base for Google's map.
    loadGoogle().then(gm => {
      if (!gm || !map._container) return;
      try {
        const g = new (buildGoogleLayer(gm))();
        if (currentLayer && map.hasLayer(currentLayer)) map.removeLayer(currentLayer);
        g.addTo(map);
        currentLayer = g;
        map._vaayuBaseLayer = g;
        currentKey = 'google';
        map._vaayuGoogle = true;
        const sw = map.getContainer().querySelector('.vaayu-map-switcher');
        if (sw) sw.style.display = 'none';
      } catch (_) {}
    });

    const setStyle = (nextKey) => {
      if (!LAYER_STYLES[nextKey] || nextKey === currentKey) return;
      const nextLayer = buildLayerForStyle(nextKey);
      try {
        if (currentLayer && map.hasLayer(currentLayer)) map.removeLayer(currentLayer);
      } catch (_) {}
      currentLayer = nextLayer.addTo(map);
      if (typeof currentLayer.bringToBack === 'function') {
        try { currentLayer.bringToBack(); } catch (_) {}
      }
      map._vaayuBaseLayer = currentLayer;
      currentKey = nextKey;
    };

    if (options.showSwitcher !== false && typeof global.L.Control === 'function') {
      try {
        const SwitcherControl = global.L.Control.extend({
          options: { position: options.switcherPosition || 'topright' },
          onAdd: () => {
            const container = global.L.DomUtil.create('div', 'vaayu-map-switcher');
            container.style.cssText = 'display:flex;gap:4px;background:rgba(15,23,42,0.92);padding:4px;border-radius:10px;border:1px solid rgba(51,65,85,0.9);box-shadow:0 4px 12px rgba(0,0,0,0.45);backdrop-filter:blur(6px);';
            const buttons = {};
            const keys = (typeof global.L.maplibreGL === 'function' && hasWebGlSupport())
              ? ['dark', 'street', 'vector']
              : ['dark', 'street'];
            const renderButtons = () => {
              keys.forEach(k => {
                const btn = buttons[k];
                if (!btn) return;
                const active = k === currentKey;
                btn.style.background = active ? '#FE8006' : 'transparent';
                btn.style.color = active ? '#061a36' : '#cbd5e1';
              });
            };
            keys.forEach(k => {
              const btn = global.L.DomUtil.create('button', '', container);
              btn.type = 'button';
              btn.textContent = LAYER_STYLES[k].label;
              btn.style.cssText = 'border:none;border-radius:7px;padding:3px 8px;font-size:10px;font-weight:700;cursor:pointer;font-family:Inter,sans-serif;transition:all 150ms;';
              global.L.DomEvent.disableClickPropagation(btn);
              global.L.DomEvent.on(btn, 'click', (ev) => {
                global.L.DomEvent.stop(ev);
                setStyle(k);
                renderButtons();
              });
              buttons[k] = btn;
            });
            renderButtons();
            return container;
          }
        });
        new SwitcherControl().addTo(map);
      } catch (_) {}
    }

    return {
      get layer() { return currentLayer; },
      setStyle
    };
  }

  function normalizePoints(points) {
    return (points || []).map(point => Array.isArray(point)
      ? { lat: Number(point[0]), lng: Number(point[1]) }
      : { lat: Number(point.lat), lng: Number(point.lng) });
  }

  async function calculateRoute(points, options = {}) {
    const waypoints = normalizePoints(points);
    if (waypoints.length < 2 || waypoints.some(point =>
      !Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
      Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180)) {
      throw new Error('Choose at least two valid map points to calculate a route.');
    }

    const response = await fetch(apiPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pickupLat: waypoints[0].lat,
        pickupLng: waypoints[0].lng,
        dropLat: waypoints[waypoints.length - 1].lat,
        dropLng: waypoints[waypoints.length - 1].lng,
        intermediateStops: waypoints.slice(1, -1),
        vehicleId: options.vehicleId,
        isOutstation: options.isOutstation
      })
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Map routing is unavailable.');
    return result;
  }

  // Brand look: Vaayu Orange route in dark mode; Vaayu Navy with a very thin orange edge in light mode.
  function isDarkScheme() {
    if (global.VaayuTheme) return global.VaayuTheme.isDark();
    try { return !!(global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }

  // The Vaayu pin for pickup and drop (tip at the bottom centre). Navy in light mode, orange in dark mode.
  function pinIcon(width) {
    const w = width || 34;
    const h = Math.round(w * 163 / 122);
    const src = isDarkScheme() ? '/brand/pin_dark.svg' : '/brand/pin_light.svg';
    return global.L.divIcon({
      html: '<img src="' + src + '" alt="" width="' + w + '" height="' + h + '" style="display:block;width:' + w + 'px;height:' + h + 'px;max-width:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.35));">',
      className: 'vaayu-pin',
      iconSize: [w, h],
      iconAnchor: [w / 2, h],
      popupAnchor: [0, -h + 6]
    });
  }

  function renderGeometry(map, points, options = {}) {
    if (!map || !global.L || !Array.isArray(points) || points.length < 2) return null;
    const dark = isDarkScheme();
    const weight = options.weight || 5;
    const color = options.isDegraded ? (options.degradedColor || '#FE8006') : (dark ? '#FE8006' : '#082346');
    const dash = options.isDegraded ? '8, 7' : (options.dashArray || null);
    const layers = [];
    if (!dark && !options.isDegraded) {
      // A very thin orange edge under the navy route.
      layers.push(global.L.polyline(points, { color: '#FE8006', weight: weight + 1.5, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }));
    }
    layers.push(global.L.polyline(points, { color, weight, opacity: options.opacity ?? 1, dashArray: dash, lineCap: 'round', lineJoin: 'round' }));
    const line = global.L.featureGroup(layers).addTo(map);
    if (options.fitBounds !== false) {
      // A map that was hidden or still resizing reports a tiny size and would zoom in too far: measure first.
      map.invalidateSize({ animate: false });
      const fit = function () { map.invalidateSize({ animate: false }); map.fitBounds(line.getBounds(), { padding: options.padding || [40, 40], maxZoom: options.maxZoom || 16, animate: false }); };
      fit();
      setTimeout(fit, 350);
    }
    return line;
  }

  async function drawRoute(map, points, options = {}) {
    const route = await calculateRoute(points, options);
    const geometry = route.routePoints?.length >= 2
      ? route.routePoints
      : normalizePoints(points).map(point => [point.lat, point.lng]);
    return { route, line: renderGeometry(map, geometry, { ...options, isDegraded: route.isDegraded }) };
  }

  // Only three vehicle looks: bike, auto, truck. Takes a vehicle id (v_2w, v_3w, v_ace ...) or a name.
  function vehicleKind(idOrName) {
    const v = String(idOrName || '').toLowerCase();
    if (/(^|[^a-z0-9])(v_)?2w|bike|scooter|two.?wheel/.test(v)) return 'bike';
    if (/3w|auto|rickshaw|three.?wheel/.test(v)) return 'auto';
    return 'truck';
  }

  // Top-down vehicle for the live driver marker, pointing up; glideTo turns it to face the way it moves.
  function vehicleIcon(kind, width) {
    const w = width || 30;
    const h = Math.round(w * 64 / 48);
    const k = ['bike', 'auto', 'truck'].indexOf(kind) >= 0 ? kind : 'truck';
    const src = '/brand/vehicles/' + k + (isDarkScheme() ? '_dark' : '_light') + '.svg';
    return global.L.divIcon({
      html: '<img class="vaayu-veh" src="' + src + '" alt="" width="' + w + '" height="' + h + '" style="display:block;width:' + w + 'px;height:' + h + 'px;max-width:none;transition:transform .4s linear;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.4));">',
      className: 'vaayu-vehicle',
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
      popupAnchor: [0, -h / 2]
    });
  }

  function bearing(a, b) {
    const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }

  // Slides a marker from where it is drawn to a new GPS fix instead of jumping. Fixes can be 5 to 15 s
  // apart, so the slide lasts about as long as the gap since the last fix (1 to 16 s).
  function glideTo(marker, latlng) {
    var to = L.latLng(latlng);
    var now = Date.now();
    var from = marker.getLatLng();
    var gap = marker._glideAt ? now - marker._glideAt : 2000;
    marker._glideAt = now;
    if (marker._glideRaf) { cancelAnimationFrame(marker._glideRaf); marker._glideRaf = null; }
    if (!from || from.distanceTo(to) < 1) return;
    if (from.distanceTo(to) >= 4) {
      const img = marker.getElement && marker.getElement() && marker.getElement().querySelector('.vaayu-veh');
      if (img) {
        const b = bearing(from, to), prev = marker._heading === undefined ? b : marker._heading;
        const diff = ((b - prev + 540) % 360) - 180;
        marker._heading = prev + diff;
        img.style.transform = 'rotate(' + marker._heading + 'deg)';
      }
    }
    if (from.distanceTo(to) > 1500 || (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches)) { marker.setLatLng(to); return; }
    var ms = Math.min(16000, Math.max(1000, gap)), t0 = now;
    (function step() {
      var k = Math.min(1, (Date.now() - t0) / ms);
      marker.setLatLng([from.lat + (to.lat - from.lat) * k, from.lng + (to.lng - from.lng) * k]);
      marker._glideRaf = k < 1 ? requestAnimationFrame(step) : null;
    })();
  }

  global.VaayuMapEngine = Object.freeze({
    glideTo,
    vehicleKind,
    vehicleIcon,
    LAYER_STYLES,
    attachBaseLayer,
    calculateRoute,
    drawRoute,
    renderGeometry,
    pinIcon
  });
})(window);
