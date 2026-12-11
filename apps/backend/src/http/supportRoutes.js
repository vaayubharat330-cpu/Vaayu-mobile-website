// Support ticket creation and the AI customer care chat (with escalation to a human agent). Branch logic is moved from
// server_production.js unchanged. Each matched route answers and returns true at once, so the router stops here.

const CALLBACK_CATEGORY = 'Call back request';

const assistant = require('../services/supportAssistant');
const { effectiveCapacityKg } = require('../services/vehicleLimits');

function createSupportRoutes({ db, enforceSecurityChecks, parseJsonBody, validateFields, websocketService = null, walletService = null }) {
  // Tells every open admin panel straight away; the ticket itself is the durable record.
  const notifyAdmins = (ticket) => {
    if (!ticket || !websocketService || typeof websocketService.broadcastToRoom !== 'function') return;
    try {
      Promise.resolve(websocketService.broadcastToRoom('admin:support', 'support_ticket_created', {
        ticketId: ticket.id, category: ticket.issueCategory, subject: ticket.subject, customerName: ticket.customerName,
        customerPhone: ticket.customerPhone, tripId: ticket.tripId, createdAt: ticket.createdAt
      })).catch(() => {});
    } catch (_) {}
  };
  return async function handleSupportRoute(req, res, { pathname }) {
    // "Call me back": there is no public support number yet, so the request goes to the admin panel as a
    // high-priority ticket. One open request per person; asking again returns the open one.
    if (pathname === '/api/support/callback-request' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'support:callback', requiredRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER'] })) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [data.reason === undefined || data.reason === null || (typeof data.reason === 'string' && data.reason.length <= 200), 'reason must be text up to 200 characters'],
          [data.tripId === undefined || data.tripId === null || (typeof data.tripId === 'string' && data.tripId.length <= 128), 'tripId must be text up to 128 characters'],
        ])) return;
        const open = (db.getSupportTickets ? db.getSupportTickets() : [])
          .find(t => t.customerId === req.user.id && t.issueCategory === CALLBACK_CATEGORY && t.status !== 'RESOLVED');
        if (open) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, alreadyRequested: true, ticket: open, message: 'Your call-back request is already with our team.' }));
        }
        const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : null;
        const role = req.user.role === 'DRIVER' ? 'Driver' : (req.user.role === 'MERCHANT' ? 'Merchant' : 'Customer');
        const ticket = db.createSupportTicket ? db.createSupportTicket({
          customerId: req.user.id, customerName: req.user.name || role, customerPhone: req.user.phone, tripId: data.tripId || null,
          category: CALLBACK_CATEGORY, subject: `${role} asked for a call back${reason ? `: ${reason}` : ''}`
        }) : null;
        if (!ticket) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Support is unavailable right now. Please try again.' })); }
        notifyAdmins(ticket);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, alreadyRequested: false, ticket, message: 'Request sent. Our team will call you back.' }));
      });
      return true;
    }

    // A customer, merchant or driver sees their own tickets with status and support's replies.
    if (pathname === '/api/support/tickets' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'support:my-tickets', requiredRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER'] })) return true;
      const tickets = (db.getSupportTickets ? db.getSupportTickets() : [])
        .filter(t => t.customerId === req.user.id)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(t => ({ id: t.id, subject: t.subject, description: t.description || null, category: t.issueCategory, tripId: t.tripId, status: t.status, createdAt: t.createdAt,
          replies: (t.replies || []).map(r => ({ reply: r.reply, timestamp: r.timestamp })) }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, tickets }));
      return true;
    }

    if (pathname === '/api/support/tickets/create' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'support:create-ticket', requiredRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER'] })) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [data.subject === undefined || (typeof data.subject === 'string' && data.subject.length <= 200), 'subject must be text up to 200 characters'],
          [data.category === undefined || (typeof data.category === 'string' && data.category.length <= 80), 'category must be text up to 80 characters'],
          [data.description === undefined || data.description === null || (typeof data.description === 'string' && data.description.length <= 1000), 'description must be text up to 1000 characters'],
          [typeof data.subject === 'string' && data.subject.trim().length >= 3, 'Please say in a few words what the problem is.'],
          [data.tripId === undefined || data.tripId === null || (typeof data.tripId === 'string' && data.tripId.length <= 128), 'tripId must be text up to 128 characters'],
        ])) return;
        const ticket = db.createSupportTicket ? db.createSupportTicket({ category: data.category, subject: data.subject.trim(), description: data.description, tripId: data.tripId || null, customerId: req.user.id, customerName: req.user.name || (req.user.role === 'DRIVER' ? 'Driver' : 'Customer'), customerPhone: req.user.phone }) : null;
        notifyAdmins(ticket);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: Boolean(ticket), message: ticket ? 'Support ticket created for review.' : 'Support ticket service is unavailable.', ticket }));
      });
      return true;
    }

    // The support assistant (app and website). It answers from this customer's own orders, wallet and bills
    // and from the published prices and rules, with buttons that act; problems it cannot settle become a
    // ticket tied to the right order (see services/supportAssistant).
    const assistantContext = async (user, tripId) => {
      const isCustomer = user.role === 'CUSTOMER';
      const trips = isCustomer && db.getTrips ? db.getTrips().filter((t) => t && t.customerId === user.id) : [];
      let wallet = null;
      if (isCustomer && walletService) { try { wallet = await walletService.customerWallet(user.id, { limit: 3 }); } catch (_) { wallet = null; } }
      const openTickets = (db.getSupportTickets ? db.getSupportTickets() : []).filter((t) => t.customerId === user.id && t.status !== 'RESOLVED');
      const vehicles = (db.getVehicles ? db.getVehicles() : []).map((v) => ({ ...v, capacityKg: effectiveCapacityKg(v) }));
      return { user, trips, wallet, openTickets, vehicles, tripId: typeof tripId === 'string' ? tripId : null };
    };

    if (pathname === '/api/support/assistant/start' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'support:chat', requiredRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER'] })) return true;
      const tripId = new URL(req.url, 'http://x').searchParams.get('tripId');
      const result = assistant.answer({ query: 'hi', ...(await assistantContext(req.user, tripId)) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, reply: result.reply, actions: result.actions, suggestions: result.suggestions }));
      return true;
    }

    if (pathname === '/api/support/ai-chat' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'support:chat', requiredRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER'] })) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [typeof data.query === 'string' && data.query.trim().length >= 1 && data.query.length <= 1000, 'query is required, up to 1000 characters'],
          [data.tripId === undefined || data.tripId === null || (typeof data.tripId === 'string' && data.tripId.length <= 128), 'tripId must be text up to 128 characters'],
          [data.history === undefined || Array.isArray(data.history), 'history must be a list'],
        ])) return;
        const result = assistant.answer({ query: data.query, ...(await assistantContext(req.user, data.tripId)) });
        let ticket = null;
        if (result.ticket && db.createSupportTicket) {
          // The last few lines of the chat go with the ticket, so the team need not ask again.
          const transcript = (Array.isArray(data.history) ? data.history : []).slice(-8)
            .map((m) => `${m && m.from === 'me' ? 'Customer' : 'Assistant'}: ${String((m && m.text) || '').slice(0, 300)}`)
            .concat([`Customer: ${data.query}`]).join('\n').slice(0, 1000);
          ticket = db.createSupportTicket({
            customerId: req.user.id, customerName: req.user.name || 'Customer', customerPhone: req.user.phone,
            category: result.ticket.category, subject: result.ticket.subject, description: transcript, tripId: result.ticket.tripId,
          }) || null;
          if (ticket && ticket.id) {
            notifyAdmins(ticket);
            result.reply += ` Request #${assistant.ticketRef(ticket.id)}.`;
          } else {
            result.reply = 'I could not send this to our team just now. Please tap "Call me back" or try again in a minute.';
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          reply: result.reply,
          intent: result.intent,
          actions: result.actions,
          suggestions: result.suggestions,
          escalated: Boolean(ticket),
          ticket,
        }));
      });
      return true;
    }

    return false;
  };
}

module.exports = { createSupportRoutes };
