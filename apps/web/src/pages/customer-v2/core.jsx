import React from 'react';
import { nativeCustomerFetch, setVaayuCustomerToken, slotStartMs, vaayuCustomerToken } from './core.jsx';

window.React = React;

window.ReactDOM = ReactDOM;

export const { useState, useEffect, useRef } = React;

export let vaayuCustomerToken = null;
export function setVaayuCustomerToken(v) { vaayuCustomerToken = v; return v; }

export const nativeCustomerFetch = window.fetch.bind(window);

window.fetch = (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : input.url;
      if (vaayuCustomerToken && new URL(requestUrl, window.location.href).pathname.startsWith('/api/')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('Authorization', `Bearer ${vaayuCustomerToken}`);
        init = { ...init, headers };
      }
      return nativeCustomerFetch(input, init);
    };

// Scheduling uses Hyderabad time (IST), whatever the device clock's time zone is. Same rules as the server:
    // a slot must start at least 45 minutes ahead and at most 7 days ahead.
    export const SCHEDULE_SLOTS = ['09:00 AM - 10:00 AM', '10:00 AM - 11:00 AM', '11:00 AM - 12:00 PM', '12:00 PM - 01:00 PM', '01:00 PM - 02:00 PM', '02:00 PM - 03:00 PM', '03:00 PM - 04:00 PM', '04:00 PM - 05:00 PM', '05:00 PM - 06:00 PM', '06:00 PM - 07:00 PM', '07:00 PM - 08:00 PM', '08:00 PM - 09:00 PM'];

export function istDateString(daysAhead) { return new Date(Date.now() + 330 * 60000 + daysAhead * 86400000).toISOString().slice(0, 10); }

export function slotStartMs(dateStr, slot) {
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || ''); const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(slot || '');
      if (!d || !m) return NaN;
      let h = Number(m[1]) % 12; if (m[3].toUpperCase() === 'PM') h += 12;
      return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, Number(m[2])) - 330 * 60000;
    }

export function isSlotBookable(dateStr, slot) {
      const start = slotStartMs(dateStr, slot);
      return Number.isFinite(start) && start >= Date.now() + 45 * 60000 && start <= Date.now() + 7 * 86400000;
    }

// Guest home: people can look around, search places and see prices before they sign in
    // (the same way Uber, Ola and Porter work). Signing in is asked for only when they press Book.
    // The one bar at the top of every screen: the Vaayu logo on the left, the screen's own buttons on the right.
    // Address search, like the app's sheet: suggestions as you type, current location, pick on the map,
    // saved and recent places, and a star to save a place. onPick({ address, lat, lng, confirmed }).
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

export const V2_FLEET = [
      { id: 'v_2w', e: '🛵', name: 'Bike', use: 'Documents and small parcels' },
      { id: 'v_3w', e: '🛺', name: 'Auto', use: 'Shop stock and cartons' },
      { id: 'v_mini_3w', e: '🔋', name: '3W Electric', use: 'Shop stock, quiet and clean' },
      { id: 'v_ace', e: '🚚', name: 'Tata Ace 7 ft', use: 'Furniture and small moves' },
      { id: 'v_pickup_8ft', e: '🛻', name: 'Pickup 8 ft', use: 'Bigger loads' },
      { id: 'v_pickup_9ft', e: '🛻', name: 'Pickup 9 ft', use: 'Bigger loads, up to 1.7 t' },
      { id: 'v_14ft', e: '🚛', name: '14 ft truck', use: 'House and office moves' },
      { id: 'v_17ft', e: '🚛', name: '17 ft truck', use: 'Full loads' }
    ];

setVaayuCustomerToken(sessionStorage.getItem('vaayu_customer_token'));

export const container = document.getElementById('root');
