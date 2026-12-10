'use strict';
// Admin panel: Pricing & features. Everyone with admin access can look; only a SUPER_ADMIN can change
// the draft, publish it or restore an older version. A change goes live only when it is published.
//
//   GET    /api/admin/pricing-policy                   published, draft (with its changes), history, field descriptions
//   PUT    /api/admin/pricing-policy/draft             { policy }  -> saves the draft and lists any problems
//   DELETE /api/admin/pricing-policy/draft             throws the draft away
//   POST   /api/admin/pricing-policy/preview           { policy?, trip? } -> sample fares, live vs this policy
//   POST   /api/admin/pricing-policy/publish           { note, policy? } -> publishes the draft (or the policy sent)
//   POST   /api/admin/pricing-policy/rollback          { version, note? } -> publishes an older version again
//   GET    /api/admin/pricing-policy/version/<n>        that version and what differs from the live one
const store = require('../services/pricing/pricingPolicyStore');

const BASE = '/api/admin/pricing-policy';
const MAX_BODY = 512 * 1024;

function createAdminPricingPolicyRoutes({ parseJsonBody }) {
  const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const who = (req) => (req.user && (req.user.username || req.user.email || req.user.name || req.user.id)) || 'unknown';
  const isSuper = (req) => Boolean(req.user && req.user.role === 'SUPER_ADMIN');
  const readBody = (req, res) => new Promise((resolve) => {
    let body = ''; let tooBig = false;
    req.on('data', (c) => { if (tooBig) return; body += c; if (body.length > MAX_BODY) { tooBig = true; send(res, 413, { success: false, error: 'The policy is too large.' }); resolve(null); } });
    req.on('end', () => { if (!tooBig) resolve(body ? parseJsonBody(res, body) : {}); });
  });

  return async function handleAdminPricingPolicyRoute(req, res, { pathname }) {
    if (pathname !== BASE && !pathname.startsWith(`${BASE}/`)) return false;
    const sub = pathname.slice(BASE.length);

    if (sub === '' && req.method === 'GET') {
      const state = store.getState();
      const changes = state.draft ? store.diff(state.published.policy, state.draft.policy) : [];
      const errors = state.draft ? store.validatePolicy(state.draft.policy) : [];
      send(res, 200, { success: true, canEdit: isSuper(req), ...state, draftChanges: changes, draftErrors: errors });
      return true;
    }

    const versionMatch = sub.match(/^\/version\/(\d+)$/);
    if (versionMatch && req.method === 'GET') {
      const policy = store.getVersion(Number(versionMatch[1]));
      if (!policy) { send(res, 404, { success: false, error: 'No such version.' }); return true; }
      send(res, 200, { success: true, version: Number(versionMatch[1]), policy, changesFromLive: store.diff(store.getPolicy(), policy) });
      return true;
    }

    if (sub === '/preview' && req.method === 'POST') {
      const data = await readBody(req, res); if (!data) return true;
      const state = store.getState();
      const candidate = data.policy || (state.draft ? state.draft.policy : state.published.policy);
      send(res, 200, store.preview(candidate, data.trip || null));
      return true;
    }

    const writes = { '/draft': ['PUT', 'DELETE'], '/publish': ['POST'], '/rollback': ['POST'] };
    if (writes[sub] && writes[sub].includes(req.method)) {
      if (!isSuper(req)) { send(res, 403, { success: false, error: 'Only a super admin can change pricing.' }); return true; }
      if (sub === '/draft' && req.method === 'DELETE') { send(res, 200, store.discardDraft()); return true; }
      const data = await readBody(req, res); if (!data) return true;
      if (sub === '/draft') {
        if (!data.policy || typeof data.policy !== 'object') { send(res, 400, { success: false, error: 'Send the whole policy as { policy }.' }); return true; }
        const r = store.saveDraft(data.policy, who(req));
        send(res, 200, { ...r, changes: store.diff(store.getPolicy(), r.draft.policy) });
        return true;
      }
      if (sub === '/publish') {
        const r = data.policy ? store.publishPolicy(data.policy, who(req), data.note) : store.publishDraft(who(req), data.note);
        send(res, r.success ? 200 : 400, r);
        return true;
      }
      if (sub === '/rollback') {
        const r = store.rollback(Number(data.version), who(req));
        send(res, r.success ? 200 : 400, r);
        return true;
      }
    }
    send(res, 405, { success: false, error: 'Not supported.' });
    return true;
  };
}

module.exports = { createAdminPricingPolicyRoutes };
