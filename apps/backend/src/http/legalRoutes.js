// Legal team: review a driver's verified details, take them for the police verification, and record the answer.
// Every look at a driver's data, document or export is written to an access log. Roles: LEGAL, ADMIN, SUPER_ADMIN.
const fs = require('fs');
const path = require('path');

const LEGAL_ROLES = ['LEGAL', 'ADMIN', 'SUPER_ADMIN'];
const documentVault = require('../services/documentVault');
const PRIVATE_DRIVER_DOCUMENTS = path.resolve(__dirname, '..', '..', 'private_uploads', 'driver_documents');
const CONTENT_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function createLegalRoutes({ db, onboarding, enforceSecurityChecks, parseJsonBody }) {
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }); res.end(JSON.stringify(body)); };

  function findDriver(driverId) {
    const drivers = db.getDrivers ? db.getDrivers() : [];
    return (Array.isArray(drivers) ? drivers : []).find(d => d.id === driverId || d.userId === driverId) || null;
  }

  function detail(driverId) {
    const c = onboarding.getCase(driverId);
    if (!c) return null;
    const driver = findDriver(driverId) || {};
    const docs = (db.getDriverDocuments ? db.getDriverDocuments(driverId) : []).map(d => ({
      id: d.id, type: d.docType, status: d.status, number: d.docNumber || null, verifiedBy: d.verifiedBy || null,
      uploadedAt: d.uploadedAt, fields: d.extractedFields || {}, checks: (d.kycChecks || []).map(k => ({ code: k.code, ok: k.ok, level: k.level, detail: k.detail })),
    }));
    const consents = (db.getDb().driver_consents || []).filter(x => x.driverId === driverId);
    return {
      driver: { id: driverId, name: driver.name || null, phone: driver.phone || null, city: driver.city || null, vehicleNumber: driver.vehicleNumber || null, vehicleId: driver.vehicleId || null },
      case: c, documents: docs, consent: consents.length ? consents[consents.length - 1] : null,
    };
  }

  // What the dispatcher really checks is the driver profile: approved to work, or kept out.
  function applyToDriverProfile(driverId, access) {
    const d = findDriver(driverId);
    if (!d || !db.updateDriverKyc) return false;
    if (access === 'ALLOW') { db.updateDriverKyc(driverId, 'APPROVED'); if (['SUSPENDED', 'BLOCKED'].includes(String(d.status || '').toUpperCase()) && db.updateDriverStatus) db.updateDriverStatus(driverId, 'OFFLINE'); }
    else if (access === 'REFUSE') db.updateDriverKyc(driverId, 'REJECTED');
    else if (access === 'SUSPEND') { db.updateDriverKyc(driverId, 'REJECTED'); if (db.updateDriverStatus) db.updateDriverStatus(driverId, 'SUSPENDED'); }
    return true;
  }

  // Admin panel: legal's answer arrives here; only an admin turns it into access to the driver app.
  async function handleAdminOnboarding(req, res, { pathname, parsedUrl }) {
    if (!await enforceSecurityChecks(req, res, { requiredRoles: ['ADMIN', 'SUPER_ADMIN'] })) return true;
    const actor = { id: req.user && req.user.id, role: req.user && req.user.role };
    if (pathname === '/api/admin/onboarding/cases' && req.method === 'GET') {
      const rows = onboarding.listCases({ status: parsedUrl.query.status }).map(c => {
        const d = findDriver(c.driverId) || {};
        return { driverId: c.driverId, name: d.name || null, phone: d.phone || null, city: d.city || null, status: c.status, policeStatus: c.police.status, policeReference: c.police.reference, policeOutcome: c.police.outcome || null, kycStatus: d.kycStatus || null, driverStatus: d.status || null, updatedAt: c.updatedAt };
      });
      return json(res, 200, { success: true, cases: rows }), true;
    }
    const m = pathname.match(/^\/api\/admin\/onboarding\/cases\/([^/]+)\/access$/);
    if (m && req.method === 'POST') {
      const driverId = decodeURIComponent(m[1]);
      let body = ''; req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body); if (!data) return;
        const to = String(data.status || '').toUpperCase();
        const out = onboarding.setAccess(driverId, to, actor, data.note);
        if (!out.success) return json(res, out.status || 400, out);
        applyToDriverProfile(driverId, to === 'ACTIVE' ? 'ALLOW' : to === 'SUSPENDED' ? 'SUSPEND' : 'REFUSE');
        onboarding.logAccess({ actor, driverId, action: `ADMIN_SET_${to}` });
        json(res, 200, { ...out, kycStatus: (findDriver(driverId) || {}).kycStatus || null });
      });
      return true;
    }
    return json(res, 404, { success: false, error: 'Not found.' }), true;
  }

  return async function handleLegalRoute(req, res, { pathname, parsedUrl }) {
    if (pathname.startsWith('/api/admin/onboarding/')) return handleAdminOnboarding(req, res, { pathname, parsedUrl });
    if (!pathname.startsWith('/api/legal/')) return false;
    if (!await enforceSecurityChecks(req, res, { requiredRoles: LEGAL_ROLES })) return true;
    const actor = { id: req.user && req.user.id, role: req.user && req.user.role };

    if (pathname === '/api/legal/cases' && req.method === 'GET') {
      const cases = onboarding.listCases({ status: parsedUrl.query.status }).map(c => {
        const d = findDriver(c.driverId) || {};
        return { driverId: c.driverId, name: d.name || null, phone: d.phone || null, status: c.status, policeStatus: c.police.status, policeReference: c.police.reference, updatedAt: c.updatedAt };
      });
      return json(res, 200, { success: true, cases }), true;
    }

    const m = pathname.match(/^\/api\/legal\/cases\/([^/]+)(?:\/(package|police\/submit|police\/outcome|access))?$/);
    if (m) {
      const driverId = decodeURIComponent(m[1]);
      const action = m[2] || '';
      if (!action && req.method === 'GET') {
        const out = detail(driverId);
        if (!out) return json(res, 404, { success: false, error: 'No onboarding case for this driver.' }), true;
        onboarding.logAccess({ actor, driverId, action: 'VIEW_CASE' });
        return json(res, 200, { success: true, ...out }), true;
      }
      if (action === 'package' && req.method === 'GET') {
        const out = detail(driverId);
        if (!out) return json(res, 404, { success: false, error: 'No onboarding case for this driver.' }), true;
        onboarding.logAccess({ actor, driverId, action: 'EXPORT_PACKAGE' });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="vaayu-verification-${driverId}.json"`, 'Cache-Control': 'private, no-store' });
        res.end(JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: actor, ...out }, null, 2));
        return true;
      }
      if (req.method === 'POST' && ['police/submit', 'police/outcome', 'access'].includes(action)) {
        let body = ''; req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          const data = parseJsonBody(res, body); if (!data) return;
          let out;
          if (action === 'access' && String(data.status || '').toUpperCase() === 'ACTIVE') return json(res, 403, { success: false, error: 'Legal records the police answer. Only an admin gives access to the driver app.' });
          if (action === 'police/submit') out = onboarding.submitToPolice(driverId, data, actor);
          else if (action === 'police/outcome') out = onboarding.recordPoliceOutcome(driverId, data, actor);
          else out = onboarding.setAccess(driverId, String(data.status || '').toUpperCase(), actor, data.note);
          if (out.success && action === 'police/outcome' && out.case && out.case.status === 'ADVERSE') applyToDriverProfile(driverId, 'REFUSE');
          if (out.success && action === 'access' && ['SUSPENDED', 'REMOVED'].includes(String(data.status || '').toUpperCase())) applyToDriverProfile(driverId, 'SUSPEND');
          if (out.success) onboarding.logAccess({ actor, driverId, action: action === 'access' ? `SET_${String(data.status || '').toUpperCase()}` : action.replace('/', '_').toUpperCase() });
          json(res, out.success ? 200 : (out.status || 400), out);
        });
        return true;
      }
    }

    if (pathname === '/api/legal/documents/file' && req.method === 'GET') {
      const driverId = parsedUrl.query.driver_id;
      const docId = parsedUrl.query.doc_id;
      const doc = (db.getDriverDocuments ? db.getDriverDocuments(driverId) : []).find(d => d.id === docId);
      if (!doc || !String(doc.filePath || '').startsWith('/private-driver-documents/')) return json(res, 404, { success: false, error: 'Document not found.' }), true;
      const file = path.resolve(PRIVATE_DRIVER_DOCUMENTS, path.basename(doc.filePath));
      if (!file.startsWith(PRIVATE_DRIVER_DOCUMENTS + path.sep)) return json(res, 404, { success: false, error: 'Document not found.' }), true;
      fs.readFile(file, (error, stored) => {
        const content = error ? null : documentVault.open(stored);
        if (!content) return json(res, 404, { success: false, error: 'Document not found.' });
        onboarding.logAccess({ actor, driverId, action: `VIEW_DOCUMENT_${doc.docType}` });
        res.writeHead(200, { 'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'private, no-store' });
        res.end(content);
      });
      return true;
    }

    if (pathname === '/api/legal/access-log' && req.method === 'GET') {
      return json(res, 200, { success: true, log: onboarding.accessLog(parsedUrl.query.driver_id || null) }), true;
    }

    return json(res, 404, { success: false, error: 'Unknown legal route.' }), true;
  };
}

module.exports = { createLegalRoutes, LEGAL_ROLES };
