import React from 'react';
import { activeAdminToken, openAdminExport, originalFetch, setActiveAdminToken, useEffect, useRef, useState } from '../core.jsx';
import { ApplicationPhotos } from './ApplicationPhotos.jsx';
import { PricingPolicyPanel } from './PricingPolicyPanel.jsx';
import { GoogleUsageCard } from './GoogleUsageCard.jsx';

export function AdminApp() {
      // Admin RBAC User Authentication State
      const [adminUser, setAdminUser] = useState(null);
      const [loginEmail, setLoginEmail] = useState('');
      const [loginPassword, setLoginPassword] = useState('');
      const [selectedLoginRole, setSelectedLoginRole] = useState(null);
      const [loginError, setLoginError] = useState('');
      const [isAuthenticating, setIsAuthenticating] = useState(false);

      // Active Tab State (Auto-selects first allowed tab)
      const [activeTab, setActiveTab] = useState('ANALYTICS');
      const [fareForm, setFareForm] = useState({ distanceKm: '10', durationMin: '30', helperCount: '0', extraDrops: '0', waitingMinutes: '0', isOutstation: false });
      const [farePreview, setFarePreview] = useState(null);
      const [fareError, setFareError] = useState('');
      const [fareBusy, setFareBusy] = useState(false);
      const runFarePreview = async () => {
        setFareBusy(true); setFareError('');
        try {
          const res = await fetch('/api/admin/fare/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fareForm) });
          const data = await res.json();
          if (!res.ok || !data.success) { setFareError(data.error || 'Could not work out the preview.'); setFarePreview(null); }
          else setFarePreview(data);
        } catch (e) { setFareError('Could not reach the server.'); }
        setFareBusy(false);
      };

      // System Data States
      const [analyticsData, setAnalyticsData] = useState(null);
      const [trips, setTrips] = useState([]);
      const [drivers, setDrivers] = useState([]);
      const [customers, setCustomers] = useState([]);
      const [vehicles, setVehicles] = useState([]);
      const [settings, setSettings] = useState({});
      const [tickets, setTickets] = useState([]);
      const [sosAlerts, setSosAlerts] = useState([]);
      // Live notices pushed over the websocket: call-back requests, new tickets and driver SOS.
      const [liveNotices, setLiveNotices] = useState([]);
      const [logs, setLogs] = useState([]);
      const [advertisements, setAdvertisements] = useState([]);
      const [zones, setZones] = useState([]);
      const [disputes, setDisputes] = useState([]);
      const [broadcasts, setBroadcasts] = useState([]);
      const [rejections, setRejections] = useState([]);
      const [payouts, setPayouts] = useState([]);
      const [kycDocs, setKycDocs] = useState([]);
      const [accessCases, setAccessCases] = useState([]);
      const [accessMsg, setAccessMsg] = useState('');
      const [feeRows, setFeeRows] = useState([]);
      const [feeLimit, setFeeLimit] = useState(500);
      const [feeMsg, setFeeMsg] = useState('');
      const [feeDraft, setFeeDraft] = useState({});
      const [fleetLive, setFleetLive] = useState({ drivers: [], summary: {} });
      const [smsInbox, setSmsInbox] = useState([]);
      const [smsFilter, setSmsFilter] = useState('ALL');
      const [smsSearch, setSmsSearch] = useState('');

      // UI Control States
      const [isLoading, setIsLoading] = useState(false);
      const [selectedTripModal, setSelectedTripModal] = useState(null);
      const [selectedTicketModal, setSelectedTicketModal] = useState(null);
      const [selectedRejectionModal, setSelectedRejectionModal] = useState(null);
      const [selectedKycDocModal, setSelectedKycDocModal] = useState(null);
      const [kycDocumentPreviewUrl, setKycDocumentPreviewUrl] = useState(null);
      const [kycPreviewState, setKycPreviewState] = useState('idle');
      const [rejectionProofPreviewUrl, setRejectionProofPreviewUrl] = useState(null);
      const [rejectionProofPreviewState, setRejectionProofPreviewState] = useState('idle');
      const [ticketReplyText, setTicketReplyText] = useState('');
      const [pricingEditVehicle, setPricingEditVehicle] = useState(null);
      const [showAddAdModal, setShowAddAdModal] = useState(false);
      const [showAddZoneModal, setShowAddZoneModal] = useState(false);
      const [showAddBroadcastModal, setShowAddBroadcastModal] = useState(false);
      const [systemDiagnostics, setSystemDiagnostics] = useState(null);
      const [wsConnected, setWsConnected] = useState(false);
      const [openApiPreview, setOpenApiPreview] = useState(null);
      const [alerts, setAlerts] = useState([]);
      const [financialStats, setFinancialStats] = useState(null);

      const mapRef = useRef(null);
      const mapInstance = useRef(null);
      const mapMarkers = useRef(null);

      useEffect(() => {
        let objectUrl = null;
        let cancelled = false;
        setKycDocumentPreviewUrl(null);
        if (selectedKycDocModal?.id && activeAdminToken) {
          setKycPreviewState('loading');
          originalFetch(`/api/documents/file?id=${encodeURIComponent(selectedKycDocModal.id)}`, {
            headers: { Authorization: `Bearer ${activeAdminToken}` }
          }).then(response => {
            if (!response.ok) throw new Error('Document preview unavailable');
            return response.blob();
          }).then(blob => {
            if (cancelled) return;
            objectUrl = URL.createObjectURL(blob);
            setKycDocumentPreviewUrl(objectUrl);
            setKycPreviewState('ready');
          }).catch(() => { if (!cancelled) setKycPreviewState('unavailable'); });
        } else {
          setKycPreviewState('unavailable');
        }
        return () => {
          cancelled = true;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
      }, [selectedKycDocModal?.id]);

      useEffect(() => {
        let objectUrl = null;
        let cancelled = false;
        setRejectionProofPreviewUrl(null);
        const storedUrl = selectedRejectionModal?.videoUrl;
        if (!storedUrl) {
          setRejectionProofPreviewState('unavailable');
        } else if (storedUrl.startsWith('/api/admin/rejections/proof?') && activeAdminToken) {
          setRejectionProofPreviewState('loading');
          originalFetch(storedUrl, { headers: { Authorization: `Bearer ${activeAdminToken}` } })
            .then(response => { if (!response.ok) throw new Error('Proof unavailable'); return response.blob(); })
            .then(blob => {
              if (cancelled) return;
              objectUrl = URL.createObjectURL(blob);
              setRejectionProofPreviewUrl(objectUrl);
              setRejectionProofPreviewState('ready');
            }).catch(() => { if (!cancelled) setRejectionProofPreviewState('unavailable'); });
        } else if (storedUrl.startsWith('/driver/uploads/rejection_proofs/')) {
          setRejectionProofPreviewUrl(storedUrl);
          setRejectionProofPreviewState('ready');
        } else {
          setRejectionProofPreviewState('unavailable');
        }
        return () => {
          cancelled = true;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
      }, [selectedRejectionModal?.id]);

      // Admin authentication is server-authoritative; no local fallback can create a privileged session.
      const handleAdminLogin = async (e, roleOverride = null, customEmail = null) => {
        if (e && e.preventDefault) e.preventDefault();
        setLoginError('');
        if (roleOverride) {
          setLoginEmail(customEmail || '');
          setSelectedLoginRole(roleOverride);
          setLoginPassword('');
          setLoginError('Account selected. Enter its configured password, then sign in.');
          return;
        }
        setIsAuthenticating(true);

        const emailToUse = customEmail || loginEmail || 'admin@vaayu.in';

        try {
          const baseUrl = (window.location.origin && window.location.origin !== 'null' && window.location.origin !== 'file://') 
            ? window.location.origin 
            : '';

          const res = await fetch(`${baseUrl}/api/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: emailToUse,
              password: loginPassword,
              role: selectedLoginRole || undefined
            })
          });

          if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
          const data = await res.json();
          setIsAuthenticating(false);

          if (data.success) {
            setActiveAdminToken(data.token);
            setAdminUser(data.adminUser);
            if (data.adminUser.permissions && data.adminUser.permissions.length > 0) {
              setActiveTab(data.adminUser.permissions[0]);
            }
          } else {
            setLoginError(data.error || 'Authentication failed. Please check credentials.');
          }
        } catch (err) {
          setIsAuthenticating(false);
          setLoginError('Could not authenticate with the server. Check the server connection and configured credentials.');
        }
      };

      // Fetch system data once authenticated
      const refreshAdminData = async () => {
        if (!adminUser) return;
        setIsLoading(true);
        try {
          const baseUrl = (window.location.origin && window.location.origin !== 'null' && window.location.origin !== 'file://') 
            ? window.location.origin 
            : '';

          const [resAnalytics, resTrips, resDrivers, resCustomers, resVehicles, resSettings, resTickets, resLogs, resAds, resZones, resDisputes, resBroadcasts, resRejections, resPayouts, resKyc, resFleetLive, resSms, resDiag, resAlerts, resFinStats, resSos] = await Promise.all([
            fetch(`${baseUrl}/api/admin/analytics`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/trips`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/drivers`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/customers`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/vehicles`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/settings`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/support/tickets`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/automations/logs`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/advertisements`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/zones`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/disputes`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/broadcasts`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/rejections`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/payouts`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/kyc-audit`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/fleet/live`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/otp/requests`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/system/diagnostics`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/alerts`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/admin/financial/stats`).then(r => r.json()).catch(() => ({ success: false })),
            fetch(`${baseUrl}/api/safety/alerts`).then(r => r.json()).catch(() => ({ success: false }))
          ]);

          if (resAnalytics.success) setAnalyticsData(resAnalytics.analytics);
          if (resTrips.success) setTrips(resTrips.trips);
          if (resDrivers.success) setDrivers(resDrivers.drivers);
          if (resCustomers.success) setCustomers(resCustomers.customers);
          if (resVehicles.success) setVehicles(resVehicles.vehicles);
          if (resSettings.success) setSettings(resSettings.settings);
          if (resTickets.success) setTickets(resTickets.tickets);
          if (resSos && resSos.success) setSosAlerts(resSos.alerts || []);
          if (resLogs.success) setLogs(resLogs.logs);
          if (resAds.success) setAdvertisements(resAds.advertisements);
          if (resZones.success) setZones(resZones.zones);
          if (resDisputes.success) setDisputes(resDisputes.disputes);
          if (resBroadcasts.success) setBroadcasts(resBroadcasts.broadcasts);
          if (resRejections.success) setRejections(resRejections.rejections || []);
          if (resPayouts.success) setPayouts(resPayouts.payouts || []);
          if (resKyc.success) setKycDocs(resKyc.documents || []);
          if (resFleetLive.success) setFleetLive({ drivers: resFleetLive.drivers || resFleetLive.fleet || [], summary: resFleetLive.summary || {}, timestamp: resFleetLive.timestamp });
          if (resDiag && resDiag.success) setSystemDiagnostics(resDiag);
          if (resAlerts && resAlerts.success) setAlerts(resAlerts.alerts || []);
          if (resFinStats && resFinStats.success) setFinancialStats(resFinStats.stats || null);
          if (resSms && resSms.success) {
            const normalizedSms = (resSms.requests || []).map(r => ({
              id: r.id,
              phone: r.maskedPhone || r.phone,
              appType: r.app,
              code: r.code || '••••••',
              status: r.status === 'PENDING' ? 'ACTIVE' : r.status,
              remainingSeconds: r.remainingSeconds || 0,
              createdAt: r.createdAt
            }));
            setSmsInbox(normalizedSms);
          }
        } catch (e) {
          console.error('Failed to load admin data:', e);
        } finally {
          setIsLoading(false);
        }
      };

      useEffect(() => {
        if (!adminUser) {
          setWsConnected(false);
          return;
        }
        refreshAdminData();
        const interval = setInterval(() => { if (!document.hidden) refreshAdminData(); }, 15000);
        let ws = null;
        let reconnectTimer = null;
        let refreshDebounce = null;
        let disposed = false;

        const connectWs = () => {
          if (disposed || !activeAdminToken) return;
          try {
            const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws?token=${encodeURIComponent(activeAdminToken)}`);
            ws.onopen = () => {
              if (disposed) return;
              setWsConnected(true);
              ['fleet:hyderabad', 'fleet:all', 'admin:control_tower', 'admin:support'].forEach(room => {
                try { ws.send(JSON.stringify({ action: 'join', room })); } catch (_) {}
              });
            };
            ws.onmessage = (event) => {
              try {
                const msg = JSON.parse(event.data);
                if (msg && msg.event === 'driver_cancel_request') {
                  const p = msg.payload || msg.data || {};
                  const notice = { key: `cxl_${p.rejectionId}`, kind: 'CANCEL', title: `Cancel request from ${p.driverName || 'a driver'}`, detail: [`trip ${p.orderId}`, p.reason, p.tripStatus].filter(Boolean).join(' • ') };
                  setLiveNotices(prev => [notice, ...prev.filter(n => n.key !== notice.key)].slice(0, 5));
                }
                if (msg && (msg.event === 'support_ticket_created' || msg.event === 'driver_sos')) {
                  const p = msg.payload || msg.data || {};
                  const notice = msg.event === 'driver_sos'
                    ? { key: `sos_${p.id}`, kind: 'SOS', title: p.raisedBy === 'CUSTOMER' ? `SOS from customer ${p.customerName || ''}`.trim() : `SOS from driver ${p.driverName || p.driverId || ''}`.trim(), detail: [p.raisedBy === 'CUSTOMER' ? p.customerPhone : p.driverPhone, p.tripId ? `trip ${p.tripId}` : null, Number.isFinite(p.lat) ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : null].filter(Boolean).join(' · ') }
                    : { key: `tkt_${p.ticketId}`, kind: p.category === 'Call back request' ? 'CALLBACK' : 'TICKET', title: p.subject || 'New support ticket', detail: [p.customerName, p.customerPhone, p.tripId ? `trip ${p.tripId}` : null].filter(Boolean).join(' · ') };
                  setLiveNotices(prev => [notice, ...prev.filter(n => n.key !== notice.key)].slice(0, 5));
                }
                if (msg && msg.event && msg.event !== 'pong' && msg.event !== 'connected' && msg.event !== 'room_joined') {
                  if (!refreshDebounce) {
                    refreshDebounce = setTimeout(() => {
                      refreshDebounce = null;
                      refreshAdminData();
                    }, 3000);
                  }
                }
              } catch (_) {}
            };
            ws.onclose = () => {
              if (disposed) return;
              setWsConnected(false);
              reconnectTimer = setTimeout(connectWs, 4000);
            };
            ws.onerror = () => {
              if (!disposed) setWsConnected(false);
            };
          } catch (_) {
            setWsConnected(false);
          }
        };
        connectWs();

        return () => {
          disposed = true;
          clearInterval(interval);
          if (reconnectTimer) clearTimeout(reconnectTimer);
          if (refreshDebounce) clearTimeout(refreshDebounce);
          if (ws) try { ws.close(); } catch (_) {}
        };
      }, [adminUser]);

      // Leaflet Map Initialization for Dispatch Tower. Only actual GPS telemetry is plotted.
      useEffect(() => {
        if (!adminUser || activeTab !== 'DISPATCH' || !mapRef.current) {
          if (mapInstance.current) mapInstance.current.remove();
          mapInstance.current = null;
          mapMarkers.current = null;
          return;
        }
        if (mapInstance.current && mapInstance.current.getContainer() !== mapRef.current) {
          mapInstance.current.remove();
          mapInstance.current = null;
          mapMarkers.current = null;
        }
        if (!mapInstance.current) {
          mapInstance.current = L.map(mapRef.current).setView([17.4401, 78.3489], 12);
          if (window.VaayuMapEngine && typeof window.VaayuMapEngine.attachBaseLayer === 'function') {
            window.VaayuMapEngine.attachBaseLayer(mapInstance.current, { style: 'dark' });
          } else {
            L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
              maxZoom: 20,
              subdomains: 'abcd',
              attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
            }).addTo(mapInstance.current);
          }
          mapMarkers.current = L.layerGroup().addTo(mapInstance.current);
        }

        if (adminUser && activeTab === 'DISPATCH' && mapInstance.current) {
          mapInstance.current.invalidateSize();
          mapMarkers.current?.clearLayers();
          (fleetLive.drivers || []).forEach(driver => {
            const lat = driver.lat == null || driver.lat === '' ? NaN : Number(driver.lat);
            const lng = driver.lng == null || driver.lng === '' ? NaN : Number(driver.lng);
            if (driver.locationSource !== 'GPS_TELEMETRY' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
            L.marker([Number(driver.lat), Number(driver.lng)], {
              icon: L.divIcon({
                html: `<div style="background:#FE8006; color:#061a36; font-weight:bold; font-size:10px; padding:3px 6px; border-radius:10px; border:2px solid #fff;">🚚 ${String(driver.name || 'Driver').split(' ')[0]}</div>`,
                className: ''
              })
            }).addTo(mapMarkers.current).bindPopup(`Driver: ${driver.name || driver.driverId} · ${driver.speed ?? '—'} km/h · ${driver.livenessState}`);
          });
        }
      }, [adminUser, activeTab, fleetLive]);

      const performAdminAction = async (path, data) => {
        try {
          const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || result.success === false) throw new Error(result.error?.message || result.error || `Request failed (HTTP ${response.status}).`);
          return true;
        } catch (error) {
          alert(error.message || 'Admin action failed.');
          return false;
        }
      };

      const loadAccessCases = async () => {
        try {
          const r = await fetch('/api/admin/onboarding/cases');
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.cases) setAccessCases(j.cases);
        } catch (e) { /* the list stays as it was */ }
      };
      const setDriverAccess = async (driverId, status, note) => {
        setAccessMsg('');
        const r = await fetch(`/api/admin/onboarding/cases/${encodeURIComponent(driverId)}/access`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, note }) });
        const j = await r.json().catch(() => ({}));
        setAccessMsg(r.ok ? (status === 'ACTIVE' ? 'Access given. The driver can now go online.' : status === 'SUSPENDED' ? 'Driver suspended.' : 'Driver not accepted. They keep no access.') : (j.error || 'Could not change access.'));
        loadAccessCases(); refreshAdminData();
      };
      useEffect(() => { if (activeTab === 'DRIVER_ACCESS' && adminUser) loadAccessCases(); }, [activeTab, adminUser]);

      // Service fee: what each driver owes Vaayu after cash orders. Recording a payment lowers it; under the limit he is unblocked by himself.
      const loadFees = async () => {
        try {
          const r = await fetch('/api/admin/drivers/service-fees');
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.drivers) { setFeeRows(j.drivers); setFeeLimit(j.limit || 500); }
        } catch (e) { /* the list stays as it was */ }
      };
      const recordFeePayment = async (driverId) => {
        const d = feeDraft[driverId] || {};
        setFeeMsg('');
        const r = await fetch('/api/admin/drivers/service-fee-payment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ driverId, amount: Number(d.amount), reference: (d.reference || '').trim() || undefined, note: (d.note || '').trim() || undefined }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          setFeeMsg(j.duplicate ? 'That payment reference was already recorded.' : `Payment recorded. The driver now owes ₹${j.service_fee_owed}${j.can_work ? ' and can take orders.' : ' and is still at the limit.'}`);
          setFeeDraft(prev => ({ ...prev, [driverId]: {} }));
        } else setFeeMsg((j.error && j.error.message) || 'The payment could not be recorded.');
        loadFees();
      };
      useEffect(() => { if (activeTab === 'SERVICE_FEES' && adminUser) loadFees(); }, [activeTab, adminUser]);

      // Action Handlers
      const handleUpdateKyc = async (driverId, kycStatus) => {
        if (!hasPermission('DRIVERS')) return alert('Driver management permission is required.');
        if (await performAdminAction('/api/admin/drivers/update-kyc', { driverId, kycStatus })) refreshAdminData();
      };
      // Businesses (customer app) and fleets (driver app) waiting for review.
      const [partnerBusinesses, setPartnerBusinesses] = useState([]);
      const [partnerFleets, setPartnerFleets] = useState([]);
      const [partnerNotes, setPartnerNotes] = useState({});
      const [partnerFilter, setPartnerFilter] = useState('PENDING_REVIEW');
      const [partnerVehicles, setPartnerVehicles] = useState([]);
      const [fleetLinkDraft, setFleetLinkDraft] = useState({});
      const loadPartners = async () => {
        if (!activeAdminToken || !hasPermission('PARTNERS')) return;
        const [biz, fleets] = await Promise.all([
          fetch('/api/admin/businesses').then(r => r.json()).catch(() => ({})),
          fetch('/api/admin/fleet-owners').then(r => r.json()).catch(() => ({})),
        ]);
        if (biz && biz.success) setPartnerBusinesses(biz.businesses || []);
        if (fleets && fleets.success) setPartnerFleets(fleets.fleetOwners || []);
        fetch('/api/admin/merchant-vehicles').then(r => r.json()).then(d => { if (d && d.success) setPartnerVehicles(d.vehicles || []); }).catch(() => {});
      };
      const reviewVehicle = async (vehicleId, decision) => {
        if (await performAdminAction('/api/admin/merchant-vehicles/review', { vehicleId, decision })) loadPartners();
      };
      useEffect(() => { if (activeTab === 'PARTNERS' || activeTab === 'DRIVERS') loadPartners(); }, [activeTab, adminUser && adminUser.role]);
      const canDecideBusiness = adminUser && ['ADMIN', 'SUPER_ADMIN'].includes(adminUser.role);
      const canDecideFleet = adminUser && ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'].includes(adminUser.role);
      const reviewPartner = async (kind, id, decision) => {
        const note = (partnerNotes[id] || '').trim();
        if (decision === 'REJECT' && note.length < 5) return alert('Write a short reason for the owner first (at least 5 characters).');
        const path = kind === 'business' ? '/api/admin/businesses/review' : '/api/admin/fleet-owners/review';
        const body = kind === 'business' ? { merchantId: id, decision, note } : { fleetOwnerId: id, decision, note };
        if (await performAdminAction(path, body)) { setPartnerNotes({ ...partnerNotes, [id]: '' }); loadPartners(); }
      };
      const linkDriverToFleet = async (fleetOwnerId) => {
        const draft = fleetLinkDraft[fleetOwnerId] || {};
        if (!draft.driverId) return alert('Choose a driver to link.');
        const body = { driverId: draft.driverId, fleetOwnerId };
        if (draft.vehicleNumber && draft.vehicleNumber.trim()) body.vehicleNumber = draft.vehicleNumber.trim().toUpperCase();
        if (await performAdminAction('/api/admin/fleet/assign-driver', body)) { setFleetLinkDraft({ ...fleetLinkDraft, [fleetOwnerId]: {} }); loadPartners(); refreshAdminData(); }
      };
      const unlinkDriverFromFleet = async (driverId) => {
        if (!window.confirm('Remove this driver from the fleet? The driver keeps their account and can drive independently.')) return;
        if (await performAdminAction('/api/admin/fleet/assign-driver', { driverId, fleetOwnerId: null })) { loadPartners(); refreshAdminData(); }
      };
      const partnerStatusBadge = (status) => {
        const value = String(status || 'PENDING_REVIEW').toUpperCase();
        const style = value === 'VERIFIED' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : value === 'REJECTED' ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
        const label = value === 'VERIFIED' ? 'Approved' : value === 'REJECTED' ? 'Rejected' : 'In review';
        return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${style}`}>{label}</span>;
      };
      const matchesPartnerFilter = (status) => partnerFilter === 'ALL' || String(status || 'PENDING_REVIEW').toUpperCase() === partnerFilter;

      const [driverApplications, setDriverApplications] = useState([]);
      const [applicationNotes, setApplicationNotes] = useState({});
      const loadDriverApplications = async () => {
        if (!activeAdminToken || !hasPermission('DRIVERS')) return;
        try {
          const response = await originalFetch('/api/admin/driver-applications?status=PENDING', { headers: { Authorization: `Bearer ${activeAdminToken}` } });
          const data = await response.json();
          if (response.ok && data.success) setDriverApplications(data.applications || []);
        } catch (_) {}
      };
      const handleApplicationDecision = async (applicationId, decision) => {
        if (!hasPermission('DRIVERS')) return alert('Driver management permission is required.');
        const note = (applicationNotes[applicationId] || '').trim();
        if (decision === 'REJECT' && !note) return alert('Add a reason so the applicant knows why. It is shown to them on sign-in.');
        if (!confirm(decision === 'APPROVE' ? 'Approve this application? It creates an OFFLINE driver with KYC pending.' : 'Reject this application?')) return;
        if (await performAdminAction(`/api/admin/driver-applications/${encodeURIComponent(applicationId)}/decision`, { decision, note })) {
          loadDriverApplications();
          refreshAdminData();
        }
      };
      useEffect(() => { loadDriverApplications(); }, [activeTab, adminUser]);
      const handleUpdateDriverStatus = async (driverId, status) => {
        if (!hasPermission('DRIVERS')) return alert('Driver management permission is required.');
        if (await performAdminAction('/api/admin/drivers/update-status', { driverId, status })) refreshAdminData();
      };
      const handleUpdateTripStatus = async (tripId, status) => {
        const verb = status === 'CANCELLED' ? 'Cancel' : (selectedTripModal && selectedTripModal.status === 'RETURNING_TO_SENDER' ? 'Mark parcel returned to sender' : 'Mark as failed delivery');
        const reason = prompt(`${verb}: trip ${tripId}\n\nReason (shown to the customer and driver):`);
        if (!reason || !reason.trim()) return;
        if (await performAdminAction('/api/admin/trips/update-status', { tripId, status, reason: reason.trim() })) { setSelectedTripModal(null); refreshAdminData(); }
      };
      const handleSavePricing = async (vehicleId, pricingData) => {
        if (!hasPermission('PRICING')) return alert('Pricing permission is required.');
        if (await performAdminAction('/api/admin/pricing/update', { vehicleId, ...pricingData })) { setPricingEditVehicle(null); refreshAdminData(); }
      };
      const handleToggleMaintenance = async () => {
        if (adminUser.role !== 'SUPER_ADMIN') return alert('Only a Super Admin can toggle maintenance mode.');
        if (await performAdminAction('/api/admin/settings/update', { maintenanceMode: !settings.maintenanceMode })) refreshAdminData();
      };
      const handleUpdateSurge = async (surgeMultiplier) => {
        if (!hasPermission('PRICING')) return alert('Pricing permission is required.');
        if (await performAdminAction('/api/admin/settings/update', { surgeMultiplier })) refreshAdminData();
      };
      const handleReplyTicket = async (ticketId) => {
        if (!ticketReplyText.trim()) return;
        if (await performAdminAction('/api/admin/support/update', { ticketId, reply: ticketReplyText, status: 'RESOLVED', assignedAgent: adminUser.name })) { setTicketReplyText(''); setSelectedTicketModal(null); refreshAdminData(); }
      };
      const handleCreateAd = async adData => { if (await performAdminAction('/api/admin/advertisements/create', adData)) { setShowAddAdModal(false); refreshAdminData(); } };
      const handleToggleAdStatus = async (adId, currentStatus) => { if (await performAdminAction('/api/admin/advertisements/update-status', { adId, status: currentStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' })) refreshAdminData(); };
      const handleDeleteAd = async adId => { if (confirm('Are you sure you want to delete this business advertisement banner?') && await performAdminAction('/api/admin/advertisements/delete', { adId })) refreshAdminData(); };
      const handleUpdateZoneSurge = async (zoneId, surgeMultiplier) => { if (await performAdminAction('/api/admin/zones/update-surge', { zoneId, surgeMultiplier })) refreshAdminData(); };
      const handleToggleZoneStatus = async (zoneId, currentStatus) => { if (await performAdminAction('/api/admin/zones/toggle-status', { zoneId, status: currentStatus === 'ACTIVE' ? 'RESTRICTED' : 'ACTIVE' })) refreshAdminData(); };
      const handleCreateZone = async zoneData => { if (await performAdminAction('/api/admin/zones/create', zoneData)) { setShowAddZoneModal(false); refreshAdminData(); } };
      const handleReviewRejection = async (rejectionId, action, notes) => { if (await performAdminAction('/api/admin/rejections/update', { rejectionId, action, notes })) { setSelectedRejectionModal(null); refreshAdminData(); } };
      const handleApprovePayout = async (payoutId, action, notes) => { if (await performAdminAction('/api/admin/payouts/approve', { payoutId, action, notes })) refreshAdminData(); };
      const handleResolveDispute = async (disputeId, action, amount = 0, notes = '') => { if (await performAdminAction('/api/admin/disputes/resolve', { disputeId, action, amount, resolvedBy: adminUser.name, notes })) refreshAdminData(); };
      const handleSendBroadcast = async broadcastData => { if (await performAdminAction('/api/admin/broadcasts/send', broadcastData)) { setShowAddBroadcastModal(false); refreshAdminData(); } };
      const handleWalletCredit = async customer => {
        const amount = window.prompt(`Enter wallet credit for ${customer.name} (₹0.01–₹5,000):`);
        if (amount === null) return;
        const reason = window.prompt('Reason for this wallet credit:');
        if (reason === null) return;
        if (await performAdminAction('/api/admin/customers/wallet-credit', { customerId: customer.id, amount, reason })) refreshAdminData();
      };

      // Helper check if tab permission is granted
      const hasPermission = (tabId) => {
        if (!adminUser) return false;
        if (adminUser.role === 'SUPER_ADMIN') return true;
        return adminUser.permissions && adminUser.permissions.includes(tabId);
      };
      const liveDriverRows = fleetLive.drivers || [];
      const liveDriverById = new Map(liveDriverRows.map(d => [String(d.driverId), d]));
      const telemetryOnlineCount = Number(fleetLive.summary?.onlineCount || 0);
      const telemetrySpeeds = liveDriverRows.map(d => Number(d.speed)).filter(speed => Number.isFinite(speed));
      const telemetryAverageSpeed = telemetrySpeeds.length ? (telemetrySpeeds.reduce((sum, speed) => sum + speed, 0) / telemetrySpeeds.length).toFixed(1) : '—';
      const telemetryTotalShiftMin = Number(fleetLive.summary?.totalActiveShiftMinutes || 0);
      const telemetryBatteries = liveDriverRows.map(d => Number(d.batteryLevel)).filter(b => Number.isFinite(b) && b >= 0);
      const telemetryAccuracies = liveDriverRows.map(d => Number(d.accuracy)).filter(a => Number.isFinite(a) && a > 0);
      const avgBatteryPct = telemetryBatteries.length ? `${Math.round(telemetryBatteries.reduce((s, v) => s + v, 0) / telemetryBatteries.length)}%` : null;
      const avgGpsAccM = telemetryAccuracies.length ? `±${Math.round(telemetryAccuracies.reduce((s, v) => s + v, 0) / telemetryAccuracies.length)}m` : null;
      const formatShiftDuration = (sec) => {
        const s = Number(sec || 0);
        if (!Number.isFinite(s) || s <= 0) return 'Standby (0m)';
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        return h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m active`;
      };
      const totalOnlineCapacityKg = liveDriverRows
        .filter(d => d.dutyStatus !== 'OFFLINE' && !d.activeOrderId)
        .reduce((sum, d) => sum + (Number(d.vehicleCapacityKg) || 0), 0);
      const batchTrips = trips.filter(t => t.batchId);
      const batchGroups = Object.values(batchTrips.reduce((groups, trip) => { const id = String(trip.batchId); (groups[id] ||= []).push(trip); return groups; }, {})).filter(group => group.length > 1);
      const revenueHours = Array.from({ length: 12 }, (_, index) => {
        const start = new Date(); start.setUTCMinutes(0, 0, 0); start.setUTCHours(start.getUTCHours() - (11 - index));
        const end = new Date(start.getTime() + 3600000);
        const revenue = trips.reduce((sum, trip) => {
          const createdAt = Date.parse(trip.createdAt || trip.requestedAt || '');
          return createdAt >= start.getTime() && createdAt < end.getTime() ? sum + (Number(trip.totalFare) || 0) : sum;
        }, 0);
        return { label: `${String(start.getUTCHours()).padStart(2, '0')}:00`, revenue };
      });
      const maxHourlyRevenue = Math.max(...revenueHours.map(hour => hour.revenue), 1);
      const vehicleTripCounts = vehicles.map(vehicle => ({ ...vehicle, tripCount: trips.filter(trip => trip.vehicleId === vehicle.id).length }));
      const maxVehicleTripCount = Math.max(...vehicleTripCounts.map(vehicle => vehicle.tripCount), 1);

      // -------------------------------------------------------------------
      // 1. ADMIN LOGIN GATE (IF NOT AUTHENTICATED)
      // -------------------------------------------------------------------
      if (!adminUser) {
        return (
          <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950">
            <div className="max-w-xl w-full bg-slate-900 p-8 rounded-3xl border border-slate-800 shadow-2xl space-y-6">
              
              <div className="text-center space-y-2">
                <div className="w-16 h-16 bg-gradient-to-tr from-cyan-500 to-blue-600 rounded-2xl flex items-center justify-center font-black text-slate-950 text-3xl shadow-cyan-500/30 shadow-xl mx-auto">
                  🛡️
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-white tracking-wider">Vaayu Operations Admin Console</h1>
                <p className="text-xs text-slate-400">Multi-Role Access & Permissions Command Gate</p>
                <p className="text-[11px] text-cyan-400 font-semibold">Hyderabad Operations Control Node</p>
              </div>

              {loginError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-400 font-medium flex items-center">
                  <i className="fa-solid fa-circle-exclamation mr-2 text-base"></i> {loginError}
                </div>
              )}

              {/* MANUAL CREDENTIALS FORM */}
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">WORK EMAIL / USERNAME</label>
                  <input type="email" value={loginEmail} onChange={(e) => { setLoginEmail(e.target.value); setSelectedLoginRole(null); }} required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-cyan-500" placeholder="admin@vaayu.in" />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">ACCESS PASSWORD</label>
                  <input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-cyan-500" placeholder="••••••••" />
                </div>

                <button type="submit" disabled={isAuthenticating} className="w-full py-4 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-base shadow-lg shadow-cyan-500/25 transition flex items-center justify-center space-x-2">
                  <span>{isAuthenticating ? 'AUTHENTICATING...' : 'LOG IN TO ADMIN CONSOLE'}</span>
                  <i className="fa-solid fa-right-to-bracket"></i>
                </button>
              </form>

              {/* QUICK ACCOUNT PRESETS */}
              <div className="pt-2 border-t border-slate-800/80">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2 text-center">Quick Select Role Account</p>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => { setLoginEmail('admin@vaayu.in'); setSelectedLoginRole('SUPER_ADMIN'); }} className={`p-2.5 rounded-xl border text-left transition ${loginEmail === 'admin@vaayu.in' ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'}`}>
                    <div className="font-bold text-xs text-white">Super Admin</div>
                    <div className="text-[10px] text-slate-500 font-mono truncate">admin@vaayu.in</div>
                  </button>
                  <button type="button" onClick={() => { setLoginEmail('support@vaayu.in'); setSelectedLoginRole('SUPPORT_AGENT'); }} className={`p-2.5 rounded-xl border text-left transition ${loginEmail === 'support@vaayu.in' ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'}`}>
                    <div className="font-bold text-xs text-white">Support</div>
                    <div className="text-[10px] text-slate-500 font-mono truncate">support@vaayu.in</div>
                  </button>
                  <button type="button" onClick={() => { setLoginEmail('dispatch@vaayu.in'); setSelectedLoginRole('DISPATCH_OPERATOR'); }} className={`p-2.5 rounded-xl border text-left transition ${loginEmail === 'dispatch@vaayu.in' ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'}`}>
                    <div className="font-bold text-xs text-white">Dispatch</div>
                    <div className="text-[10px] text-slate-500 font-mono truncate">dispatch@vaayu.in</div>
                  </button>
                </div>
              </div>

              

            </div>
          </div>
        );
      }

      // -------------------------------------------------------------------
      // 2. MAIN ADMIN PORTAL WORKSPACE (AUTHENTICATED & PERMISSIONED)
      // -------------------------------------------------------------------
      return (
        <div className="min-h-screen flex flex-col bg-slate-950">
          
          {/* TOP ADMIN SYSTEM STATUS BAR */}
          <header className="bg-slate-900 border-b border-slate-800 px-6 py-3 flex justify-between items-center sticky top-0 z-[100] shadow-2xl">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 bg-gradient-to-tr from-cyan-500 to-blue-600 rounded-xl flex items-center justify-center font-black text-slate-950 text-xl shadow-lg">
                ⚡
              </div>
              <div>
                <h1 className="text-base font-black text-white leading-none">Vaayu Admin Console</h1>
                <p className="text-[10px] text-cyan-400 font-semibold mt-0.5">Hyderabad Core Command Tower • v2.4.1 Production</p>
              </div>
            </div>

            <div className="flex items-center space-x-4">
              {/* LOGGED IN USER ROLE BADGE */}
              <div className="hidden sm:flex items-center space-x-2 bg-slate-950 px-3.5 py-1.5 rounded-xl border border-slate-800 text-xs">
                <span className="text-sm">
                  {adminUser.role === 'SUPER_ADMIN' ? '👑' : (adminUser.role === 'SUPPORT_AGENT' ? '🎧' : '📡')}
                </span>
                <div>
                  <span className="text-white font-bold block leading-none">{adminUser.name}</span>
                  <span className="text-[9px] text-cyan-400 font-mono uppercase tracking-wider">{adminUser.title}</span>
                </div>
              </div>

              {/* MAINTENANCE MODE INDICATOR (ONLY FOR SUPER ADMIN) */}
              {adminUser.role === 'SUPER_ADMIN' && (
                <button onClick={handleToggleMaintenance} className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 border ${settings.maintenanceMode ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'}`}>
                  <i className={`fa-solid ${settings.maintenanceMode ? 'fa-triangle-exclamation' : 'fa-circle-check'}`}></i>
                  <span>{settings.maintenanceMode ? 'MAINTENANCE MODE' : 'SYSTEM OPERATIONAL'}</span>
                </button>
              )}

              <span className={`hidden sm:inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border ${wsConnected ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-amber-500/10 text-amber-300 border-amber-500/30'}`} title="Control Tower Live WebSocket Gateway">
                <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}></span>
                <span>{wsConnected ? 'WS LIVE' : 'REST SYNC'}</span>
              </span>

              <a href="/otp-console.html" target="_blank" className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-cyan-400 border border-slate-700 flex items-center space-x-1.5 transition shadow" title="Open Authorized OTP Verification Console">
                <i className="fa-solid fa-tower-broadcast text-emerald-400"></i>
                <span className="hidden md:inline">OTP Security Console ↗</span>
              </a>

              <button onClick={refreshAdminData} className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs border border-slate-700 transition" title="Refresh Live Admin Data" aria-label="Refresh Live Admin Data">
                <i className={`fa-solid fa-arrows-rotate ${isLoading ? 'animate-spin' : ''}`}></i>
              </button>

              <button onClick={() => { setActiveAdminToken(null); setAdminUser(null); setLoginPassword(''); }} className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 font-bold text-xs rounded-xl transition flex items-center space-x-1">
                <i className="fa-solid fa-right-from-bracket"></i>
                <span>Logout</span>
              </button>
            </div>
          </header>

          <div className="flex flex-1">
            
            {/* PERMISSIONED SIDEBAR NAVIGATION TABS */}
            <aside className="w-64 bg-slate-900 border-r border-slate-800 p-4 space-y-1.5 flex-shrink-0">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block px-3 mb-2">AUTHORIZED MODULES</span>

              {[
                { id: 'ANALYTICS', icon: 'fa-chart-line', label: 'Executive Analytics' },
                { id: 'DISPATCH', icon: 'fa-map-location-dot', label: 'Dispatch Control Tower' },
                { id: 'ZONES', icon: 'fa-earth-asia', label: 'Operational Zones' },
                { id: 'DRIVERS', icon: 'fa-id-card', label: 'Drivers & Applications' },
                { id: 'PARTNERS', icon: 'fa-handshake', label: 'Businesses & Fleets' },
                { id: 'DRIVER_TELEMETRY', icon: 'fa-tower-cell', label: 'Driver Live Telemetry & Shifts' },
                { id: 'DRIVER_BATCHING', icon: 'fa-layer-group', label: 'Driver Batching & Waypoints' },
                { id: 'CANCELLATIONS', icon: 'fa-video', label: 'Order Cancellations & Proof' },
                { id: 'PAYOUTS', icon: 'fa-money-bill-transfer', label: 'Driver Payout Requests' },
                { id: 'DRIVER_ACCESS', icon: 'fa-key', label: 'Driver Access (after legal)' },
                { id: 'SERVICE_FEES', icon: 'fa-receipt', label: 'Service Fees' },
                { id: 'KYC_AUDIT', icon: 'fa-shield-halved', label: 'KYC Document Review' },
                { id: 'CUSTOMERS', icon: 'fa-users', label: 'Customer Wallets' },
                { id: 'PRICING', icon: 'fa-sliders', label: 'Pricing & features' },
                { id: 'ROLLOUTS', icon: 'fa-rocket', label: 'OTA & Feature Flags' },
                { id: 'SUPPORT', icon: 'fa-headset', label: 'Customer Support' },
                { id: 'DISPUTES', icon: 'fa-scale-balanced', label: 'Disputes & Refunds' },
                { id: 'AUTOMATIONS', icon: 'fa-bolt', label: 'Email Automations' },
                { id: 'BROADCASTS', icon: 'fa-bullhorn', label: 'Broadcast Campaigns' },
                { id: 'ADVERTISEMENTS', icon: 'fa-rectangle-ad', label: 'Advertisement Manager' },
                { id: 'EXPORTS', icon: 'fa-file-csv', label: '1-Click Data Exports' },
                { id: 'SMS_GATEWAY', icon: 'fa-tower-broadcast', label: 'SMS & OTP Gateway' },
                { id: 'SYSTEM_HEALTH', icon: 'fa-heart-pulse', label: 'System Diagnostics & API' }
              ].filter(tab => hasPermission(tab.id)).map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full p-3 rounded-xl text-left font-bold text-xs flex items-center space-x-3 transition ${activeTab === tab.id ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  <i className={`fa-solid ${tab.icon} text-base w-5`}></i>
                  <span>{tab.label}</span>
                </button>
              ))}

              <div className="pt-6 border-t border-slate-800/80 px-3 text-[11px] text-slate-500 space-y-1">
                <p><strong className="text-slate-400">Role:</strong> {adminUser.role}</p>
                <p><strong className="text-slate-400">Active Drivers:</strong> {drivers.filter(d => d.status === 'ONLINE').length}/{drivers.length}</p>
              </div>
            </aside>

            {/* MAIN MODULE WORKSPACE */}
            <main className="flex-1 p-6 overflow-y-auto">
              {liveNotices.length > 0 && (
                <div data-testid="live-notices" className="mb-5 space-y-2 max-w-5xl mx-auto">
                  {liveNotices.map(n => (
                    <div key={n.key} className={`p-3 rounded-2xl border text-xs flex items-center justify-between gap-3 ${n.kind === 'SOS' ? 'bg-rose-500/15 border-rose-500/40 text-rose-200' : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-100'}`}>
                      <div>
                        <span className="font-black mr-2">{n.kind === 'SOS' ? '🚨 SOS' : n.kind === 'CALLBACK' ? '📞 Call back' : '🎫 Ticket'}</span>
                        <span className="font-bold text-white">{n.title}</span>
                        {n.detail && <span className="block text-slate-300 mt-0.5">{n.detail}</span>}
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => { setActiveTab('SUPPORT'); setLiveNotices(prev => prev.filter(x => x.key !== n.key)); }} className="px-3 py-1.5 rounded-xl bg-slate-950/60 border border-slate-700 font-bold text-white">Open</button>
                        <button onClick={() => setLiveNotices(prev => prev.filter(x => x.key !== n.key))} className="px-2 py-1.5 rounded-xl text-slate-400 hover:text-white" title="Dismiss">✕</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              
              {/* TAB 1: EXECUTIVE ANALYTICS */}
              {activeTab === 'ANALYTICS' && hasPermission('ANALYTICS') && analyticsData && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">TOTAL MERCHANDISE VALUE (GMV)</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-emerald-400 font-mono">₹{analyticsData.totalGmv.toLocaleString()}</span>
                        <span className="text-xs text-slate-400 font-bold bg-slate-800 px-2 py-0.5 rounded">All recorded trips</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Gross order revenue across Hyderabad</p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">ESTIMATED PLATFORM COMMISSION</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-cyan-400 font-mono">₹{analyticsData.platformRevenue.toLocaleString()}</span>
                        <span className="text-xs text-cyan-400 font-bold bg-cyan-500/10 px-2 py-0.5 rounded">18% model</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {financialStats
                          ? `Ledger settled ₹${Math.round((Number(financialStats.settledPaise || financialStats.totalSettledPaise || 0)) / 100).toLocaleString()} · Escrow ₹${Math.round((Number(financialStats.escrowedPaise || financialStats.activeEscrowPaise || 0)) / 100).toLocaleString()}`
                          : (systemDiagnostics?.ledgerReconciliation?.reconciled ? 'Double-entry PostgreSQL ledger reconciled (₹0 variance)' : '18% platform model across recorded trips')}
                      </p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">FLEET UTILIZATION</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-amber-400 font-mono">{Math.round(telemetryOnlineCount / (Number(fleetLive.summary?.totalDrivers) || analyticsData.totalDrivers || 1) * 100)}%</span>
                        <span className="text-xs text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded">{telemetryOnlineCount}/{fleetLive.summary?.totalDrivers || analyticsData.totalDrivers} GPS Online</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Active verified drivers on duty</p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">TOTAL BOOKINGS PROCESSED</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-white font-mono">{analyticsData.totalTrips}</span>
                        <span className="text-xs text-slate-300 font-bold bg-slate-800 px-2 py-0.5 rounded">{analyticsData.outstationTripsCount} Outstation</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Local & Inter-city orders</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                        <div>
                          <h3 className="font-bold text-white text-base">Real-Time Dispatch Revenue Trend</h3>
                          <p className="text-xs text-slate-400">Recorded trip fares by hour over the last 12 hours</p>
                        </div>
                        <span className="text-xs font-mono text-cyan-400 font-bold">FROM TRIP RECORDS</span>
                      </div>

                      <div className="h-48 flex items-end space-x-3 pt-6 pb-2 px-2 border-b border-slate-800/80">
                        {revenueHours.map((hour, idx) => (
                          <div key={hour.label} className="flex-1 flex flex-col items-center group">
                            <div style={{ height: `${Math.max(2, (hour.revenue / maxHourlyRevenue) * 145)}px` }} className="w-full bg-gradient-to-t from-cyan-600 to-cyan-400 rounded-t-lg group-hover:from-emerald-500 group-hover:to-cyan-300 transition shadow-lg relative">
                              <span className="opacity-0 group-hover:opacity-100 absolute -top-7 left-1/2 -translate-x-1/2 bg-slate-950 px-2 py-0.5 rounded text-[10px] font-mono text-cyan-400 border border-cyan-500/30">
                                ₹{hour.revenue.toLocaleString()}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-2 font-mono">{hour.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-4 bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                      <h3 className="font-bold text-white text-base border-b border-slate-800 pb-3">Fleet Category Utilization</h3>
                      <div className="space-y-3 text-xs">
                        {vehicleTripCounts.map(v => (
                          <div key={v.id} className="space-y-1">
                            <div className="flex justify-between">
                              <span className="text-slate-300 font-medium">{v.icon} {v.name}</span>
                              <span className="font-mono text-cyan-400 font-bold">{v.tripCount} trips</span>
                            </div>
                            <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                              <div style={{ width: `${v.tripCount ? Math.max(5, v.tripCount / maxVehicleTripCount * 100) : 0}%` }} className="h-full bg-cyan-500 rounded-full"></div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: DISPATCH CONTROL TOWER */}
              {activeTab === 'DISPATCH' && hasPermission('DISPATCH') && (
                <div className="space-y-6">
                  <div className={`p-4 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${alerts.length > 0 ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'}`}>
                    <div className="flex items-center space-x-2.5 font-bold">
                      <span>{alerts.length > 0 ? '⚠️' : '✅'}</span>
                      <span>
                        {alerts.length > 0
                          ? `${alerts.length} Active SLA / Telemetry Alert${alerts.length > 1 ? 's' : ''}: ${alerts.slice(0, 2).map(a => a.message).join(' · ')}`
                          : 'Dispatch Control Nominal · 0 Unassigned SLA Breaches · 0 Stale Active Driver Signals'}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] opacity-80 uppercase tracking-wider">Live /api/admin/alerts Feed</span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-slate-900 p-4 rounded-3xl border border-slate-800 shadow-2xl space-y-3">
                      <div className="flex justify-between items-center text-xs px-2">
                        <span className="font-bold text-white flex items-center">
                          <i className="fa-solid fa-map-location-dot text-cyan-400 mr-2"></i> Live Fleet Spatial Tracking Map
                        </span>
                        <span className="text-cyan-400 font-mono text-[11px]">{liveDriverRows.filter(d => d.locationSource === 'GPS_TELEMETRY').length} GPS tracked · {telemetryOnlineCount} recently online</span>
                      </div>
                      <div ref={mapRef} id="admin-map"></div>
                    </div>

                    <div className="lg:col-span-5 bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                        <h3 className="font-bold text-white text-base">Active & Recent Bookings</h3>
                        <span className="text-xs text-slate-400 font-mono">{trips.length} Total</span>
                      </div>

                      <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1 no-scrollbar text-xs">
                        {trips.length ? trips.map(t => (
                          <div key={t.id} onClick={() => setSelectedTripModal(t)} className="p-4 bg-slate-950 border border-slate-800 hover:border-cyan-500/50 rounded-2xl cursor-pointer transition space-y-2 group shadow-lg">
                            <div className="flex justify-between items-center">
                              <span className="font-mono text-cyan-400 font-bold">{t.id}</span>
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 uppercase">
                                {t.status}
                              </span>
                            </div>
                            <p className="text-white font-medium truncate">Pickup: {t.pickupAddress}</p>
                            <p className="text-slate-400 truncate">Drop: {t.dropAddress}</p>
                            <div className="flex justify-between items-center pt-1 border-t border-slate-800/80 font-mono text-[11px]">
                              <span className="text-slate-400">{t.vehicleName}</span>
                              <span className="text-emerald-400 font-bold">₹{t.totalFare}</span>
                            </div>
                          </div>
                        )) : <p className="p-6 text-center text-slate-400">No trips have been recorded yet.</p>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: DRIVER KYC & FLEET PORTAL */}
              {activeTab === 'DRIVERS' && hasPermission('DRIVERS') && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  <div className="flex justify-between items-center bg-slate-900 p-5 rounded-3xl border border-slate-800">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-id-card text-cyan-400 mr-2.5"></i> Driver Partner Onboarding & KYC Management
                      </h2>
                      <p className="text-xs text-slate-400">Audit driver verification, licenses, ratings & operational status</p>
                    </div>
                    <span className="text-xs font-mono text-emerald-400 font-bold px-3 py-1 bg-emerald-500/20 rounded-xl border border-emerald-500/30">
                      {drivers.length} Registered Drivers
                    </span>
                  </div>

                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-4">
                    <div className="flex justify-between items-center">
                      <h3 className="text-sm font-bold text-white flex items-center">
                        <i className="fa-solid fa-user-plus text-emerald-400 mr-2"></i> Pending driver applications
                      </h3>
                      <span className="text-xs font-mono text-amber-300 bg-amber-500/15 px-2.5 py-1 rounded-xl border border-amber-500/30">
                        {driverApplications.length} waiting
                      </span>
                    </div>
                    {driverApplications.length === 0 ? (
                      <p className="text-xs text-slate-500">No applications are waiting. Self-registered drivers appear here after phone verification.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {driverApplications.map(app => (
                          <div key={app.id} className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3 text-xs">
                            <div>
                              <h4 className="font-bold text-white text-sm">{app.name}</h4>
                              <p className="text-slate-400 font-mono">+91 {app.phone}</p>
                            </div>
                            <div className="space-y-1 text-slate-400">
                              <p>Vehicle number: <span className="text-cyan-400 font-mono font-bold">{app.vehicleNumber}</span></p>
                              <p>Licence: <span className="text-slate-300 font-mono">{app.licenseNumber}</span></p>
                              <p>City: <span className="text-slate-300">{app.city}</span></p>
                              <p>Applied: <span className="text-slate-300">{new Date(app.createdAt).toLocaleString()}</span></p>
                            </div>
                            <ApplicationPhotos application={app} />
                            <textarea
                              value={applicationNotes[app.id] || ''}
                              onChange={(e) => setApplicationNotes({ ...applicationNotes, [app.id]: e.target.value })}
                              maxLength={300}
                              rows={2}
                              placeholder="Review note (required to reject; shown to the applicant)"
                              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                            />
                            <div className="flex space-x-2">
                              <button onClick={() => handleApplicationDecision(app.id, 'APPROVE')} className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl transition">
                                ✓ Approve
                              </button>
                              <button onClick={() => handleApplicationDecision(app.id, 'REJECT')} className="flex-1 py-2 bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 font-bold rounded-xl transition">
                                ✕ Reject
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {drivers.map(d => (
                      <div key={d.id} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                        <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                          <div>
                            <h3 className="font-bold text-white text-base">{d.name}</h3>
                            <p className="text-slate-400 font-mono">{d.phone}</p>
                          </div>
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${d.kycStatus === 'APPROVED' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'}`}>
                            {d.kycStatus}
                          </span>
                        </div>

                        <div className="space-y-1.5 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
                          <p className="text-slate-400">Vehicle: <span className="text-white font-medium">{d.vehicleName}</span></p>
                          <p className="text-slate-400">Number: <span className="text-cyan-400 font-mono font-bold">{d.vehicleNumber}</span></p>
                          <p className="text-slate-400">License: <span className="text-slate-300 font-mono">{d.licenseNumber}</span></p>
                          <p className="text-slate-400">Rating: {d.rating ? <span className="text-amber-400 font-bold">★ {d.rating}</span> : <span className="text-slate-500">no ratings yet</span>} ({d.totalTrips || 0} trips)</p>
                          <p className="text-slate-400">Fleet: <span className="text-slate-300">{d.fleetOwnerId ? ((partnerFleets.find(f => f.id === d.fleetOwnerId) || {}).companyName || 'Linked to a fleet') : 'Independent'}</span></p>
                        </div>

                        <div className="flex space-x-2 pt-1">
                          {d.kycStatus !== 'APPROVED' ? (
                            <button onClick={() => handleUpdateKyc(d.id, 'APPROVED')} className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl transition">
                              ✓ Approve KYC
                            </button>
                          ) : (
                            <button onClick={() => handleUpdateKyc(d.id, 'PENDING')} className="flex-1 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition">
                              Revoke KYC
                            </button>
                          )}

                          <button onClick={() => handleUpdateDriverStatus(d.id, d.status === 'ONLINE' ? 'OFFLINE' : 'ONLINE')} className={`px-3 py-2 rounded-xl font-bold transition border ${d.status === 'ONLINE' ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'}`}>
                            {d.status === 'ONLINE' ? 'Set Offline' : 'Set Online'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* BUSINESSES & FLEETS: review, and drivers linked to fleets */}
              {activeTab === 'PARTNERS' && hasPermission('PARTNERS') && (
                <div className="space-y-6 max-w-6xl mx-auto" data-testid="partners-tab">
                  <div className="flex flex-wrap gap-3 justify-between items-center bg-slate-900 p-5 rounded-3xl border border-slate-800">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center"><i className="fa-solid fa-handshake text-cyan-400 mr-2.5"></i> Businesses & Fleets</h2>
                      <p className="text-xs text-slate-400">New businesses (customer app) and fleets (driver app) can be used while in review. Rejecting blocks them and shows your reason to the owner.</p>
                    </div>
                    <div className="flex gap-1 p-1 bg-slate-950 rounded-xl border border-slate-800 text-xs font-bold">
                      {[['PENDING_REVIEW', 'In review'], ['VERIFIED', 'Approved'], ['REJECTED', 'Rejected'], ['ALL', 'All']].map(([value, label]) => (
                        <button key={value} data-testid={`partner-filter-${value}`} onClick={() => setPartnerFilter(value)} className={`px-3 py-1.5 rounded-lg ${partnerFilter === value ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}>{label}</button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-white">Businesses <span className="text-slate-500 font-mono">({partnerBusinesses.filter(b => matchesPartnerFilter(b.verificationStatus)).length})</span></h3>
                    {partnerBusinesses.filter(b => matchesPartnerFilter(b.verificationStatus)).length === 0 ? (
                      <p className="text-xs text-slate-500 bg-slate-900 p-4 rounded-2xl border border-slate-800">No businesses in this list.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {partnerBusinesses.filter(b => matchesPartnerFilter(b.verificationStatus)).map(b => (
                          <div key={b.id} data-testid={`business-${b.id}`} className="bg-slate-900 p-4 rounded-2xl border border-slate-800 space-y-3 text-xs">
                            <div className="flex justify-between items-start gap-2">
                              <div>
                                <h4 className="font-bold text-white text-sm">{b.businessName || 'Unnamed business'}</h4>
                                <p className="text-slate-400">{b.contactName || '—'} • <span className="font-mono">{b.phone}</span></p>
                              </div>
                              {partnerStatusBadge(b.verificationStatus)}
                            </div>
                            <div className="space-y-1 text-slate-400 bg-slate-950 p-3 rounded-xl border border-slate-800">
                              <p>Category: <span className="text-slate-300">{b.category || '—'}</span></p>
                              <p>GSTIN: <span className="text-slate-300 font-mono">{b.gstin || 'Not given'}</span></p>
                              <p>Address: <span className="text-slate-300">{b.address || 'Not given'}</span></p>
                              <p>Orders so far: <span className="text-slate-300 font-mono">{b.orders}</span></p>
                              <p>Registered: <span className="text-slate-300">{b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'}</span></p>
                              {b.reviewNote && <p>Note: <span className="text-slate-300">{b.reviewNote}</span></p>}
                            </div>
                            {canDecideBusiness && (
                              <>
                                <textarea data-testid={`business-note-${b.id}`} value={partnerNotes[b.id] || ''} onChange={(e) => setPartnerNotes({ ...partnerNotes, [b.id]: e.target.value })} maxLength={300} rows={2} placeholder="Reason (required to reject; shown to the owner)" className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500" />
                                <div className="flex gap-2">
                                  {String(b.verificationStatus).toUpperCase() !== 'VERIFIED' && <button data-testid={`business-approve-${b.id}`} onClick={() => reviewPartner('business', b.id, 'APPROVE')} className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl">✓ Approve</button>}
                                  {String(b.verificationStatus).toUpperCase() !== 'REJECTED' && <button data-testid={`business-reject-${b.id}`} onClick={() => reviewPartner('business', b.id, 'REJECT')} className="flex-1 py-2 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold rounded-xl">✕ Reject</button>}
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3" data-testid="admin-business-vehicles">
                    <h3 className="text-sm font-bold text-white">Business vehicles <span className="text-slate-500 font-mono">({partnerVehicles.filter(v => v.status === 'PENDING_CHECK').length} waiting)</span></h3>
                    {partnerVehicles.length === 0 ? (
                      <p className="text-xs text-slate-500 bg-slate-900 p-4 rounded-2xl border border-slate-800">No business vehicles yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {partnerVehicles.map(v => (
                          <div key={v.id} className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1" data-testid={`admin-vehicle-${v.id}`}>
                            <div className="flex justify-between"><span className="font-bold text-white">{v.registrationNumber}</span><span className="text-slate-400">{v.status}</span></div>
                            <p className="text-slate-400">{v.businessName || 'Business'} · {v.driver && v.driver.name ? v.driver.name : 'no driver named'}{v.driver && v.driver.phone ? ' · ' + v.driver.phone : ''} · {v.gstin ? 'GST ' + v.gstin : 'no GST number'}</p>
                            {v.status === 'PENDING_CHECK' && canDecideFleet && (
                              <div className="flex gap-2 pt-1">
                                <button onClick={() => reviewVehicle(v.id, 'ACTIVE')} className="px-3 py-1.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg font-bold">Approve</button>
                                <button onClick={() => reviewVehicle(v.id, 'REJECTED')} className="px-3 py-1.5 bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-lg font-bold">Reject</button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-white">Fleets <span className="text-slate-500 font-mono">({partnerFleets.filter(f => matchesPartnerFilter(f.verificationStatus)).length})</span></h3>
                    {partnerFleets.filter(f => matchesPartnerFilter(f.verificationStatus)).length === 0 ? (
                      <p className="text-xs text-slate-500 bg-slate-900 p-4 rounded-2xl border border-slate-800">No fleets in this list.</p>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {partnerFleets.filter(f => matchesPartnerFilter(f.verificationStatus)).map(f => {
                          const linked = f.drivers || [];
                          const unlinkedDrivers = drivers.filter(d => !d.fleetOwnerId);
                          const draft = fleetLinkDraft[f.id] || {};
                          const rejected = String(f.verificationStatus).toUpperCase() === 'REJECTED';
                          return (
                            <div key={f.id} data-testid={`fleet-${f.id}`} className="bg-slate-900 p-4 rounded-2xl border border-slate-800 space-y-3 text-xs">
                              <div className="flex justify-between items-start gap-2">
                                <div>
                                  <h4 className="font-bold text-white text-sm">{f.companyName || 'Unnamed fleet'}</h4>
                                  <p className="text-slate-400">{f.ownerName || '—'} • <span className="font-mono">{f.phone}</span>{f.driverUserId ? ' • also drives' : ''}</p>
                                </div>
                                {partnerStatusBadge(f.verificationStatus)}
                              </div>
                              <div className="space-y-1 text-slate-400 bg-slate-950 p-3 rounded-xl border border-slate-800">
                                <p>City: <span className="text-slate-300">{f.city || '—'}</span></p>
                                <p>Vehicles declared: <span className="text-slate-300 font-mono">{f.declaredFleetSize || '—'}</span> • Drivers linked: <span className="text-slate-300 font-mono">{linked.length}</span></p>
                                <p>Registered: <span className="text-slate-300">{f.createdAt ? new Date(f.createdAt).toLocaleString() : '—'}</span></p>
                                {f.reviewNote && <p>Note: <span className="text-slate-300">{f.reviewNote}</span></p>}
                              </div>
                              <div className="space-y-1.5">
                                <p className="text-[10px] font-bold text-slate-500 uppercase">Linked drivers</p>
                                {linked.length === 0 ? <p className="text-slate-500">None yet.</p> : linked.map(d => (
                                  <div key={d.id} data-testid={`fleet-driver-${d.id}`} className="flex justify-between items-center bg-slate-950 px-3 py-2 rounded-xl border border-slate-800">
                                    <span className="text-slate-200">{d.name} <span className="text-slate-500 font-mono">{d.vehicleNumber || 'no plate'}</span></span>
                                    {canDecideFleet && <button data-testid={`fleet-unlink-${d.id}`} onClick={() => unlinkDriverFromFleet(d.id)} className="text-[10px] font-bold text-rose-300 hover:text-rose-200">Remove</button>}
                                  </div>
                                ))}
                              </div>
                              {canDecideFleet && !rejected && (
                                <div className="flex flex-wrap gap-2 items-center">
                                  <select data-testid={`fleet-link-driver-${f.id}`} value={draft.driverId || ''} onChange={(e) => setFleetLinkDraft({ ...fleetLinkDraft, [f.id]: { ...draft, driverId: e.target.value } })} className="flex-1 min-w-[10rem] bg-slate-950 border border-slate-700 rounded-xl px-2 py-2 text-xs text-white">
                                    <option value="">Link a driver…</option>
                                    {unlinkedDrivers.map(d => <option key={d.id} value={d.id}>{d.name} ({d.phone})</option>)}
                                  </select>
                                  <input data-testid={`fleet-link-plate-${f.id}`} value={draft.vehicleNumber || ''} onChange={(e) => setFleetLinkDraft({ ...fleetLinkDraft, [f.id]: { ...draft, vehicleNumber: e.target.value } })} maxLength={13} placeholder="Plate (optional)" className="w-32 bg-slate-950 border border-slate-700 rounded-xl px-2 py-2 text-xs text-white font-mono uppercase" />
                                  <button data-testid={`fleet-link-${f.id}`} onClick={() => linkDriverToFleet(f.id)} className="px-3 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl">Link</button>
                                </div>
                              )}
                              {canDecideFleet && (
                                <>
                                  <textarea data-testid={`fleet-note-${f.id}`} value={partnerNotes[f.id] || ''} onChange={(e) => setPartnerNotes({ ...partnerNotes, [f.id]: e.target.value })} maxLength={300} rows={2} placeholder="Reason (required to reject; shown to the owner)" className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500" />
                                  <div className="flex gap-2">
                                    {String(f.verificationStatus).toUpperCase() !== 'VERIFIED' && <button data-testid={`fleet-approve-${f.id}`} onClick={() => reviewPartner('fleet', f.id, 'APPROVE')} className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl">✓ Approve</button>}
                                    {!rejected && <button data-testid={`fleet-reject-${f.id}`} onClick={() => reviewPartner('fleet', f.id, 'REJECT')} className="flex-1 py-2 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold rounded-xl">✕ Reject</button>}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: CUSTOMER WALLETS */}
              {activeTab === 'CUSTOMERS' && hasPermission('CUSTOMERS') && (
                <div className="space-y-6 max-w-5xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-users text-cyan-400 mr-2.5"></i> Customer Database & Wallet Ledger
                      </h2>
                      <p className="text-xs text-slate-400">Customer directory, lifetime spending & manual wallet credit adjustments</p>
                    </div>
                  </div>

                  <div className="bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950 text-slate-400 font-bold uppercase border-b border-slate-800">
                        <tr>
                          <th className="p-4">Customer Name</th>
                          <th className="p-4">Mobile Number</th>
                          <th className="p-4">Role</th>
                          <th className="p-4">Joined Date</th>
                          <th className="p-4">Wallet Balance</th>
                          <th className="p-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-300 font-medium">
                        {customers.map(c => (
                          <tr key={c.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4 font-bold text-white">{c.name}</td>
                            <td className="p-4 font-mono text-cyan-400">{c.phone}</td>
                            <td className="p-4"><span className="px-2.5 py-1 bg-cyan-500/20 text-cyan-400 rounded-full font-bold text-[10px]">CUSTOMER</span></td>
                            <td className="p-4 font-mono text-slate-400">{new Date(c.createdAt || Date.now()).toLocaleDateString()}</td>
                            <td className="p-4 font-mono text-emerald-400">₹{(Number(c.walletBalance) || 0).toLocaleString()}</td>
                            <td className="p-4 text-right">
                              <button onClick={() => handleWalletCredit(c)} className="px-3 py-1.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl font-bold hover:bg-emerald-500/30 transition">
                                + Credit Wallet
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 5: MINUTE PRICING CONFIGURATOR */}
              {activeTab === 'PRICING' && hasPermission('PRICING') && (
                <div className="space-y-6">
                  <PricingPolicyPanel adminUser={adminUser} />

                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex justify-between items-center max-w-6xl mx-auto">
                    <div>
                      <h3 className="text-base font-bold text-white">Manual surge (all trips)</h3>
                      <p className="text-xs text-slate-400">For emergencies. Stacks with the surges above; the total never passes their cap.</p>
                    </div>
                    <select value={settings.surgeMultiplier || 1.0} onChange={(e) => handleUpdateSurge(parseFloat(e.target.value))} className="bg-slate-950 text-cyan-400 font-mono font-bold text-xs border border-slate-800 rounded-xl px-3 py-2">
                      <option value="1.0">1.0x (Normal)</option>
                      <option value="1.2">1.2x (Mild Surge)</option>
                      <option value="1.5">1.5x (Peak Surge)</option>
                      <option value="2.0">2.0x (High Surge)</option>
                    </select>
                  </div>

                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs" data-testid="fare-preview">
                    <div>
                      <h3 className="text-lg font-bold text-white flex items-center"><i className="fa-solid fa-calculator text-cyan-400 mr-2.5"></i> Try a trip at live prices</h3>
                      <p className="text-slate-400">Type a distance and time to see what every vehicle charges now (published prices), with the platform fee, GST and what the driver nets. Nothing is booked.</p>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                      {[['distanceKm', 'Distance (km)'], ['durationMin', 'Time (min)'], ['helperCount', 'Helper (0-1)'], ['extraDrops', 'Extra drops'], ['waitingMinutes', 'Waiting (min)']].map(([key, label]) => (
                        <label key={key} className="block">
                          <span className="text-slate-400 font-semibold">{label}</span>
                          <input type="number" min="0" value={fareForm[key]} onChange={(e) => setFareForm({ ...fareForm, [key]: e.target.value })} className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono" />
                        </label>
                      ))}
                      <label className="flex items-end space-x-2 pb-2">
                        <input type="checkbox" checked={fareForm.isOutstation} onChange={(e) => setFareForm({ ...fareForm, isOutstation: e.target.checked })} />
                        <span className="text-slate-300 font-semibold">Outstation</span>
                      </label>
                    </div>
                    <button onClick={runFarePreview} disabled={fareBusy} className="px-5 py-2.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 font-bold border border-cyan-500/30 rounded-xl transition disabled:opacity-50">
                      {fareBusy ? 'Working it out...' : 'Show fares'}
                    </button>
                    {fareError && <p className="text-red-400 font-semibold">{fareError}</p>}
                    {farePreview && (
                      <div className="space-y-2">
                        <p className="text-slate-400">
                          {farePreview.trip.distanceKm} km, {farePreview.trip.durationMin} min, surge {farePreview.trip.surgeMultiplier}x. Commission {farePreview.commissionPolicy.commissionPercent}%, GST on commission {farePreview.commissionPolicy.gstOnCommissionPercent}%.
                        </p>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left font-mono">
                            <thead className="text-slate-400 border-b border-slate-800">
                              <tr><th className="py-2 pr-3">Vehicle</th><th className="pr-3">Customer pays</th><th className="pr-3">Commission</th><th className="pr-3">GST</th><th className="pr-3">Driver nets</th><th>How it adds up</th></tr>
                            </thead>
                            <tbody>
                              {farePreview.rows.map((r) => (
                                <tr key={r.vehicleId} className="border-b border-slate-800/60 align-top">
                                  <td className="py-2 pr-3 text-white font-bold">{r.vehicleName}</td>
                                  <td className="pr-3 text-cyan-400 font-bold">₹{r.totalFare}</td>
                                  <td className="pr-3 text-slate-300">₹{r.commission}</td>
                                  <td className="pr-3 text-slate-300">₹{r.gstOnCommission}</td>
                                  <td className="pr-3 text-emerald-400 font-bold">₹{r.driverNet}</td>
                                  <td className="text-slate-400 py-2">
                                    base ₹{r.breakdown.baseFare} + distance ₹{r.breakdown.distanceFare} + time ₹{r.breakdown.timeFare}
                                    {r.breakdown.helperFee ? ` + helper ₹${r.breakdown.helperFee}` : ''}
                                    {r.breakdown.extraDropsFee ? ` + extra drops ₹${r.breakdown.extraDropsFee}` : ''}
                                    {r.breakdown.waitingFee ? ` + waiting ₹${r.breakdown.waitingFee}` : ''}
                                    {r.breakdown.outstationCharge ? ` + outstation ₹${r.breakdown.outstationCharge}` : ''}
                                    {r.breakdown.surgeAdjustment ? ` + surge ₹${r.breakdown.surgeAdjustment}` : ''}
                                    {r.breakdown.tollFee ? ` + toll ₹${r.breakdown.tollFee}` : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 6: OTA ROLLOUTS & FEATURE FLAGS */}
              {activeTab === 'ROLLOUTS' && hasPermission('ROLLOUTS') && (
                <div className="space-y-6 max-w-4xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-2">
                    <h2 className="text-xl font-bold text-white flex items-center">
                      <i className="fa-solid fa-rocket text-cyan-400 mr-2.5"></i> OTA Release & Feature Flag Control
                    </h2>
                    <p className="text-xs text-slate-400">Manage persisted server feature switches. OTA rollout requires a deployment provider.</p>
                  </div>

                  <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-5">
                    <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                      <div>
                        <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest block">ACTIVE OTA VERSION</span>
                        <h3 className="text-lg font-black text-white font-mono">{settings.otaVersion || 'v2.4.1 Production'}</h3>
                        <p className="text-xs text-slate-400 mt-0.5">{settings.releaseNotes}</p>
                      </div>
                      <span className="px-4 py-2.5 bg-slate-800 text-slate-300 border border-slate-700 font-bold text-xs rounded-xl">OTA deployment integration not configured</span>
                    </div>

                    <div className="space-y-3 text-xs">
                      <h4 className="font-bold text-white">System Feature Switches</h4>
                      {[
                        { key: 'enableOutstation', title: 'Outstation Inter-City Transport Mode', desc: 'Enable 100+ km long haul logistics booking' },
                        { key: 'enable17ftTruck', title: '17ft Heavy Commercial Category', desc: 'Enable 5-Ton heavy truck category for industrial orders' },
                        { key: 'enableHouseShifting', title: 'House & Office Relocation Service', desc: 'Enable specialized packers & movers option on dashboard' },
                        { key: 'enableWaitingTimeBilling', title: 'Dynamic Waiting Time Control', desc: 'Enable first 5m free then ₹3/min waiting billing' }
                      ].map(f => (
                        <div key={f.key} className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex justify-between items-center">
                          <div>
                            <h5 className="font-bold text-white text-sm">{f.title}</h5>
                            <p className="text-slate-400 text-[11px]">{f.desc}</p>
                          </div>
                          <button onClick={async () => { const enabled = settings.featureFlags?.[f.key] !== true; const response = await fetch('/api/admin/settings/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ featureFlags: { ...(settings.featureFlags || {}), [f.key]: enabled } }) }); const result = await response.json().catch(() => ({})); if (response.ok && result.success) refreshAdminData(); else alert(result.error?.message || result.error || 'Could not update feature flag.'); }} className={`px-3 py-1 rounded-xl font-bold text-[11px] border ${settings.featureFlags?.[f.key] === true ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                            {settings.featureFlags?.[f.key] === true ? 'ENABLED' : 'DISABLED'} · Toggle
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 7: CUSTOMER SUPPORT DESK */}
              {activeTab === 'SUPPORT' && hasPermission('SUPPORT') && (
                <div className="space-y-6 max-w-5xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-headset text-cyan-400 mr-2.5"></i> Customer & Driver Support Desk
                      </h2>
                      <p className="text-xs text-slate-400">Record support replies and resolve tickets. Replies are saved to the ticket and shown in the customer's app. They are also emailed when the customer has an email address and email is set up.</p>
                    </div>
                    <span className="text-xs font-mono text-cyan-400 font-bold px-3 py-1 bg-cyan-500/20 rounded-xl border border-cyan-500/30">
                      {tickets.length} Total Tickets
                    </span>
                  </div>

                  {sosAlerts.some(a => a.status !== 'RESOLVED') && (
                    <div data-testid="sos-alerts" className="bg-rose-500/10 p-5 rounded-3xl border border-rose-500/40 space-y-3 text-xs">
                      <h3 className="font-bold text-rose-300 text-sm">🚨 Open driver SOS alerts</h3>
                      {sosAlerts.filter(a => a.status !== 'RESOLVED').map(a => (
                        <div key={a.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center gap-3">
                          <div className="text-slate-300">
                            <p className="font-bold text-white">{a.raisedBy === 'CUSTOMER' ? <>Customer {a.customerName || a.customerId} {a.customerPhone && <span className="font-mono text-cyan-400 ml-1">{a.customerPhone}</span>} <span className="text-slate-400 font-normal">· driver {a.driverName || 'not assigned'} {a.driverPhone || ''}</span></> : <>{a.driverName || a.driverId || 'Unknown driver'} {a.driverPhone && <span className="font-mono text-cyan-400 ml-1">{a.driverPhone}</span>}</>}</p>
                            <p>{new Date(a.triggeredAt).toLocaleString('en-IN')}{a.tripId ? ` · trip ${a.tripId}` : ''}</p>
                            {Number.isFinite(a.lat) && Number.isFinite(a.lng) && (
                              <a className="text-cyan-400 underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=17/${a.lat}/${a.lng}`}>{a.lat.toFixed(5)}, {a.lng.toFixed(5)}</a>
                            )}
                          </div>
                          <button onClick={async () => {
                            const note = window.prompt('How was this SOS handled? (optional)') ;
                            if (note === null) return;
                            try {
                              const r = await fetch('/api/safety/alerts/resolve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, note }) });
                              const d = await r.json();
                              if (!r.ok || !d.success) throw new Error(typeof d.error === 'string' ? d.error : 'Could not mark the SOS as handled.');
                              setSosAlerts(prev => prev.map(x => x.id === a.id ? d.alert : x));
                            } catch (err) { window.alert(err.message || 'Could not mark the SOS as handled.'); }
                          }} className="px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold">Mark handled</button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-4">
                    {tickets.length ? tickets.map(t => (
                      <div key={t.id} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl space-y-3 text-xs">
                        <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="font-mono text-cyan-400 font-bold">{t.id}</span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${t.priority === 'HIGH' ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'}`}>{t.priority}</span>
                              {t.issueCategory === 'Call back request' && <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300">📞 CALL BACK</span>}
                            </div>
                            <h3 className="font-bold text-white text-base mt-1">{t.subject}</h3>
                            {t.description && <p data-testid="ticket-description" className="text-slate-300 whitespace-pre-wrap mt-1">{t.description}</p>}
                            <p className="text-slate-400">Customer: <strong className="text-white">{t.customerName}</strong> ({t.customerPhone}){t.tripId ? <span className="font-mono text-cyan-400"> · trip {t.tripId}</span> : null}</p>
                          </div>
                          <span className={`px-3 py-1 rounded-full font-bold text-[10px] ${t.status === 'RESOLVED' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'}`}>
                            {t.status}
                          </span>
                        </div>

                        {t.replies && t.replies.length > 0 && (
                          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1">
                            <span className="text-[10px] text-slate-500 font-bold">ADMIN REPLY LOG:</span>
                            {t.replies.map((r, rIdx) => (
                              <div key={rIdx}>
                                <p className="text-slate-300 italic">"{r.reply}"</p>
                                {r.emailStatus && (
                                  <p data-testid={`ticket-reply-email-${t.id}-${rIdx}`} className={`text-[10px] ${r.emailStatus === 'SENT' ? 'text-emerald-400' : r.emailStatus === 'FAILED' ? 'text-rose-400' : 'text-slate-500'}`}>
                                    {r.emailStatus === 'SENT' ? `Emailed to ${r.emailDetail}` : r.emailStatus === 'QUEUED' ? 'Sending email…' : r.emailStatus === 'FAILED' ? `Email failed: ${r.emailDetail}` : `Not emailed: ${r.emailDetail}`}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex space-x-2 pt-1">
                          <button onClick={() => setSelectedTicketModal(t)} className="flex-1 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl transition">
                            💬 Reply & Resolve Ticket
                          </button>
                        </div>
                      </div>
                    )) : <p className="p-8 text-center text-slate-400 bg-slate-900 rounded-2xl border border-slate-800">No support tickets have been recorded yet.</p>}
                  </div>
                </div>
              )}

              {/* TAB 8: EMAIL AUTOMATIONS & WEBHOOK LOGS */}
              {activeTab === 'AUTOMATIONS' && hasPermission('AUTOMATIONS') && (
                <div className="space-y-6 max-w-5xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-2">
                    <h2 className="text-xl font-bold text-white flex items-center">
                      <i className="fa-solid fa-bolt text-cyan-400 mr-2.5"></i> Email & SMS Communication Automations
                    </h2>
                    <p className="text-xs text-slate-400">Notification event log. Delivery is reported only when a configured provider confirms it.</p>
                  </div>

                  <div className="bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950 text-slate-400 font-bold uppercase border-b border-slate-800">
                        <tr>
                          <th className="p-4">Event Trigger</th>
                          <th className="p-4">Channel</th>
                          <th className="p-4">Recipient</th>
                          <th className="p-4">Payload Content</th>
                          <th className="p-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-300 font-medium">
                        {logs.map(l => (
                          <tr key={l.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4 font-mono text-cyan-400 font-bold">{l.event}</td>
                            <td className="p-4"><span className="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-[10px] font-bold text-slate-300">{l.channel}</span></td>
                            <td className="p-4 font-mono text-white">{l.recipient}</td>
                            <td className="p-4 text-slate-300 max-w-xs truncate">{l.payload}</td>
                            <td className="p-4"><span className="px-2.5 py-1 bg-amber-500/20 text-amber-400 rounded-full text-[10px] font-bold">{String(l.status || 'RECORDED').toUpperCase() === 'DELIVERED' ? 'UNVERIFIED LEGACY STATUS' : (l.status || 'RECORDED')}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 9: ADVERTISEMENT MANAGER (BUSINESS ADVERTISING) */}
              {activeTab === 'ADVERTISEMENTS' && hasPermission('ADVERTISEMENTS') && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  
                  {/* MODULE HEADER & CREATE BUTTON */}
                  <div className="flex justify-between items-center bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-rectangle-ad text-cyan-400 mr-2.5"></i> Business Advertisements & Sponsor Hub
                      </h2>
                      <p className="text-xs text-slate-400">Promote partner businesses (hardware, furniture, warehouses, raw materials) in Customer App</p>
                    </div>

                    <button onClick={() => setShowAddAdModal(true)} className="px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-xs transition shadow-lg shadow-cyan-500/20 flex items-center space-x-2">
                      <i className="fa-solid fa-plus text-sm"></i>
                      <span>Create Business Ad Banner</span>
                    </button>
                  </div>

                  {/* AD METRICS OVERVIEW CARDS */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">TOTAL CAMPAIGNS</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-white font-mono">{advertisements.length}</span>
                        <span className="text-xs text-cyan-400 font-bold bg-cyan-500/10 px-2 py-0.5 rounded">{advertisements.filter(a => a.status === 'ACTIVE').length} Active</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Live & paused partner banners</p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">TOTAL IMPRESSIONS</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-emerald-400 font-mono">
                          {advertisements.reduce((sum, a) => sum + (a.impressions || 0), 0).toLocaleString()}
                        </span>
                        <span className="text-xs text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded">Customer Views</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Banner impressions rendered</p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">BUSINESS CLICKS</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-amber-400 font-mono">
                          {advertisements.reduce((sum, a) => sum + (a.clicks || 0), 0).toLocaleString()}
                        </span>
                        <span className="text-xs text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded">Calls & Link Visits</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Customer conversions</p>
                    </div>

                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">AVG CLICK-THROUGH RATE (CTR)</span>
                      <div className="flex justify-between items-baseline">
                        <span className="text-2xl font-black text-cyan-400 font-mono">
                          {(() => {
                            const totImp = advertisements.reduce((sum, a) => sum + (a.impressions || 0), 0);
                            const totClick = advertisements.reduce((sum, a) => sum + (a.clicks || 0), 0);
                            return totImp > 0 ? (totClick / totImp * 100).toFixed(1) + '%' : '0.0%';
                          })()}
                        </span>
                        <span className="text-xs text-cyan-400 font-bold bg-cyan-500/10 px-2 py-0.5 rounded">High Engagement</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Lead generation performance</p>
                    </div>
                  </div>

                  {/* ADVERTISEMENT CARDS GRID */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {advertisements.map(ad => (
                      <div key={ad.id} className="bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden shadow-2xl space-y-4 flex flex-col justify-between group">
                        
                        {/* BANNER PREVIEW IMAGE & BADGES */}
                        <div className="relative h-40 bg-slate-950 overflow-hidden">
                          <img src={ad.imageUrl} alt={ad.businessName} className="w-full h-full object-cover group-hover:scale-105 transition duration-300 opacity-80" />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
                          
                          <div className="absolute top-3 left-3 flex space-x-2">
                            <span className="px-2.5 py-1 bg-slate-950/80 backdrop-blur text-cyan-400 rounded-lg text-[10px] font-mono font-bold border border-cyan-500/30 uppercase">
                              {ad.category}
                            </span>
                          </div>

                          <div className="absolute top-3 right-3">
                            <button onClick={() => handleToggleAdStatus(ad.id, ad.status)} className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase transition border ${ad.status === 'ACTIVE' ? 'bg-emerald-500/80 text-slate-950 border-emerald-400' : 'bg-amber-500/80 text-slate-950 border-amber-400'}`}>
                              {ad.status === 'ACTIVE' ? '✓ LIVE' : '⏸ PAUSED'}
                            </button>
                          </div>

                          <div className="absolute bottom-3 left-3 right-3">
                            <span className="text-[10px] text-slate-400 font-mono block">BUSINESS CLIENT:</span>
                            <h4 className="text-sm font-bold text-white truncate">{ad.businessName}</h4>
                          </div>
                        </div>

                        {/* CONTENT DETAILS */}
                        <div className="px-5 space-y-2 text-xs flex-1">
                          <h5 className="font-bold text-cyan-400 text-xs">{ad.title}</h5>
                          <p className="text-slate-300 text-[11px] leading-relaxed line-clamp-2">{ad.subtitle}</p>

                          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400 font-mono">Action: <strong className="text-white">{ad.ctaText}</strong></span>
                            <span className="text-slate-500 text-[10px] font-mono truncate max-w-[120px]">{ad.actionUrl}</span>
                          </div>
                        </div>

                        {/* PERFORMANCE STATS & ACTIONS */}
                        <div className="p-4 bg-slate-950/60 border-t border-slate-800/80 space-y-3">
                          <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-mono">
                            <div className="bg-slate-900 p-2 rounded-xl border border-slate-800">
                              <span className="text-slate-400 block">Views</span>
                              <span className="text-white font-bold text-xs">{ad.impressions || 0}</span>
                            </div>
                            <div className="bg-slate-900 p-2 rounded-xl border border-slate-800">
                              <span className="text-slate-400 block">Clicks</span>
                              <span className="text-emerald-400 font-bold text-xs">{ad.clicks || 0}</span>
                            </div>
                            <div className="bg-slate-900 p-2 rounded-xl border border-slate-800">
                              <span className="text-slate-400 block">CTR</span>
                              <span className="text-cyan-400 font-bold text-xs">
                                {ad.impressions ? ((ad.clicks / ad.impressions) * 100).toFixed(1) + '%' : '0%'}
                              </span>
                            </div>
                          </div>

                          <div className="flex space-x-2">
                            <button onClick={() => handleToggleAdStatus(ad.id, ad.status)} className={`flex-1 py-2 rounded-xl font-bold text-xs transition border ${ad.status === 'ACTIVE' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30 hover:bg-amber-500/30' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/30'}`}>
                              {ad.status === 'ACTIVE' ? 'Pause Campaign' : 'Activate Campaign'}
                            </button>
                            <button onClick={() => handleDeleteAd(ad.id)} className="px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl font-bold text-xs transition">
                              <i className="fa-solid fa-trash-can"></i>
                            </button>
                          </div>
                        </div>

                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 10: OPERATIONAL ZONES & GEOFENCING */}
              {activeTab === 'ZONES' && hasPermission('ZONES') && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  <div className="flex justify-between items-center bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-earth-asia text-cyan-400 mr-2.5"></i> Operational Zone Configuration
                      </h2>
                      <p className="text-xs text-slate-400">Manage zone records and operating status. Geographic boundaries, toll rules, live driver counts, and zone-based fare application are not configured yet.</p>
                    </div>

                    <button onClick={() => setShowAddZoneModal(true)} className="px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-xs transition shadow-lg flex items-center space-x-2">
                      <i className="fa-solid fa-plus text-sm"></i>
                      <span>Add Operating Zone</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {zones.map(z => (
                      <div key={z.id} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex justify-between items-start border-b border-slate-800 pb-2.5">
                            <div>
                              <h3 className="font-bold text-white text-base">{z.name}</h3>
                              <span className="text-slate-400 font-mono text-[10px]">{z.city}</span>
                            </div>
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${z.status === 'ACTIVE' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'}`}>
                              {z.status}
                            </span>
                          </div>
                          <p className="text-slate-300 text-[11px] leading-relaxed">{z.description}</p>
                        </div>

                        <div className="space-y-2 bg-slate-950 p-3.5 rounded-2xl border border-slate-800 font-mono">
                          <div className="flex justify-between items-center text-slate-400">
                            <span>Configured multiplier:</span>
                            <select value={z.surgeMultiplier} onChange={(e) => handleUpdateZoneSurge(z.id, e.target.value)} className="bg-slate-900 text-cyan-400 font-bold px-2 py-1 rounded border border-slate-800 focus:outline-none">
                              <option value="1.0">1.0x (Normal)</option>
                              <option value="1.1">1.1x (Mild Peak)</option>
                              <option value="1.15">1.15x (High Cargo)</option>
                              <option value="1.25">1.25x (Airport/Corridor)</option>
                              <option value="1.5">1.5x (Heavy Surge)</option>
                            </select>
                          </div>
                          <div className="text-amber-400 text-[10px]">{z.centerLat != null && z.centerLng != null && z.radiusKm ? `Fare radius: ${z.radiusKm} km · Toll: ₹${Number(z.tollFee || 0)}` : 'No circular geofence configured; multiplier and restriction are not applied to fare quotes.'}</div>
                          <div className="flex justify-between text-slate-400">
                            <span>Fleet Capacity Limit:</span>
                            <span className="text-white font-bold">{z.maxFleetCapacity} Vehicles</span>
                          </div>
                        </div>

                        <button onClick={() => handleToggleZoneStatus(z.id, z.status)} className={`w-full py-2.5 rounded-xl font-bold transition border ${z.status === 'ACTIVE' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30 hover:bg-amber-500/30' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/30'}`}>
                          {z.status === 'ACTIVE' ? 'Restrict Zone Operations' : 'Activate Zone Operations'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 11: DISPUTES & 1-TAP REFUNDS */}
              {activeTab === 'DISPUTES' && hasPermission('DISPUTES') && (
                <div className="space-y-6 max-w-5xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-scale-balanced text-cyan-400 mr-2.5"></i> Customer Dispute Resolution & Refund Console
                      </h2>
                      <p className="text-xs text-slate-400">Review dispute claims and record refund approvals. Approved refunds remain pending until a payment or wallet provider is connected.</p>
                    </div>
                    <span className="text-xs font-mono text-amber-400 font-bold px-3 py-1 bg-amber-500/20 rounded-xl border border-amber-500/30">
                      {disputes.filter(d => d.status === 'PENDING').length} Pending Claims
                    </span>
                  </div>

                  <div className="space-y-4">
                    {disputes.map(d => (
                      <div key={d.id} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl space-y-3 text-xs">
                        <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="font-mono text-cyan-400 font-bold">{d.id}</span>
                              <span className="text-slate-400 font-mono">Trip #{d.tripId}</span>
                            </div>
                            <h3 className="font-bold text-white text-base mt-1">{d.customerName} ({d.customerPhone})</h3>
                            <p className="text-slate-300 italic mt-0.5">"{d.reason}"</p>
                          </div>
                          <span className={`px-3 py-1 rounded-full font-bold text-[10px] ${d.status === 'RESOLVED_REFUNDED' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : (d.status === 'REJECTED' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30')}`}>
                            {d.status}
                          </span>
                        </div>

                        <div className="flex justify-between items-center bg-slate-950 p-3 rounded-2xl border border-slate-800 font-mono">
                          <span className="text-slate-400">Trip Fare: <strong className="text-white">₹{d.totalFare}</strong></span>
                          <span className="text-slate-400">Requested Refund: <strong className="text-amber-400">₹{d.requestedRefund}</strong></span>
                          {d.refundAmountApproved > 0 && <span className="text-amber-400 font-bold">Approved, awaiting processor: ₹{d.refundAmountApproved}</span>}
                        </div>

                        {d.status === 'PENDING' ? (
                          <div className="flex space-x-2 pt-1">
                            <button onClick={() => handleResolveDispute(d.id, 'APPROVE', d.requestedRefund, 'Wallet Credit Refund Approved')} className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl transition shadow">
                              ✓ Approve refund request ₹{d.requestedRefund}
                            </button>
                            <button onClick={() => handleResolveDispute(d.id, 'REJECT', 0, 'Dispute Claim Rejected')} className="px-4 py-2.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 font-bold rounded-xl transition">
                              ✕ Reject Dispute
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 italic">
                            Resolved by {d.resolvedBy}: {d.resolutionNotes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 12: BROADCAST MARKETING CAMPAIGNS */}
              {activeTab === 'BROADCASTS' && hasPermission('BROADCASTS') && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  <div className="flex justify-between items-center bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-xl">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center">
                        <i className="fa-solid fa-bullhorn text-cyan-400 mr-2.5"></i> WhatsApp & SMS Marketing Broadcast Hub
                      </h2>
                      <p className="text-xs text-slate-400">Queue campaigns and dispatch through the configured signed messaging provider. Acceptance does not claim handset delivery.</p>
                    </div>

                    <button onClick={() => setShowAddBroadcastModal(true)} className="px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-2xl text-xs transition shadow-lg flex items-center space-x-2">
                      <i className="fa-solid fa-paper-plane text-sm"></i>
                      <span>Create Broadcast Campaign</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {broadcasts.map(b => (
                      <div key={b.id} className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-3 text-xs flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex justify-between items-center border-b border-slate-800 pb-2.5">
                            <h3 className="font-bold text-white text-base">{b.title}</h3>
                            <span className="px-2.5 py-1 bg-cyan-500/20 text-cyan-400 rounded-lg text-[10px] font-mono font-bold border border-cyan-500/30">
                              {b.channel}
                            </span>
                          </div>
                          <p className="text-slate-300 text-[11px] leading-relaxed italic bg-slate-950 p-3 rounded-2xl border border-slate-800">
                            "{b.messageText}"
                          </p>
                        </div>

                        <div className="flex justify-between items-center pt-2 border-t border-slate-800/80 text-[11px] font-mono">
                          <span className="text-slate-400">Audience: <strong className="text-white">{b.targetAudience}</strong></span>
                          <span className="text-amber-400 font-bold">{b.status === 'QUEUED' ? 'Queued · not delivered' : `${b.status || 'Status unknown'} · ${b.sentCount || 0} delivered`}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 13: 1-CLICK CSV DATA EXPORTS */}
              {activeTab === 'EXPORTS' && hasPermission('EXPORTS') && (
                <div className="space-y-6 max-w-4xl mx-auto">
                  <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 space-y-2">
                    <h2 className="text-xl font-bold text-white flex items-center">
                      <i className="fa-solid fa-file-csv text-cyan-400 mr-2.5"></i> 1-Click CSV Data Export Hub
                    </h2>
                    <p className="text-xs text-slate-400">Download clean CSV spreadsheet reports for accounting, fleet audits & GST compliance</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-center">
                      <div className="w-16 h-16 bg-cyan-500/10 text-cyan-400 rounded-2xl flex items-center justify-center text-3xl mx-auto border border-cyan-500/30">
                        📦
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-base">Trips & Revenue Report</h3>
                        <p className="text-xs text-slate-400 mt-1">Export all historical booking records, fares, pickup/drop addresses & statuses.</p>
                      </div>
                      <button onClick={() => openAdminExport('/api/admin/export/trips')} className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg">
                        📥 Download Trips CSV
                      </button>
                    </div>

                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-center">
                      <div className="w-16 h-16 bg-emerald-500/10 text-emerald-400 rounded-2xl flex items-center justify-center text-3xl mx-auto border border-emerald-500/30">
                        🚚
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-base">Driver Roster & KYC Ledger</h3>
                        <p className="text-xs text-slate-400 mt-1">Export driver profiles, vehicle numbers, license numbers, KYC statuses & earnings.</p>
                      </div>
                      <button onClick={() => openAdminExport('/api/admin/export/drivers')} className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg">
                        📥 Download Drivers CSV
                      </button>
                    </div>

                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-center">
                      <div className="w-16 h-16 bg-amber-500/10 text-amber-400 rounded-2xl flex items-center justify-center text-3xl mx-auto border border-amber-500/30">
                        👥
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-base">Customer Database</h3>
                        <p className="text-xs text-slate-400 mt-1">Export registered customer phone numbers, names, emails & registration dates.</p>
                      </div>
                      <button onClick={() => openAdminExport('/api/admin/export/customers')} className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg">
                        📥 Download Customers CSV
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: CANCELLATIONS & WEBRTC VIDEO PROOF AUDIT */}
              {activeTab === 'CANCELLATIONS' && hasPermission('CANCELLATIONS') && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <span>🎥</span>
                        <span>Order Cancellations & WebRTC Video Proof Audit</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Audit emergency order rejections submitted by drivers with mandatory WebRTC video evidence.</p>
                    </div>
                    <span className="px-3 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold rounded-xl">
                      {rejections.filter(r => r.status === 'PENDING_REVIEW').length} Pending Audits
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">TOTAL CANCELLATIONS</span>
                      <span className="text-2xl font-black text-white font-mono">{rejections.length}</span>
                    </div>
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">PENDING AUDIT</span>
                      <span className="text-2xl font-black text-amber-400 font-mono">{rejections.filter(r => r.status === 'PENDING_REVIEW').length}</span>
                    </div>
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">APPROVED (NO FINE)</span>
                      <span className="text-2xl font-black text-emerald-400 font-mono">{rejections.filter(r => r.status === 'APPROVED_NO_PENALTY').length}</span>
                    </div>
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">REJECTED (PENALTY PENDING)</span>
                      <span className="text-2xl font-black text-rose-400 font-mono">{rejections.filter(r => r.status === 'REJECTED_PENALTY_PENDING_RECONCILIATION').length}</span>
                    </div>
                  </div>

                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold">
                          <th className="p-4">Order ID & Date</th>
                          <th className="p-4">Driver Partner</th>
                          <th className="p-4">Reason & Driver Notes</th>
                          <th className="p-4 text-center">Video Proof</th>
                          <th className="p-4">Audit Status</th>
                          <th className="p-4 text-right">Admin Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {rejections.map(r => (
                          <tr key={r.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4">
                              <span className="font-mono font-bold text-white block">{r.orderId}</span>
                              <span className="text-[10px] text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
                            </td>
                            <td className="p-4">
                              <span className="font-bold text-white block">{r.driverName}</span>
                              <span className="text-[10px] text-slate-400">{r.driverPhone} • {r.vehicleName}</span>
                            </td>
                            <td className="p-4 max-w-xs">
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-400 font-bold text-[10px] uppercase block w-fit mb-1">{r.kind === 'CANCEL_REQUEST' ? `Cancel request (${(r.tripStatusAtRequest || 'active').replaceAll('_', ' ')})` : 'Rejected before accepting'} · {r.reason}</span>
                              <p className="text-slate-300 text-[11px] italic">"{r.notes || 'No notes provided'}"</p>
                            </td>
                            <td className="p-4 text-center">
                              <button onClick={() => r.videoUrl && setSelectedRejectionModal(r)} disabled={!r.videoUrl} className="px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 font-bold rounded-xl transition inline-flex items-center space-x-1.5 disabled:opacity-50 disabled:cursor-not-allowed">
                                <i className="fa-solid fa-play"></i>
                                <span>{r.videoUrl ? `Play Proof (${r.durationSeconds ?? 'Not reported'}${r.durationSeconds != null ? 's' : ''})` : 'No Video Proof'}</span>
                              </button>
                            </td>
                            <td className="p-4">
                              {(() => {
                                const green = 'px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold text-[10px] rounded-lg';
                                const red = 'px-2.5 py-1 bg-rose-500/10 border border-rose-500/30 text-rose-400 font-bold text-[10px] rounded-lg';
                                const grey = 'px-2.5 py-1 bg-slate-500/10 border border-slate-500/30 text-slate-400 font-bold text-[10px] rounded-lg';
                                const badge = {
                                  APPROVED_NO_PENALTY: ['APPROVED (NO FINE)', green],
                                  REJECTED_PENALTY_PENDING_RECONCILIATION: ['NOT ACCEPTED · PENALTY RULES PENDING', red],
                                  APPROVED_TRIP_CANCELLED: ['APPROVED · TRIP CANCELLED', green],
                                  DECLINED_CONTINUE_TRIP: ['DECLINED · DRIVER CONTINUES', red],
                                  CLOSED: ['CLOSED · TRIP HAD ENDED', grey],
                                }[r.status] || ['WAITING FOR REVIEW', 'px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-[10px] rounded-lg animate-pulse'];
                                return <span data-testid={`rejection-status-${r.id}`} className={badge[1]}>{badge[0]}</span>;
                              })()}
                            </td>
                            <td className="p-4 text-right space-x-2">
                              {r.status === 'PENDING_REVIEW' ? <>
                                <button data-testid={`approve-${r.id}`} onClick={() => handleReviewRejection(r.id, 'APPROVE')} className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] rounded-xl transition shadow">
                                  {r.kind === 'CANCEL_REQUEST' ? 'Approve · cancel trip' : 'Approve (no fine)'}
                                </button>
                                <button onClick={() => handleReviewRejection(r.id, 'REJECT')} className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/40 font-bold text-[11px] rounded-xl transition">
                                  {r.kind === 'CANCEL_REQUEST' ? 'Decline · driver continues' : 'Not accepted'}
                                </button>
                              </> : <span className="text-slate-500">Reviewed</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: INSTANT DRIVER UPI PAYOUT APPROVALS */}
              {activeTab === 'PAYOUTS' && hasPermission('PAYOUTS') && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <span>💸</span>
                        <span>Driver UPI Payout Request Review</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Approval records admin review. RazorpayX transfers are opt-in and must remain disabled until a durable driver earnings ledger is ready.</p>
                    </div>
                    <span className="px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold rounded-xl">
                      {payouts.filter(p => p.status === 'PENDING').length} Pending Review Requests
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">TOTAL PAYOUT REQUESTS</span>
                      <span className="text-2xl font-black text-white font-mono">{payouts.length}</span>
                    </div>
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">TOTAL APPROVED PAYOUTS</span>
                      <span className="text-2xl font-black text-emerald-400 font-mono">
                        ₹{payouts.filter(p => p.status === 'APPROVED_PENDING_PROCESSING').reduce((sum, p) => sum + p.amount, 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 text-xs space-y-1">
                      <span className="text-slate-400 font-bold uppercase block text-[10px]">PENDING APPROVAL AMOUNT</span>
                      <span className="text-2xl font-black text-amber-400 font-mono">
                        ₹{payouts.filter(p => p.status === 'PENDING').reduce((sum, p) => sum + p.amount, 0).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold">
                          <th className="p-4">Payout ID & Date</th>
                          <th className="p-4">Driver Partner</th>
                          <th className="p-4">UPI VPA Address</th>
                          <th className="p-4">Requested Amount</th>
                          <th className="p-4">Status</th>
                          <th className="p-4 text-right">Admin Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {payouts.map(p => (
                          <tr key={p.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4">
                              <span className="font-mono font-bold text-white block">{p.id}</span>
                              <span className="text-[10px] text-slate-500">{new Date(p.requestedAt).toLocaleString()}</span>
                            </td>
                            <td className="p-4">
                              <span className="font-bold text-white block">{p.driverName}</span>
                              <span className="text-[10px] text-slate-400">{p.driverPhone}</span>
                            </td>
                            <td className="p-4 font-mono text-cyan-400 font-bold">{p.upiId}</td>
                            <td className="p-4 font-mono text-lg font-black text-emerald-400">₹{p.amount}</td>
                            <td className="p-4">
                              {p.status === 'APPROVED_PENDING_PROCESSING' ? (
                                <span className="px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-[10px] rounded-lg">APPROVED · WAITING FOR TRANSFER</span>
                              ) : ['TRANSFER_SUBMITTED', 'PAID'].includes(p.status) ? (
                                <span className={`px-2.5 py-1 border font-bold text-[10px] rounded-lg ${p.status === 'PAID' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400'}`}>{p.status === 'PAID' ? 'SETTLED' : `PROVIDER: ${p.transferStatus || 'SUBMITTED'}`}{p.utr ? ` · UTR ${p.utr}` : ''}</span>
                              ) : ['REJECTED', 'TRANSFER_FAILED', 'TRANSFER_REVERSED'].includes(p.status) ? (
                                <span className="px-2.5 py-1 bg-rose-500/10 border border-rose-500/30 text-rose-400 font-bold text-[10px] rounded-lg">{p.status.replaceAll('_', ' ')}</span>
                              ) : (
                                <span className="px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-[10px] rounded-lg animate-pulse">PENDING APPROVAL</span>
                              )}
                            </td>
                            <td className="p-4 text-right space-x-2">
                              {p.status === 'PENDING' && (
                                <>
                                  <button onClick={() => handleApprovePayout(p.id, 'APPROVE', 'Admin approved; awaiting payment provider processing.')} className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl transition shadow">
                                    Approve for processing
                                  </button>
                                  <button onClick={() => handleApprovePayout(p.id, 'REJECT', 'Payout declined by Admin.')} className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/40 font-bold text-xs rounded-xl transition">
                                    Reject
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: DRIVER ACCESS - legal's answer arrives here, the admin gives or refuses access to the driver app */}
              {activeTab === 'DRIVER_ACCESS' && hasPermission('DRIVER_ACCESS') && (
                <div className="space-y-6" data-testid="driver-access">
                  <div className="flex justify-between items-start">
                  <div>
                    <h2 className="text-xl font-black text-white">Driver Access</h2>
                    <p className="text-xs text-slate-400 mt-1">Drivers whose documents are in. Once legal records the police answer here as cleared, you can give access to the driver app. An adverse answer cannot be given access.</p>
                  </div>
                  <button onClick={loadAccessCases} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs rounded-xl">Refresh</button>
                  </div>
                  {accessMsg && <div role="status" className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-bold">{accessMsg}</div>}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]"><tr><th className="p-4">Driver</th><th className="p-4">Stage</th><th className="p-4">Police</th><th className="p-4">App access</th><th className="p-4 text-right">Action</th></tr></thead>
                      <tbody className="divide-y divide-slate-800">
                        {accessCases.length === 0 && <tr><td className="p-4 text-slate-500" colSpan="5">No drivers have started onboarding yet.</td></tr>}
                        {accessCases.map(c => (
                          <tr key={c.driverId} data-driver={c.driverId}>
                            <td className="p-4"><span className="font-bold text-white block">{c.name || c.driverId}</span><span className="text-[10px] text-slate-500">{c.phone || ''} {c.city || ''}</span></td>
                            <td className="p-4 font-bold text-slate-200">{c.status.replace(/_/g, ' ')}</td>
                            <td className="p-4 text-slate-300">{c.policeOutcome || c.policeStatus || 'Not sent'}{c.policeReference ? ` (${c.policeReference})` : ''}</td>
                            <td className="p-4 text-slate-300">{c.status === 'ACTIVE' ? 'Allowed' : c.kycStatus === 'REJECTED' ? 'Not allowed' : 'Not yet'}</td>
                            <td className="p-4 text-right space-x-2">
                              {c.status === 'CLEARED' && <button onClick={() => setDriverAccess(c.driverId, 'ACTIVE')} className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl">Give access</button>}
                              {c.status === 'CLEARED' && <button onClick={() => { if (confirm('Do not accept this driver?')) setDriverAccess(c.driverId, 'REMOVED'); }} className="px-3 py-1.5 bg-slate-800 text-slate-200 border border-slate-700 font-bold rounded-xl">Do not accept</button>}
                              {c.status === 'ACTIVE' && <button onClick={() => { if (confirm('Suspend this driver?')) setDriverAccess(c.driverId, 'SUSPENDED'); }} className="px-3 py-1.5 bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold rounded-xl">Suspend</button>}
                              {c.status === 'SUSPENDED' && <button onClick={() => setDriverAccess(c.driverId, 'ACTIVE')} className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl">Restore access</button>}
                              {c.status === 'ADVERSE' && <span className="text-rose-300 font-bold">Police answer adverse</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: SERVICE FEES - what drivers owe Vaayu after cash orders; staff record payments here */}
              {activeTab === 'SERVICE_FEES' && hasPermission('SERVICE_FEES') && (
                <div className="space-y-6" data-testid="service-fees">
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="text-xl font-black text-white">Service Fees</h2>
                      <p className="text-xs text-slate-400 mt-1">On a cash order the driver keeps his own share and owes Vaayu the rest: platform fee, GST, TCS and other charges. A driver who owes ₹{feeLimit} gets no cash orders until he pays. Record the payment when you receive it; he is unblocked by himself.</p>
                    </div>
                    <button onClick={loadFees} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs rounded-xl">Refresh</button>
                  </div>
                  {feeMsg && <div role="status" data-testid="fee-msg" className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-bold">{feeMsg}</div>}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]"><tr><th className="p-4">Driver</th><th className="p-4">Owes</th><th className="p-4">Platform fee</th><th className="p-4">GST</th><th className="p-4">TCS</th><th className="p-4">Other</th><th className="p-4 text-right">Record a payment</th></tr></thead>
                      <tbody className="divide-y divide-slate-800">
                        {feeRows.length === 0 && <tr><td className="p-4 text-slate-500" colSpan="7">No driver owes a service fee.</td></tr>}
                        {feeRows.map(r => (
                          <tr key={r.driverId} data-testid={`fee-row-${r.driverId}`}>
                            <td className="p-4"><span className="font-bold text-white block">{r.name || r.driverId}</span><span className="text-[10px] text-slate-500">{r.phone || ''} {r.vehicleNumber || ''}</span></td>
                            <td className="p-4 font-black text-lg" data-testid={`fee-owed-${r.driverId}`}><span className={r.atLimit ? 'text-rose-400' : 'text-slate-100'}>₹{r.owed}</span>{r.atLimit && <span className="block text-[10px] text-rose-300 font-bold">AT LIMIT · no cash orders</span>}</td>
                            <td className="p-4 text-slate-300">₹{r.parts.platformFee}</td>
                            <td className="p-4 text-slate-300">₹{r.parts.gst}</td>
                            <td className="p-4 text-slate-300">₹{r.parts.tcs}</td>
                            <td className="p-4 text-slate-300">₹{r.parts.serviceCharge}</td>
                            <td className="p-4 text-right space-x-2 whitespace-nowrap">
                              <input data-testid={`fee-amount-${r.driverId}`} type="number" min="1" step="0.01" placeholder="Amount ₹" value={(feeDraft[r.driverId] || {}).amount || ''} onChange={e => setFeeDraft(prev => ({ ...prev, [r.driverId]: { ...(prev[r.driverId] || {}), amount: e.target.value } }))} className="w-24 px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100" />
                              <input data-testid={`fee-ref-${r.driverId}`} type="text" placeholder="UPI / receipt no." value={(feeDraft[r.driverId] || {}).reference || ''} onChange={e => setFeeDraft(prev => ({ ...prev, [r.driverId]: { ...(prev[r.driverId] || {}), reference: e.target.value } }))} className="w-36 px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100" />
                              <button data-testid={`fee-record-${r.driverId}`} disabled={!(Number((feeDraft[r.driverId] || {}).amount) > 0) || r.owed <= 0} onClick={() => recordFeePayment(r.driverId)} className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold rounded-xl">Record payment</button>
                              {r.payments.length > 0 && <span className="block text-[10px] text-slate-500 mt-1">Last: ₹{r.payments[0].amount} {r.payments[0].reference || ''}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: DRIVER AI KYC DOCUMENT VERIFICATION AUDIT */}
              {activeTab === 'KYC_AUDIT' && hasPermission('KYC_AUDIT') && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <span>🛡️</span>
                        <span>AI KYC Document Verification Audit</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Inspect driver documents and recorded verification metadata. No OCR provider is connected; stored scores are historical record fields only.</p>
                    </div>
                  </div>

                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold">
                          <th className="p-4">Document Title & Type</th>
                          <th className="p-4">Driver Partner</th>
                          <th className="p-4">Document Number</th>
                          <th className="p-4 text-center">Recorded OCR Score</th>
                          <th className="p-4">KYC Status</th>
                          <th className="p-4 text-right">Inspect & Override</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {kycDocs.map(d => (
                          <tr key={d.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4">
                              <span className="font-bold text-white block">{d.docTitle || d.docType}</span>
                              <span className="text-[10px] text-slate-500 uppercase">{d.docType}</span>
                            </td>
                            <td className="p-4">
                              <span className="font-bold text-cyan-400 block">{d.driverId}</span>
                            </td>
                            <td className="p-4 font-mono font-bold text-slate-300">{d.docNumber}</td>
                            <td className="p-4 text-center">
                              <span className="px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono font-bold text-[11px] rounded-lg">
                                {Number.isFinite(Number(d.confidenceScore)) ? `${d.confidenceScore}% Recorded` : 'Not scored'}
                              </span>
                            </td>
                            <td className="p-4">
                              <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-400 font-bold text-[10px] rounded-lg uppercase">
                                {d.status || 'VERIFIED'}
                              </span>
                            </td>
                            <td className="p-4 text-right">
                              <button onClick={() => setSelectedKycDocModal(d)} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs rounded-xl transition">
                                🔍 View Document & OCR
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: DRIVER LIVE TELEMETRY & SHIFT MONITORING COMMAND */}
              {activeTab === 'DRIVER_TELEMETRY' && hasPermission('DRIVER_TELEMETRY') && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <span>📡</span>
                        <span>Driver Live Telemetry & Shift Monitoring Command</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Real-time GPS telemetry, speed logs, battery levels, shift durations & remote duty controls for active drivers.</p>
                    </div>
                    <span className="px-3.5 py-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold font-mono">
                      ● REFRESHES EVERY 15s · {fleetLive.timestamp ? `Last sync ${new Date(fleetLive.timestamp).toLocaleTimeString()}` : 'Waiting for telemetry'}
                    </span>
                  </div>

                  {/* TELEMETRY METRICS */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6 text-xs">
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">ACTIVE DRIVERS TELEMETRY</span>
                      <span className="text-3xl font-black text-emerald-400 font-mono">{telemetryOnlineCount} / {fleetLive.summary?.totalDrivers || drivers.length} Online</span>
                      <p className="text-[11px] text-slate-500">Live GPS pings received within 15 seconds</p>
                    </div>
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">AVG FLEET SPEED</span>
                      <span className="text-3xl font-black text-cyan-400 font-mono">{telemetryAverageSpeed}{telemetrySpeeds.length ? ' km/h' : ''}</span>
                      <p className="text-[11px] text-slate-500">Average of drivers with reported GPS speed</p>
                    </div>
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">TOTAL SHIFT TIME TODAY</span>
                      <span className="text-3xl font-black text-amber-400 font-mono">{telemetryTotalShiftMin > 0 ? `${telemetryTotalShiftMin} mins` : `${telemetryOnlineCount > 0 ? '< 1 min' : '0 mins'}`}</span>
                      <p className="text-[11px] text-slate-500">Live cumulative active shift across online fleet</p>
                    </div>
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">BATTERY & SIGNAL HEALTH</span>
                      <span className="text-3xl font-black text-cyan-300 font-mono">{avgBatteryPct || avgGpsAccM || (telemetryOnlineCount > 0 ? 'HEALTHY' : 'Standby')}</span>
                      <p className="text-[11px] text-slate-500">{avgBatteryPct ? `Avg battery across devices${avgGpsAccM ? ` · GPS ${avgGpsAccM}` : ''}` : (avgGpsAccM ? `Avg GPS accuracy across online telemetry` : 'Waiting for active driver telemetry ping')}</p>
                    </div>
                  </div>

                  {/* LIVE TELEMETRY DRIVERS ROSTER TABLE */}
                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold text-[10px]">
                          <th className="p-4">Driver Partner & Contact</th>
                          <th className="p-4">Assigned Commercial Truck</th>
                          <th className="p-4 font-mono">Live Speed & Heading</th>
                          <th className="p-4 font-mono">Shift Duration</th>
                          <th className="p-4">Payload Loaded</th>
                          <th className="p-4 text-center">Device Health</th>
                          <th className="p-4">Duty Status</th>
                          <th className="p-4 text-right">Admin Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {drivers.map(d => { const live = liveDriverById.get(String(d.id)) || liveDriverById.get(String(d.userId)); const shiftLabel = formatShiftDuration(live?.shiftDurationSec); const vehicleCap = live?.vehicleCapacityKg ? `0 / ${live.vehicleCapacityKg} kg (Ready)` : 'Capacity synced'; const deviceHealthParts = [live?.batteryLevel != null ? `${live.batteryLevel}%` : null, live?.networkType ? live.networkType.toUpperCase() : null, live?.accuracy != null ? `±${Math.round(live.accuracy)}m` : null, live?.livenessState || null].filter(Boolean); return (
                          <tr key={d.id} className="hover:bg-slate-800/50 transition">
                            <td className="p-4">
                              <span className="font-bold text-white block">{d.name}</span>
                              <span className="text-[10px] text-slate-400 font-mono">{d.phone}</span>
                            </td>
                            <td className="p-4">
                              <span className="font-bold text-cyan-400 block">{live?.vehicleName || d.vehicleName || 'Unassigned'}</span>
                              <span className="text-[10px] text-slate-400 font-mono">{live?.vehicleNumber || d.vehicleNumber || '—'}</span>
                            </td>
                            <td className="p-4 font-mono font-bold text-emerald-400">
                              {live?.locationSource === 'GPS_TELEMETRY' ? `${live.speed ?? 0} km/h · ${live.bearing ?? 0}° · ${live.pingAgeSec ?? 0}s ago` : 'Awaiting GPS ping'}
                            </td>
                            <td className="p-4 font-mono text-amber-400 font-bold">
                              {shiftLabel}
                            </td>
                            <td className="p-4">
                              <span className="px-2.5 py-1 bg-slate-800 text-slate-200 font-mono font-bold text-[10px] rounded-lg">
                                {live?.payloadSummary || vehicleCap}
                              </span>
                            </td>
                            <td className="p-4 text-center font-mono text-[11px] text-emerald-400 font-bold">
                              {deviceHealthParts.length ? deviceHealthParts.join(' · ') : 'OFFLINE'}
                            </td>
                            <td className="p-4">
                              <span className={`px-2.5 py-1 font-bold text-[10px] rounded-lg ${d.status === 'ONLINE' || live?.dutyStatus === 'ON_TRIP' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'}`}>
                                {live?.livenessState || 'OFFLINE'} · duty {live?.dutyStatus || d.status || 'UNKNOWN'}
                              </span>
                            </td>
                            <td className="p-4 text-right space-x-2">
                              <button onClick={refreshAdminData} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs rounded-xl transition">
                                ↻ Refresh
                              </button>
                            </td>
                          </tr>
                        )})}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: DRIVER MULTI-ORDER BATCHING & WAYPOINTS CONTROL */}
              {activeTab === 'DRIVER_BATCHING' && hasPermission('DRIVER_BATCHING') && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <span>🚚</span>
                        <span>Driver Multi-Order Batching & Waypoints Control</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Monitor multi-order batch dispatches, en-route truck payload capacity & turn-by-turn route waypoints.</p>
                    </div>
                    <span className="px-3.5 py-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/30 rounded-xl text-xs font-bold font-mono">
                      📦 {batchGroups.length} MULTI-ORDER BATCHES IN DATA
                    </span>
                  </div>

                  {/* BATCHING METRICS */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">ACTIVE EN-ROUTE BATCHES</span>
                      <span className="text-3xl font-black text-amber-400 font-mono">{batchGroups.length} Batches</span>
                      <p className="text-[11px] text-slate-500">{batchTrips.length} trips linked with enterprise batch IDs</p>
                    </div>
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">AVAILABLE ONLINE PAYLOAD CAPACITY</span>
                      <span className="text-3xl font-black text-emerald-400 font-mono">{totalOnlineCapacityKg.toLocaleString()} kg</span>
                      <p className="text-[11px] text-slate-500">Ready idle payload capacity across online fleet</p>
                    </div>
                    <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-2">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">COMBINED BATCH REVENUE</span>
                      <span className="text-3xl font-black text-cyan-400 font-mono">{batchTrips.length ? `₹${batchTrips.reduce((sum, t) => sum + (Number(t.totalFare) || 0), 0).toLocaleString()}` : '₹0'}</span>
                      <p className="text-[11px] text-slate-500">Total billed value of batched corporate dispatches</p>
                    </div>
                  </div>

                  {/* BATCH ORDERS TABLE */}
                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold text-[10px]">
                          <th className="p-4">Batch ID & Driver</th>
                          <th className="p-4">Customer Orders in Batch</th>
                          <th className="p-4">En-Route Waypoints Checkpoints</th>
                          <th className="p-4 font-mono">Payload Category</th>
                          <th className="p-4 font-mono">Combined Fare</th>
                          <th className="p-4 text-right">Batch Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {batchGroups.length === 0 ? <tr><td colSpan="6" className="p-8 text-center text-slate-400">No active multi-order batches queued yet. Businesses create batches from Business mode (bulk CSV / batch booking).</td></tr> : batchGroups.map(group => <tr key={group[0].batchId} className="hover:bg-slate-800/50 transition"><td className="p-4 font-mono text-amber-400">{group[0].batchId}<span className="block text-slate-300">{group[0].driverName || group[0].driver?.name || 'Dispatching'}</span></td><td className="p-4">{group.map(t => <div key={t.id} className="font-mono text-[11px]">{t.id}</div>)}</td><td className="p-4 text-slate-300 text-[11px]">{group.map(t => t.dropAddress || t.pickupAddress).filter(Boolean).slice(0, 3).join(' → ') || 'Route stops linked'}</td><td className="p-4 text-[11px]">{group[0].goodsCategory || 'Commercial Batch'} ({group.length} drops)</td><td className="p-4 font-mono font-bold text-emerald-400">₹{group.reduce((sum, t) => sum + (Number(t.totalFare) || 0), 0).toLocaleString()}</td><td className="p-4 text-right font-mono text-[11px] text-cyan-400">{group[0].status || 'ACTIVE'}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: VIRTUAL SMS & OTP GATEWAY SIMULATOR MONITOR */}
              {activeTab === 'SMS_GATEWAY' && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="text-2xl">📱</span>
                        <h2 className="text-xl font-black text-white">Authorized OTP Verification Console</h2>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">SECURITY ENCLAVE</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">Real-time inspection of active authentication and delivery challenges for operations review.</p>
                    </div>

                    <div className="flex items-center space-x-2">
                      <a href="/otp-console.html" target="_blank" className="px-3.5 py-2 bg-gradient-to-r from-cyan-500 to-emerald-400 hover:from-cyan-400 text-slate-950 font-black rounded-xl text-xs flex items-center space-x-1.5 shadow-lg shadow-cyan-500/20 transition">
                        <span>Open OTP Console</span>
                        <i className="fa-solid fa-arrow-up-right-from-square"></i>
                      </a>
                      <button onClick={refreshAdminData} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 flex items-center space-x-1">
                        <i className={`fa-solid fa-arrows-rotate ${isLoading ? 'animate-spin' : ''}`}></i>
                        <span>Refresh</span>
                      </button>
                    </div>
                  </div>

                  {/* SMS METRICS */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">Total SMS Sent</span>
                      <span className="text-3xl font-black text-white font-mono">{smsInbox.length}</span>
                    </div>
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">Active Valid OTPs</span>
                      <span className="text-3xl font-black text-emerald-400 font-mono">{smsInbox.filter(s => s.status === 'ACTIVE').length}</span>
                    </div>
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">Verified Logins</span>
                      <span className="text-3xl font-black text-cyan-400 font-mono">{smsInbox.filter(s => s.status === 'VERIFIED').length}</span>
                    </div>
                    <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-1">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider block">DLT Header</span>
                      <span className="text-lg font-black text-emerald-400 font-mono mt-1 block">TX-VAAYU (ACTIVE)</span>
                    </div>
                  </div>

                  {/* FILTERS & SEARCH */}
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900 p-4 rounded-2xl border border-slate-800">
                    <div className="flex items-center space-x-2 overflow-x-auto w-full sm:w-auto">
                      {['ALL', 'CUSTOMER', 'DRIVER', 'MERCHANT', 'TRIP_DELIVERY'].map(tabKey => (
                        <button
                          key={tabKey}
                          onClick={() => setSmsFilter(tabKey)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${smsFilter === tabKey ? 'bg-cyan-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
                        >
                          {tabKey === 'ALL' ? 'All SMS' : (tabKey === 'CUSTOMER' ? '🛒 Customer' : (tabKey === 'DRIVER' ? '🛺 Driver' : (tabKey === 'MERCHANT' ? '🏬 Merchant' : '📦 POD OTP')))}
                        </button>
                      ))}
                    </div>

                    <div className="w-full sm:w-64">
                      <input
                        type="text"
                        value={smsSearch}
                        onChange={(e) => setSmsSearch(e.target.value)}
                        placeholder="Search phone or OTP..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>

                  {/* SMS TRAFFIC TABLE */}
                  <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider font-bold text-[10px]">
                          <th className="p-4">Time</th>
                          <th className="p-4">Recipient Phone</th>
                          <th className="p-4">App Portal</th>
                          <th className="p-4 font-mono">OTP Code</th>
                          <th className="p-4">Status</th>
                          <th className="p-4">SMS Content Preview</th>
                          <th className="p-4 text-right">Quick Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {smsInbox
                          .filter(s => smsFilter === 'ALL' || s.appType === smsFilter)
                          .filter(s => !smsSearch || s.phone.includes(smsSearch) || s.code.includes(smsSearch) || s.appType.toLowerCase().includes(smsSearch.toLowerCase()))
                          .length === 0 ? (
                            <tr>
                              <td colSpan="7" className="p-8 text-center text-slate-400">
                                No SMS messages match the current filter. Request an OTP from any portal to inspect traffic.
                              </td>
                            </tr>
                          ) : (
                            smsInbox
                              .filter(s => smsFilter === 'ALL' || s.appType === smsFilter)
                              .filter(s => !smsSearch || s.phone.includes(smsSearch) || s.code.includes(smsSearch) || s.appType.toLowerCase().includes(smsSearch.toLowerCase()))
                              .map(sms => (
                                <tr key={sms.id} className="hover:bg-slate-800/50 transition">
                                  <td className="p-4 font-mono text-[11px] text-slate-400">
                                    {new Date(sms.createdAt).toLocaleTimeString()}
                                  </td>
                                  <td className="p-4 font-mono font-bold text-white">
                                    +91 {sms.phone}
                                  </td>
                                  <td className="p-4">
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 border border-slate-700 text-slate-300">
                                      {sms.appType}
                                    </span>
                                  </td>
                                  <td className="p-4">
                                    <span className="font-mono font-black text-base text-cyan-400 tracking-wider">
                                      {sms.code}
                                    </span>
                                  </td>
                                  <td className="p-4">
                                    {sms.status === 'VERIFIED' ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                                        ✓ VERIFIED
                                      </span>
                                    ) : sms.status === 'ACTIVE' ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                        ACTIVE ({Math.floor(sms.remainingSeconds / 60)}m {sms.remainingSeconds % 60}s)
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-500 border border-slate-700">
                                        EXPIRED
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-4 max-w-xs truncate text-[11px] text-slate-400 font-mono italic">
                                    "{sms.message}"
                                  </td>
                                  <td className="p-4 text-right">
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(sms.code);
                                        alert(`OTP ${sms.code} copied!`);
                                      }}
                                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-400 rounded-lg text-xs font-bold transition border border-slate-700"
                                    >
                                      Copy Code
                                    </button>
                                  </td>
                                </tr>
                              ))
                          )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB: ENTERPRISE SYSTEM DIAGNOSTICS & API READINESS */}
              {activeTab === 'SYSTEM_HEALTH' && hasPermission('SYSTEM_HEALTH') && (
                <div className="space-y-6 max-w-6xl mx-auto">
                  <GoogleUsageCard />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
                    <div>
                      <h2 className="text-xl font-black text-white flex items-center space-x-2">
                        <i className="fa-solid fa-heart-pulse text-emerald-400"></i>
                        <span>Enterprise System Diagnostics & API Contract</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">Real-time probe of PostgreSQL durability, Redis lock/pub-sub health, WebSocket gateway clients, and double-entry ledger balance integrity.</p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button onClick={refreshAdminData} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-bold transition">
                        ↻ Re-Probe Infrastructure
                      </button>
                      <button onClick={async () => {
                        try {
                          const res = await fetch('/api/system/openapi.json');
                          const spec = await res.json();
                          setOpenApiPreview(spec);
                        } catch (e) { alert('Could not load OpenAPI contract.'); }
                      }} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-xl text-xs font-black transition shadow-lg">
                        📄 Inspect OpenAPI 3.0 Spec
                      </button>
                    </div>
                  </div>

                  {systemDiagnostics ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">POSTGRESQL DURABILITY</span>
                          <div className="flex items-center justify-between">
                            <span className={`text-xl font-black font-mono ${systemDiagnostics.dependencies?.database?.healthy ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {systemDiagnostics.dependencies?.database?.healthy ? 'CONNECTED' : 'ERROR'}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono text-[11px]">{systemDiagnostics.dependencies?.database?.latencyMs ?? 0}ms</span>
                          </div>
                          <p className="text-[11px] text-slate-500">Provider: {systemDiagnostics.dependencies?.database?.provider || 'unknown'} · Trips: {systemDiagnostics.entities?.trips ?? 0}</p>
                        </div>

                        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">REDIS LOCKS & PUB/SUB</span>
                          <div className="flex items-center justify-between">
                            <span className={`text-xl font-black font-mono ${systemDiagnostics.dependencies?.redis?.healthy ? 'text-emerald-400' : 'text-amber-400'}`}>
                              {systemDiagnostics.dependencies?.redis?.healthy ? 'PONG OK' : 'FALLBACK'}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono text-[11px]">{systemDiagnostics.dependencies?.redis?.latencyMs ?? '—'}ms</span>
                          </div>
                          <p className="text-[11px] text-slate-500">Mode: {systemDiagnostics.dependencies?.redis?.mode || 'n/a'}</p>
                        </div>

                        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">WEBSOCKET GATEWAY</span>
                          <div className="flex items-center justify-between">
                            <span className="text-xl font-black font-mono text-cyan-400">{systemDiagnostics.dependencies?.websocket?.activeClients ?? 0} Clients</span>
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-emerald-300 font-mono text-[11px]">{systemDiagnostics.dependencies?.websocket?.activeRooms ?? 0} Rooms</span>
                          </div>
                          <p className="text-[11px] text-slate-500">Pub/Sub bridge: {systemDiagnostics.dependencies?.websocket?.pubSubConfigured ? 'Active' : 'Local'}</p>
                        </div>

                        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">DOUBLE-ENTRY LEDGER PARITY</span>
                          <div className="flex items-center justify-between">
                            <span className={`text-xl font-black font-mono ${systemDiagnostics.ledgerReconciliation?.reconciled ? 'text-emerald-400' : 'text-amber-300'}`}>
                              {systemDiagnostics.ledgerReconciliation?.reconciled ? '₹0 VARIANCE' : (systemDiagnostics.ledgerReconciliation?.unavailable ? 'CHECK PENDING' : 'AUDIT NEEDED')}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">
                              {systemDiagnostics.ledgerReconciliation?.totalEntries ?? 0} entries
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">Node {systemDiagnostics.runtime?.nodeVersion} · RSS {systemDiagnostics.runtime?.memoryRssMb} MB</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                        <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 space-y-4">
                          <h3 className="font-bold text-white text-sm">Production Readiness Gates ({systemDiagnostics.readiness?.environment})</h3>
                          <div className="space-y-2">
                            {(systemDiagnostics.readiness?.checks || []).map(c => (
                              <div key={c.name} className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-800">
                                <span className="font-mono text-slate-200">{c.name}</span>
                                <span className={`px-2.5 py-0.5 rounded-lg font-bold text-[10px] ${c.ready ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'}`}>
                                  {c.ready ? 'READY' : (c.requiredInProduction ? 'MISSING CONFIG' : 'OPTIONAL DEV')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 space-y-4">
                          <h3 className="font-bold text-white text-sm">API Surface & Circuit Breakers ({systemDiagnostics.totalRegisteredRoutes || 0} Endpoints)</h3>
                          <div className="space-y-2">
                            {Object.entries(systemDiagnostics.circuitBreakers || {}).map(([name, info]) => (
                              <div key={name} className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-800">
                                <span className="font-mono text-slate-200">{name}</span>
                                <span className={`px-2.5 py-0.5 rounded-lg font-bold text-[10px] ${info?.state === 'CLOSED' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                                  {info?.state || 'UNKNOWN'} · Failures: {info?.failures ?? 0}
                                </span>
                              </div>
                            ))}
                            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-slate-400 font-mono text-[11px]">
                              Entities Live: {systemDiagnostics.entities?.users || 0} users · {systemDiagnostics.entities?.drivers || 0} drivers · {systemDiagnostics.entities?.merchants || 0} merchants · {systemDiagnostics.entities?.telemetryLogs || 0} pings
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="p-8 text-center bg-slate-900 rounded-2xl border border-slate-800 text-slate-400 text-xs">
                      Loading live infrastructure probe metrics...
                    </div>
                  )}

                  {openApiPreview && (
                    <div className="bg-slate-900 p-6 rounded-2xl border border-cyan-500/30 space-y-3 text-xs">
                      <div className="flex justify-between items-center">
                        <h3 className="font-bold text-cyan-400">OpenAPI {openApiPreview.openapi} — {Object.keys(openApiPreview.paths || {}).length} Registered API Paths</h3>
                        <button onClick={() => setOpenApiPreview(null)} className="text-slate-400 hover:text-white font-bold">✕ Close</button>
                      </div>
                      <pre className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-emerald-300 font-mono text-[11px] max-h-80 overflow-y-auto">{JSON.stringify(openApiPreview, null, 2)}</pre>
                    </div>
                  )}
                </div>
              )}

            </main>

          </div>

          {/* EDIT PRICING MODAL */}
          {pricingEditVehicle && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <h3 className="font-bold text-white text-base">Edit {pricingEditVehicle.name} Pricing</h3>
                  <button onClick={() => setPricingEditVehicle(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <form onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.target;
                  handleSavePricing(pricingEditVehicle.id, {
                    baseFare: form.baseFare.value,
                    includedKm: form.includedKm.value,
                    perKmRate: form.perKmRate.value,
                    perMinRate: form.perMinRate.value,
                    helperCharge: form.helperCharge.value
                  });
                }} className="space-y-3">
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">Base Fare (₹)</label>
                    <input name="baseFare" type="number" defaultValue={pricingEditVehicle.baseFare} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">Included Distance (km)</label>
                    <input name="includedKm" type="number" defaultValue={pricingEditVehicle.includedKm} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">Per Km Rate (₹)</label>
                    <input name="perKmRate" type="number" defaultValue={pricingEditVehicle.perKmRate} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">Per Min Rate (₹)</label>
                    <input name="perMinRate" type="number" step="0.5" defaultValue={pricingEditVehicle.perMinRate} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">Helper Charge (₹)</label>
                    <input name="helperCharge" type="number" defaultValue={pricingEditVehicle.helperCharge} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>

                  <button type="submit" className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg mt-2">
                    💾 Save Live Pricing Rule
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TICKET REPLY MODAL */}
          {selectedTicketModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <h3 className="font-bold text-white text-base">Resolve Ticket #{selectedTicketModal.id}</h3>
                  <button onClick={() => setSelectedTicketModal(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <div className="space-y-2 bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <p className="font-bold text-white">{selectedTicketModal.subject}</p>
                  <p className="text-slate-400">Customer: {selectedTicketModal.customerName} ({selectedTicketModal.customerPhone})</p>
                </div>

                <textarea
                  value={ticketReplyText}
                  onChange={(e) => setTicketReplyText(e.target.value)}
                  placeholder="Enter the reply to record on this ticket..."
                  className="w-full h-24 bg-slate-950 border border-slate-800 rounded-xl p-3 text-white text-xs focus:outline-none focus:border-cyan-500"
                ></textarea>

                <button onClick={() => handleReplyTicket(selectedTicketModal.id)} className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg">
                  Record Reply & Resolve
                </button>
              </div>
            </div>
          )}

          {selectedTripModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-lg w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div><h3 className="font-bold text-white text-base">Trip {selectedTripModal.id}</h3><p className="text-cyan-400">Current status: {selectedTripModal.status}</p></div>
                  <button onClick={() => setSelectedTripModal(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>
                <div className="space-y-2 bg-slate-950 p-4 rounded-xl border border-slate-800">
                  <p className="text-white"><strong>Pickup:</strong> {selectedTripModal.pickupAddress || 'Not recorded'}</p>
                  <p className="text-white"><strong>Drop:</strong> {selectedTripModal.dropAddress || 'Not recorded'}</p>
                  <p className="text-slate-300"><strong>Customer:</strong> {selectedTripModal.senderName || selectedTripModal.customerName || 'Not recorded'}</p>
                  <p className="text-slate-300"><strong>Vehicle:</strong> {selectedTripModal.vehicleName || 'Not assigned'}</p>
                  <p className="text-slate-300"><strong>Fare:</strong> ₹{selectedTripModal.totalFare ?? 'Not recorded'}</p>
                  <p className="text-slate-300"><strong>Goods:</strong> {selectedTripModal.goodsCategory || 'Not recorded'}{selectedTripModal.goodsNotes ? ` (${selectedTripModal.goodsNotes})` : ''}</p>
                  <p data-testid="trip-goods-declaration" className={selectedTripModal.goodsDeclaration && selectedTripModal.goodsDeclaration.declared ? 'text-emerald-400' : 'text-amber-400'}><strong>Prohibited items:</strong> {selectedTripModal.goodsDeclaration && selectedTripModal.goodsDeclaration.declared ? `Customer declared none${selectedTripModal.goodsDeclaration.at ? ` (${new Date(selectedTripModal.goodsDeclaration.at).toLocaleString()})` : ''}` : 'No declaration on record'}</p>
                  {selectedTripModal.returnToSender && (
                    <div data-testid="trip-return-to-sender" className="mt-2 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-1">
                      <p className="font-bold text-amber-300">{selectedTripModal.returnToSender.returnedAt ? 'Returned to sender' : 'Returning to sender'}: {selectedTripModal.returnToSender.reasonLabel}</p>
                      <p className="text-slate-300">Return charge ₹{selectedTripModal.returnToSender.returnCharge} · {selectedTripModal.returnToSender.paymentMethod === 'CASH' ? `driver collects ₹${selectedTripModal.returnToSender.collectFromSender} cash from the sender` : `₹${selectedTripModal.returnToSender.addedToNextBooking} added to the customer's next booking`}</p>
                      <p className="text-slate-400">Started {new Date(selectedTripModal.returnToSender.startedAt).toLocaleString()}{selectedTripModal.returnToSender.returnedAt ? ` · returned ${new Date(selectedTripModal.returnToSender.returnedAt).toLocaleString()}` : ''}</p>
                    </div>
                  )}
                  {window.VaayuDeliveryProof && React.createElement(window.VaayuDeliveryProof, { trip: selectedTripModal })}
                </div>
                <div className="space-y-2">
                  <p className="font-bold text-slate-300">End this trip</p>
                  {['DELIVERED', 'CANCELLED', 'FAILED'].includes(selectedTripModal.status) ? <p className="text-slate-400">This trip has already ended ({selectedTripModal.status.replaceAll('_', ' ')}).</p> : <>
                  <div className="grid grid-cols-2 gap-2">
                    {selectedTripModal.status === 'RETURNING_TO_SENDER' ? <button data-testid="trip-mark-returned" onClick={() => handleUpdateTripStatus(selectedTripModal.id, 'FAILED')} className="col-span-2 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-xl font-bold">Mark parcel returned to sender</button> : <button data-testid="trip-cancel" onClick={() => handleUpdateTripStatus(selectedTripModal.id, 'CANCELLED')} className="py-2 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 rounded-xl font-bold">Cancel trip</button>}
                    {selectedTripModal.status === 'DRIVER_AT_DROPOFF' && <button onClick={() => handleUpdateTripStatus(selectedTripModal.id, 'FAILED')} className="py-2 bg-slate-800 hover:bg-amber-500/20 text-slate-200 border border-slate-700 rounded-xl font-bold">Mark delivery failed</button>}
                  </div>
                  <p className="text-[10px] text-slate-500">Cancelling releases the driver and returns a wallet payment to the customer. Only the driver can move a trip forward.</p>
                  </>}
                </div>
              </div>
            </div>
          )}

          {/* CREATE ADVERTISEMENT MODAL */}
          {showAddAdModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-lg w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-white text-base">Create Business Ad Banner</h3>
                    <p className="text-[11px] text-slate-400">Promote external business services to Vaayu logistics customers</p>
                  </div>
                  <button onClick={() => setShowAddAdModal(false)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <form onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.target;
                  handleCreateAd({
                    businessName: form.businessName.value,
                    category: form.category.value,
                    title: form.title.value,
                    subtitle: form.subtitle.value,
                    imageUrl: form.imageUrl.value,
                    actionUrl: form.actionUrl.value,
                    ctaText: form.ctaText.value,
                    placement: form.placement.value
                  });
                }} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">BUSINESS NAME</label>
                      <input name="businessName" type="text" required placeholder="e.g. Balaji Hardware" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">BUSINESS CATEGORY</label>
                      <input name="category" type="text" required placeholder="e.g. Construction Materials" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">PROMOTIONAL TITLE</label>
                    <input name="title" type="text" required placeholder="e.g. Exclusive 15% Off Bulk Cement Delivery" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">PROMOTIONAL SUBTITLE / OFFER DESCRIPTION</label>
                    <textarea name="subtitle" rows="2" placeholder="e.g. Free unloading support for orders placed via Vaayu Pickup 8ft" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-cyan-500"></textarea>
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">BANNER IMAGE URL (UNSPLASH / HOSTED PNG/JPG)</label>
                    <input name="imageUrl" type="url" required defaultValue="https://images.unsplash.com/photo-1581094794329-c8112a89af12?w=800&auto=format&fit=crop&q=80" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-[11px] focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">ACTION TARGET (PHONE OR URL)</label>
                      <input name="actionUrl" type="text" required defaultValue="" placeholder="tel:+91... or https://..." className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-[11px] focus:outline-none focus:border-cyan-500" />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">BUTTON TEXT (CTA)</label>
                      <input name="ctaText" type="text" required defaultValue="Call Business Now" placeholder="e.g. Call Now / Visit Website" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">TARGET PLACEMENT IN APP</label>
                    <select name="placement" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-cyan-400 font-bold focus:outline-none">
                      <option value="HOME_BANNER">Customer App Main Dashboard Banner</option>
                      <option value="SEARCH_CARD">Location Autocomplete Search Card</option>
                      <option value="BOOKING_SUMMARY">Trip Confirmation & Live Tracking Screen</option>
                    </select>
                  </div>

                  <button type="submit" className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg shadow-cyan-500/25 mt-2">
                    🚀 Launch Business Advertisement Campaign
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* CREATE OPERATIONAL ZONE MODAL */}
          {showAddZoneModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <h3 className="font-bold text-white text-base">Add New Operational Zone</h3>
                  <button onClick={() => setShowAddZoneModal(false)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <form onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.target;
                  handleCreateZone({
                    name: form.name.value,
                    city: form.city.value,
                    surgeMultiplier: form.surgeMultiplier.value,
                    maxFleetCapacity: form.maxFleetCapacity.value,
                    description: form.description.value,
                    centerLat: form.centerLat.value,
                    centerLng: form.centerLng.value,
                    radiusKm: form.radiusKm.value,
                    tollFee: form.tollFee.value
                  });
                }} className="space-y-3">
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">ZONE NAME</label>
                    <input name="name" type="text" required placeholder="e.g. Hyderabad East Tech Corridor" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    <div><label className="text-slate-400 font-semibold block mb-1">CENTER LATITUDE</label><input name="centerLat" type="number" step="any" min="-90" max="90" placeholder="17.44" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white" /></div>
                    <div><label className="text-slate-400 font-semibold block mb-1">CENTER LONGITUDE</label><input name="centerLng" type="number" step="any" min="-180" max="180" placeholder="78.39" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white" /></div>
                    <div><label className="text-slate-400 font-semibold block mb-1">RADIUS (KM)</label><input name="radiusKm" type="number" step="0.1" min="0.1" max="100" placeholder="5" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white" /></div>
                    <div><label className="text-slate-400 font-semibold block mb-1">TOLL (₹)</label><input name="tollFee" type="number" step="1" min="0" max="100000" defaultValue="0" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white" /></div>
                  </div>
                  <p className="text-[10px] text-slate-500">All three geofence values are needed for this zone’s fare multiplier and pickup restrictions to apply.</p>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">CITY / REGION</label>
                    <input name="city" type="text" required defaultValue="Hyderabad" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">INITIAL SURGE</label>
                      <input name="surgeMultiplier" type="number" step="0.05" defaultValue="1.0" required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-cyan-500" />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">MAX FLEET CAP</label>
                      <input name="maxFleetCapacity" type="number" defaultValue="30" required className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">ZONE DESCRIPTION / BOUNDARIES</label>
                    <textarea name="description" rows="2" placeholder="e.g. Covers Uppal, ECIL & Tarnaka industrial area" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-cyan-500"></textarea>
                  </div>

                  <button type="submit" className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg shadow-cyan-500/25 mt-2">
                    🗺️ Launch Operating Zone
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* CREATE BROADCAST CAMPAIGN MODAL */}
          {showAddBroadcastModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-md w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <h3 className="font-bold text-white text-base">Create Marketing Broadcast Campaign</h3>
                  <button onClick={() => setShowAddBroadcastModal(false)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <form onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.target;
                  handleSendBroadcast({
                    title: form.title.value,
                    channel: form.channel.value,
                    targetAudience: form.targetAudience.value,
                    messageText: form.messageText.value,
                    promoCode: form.promoCode.value
                  });
                }} className="space-y-3">
                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">CAMPAIGN TITLE</label>
                    <input name="title" type="text" required placeholder="e.g. Weekend Flash Sale 20% Off" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">CHANNEL</label>
                      <select name="channel" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-cyan-400 font-bold focus:outline-none">
                        <option value="WHATSAPP">WhatsApp Message</option>
                        <option value="SMS">SMS Text Alert</option>
                        <option value="EMAIL">Email</option>
                        <option value="PUSH_NOTIFICATION">App Push Notification</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold block mb-1">TARGET AUDIENCE</label>
                      <select name="targetAudience" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-cyan-400 font-bold focus:outline-none">
                        <option value="ALL_CUSTOMERS">All Customers</option>
                        <option value="ALL_DRIVERS">All Driver Partners</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">PROMO CODE (OPTIONAL)</label>
                    <input name="promoCode" type="text" defaultValue="VAAYU15" placeholder="e.g. VAAYU15" className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-cyan-500" />
                  </div>

                  <div>
                    <label className="text-slate-400 font-semibold block mb-1">MESSAGE TEXT</label>
                    <textarea name="messageText" rows="3" required placeholder="Enter broadcast message content..." className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-cyan-500"></textarea>
                  </div>

                  <button type="submit" className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg shadow-cyan-500/25 mt-2">
                    📢 Send Live Marketing Broadcast
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* VIDEO PROOF PLAYER MODAL */}
          {selectedRejectionModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-xl w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-white text-base">WebRTC Video Proof Audit #{selectedRejectionModal.orderId}</h3>
                    <p className="text-[11px] text-slate-400">Driver: {selectedRejectionModal.driverName} • {selectedRejectionModal.reasonTitle || selectedRejectionModal.reason}</p>
                  </div>
                  <button onClick={() => setSelectedRejectionModal(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <div className="bg-black rounded-2xl overflow-hidden border border-slate-800">
                  {rejectionProofPreviewUrl ? <video src={rejectionProofPreviewUrl} controls className="w-full h-64 object-contain"></video> : <p className="py-16 text-center text-slate-400">{rejectionProofPreviewState === 'loading' ? 'Loading secure video proof…' : 'No video proof is available for this record.'}</p>}
                </div>

                <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">DRIVER REJECTION STATEMENT</span>
                  <p className="text-white text-xs italic">"{selectedRejectionModal.notes || 'Emergency breakdown reported'}"</p>
                </div>

                {selectedRejectionModal.status === 'PENDING_REVIEW' && <div className="flex space-x-3 pt-2">
                  {selectedRejectionModal.videoUrl && <button onClick={() => handleReviewRejection(selectedRejectionModal.id, 'APPROVE')} className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs transition shadow-lg">
                    ✅ {selectedRejectionModal.kind === 'CANCEL_REQUEST' ? 'Approve · cancel trip' : 'Approve (no fine)'}
                  </button>}
                  <button onClick={() => handleReviewRejection(selectedRejectionModal.id, 'REJECT')} className="flex-1 py-3 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/40 font-bold rounded-xl text-xs transition">
                    ⚠️ {selectedRejectionModal.kind === 'CANCEL_REQUEST' ? 'Decline · driver continues' : 'Not accepted'}
                  </button>
                </div>}
              </div>
            </div>
          )}

          {/* KYC DOCUMENT INSPECTION MODAL */}
          {selectedKycDocModal && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-[300]">
              <div className="max-w-lg w-full bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-2xl space-y-4 text-xs">
                <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-white text-base">KYC Document Inspection</h3>
                    <p className="text-[11px] text-cyan-400">{selectedKycDocModal.docTitle} • {selectedKycDocModal.docNumber}</p>
                  </div>
                  <button onClick={() => setSelectedKycDocModal(null)} className="text-slate-400 hover:text-white font-bold text-lg">✕</button>
                </div>

                <div className="bg-slate-950 p-2 rounded-2xl border border-slate-800 text-center">
                  {kycDocumentPreviewUrl ? <img src={kycDocumentPreviewUrl} alt="KYC Document" referrerPolicy="no-referrer" className="max-h-60 mx-auto rounded-xl object-contain" /> : <p className="py-16 text-slate-500 text-sm">{kycPreviewState === 'loading' ? 'Loading secure document preview…' : 'Secure document preview is unavailable.'}</p>}
                </div>

                <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1 font-mono text-[11px]">
                  <p className="text-emerald-400 font-bold">Recorded OCR Confidence: {Number.isFinite(Number(selectedKycDocModal.confidenceScore)) ? `${selectedKycDocModal.confidenceScore}%` : 'Not scored'}</p>
                  <p className="text-slate-400">Verifier on Record: {selectedKycDocModal.verifiedBy || 'Not recorded'}</p>
                  <p className="text-slate-400">Uploaded At: {selectedKycDocModal.uploadedAt ? new Date(selectedKycDocModal.uploadedAt).toLocaleString() : 'Not recorded'}</p>
                </div>

                <button onClick={() => setSelectedKycDocModal(null)} className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs transition">
                  Close Inspection Window
                </button>
              </div>
            </div>
          )}

        </div>
      );
    }
