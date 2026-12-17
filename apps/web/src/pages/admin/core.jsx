import React from 'react';
import { activeAdminToken, originalFetch, ppClone, ppHour } from './core.jsx';

window.React = React;

window.ReactDOM = ReactDOM;

export const { useState, useEffect, useRef } = React;

export let activeAdminToken = null;
export function setActiveAdminToken(v) { activeAdminToken = v; return v; }

export const originalFetch = window.fetch.bind(window);

window.fetch = (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : input.url;
      const reqPath = new URL(requestUrl, window.location.href).pathname;
      if (activeAdminToken && (reqPath.startsWith('/api/admin/') || reqPath.startsWith('/api/system/') || reqPath.startsWith('/api/payments/') || reqPath.startsWith('/api/safety/') || reqPath === '/api/trip/proof-photo' || reqPath === '/api/metrics')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('Authorization', `Bearer ${activeAdminToken}`);
        init = { ...init, headers };
      }
      return originalFetch(input, init);
    };

export function openAdminExport(path) {
      if (!activeAdminToken) return;
      originalFetch(path, { headers: { Authorization: `Bearer ${activeAdminToken}` } }).then(async response => {
        if (!response.ok) throw new Error(`Export failed (HTTP ${response.status}).`);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const filename = response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'vaayu-export.csv';
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(objectUrl);
      }).catch(error => alert(error.message || 'Could not download the export.'));
    }

// Photos an applicant took during sign-up, loaded with the admin token (they are not public files).
    export const APPLICATION_PHOTO_LABELS = { license_front: 'Driving licence', rc_front: 'RC (front)', vehicle_photo: 'Vehicle', driver_selfie: 'Selfie' };

// ============================================================================================
    // Pricing & features: every pricing rule, editable by a super admin, live only once published.
    // Everything on screen is drawn from the field descriptions the server sends (spec).
    // ============================================================================================
    export const PP_TABS = [
      ['vehicles', 'Vehicles', 'fa-truck'], ['surges', 'Surges', 'fa-bolt'], ['trip', 'Waiting & quotes', 'fa-clock'],
      ['platform', 'Platform fee', 'fa-server'], ['addons', 'Paid features', 'fa-gift'], ['tax', 'GST & TCS', 'fa-receipt'],
      ['cancellation', 'Cancellations', 'fa-ban'], ['operations', 'Other rules', 'fa-gear'],
      ['publish', 'Preview & publish', 'fa-rocket'], ['history', 'History', 'fa-clock-rotate-left']
    ];

export const ppClone = (o) => JSON.parse(JSON.stringify(o));

export const ppGet = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

export const ppSet = (o, path, v) => {
      const out = ppClone(o); const keys = path.split('.'); let cur = out;
      for (let i = 0; i < keys.length - 1; i++) { if (cur[keys[i]] == null || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {}; cur = cur[keys[i]]; }
      cur[keys[keys.length - 1]] = v; return out;
    };

export const ppDiff = (a, b, prefix = '') => {
      const out = []; const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
      for (const k of keys) {
        const p = prefix ? `${prefix}.${k}` : k; const x = a ? a[k] : undefined; const y = b ? b[k] : undefined;
        if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) out.push(...ppDiff(x, y, p));
        else if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path: p, from: x, to: y });
      }
      return out;
    };

export const ppHour = (h) => { const n = Number(h); if (n === 0 || n === 24) return '12 AM'; if (n === 12) return '12 PM'; return n < 12 ? `${n} AM` : `${n - 12} PM`; };

export const ppSlug = (name, taken) => {
      let base = String(name || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'item';
      if (base.length < 2) base = `${base}_x`;
      let id = base; let i = 2; while (taken.includes(id)) id = `${base}_${i++}`; return id;
    };

export const ppShow = (f, v) => {
      if (v === null || v === undefined || v === '') return f && f.nullable ? 'off' : '—';
      if (typeof v === 'boolean') return v ? 'on' : 'off';
      if (f && f.type === 'percent') return `${Math.round(v * 10000) / 100}%`;
      if (f && f.type === 'multiplier') return `${v}x`;
      if (f && f.type === 'hour') return ppHour(v);
      if (typeof v === 'object') return JSON.stringify(v);
      return f && f.unit === '₹' ? `₹${v}` : `${v}${f && f.unit ? ` ${f.unit}` : ''}`;
    };
