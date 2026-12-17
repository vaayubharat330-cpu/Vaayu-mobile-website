import React from 'react';
import { bizCall, nativeMerchantFetch, setVaayuMerchantToken, vaayuMerchantToken } from './core.jsx';

window.React = React;

window.ReactDOM = ReactDOM;

export const { useState, useEffect, useRef } = React;

export let vaayuMerchantToken = null;
export function setVaayuMerchantToken(v) { vaayuMerchantToken = v; return v; }

try { setVaayuMerchantToken(sessionStorage.getItem('vaayu_merchant_token')); } catch (_) {}

export const nativeMerchantFetch = window.fetch.bind(window);

// Saved and recent places belong to the person, so they use the customer sign-in, not the business token.
    export function custFetch(url, opts) {
      let t = null; try { t = sessionStorage.getItem('vaayu_customer_token'); } catch (_) {}
      const o = opts || {};
      return nativeMerchantFetch(url, { ...o, headers: { ...(o.headers || {}), ...(t ? { Authorization: 'Bearer ' + t } : {}) } });
    }

// A Google suggestion has no coordinates yet: ask the server for the exact point of the one the customer tapped.
    window.vaayuPlace = window.vaayuPlace || (async function (item, ref) {
      if (!item || !item.needsResolve) return item;
      try {
        const near = ref && Number.isFinite(Number(ref.lat)) && Number.isFinite(Number(ref.lng)) ? `&refLat=${ref.lat}&refLng=${ref.lng}` : '';
        const res = await fetch('/api/geocoding/place?placeId=' + encodeURIComponent(item.placeId) + near);
        const d = await res.json();
        if (d && d.success && d.place) return d.place;
        alert((d && d.error) || 'Could not get this place right now. Try another or pick it on the map.');
      } catch (_) { alert('Could not get this place right now. Try another or pick it on the map.'); }
      return null;
    });

export const bizRupee = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export async function bizCall(url, opts) {
      const r = await fetch(url, opts);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) throw new Error((d && (d.error && (d.error.message || d.error))) || 'Something went wrong. Please try again.');
      return d;
    }

export const bizPost = (url, body) => bizCall(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

window.fetch = (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : input.url;
      const requestPath = new URL(requestUrl, window.location.href).pathname;
      if (vaayuMerchantToken && requestPath.startsWith('/api/')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('Authorization', `Bearer ${vaayuMerchantToken}`);
        init = { ...init, headers };
      }
      return nativeMerchantFetch(input, init);
    };

export const defaultMerchant = {
      id: '',
      businessName: '',
      contactName: '',
      phone: '',
      category: '',
      gstin: '',
      city: '',
      address: ''
    };

export const defaultSavedLocations = [];

export const initialVehicles = [
      { id: 'v_ace', name: 'Vaayu Ace (Tata Ace 7ft)', cap: '750 kg', icon: '🚚', fare: 350, desc: 'Suitable for furniture, boxes & retail goods' },
      { id: 'v_pickup_8ft', name: 'Vaayu Pickup (8ft Bolero)', cap: '1200 kg', icon: '🚛', fare: 450, desc: 'Heavy hardware, construction materials & machinery' },
      { id: 'v_3w', name: 'Vaayu 3W Auto (Piaggio Ape)', cap: '500 kg', icon: '🛺', fare: 250, desc: 'Express commercial deliveries & Kirana restock' },
      { id: 'v_14ft', name: 'Vaayu 14ft Truck (3.5T)', cap: '3500 kg', icon: '🚛', fare: 850, desc: 'Full bulk warehouse transfers & heavy industrial loads' }
    ];

export function formatHumanStatus(status) {
      switch (status) {
        case 'CREATED':
        case 'SEARCHING_DRIVER':
          return '🔎 Matching nearby driver...';
        case 'DRIVER_ASSIGNED':
          return '🚚 Driver assigned';
        case 'DRIVER_ACCEPTED':
          return '🚚 Driver heading to pickup';
        case 'DRIVER_ARRIVING':
          return '🚚 Driver arriving at pickup';
        case 'DRIVER_AT_PICKUP':
          return '📍 Driver arrived at pickup location';
        case 'PICKUP_CONFIRMED':
          return '📦 Goods loaded & pickup verified';
        case 'IN_TRANSIT':
          return '🚚 On the way to destination';
        case 'DRIVER_AT_DROPOFF':
          return '🎯 Driver arrived at drop location';
        case 'DELIVERED':
        case 'COMPLETED':
          return '✅ Delivered successfully';
        case 'CANCELLED':
          return '❌ Delivery cancelled';
        default:
          return '🚚 Delivery in progress';
      }
    }
