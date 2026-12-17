import React from 'react';
// Proof of delivery, shared by the customer app, the business portal and the admin panel.
// Shows when the parcel was delivered, that the receiver's delivery OTP was checked, who received it, and the
// driver's delivery photo. The photo is private: it is fetched with the signed-in user's token (the page's fetch
// adds it) and shown from memory, never as a public link.
(function () {
  'use strict';
  const h = React.createElement;

  function formatTime(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  }

  function DeliveryProof({ trip }) {
    const [photo, setPhoto] = React.useState({ state: 'idle', url: null, error: null });
    React.useEffect(() => () => { if (photo.url) URL.revokeObjectURL(photo.url); }, [photo.url]);
    if (!trip || trip.status !== 'DELIVERED') return null;
    const pod = trip.proofOfDelivery || trip.pod || {};
    const deliveredAt = formatTime(pod.capturedAt || trip.completedAt || trip.deliveredAt);
    const photoRef = pod.podPhotoUrl || null;

    const loadPhoto = async () => {
      setPhoto({ state: 'loading', url: null, error: null });
      try {
        const response = await fetch(`/api/trip/proof-photo?ref=${encodeURIComponent(photoRef)}`);
        if (!response.ok) throw new Error(response.status === 403 ? 'You cannot view this photo.' : 'The photo could not be loaded.');
        const blob = await response.blob();
        setPhoto({ state: 'shown', url: URL.createObjectURL(blob), error: null });
      } catch (error) {
        setPhoto({ state: 'error', url: null, error: error.message });
      }
    };

    return h('div', { 'data-testid': 'delivery-proof', className: 'mt-2 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs space-y-1.5' },
      h('p', { className: 'font-bold text-emerald-300' }, 'Proof of delivery'),
      h('p', { className: 'text-slate-300' },
        `Delivered${deliveredAt ? ` on ${deliveredAt}` : ''}`,
        pod.otpVerified !== false ? ' · delivery OTP checked' : ''),
      h('p', { className: 'text-slate-300' }, `Received by: ${pod.receiverName || 'not recorded'}`),
      photoRef
        ? (photo.state === 'shown'
          ? h('img', { src: photo.url, alt: 'Delivery photo', 'data-testid': 'delivery-proof-photo', className: 'max-h-48 rounded-lg border border-slate-700' })
          : h('button', { type: 'button', 'data-testid': 'delivery-proof-show-photo', onClick: loadPhoto, disabled: photo.state === 'loading', className: 'px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-cyan-300 font-bold rounded-lg border border-slate-700' },
            photo.state === 'loading' ? 'Loading photo…' : 'Show delivery photo'))
        : h('p', { className: 'text-slate-500' }, 'No delivery photo was taken.'),
      photo.state === 'error' ? h('p', { className: 'text-rose-400' }, photo.error) : null
    );
  }

  window.VaayuDeliveryProof = DeliveryProof;
})();
