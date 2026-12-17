import React from 'react';
import { APPLICATION_PHOTO_LABELS, activeAdminToken, originalFetch, useEffect, useState } from '../core.jsx';

export function ApplicationPhotos({ application }) {
      const [photos, setPhotos] = useState({});
      const keys = Object.keys(APPLICATION_PHOTO_LABELS).filter(key => application.capturedDocuments && typeof application.capturedDocuments[key] === 'object' && application.capturedDocuments[key]);
      useEffect(() => {
        let cancelled = false;
        const urls = [];
        keys.forEach(async key => {
          try {
            const response = await originalFetch(`/api/admin/driver-applications/${encodeURIComponent(application.id)}/documents/${key}`, { headers: { Authorization: `Bearer ${activeAdminToken}` } });
            if (!response.ok) throw new Error();
            const url = URL.createObjectURL(await response.blob());
            urls.push(url);
            if (!cancelled) setPhotos(previous => ({ ...previous, [key]: url }));
          } catch (_) { if (!cancelled) setPhotos(previous => ({ ...previous, [key]: 'MISSING' })); }
        });
        return () => { cancelled = true; urls.forEach(url => URL.revokeObjectURL(url)); };
      }, [application.id]);
      if (!keys.length) return <p data-testid={`application-no-photos-${application.id}`} className="text-amber-400">No photos were sent with this application. Ask the driver to re-apply from the latest app.</p>;
      return (
        <div data-testid={`application-photos-${application.id}`} className="grid grid-cols-2 gap-2">
          {keys.map(key => (
            <a key={key} href={photos[key] && photos[key] !== 'MISSING' ? photos[key] : undefined} target="_blank" rel="noopener" className="block bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              {photos[key] && photos[key] !== 'MISSING'
                ? <img data-testid={`application-photo-${key}`} src={photos[key]} alt={APPLICATION_PHOTO_LABELS[key]} className="w-full h-24 object-cover" />
                : <div className="h-24 flex items-center justify-center text-slate-500 text-[10px]">{photos[key] === 'MISSING' ? 'Photo missing' : 'Loading…'}</div>}
              <p className="px-2 py-1 text-[10px] text-slate-400">{APPLICATION_PHOTO_LABELS[key]}</p>
            </a>
          ))}
        </div>
      );
    }
