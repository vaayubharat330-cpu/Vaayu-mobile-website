import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../styles/brand-v2.css';
window.React = React;
window.ReactDOM = ReactDOM;

    const { useState, useEffect, useRef } = React;

    function PublicTrackApp() {
      const urlParams = new URLSearchParams(window.location.search);
      const initialToken = urlParams.get('token') || '';
      const [trackingToken, setTrackingToken] = useState(initialToken);
      const [tokenInput, setTokenInput] = useState(initialToken);
      const [trip, setTrip] = useState(null);
      const [loading, setLoading] = useState(Boolean(initialToken));
      const [lastUpdated, setLastUpdated] = useState(null);
      const mapRef = useRef(null);
      const markersRef = useRef({ driver: null, pickup: null, drop: null });

      useEffect(() => {
        if (!trackingToken) {
          setTrip(null);
          setLoading(false);
          return undefined;
        }
        let cancelled = false;
        let timer = null;

        const fetchStatus = async (isInitial) => {
          if (isInitial) setLoading(true);
          try {
            const r = await fetch(`/api/public/tracking/${encodeURIComponent(trackingToken)}`, { cache: 'no-store' });
            const data = await r.json().catch(() => ({}));
            if (cancelled) return;
            if (r.ok && data?.success && data.trip) {
              setTrip(data.trip);
              setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
              if (['DELIVERED', 'CANCELLED', 'FAILED'].includes(data.trip.status) && timer) {
                clearInterval(timer);
                timer = null;
              }
            } else if (isInitial) {
              setTrip(null);
            }
          } catch (_) {
            if (isInitial && !cancelled) setTrip(null);
          } finally {
            if (isInitial && !cancelled) setLoading(false);
          }
        };

        fetchStatus(true);
        timer = setInterval(() => fetchStatus(false), 5000);
        return () => {
          cancelled = true;
          if (timer) clearInterval(timer);
        };
      }, [trackingToken]);

      const handleLookupSubmit = (e) => {
        e.preventDefault();
        const trimmed = tokenInput.trim();
        if (!trimmed) return;
        const nextUrl = `${window.location.pathname}?token=${encodeURIComponent(trimmed)}`;
        window.history.replaceState({}, '', nextUrl);
        setTrackingToken(trimmed);
      };

      // Initialize & dynamically update Leaflet Live Tracking Map
      useEffect(() => {
        if (!window.L || !trip) return;
        const pickup = [Number(trip.pickupLat), Number(trip.pickupLng)];
        const drop = [Number(trip.dropLat), Number(trip.dropLng)];
        const driver = [Number(trip.driverLat), Number(trip.driverLng)];
        const driverHasLocation = Number.isFinite(driver[0]) && Number.isFinite(driver[1]);

        if (!mapRef.current) {
          const timerId = setTimeout(() => {
            const container = document.getElementById('public-map-container');
            if (!container || mapRef.current) return;
            const map = L.map('public-map-container', { zoomControl: false }).setView(pickup, 13);
            if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
              window.VaayuMapEngine.attachBaseLayer(map, { style: 'dark' });
            } else {
              L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
                maxZoom: 20,
                subdomains: 'abcd'
              }).addTo(map);
            }

            const pIcon = L.divIcon({ html: '<div style="font-size:24px;">📍</div>', className: 'pickup-pin' });
            markersRef.current.pickup = L.marker(pickup, { icon: pIcon }).addTo(map).bindPopup(`<b>Pickup: ${trip.pickupAddress || 'Origin'}</b>`);

            const dIcon = L.divIcon({ html: '<div style="font-size:24px;">🎯</div>', className: 'drop-pin' });
            markersRef.current.drop = L.marker(drop, { icon: dIcon }).addTo(map).bindPopup(`<b>Destination: ${trip.dropAddress || 'Drop'}</b>`);

            if (driverHasLocation) {
              const truckIcon = L.divIcon({
                html: '<div style="font-size:28px; filter: drop-shadow(0 0 10px #FE8006);">🚚</div>',
                className: 'truck-pin'
              });
              markersRef.current.driver = L.marker(driver, { icon: truckIcon }).addTo(map).bindPopup(`<b>Live Driver: ${trip.driverName || 'Assigned Captain'}</b>`);
            }

            if (window.VaayuMapEngine) {
              window.VaayuMapEngine.drawRoute(map, [pickup, drop], {
                color: '#FE8006', weight: 5, fitBounds: false
              }).catch(() => {});
            }
            map.fitBounds(driverHasLocation ? [pickup, driver, drop] : [pickup, drop], { padding: [24, 24] });
            mapRef.current = map;
          }, 150);
          return () => clearTimeout(timerId);
        }

        if (driverHasLocation) {
          if (markersRef.current.driver) {
            markersRef.current.driver.setLatLng(driver);
          } else {
            const truckIcon = L.divIcon({
              html: '<div style="font-size:28px; filter: drop-shadow(0 0 10px #FE8006);">🚚</div>',
              className: 'truck-pin'
            });
            markersRef.current.driver = L.marker(driver, { icon: truckIcon }).addTo(mapRef.current).bindPopup(`<b>Live Driver: ${trip.driverName || 'Assigned Captain'}</b>`);
          }
        }
      }, [trip]);

      const MILESTONES = [
        { key: 'CONFIRMED', label: 'Confirmed', activeStates: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'DELIVERED'] },
        { key: 'ASSIGNED', label: 'Assigned', activeStates: ['DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'DELIVERED'] },
        { key: 'IN_TRANSIT', label: 'In Transit', activeStates: ['PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'DELIVERED'] },
        { key: 'DELIVERED', label: 'Delivered', activeStates: ['DELIVERED'] },
      ];

      return (
        <div className="min-h-screen flex flex-col text-slate-100 w-full max-w-2xl mx-auto">
          
          {/* HEADER */}
          <div className="v2-page-head" style={{ padding: '28px 16px 0' }}>
            <div>
              <span className="v2-eyebrow">Live tracking</span>
              <h1 style={{ font: '800 28px/34px var(--display)', margin: '6px 0 0' }}>{trip?.senderName || 'Shipment status'}</h1>
            </div>
            <span className="v2-chip-live"><span className="dot"></span> Live</span>
          </div>

          {/* MAIN CONTAINER */}
          <main className="flex-1 space-y-4 p-4">
            {!trip && (
              <div className="space-y-4">
                <div role="alert" className="bg-slate-900 border border-amber-500/30 rounded-2xl p-4 text-sm text-slate-300">
                  {loading ? 'Loading shipment status…' : (trackingToken ? 'This tracking link is invalid or expired.' : 'Open the private tracking link shared by the sender.')}
                </div>
                {!loading && (
                  <form onSubmit={handleLookupSubmit} className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3 shadow-xl">
                    <h2 className="text-sm font-bold text-white">Track with your private link code</h2>
                    <p className="text-xs text-slate-400">Paste the tracking token from your dispatch SMS or business booking link.</p>
                    <input
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Paste tracking token..."
                      aria-label="Tracking token"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                    <button type="submit" className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs transition">
                      Track shipment
                    </button>
                  </form>
                )}
              </div>
            )}

            {trip && (
              <>
                {/* LIVE MAP */}
                <div className="bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden relative shadow-2xl">
                  <div id="public-map-container" className="h-64 w-full"></div>
                  <div className="absolute top-3 left-3 bg-slate-950/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-800 text-[11px] font-bold text-amber-400 shadow-lg">
                    {trip.status === 'DELIVERED'
                      ? 'Delivered safely'
                      : (trip.etaMinutes != null ? `Arriving in ${trip.etaMinutes} mins` : 'Working out arrival time…')}
                  </div>
                  {lastUpdated && (
                    <div className="absolute bottom-2 right-2 bg-slate-950/85 px-2.5 py-1 rounded-lg border border-slate-800 text-[10px] text-slate-400 font-mono">
                      Synced {lastUpdated}
                    </div>
                  )}
                </div>

                {/* STATUS BANNER & MILESTONE TIMELINE */}
                <div className="bg-slate-900 p-4 rounded-3xl border border-amber-500/30 space-y-3 shadow-xl">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[10px] text-slate-400 font-mono uppercase font-bold truncate">TRIP #{trip.id}</span>
                    <span className="text-xs bg-amber-500 text-slate-950 font-black px-3 py-1 rounded-full uppercase shrink-0">
                      {trip.status || 'STATUS'}
                    </span>
                  </div>
                  <h2 className="text-base font-black text-white">{trip.goodsDesc || 'Commercial Shipment'}</h2>
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {MILESTONES.map((step) => {
                      const done = step.activeStates.includes(trip.status);
                      return (
                        <div key={step.key} className="space-y-1">
                          <div className={`h-1.5 rounded-full ${done ? 'bg-emerald-400' : 'bg-slate-800'}`} />
                          <div className={`text-[10px] font-bold text-center ${done ? 'text-emerald-300' : 'text-slate-500'}`}>{step.label}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-xs text-slate-300 space-y-1.5 pt-2 border-t border-slate-800">
                    <div className="flex items-start space-x-2">
                      <span>Pickup:</span>
                      <span className="text-slate-400">{trip.pickupAddress}</span>
                    </div>
                    <div className="flex items-start space-x-2">
                      <span>Drop:</span>
                      <span className="text-cyan-400 font-semibold">{trip.dropAddress}</span>
                    </div>
                  </div>
                </div>

                {/* DRIVER INFO CARD */}
                <div className="bg-slate-900 p-4 rounded-3xl border border-slate-800 flex items-center justify-between shadow-xl gap-3">
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-12 h-12 bg-slate-800 rounded-2xl flex items-center justify-center text-xl font-bold text-amber-400 border border-slate-700 shrink-0">
                      👤
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-white text-sm truncate">{trip.driverName || 'Finding a nearby driver…'}</h3>
                      <p className="text-xs text-slate-400 font-mono truncate">
                        {trip.vehicleName || 'Vaayu Fleet'}{trip.vehicleNumber ? ` • ${trip.vehicleNumber}` : ''}
                      </p>
                    </div>
                  </div>
                  {trip.driverPhone && (
                    <a href={`tel:${trip.driverPhone}`} className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-2xl text-xs flex items-center space-x-1.5 shadow-lg shadow-emerald-500/20 shrink-0 transition">
                      <i className="fa-solid fa-phone"></i>
                      <span>Call Driver</span>
                    </a>
                  )}
                </div>

                {/* PROOF OF DELIVERY SUMMARY */}
                {(trip.podSignature || (trip.podPhotos && trip.podPhotos.length > 0)) && (
                  <div className="bg-emerald-950/30 p-4 rounded-3xl border border-emerald-500/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-emerald-400 uppercase tracking-wider">Proof of delivery recorded</span>
                      {trip.podPhotos && trip.podPhotos.length > 0 && (
                        <span className="text-[11px] text-emerald-300 font-mono">{trip.podPhotos.length} Photo(s)</span>
                      )}
                    </div>
                    {trip.podSignature && (
                      <p className="text-xs text-slate-300">Digital Sign-off: <span className="font-semibold text-white">{trip.podSignature}</span></p>
                    )}
                  </div>
                )}
              </>
            )}

          </main>

          {/* FOOTER BRANDING */}
          <footer className="p-4 text-center border-t border-slate-900 text-slate-600 text-[11px] font-semibold">
            Powered by Vaayu Commercial Logistics Network
          </footer>

        </div>
      );
    }

    ReactDOM.createRoot(document.getElementById('public-track-root')).render(<PublicTrackApp />);
  