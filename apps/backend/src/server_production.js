const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const envPath = process.env.VAAYU_ENV_FILE && fs.existsSync(process.env.VAAYU_ENV_FILE)
  ? process.env.VAAYU_ENV_FILE
  : fs.existsSync(path.resolve(__dirname, '../.env'))
  ? path.resolve(__dirname, '../.env')
  : path.resolve(process.cwd(), '.env');
require('dotenv').config({ path: envPath });

if (process.env.NODE_ENV === 'production') {
  const hasDurableDb = (process.env.DATABASE_URL || '').startsWith('postgresql://') || String(process.env.PERSISTENCE_PROVIDER || '').toLowerCase() === 'postgres';
  const hasJwtSecret = typeof process.env.JWT_SECRET === 'string' && process.env.JWT_SECRET.length >= 32;
  if (!hasDurableDb) {
    throw new Error('Production startup requires DATABASE_URL=postgresql://... and PERSISTENCE_PROVIDER=postgres (Prisma + Postgres). Set DATABASE_URL to your managed Postgres before deploying.');
  }
  if (!hasJwtSecret) {
    throw new Error('Production startup requires JWT_SECRET >= 32 chars. Set a strong random secret in .env.');
  }
  if (!process.env.VAAYU_ADMIN_USERS_JSON) {
    throw new Error('Production startup requires VAAYU_ADMIN_USERS_JSON. Seeded local admin passwords are not allowed in production.');
  }
}

const {
  ADMIN_ROLE_GRANTS,
  ADMIN_PERMISSIONS,
  hasRequiredRole,
  csvCell,
  configuredAdminUsers,
  sendCompressedJsonResponse,
  createTextPdf,
  parseJsonBody,
  validateFields,
  isLatitude,
  isLongitude
} = require('./http/helpers');
const db = require('./db/database');
const { calculateFareEstimates } = require('./services/fareService');
const { mapEngine } = require('./map-engine');
const { driverLocationService } = require('./services/driverLocationService');
const { websocketService } = require('./services/websocketService');
const { deliveryStateMachine, DELIVERY_STATES } = require('./services/deliveryStateMachine');
const { dispatchService, ordersWithNoDriverFound } = require('./services/dispatchService');
const { authService } = require('./services/authService');
const { redisRateLimiter } = require('./services/redisRateLimiter');
const { dueScheduledTrips } = require('./services/customerScheduleService');
const { idempotencyService } = require('./services/idempotencyService');
const { metricsService } = require('./services/metricsService');
const { logger } = require('./services/logger');
const { fareQuoteProvider } = require('./services/fareQuoteProvider');
const { paymentProvider } = require('./services/paymentProvider');
const { documentOcrProvider } = require('./services/documentOcrProvider');
const { notificationProvider } = require('./services/notificationProvider');
const { redisLockManager } = require('./services/redisLockManager');
const { geoCache, fareCache } = require('./services/lruCacheService');
const { orderIdService } = require('./services/orderIdService');
const { PortalContextService, portalContextService } = require('./services/portalContextService');
const { routeRegistryService } = require('./services/routeRegistryService');
const { slaService } = require('./services/slaService');
const { schemaValidationService } = require('./services/schemaValidationService');
const { circuitBreakerService } = require('./services/circuitBreakerService');
const { otpService } = require('./services/otpService');
const { otpChallenges, OtpError } = require('./services/otpChallengeService');
const { createGuards } = require('./http/guards');
const { createOpsRoutes } = require('./http/opsRoutes');
const { createAuthRoutes } = require('./http/authRoutes');
const { createCatalogRoutes } = require('./http/catalogRoutes');
const { createDriverRegistrationRoutes } = require('./http/driverRegistrationRoutes');
const { createGeocodingRoutes } = require('./http/geocodingRoutes');
const { createDriverTelemetryRoutes } = require('./http/driverTelemetryRoutes');
const { createTripBookingRoutes } = require('./http/tripBookingRoutes');
const { createDispatchRoutes } = require('./http/dispatchRoutes');
const { createOrderRoutes } = require('./http/orderRoutes');
const { createProofRoutes } = require('./http/proofRoutes');
const { createCustomerRoutes } = require('./http/customerRoutes');
const { createAdminAuthRoutes } = require('./http/adminAuthRoutes');
const { createAdminOpsRoutes } = require('./http/adminOpsRoutes');
const { createAdminDispatchRoutes } = require('./http/adminDispatchRoutes');
const { createBreakdownRoutes } = require('./http/breakdownRoutes');
const { createTrackingRoutes } = require('./http/trackingRoutes');
const { createKycFleetRoutes } = require('./http/kycFleetRoutes');
const { createLegalRoutes } = require('./http/legalRoutes');
const driverOnboarding = require('./services/driverOnboardingInstance');
const { createAdminContentRoutes } = require('./http/adminContentRoutes');
const { createAdminFareRoutes } = require('./http/adminFareRoutes');
const { createAdminPricingPolicyRoutes } = require('./http/adminPricingPolicyRoutes');
const { createDriverPartnerRoutes } = require('./http/driverPartnerRoutes');
const { createAdminCancellationRoutes } = require('./http/adminCancellationRoutes');
const { createPaymentRoutes } = require('./http/paymentRoutes');
const { createRadarRoutes } = require('./http/radarRoutes');
const { createMerchantRoutes } = require('./http/merchantRoutes');
const { createMerchantBatchRoutes } = require('./http/merchantBatchRoutes');
const { createFleetVendorRoutes } = require('./http/fleetVendorRoutes');
const { createSafetyRoutes } = require('./http/safetyRoutes');
const { createShareRoutes } = require('./http/shareRoutes');
const { createSupportRoutes } = require('./http/supportRoutes');
const { settleReturnedTrip } = require('./services/returnSettlement');
redisRateLimiter.setUserResolver(req => { const token = authService.extractToken(req); return token ? authService.verifyToken(token) : null; });
const handleOpsRoute = createOpsRoutes({ db, redisRateLimiter, websocketService, routeRegistryService, PortalContextService, circuitBreakerService, metricsService });
const { enforceSecurityChecks, enforceDriverAccess, enforceMerchantAccess, enforceFleetOwnerAccess, enforceAuthRateLimit } = createGuards({ db, redisRateLimiter, authService, metricsService, logger });
const handleAuthRoute = createAuthRoutes({ db, otpChallenges, OtpError, authService, logger, parseJsonBody, enforceAuthRateLimit });
const handleCatalogRoute = createCatalogRoutes({ db });
const handleDriverRegistrationRoute = createDriverRegistrationRoutes({ db, otpChallenges, OtpError, redisRateLimiter, parseJsonBody });
const handleGeocodingRoute = createGeocodingRoutes({ mapEngine, redisRateLimiter });
const handleDriverTelemetryRoute = createDriverTelemetryRoutes({ db, driverLocationService, websocketService, enforceDriverAccess, enforceSecurityChecks, parseJsonBody, validateFields });
const handleTripBookingRoute = createTripBookingRoutes({ db, fareQuoteProvider, isAdminFeatureEnabled, idempotencyService, paymentProvider, otpService, orderIdService, portalContextService, metricsService, logger, dispatchService, DELIVERY_STATES, parseJsonBody, validateFields, isLatitude, isLongitude, enforceSecurityChecks, crypto, redisRateLimiter });
const handleDispatchRoute = createDispatchRoutes({ db, dispatchService, mapEngine, driverLocationService, enforceSecurityChecks, enforceDriverAccess, parseJsonBody, redisRateLimiter });
const handleOrderRoute = createOrderRoutes({ db, deliveryStateMachine, redisLockManager, otpService, paymentProvider, idempotencyService, dispatchService, driverLocationService, DELIVERY_STATES, enforceSecurityChecks, parseJsonBody });
const { createWalletService } = require('./services/walletService');
const { createTripCancellationService } = require('./services/tripCancellationService');
const tripCancellationService = createTripCancellationService({ db, deliveryStateMachine, redisLockManager, websocketService, driverLocationService });
const walletService = createWalletService({ paymentService: require('./services/ledger/paymentIntegrationService').paymentIntegrationService, db });
const driverRatingService = require('./services/driverRatingService').createDriverRatingService({ db });
const handleCustomerRoute = createCustomerRoutes({ db, metricsService, driverLocationService, mapEngine, logger, deliveryStateMachine, enforceSecurityChecks, parseJsonBody, walletService, driverRatingService });
const handleAdminAuthRoute = createAdminAuthRoutes({ redisRateLimiter, parseJsonBody, configuredAdminUsers, ADMIN_PERMISSIONS, authService, otpChallenges, crypto });
const handleAdminOpsRoute = createAdminOpsRoutes({ db, driverLocationService, redisLockManager, mapEngine, deliveryStateMachine, enforceSecurityChecks });
const handleAdminDispatchRoute = createAdminDispatchRoutes({ db, redisLockManager, dispatchService, websocketService, deliveryStateMachine, enforceSecurityChecks, parseJsonBody, tripCancellationService });
const handleBreakdownRoute = createBreakdownRoutes({ db, redisLockManager, websocketService, enforceSecurityChecks, parseJsonBody });
const handleTrackingRoute = createTrackingRoutes({ db });
const { createKycReviewRoutes } = require('./http/kycReviewRoutes');
const handleLegalRoute = createLegalRoutes({ db, onboarding: driverOnboarding, enforceSecurityChecks, parseJsonBody });
const handleKycFleetRoute = createKycFleetRoutes({ db, redisLockManager, driverLocationService, websocketService, enforceSecurityChecks, parseJsonBody });
const handleAdminFareRoute = createAdminFareRoutes({ db, parseJsonBody, isLatitude, isLongitude });
const handleAdminPricingPolicyRoute = createAdminPricingPolicyRoutes({ parseJsonBody });
const handleAdminContentRoute = createAdminContentRoutes({ db, paymentProvider, notificationProvider, enforceSecurityChecks, parseJsonBody });
const handleKycReviewRoute = createKycReviewRoutes({ db, enforceSecurityChecks, parseJsonBody, websocketService });
const handleDriverPartnerRoute = createDriverPartnerRoutes({ walletService, db, dispatchService, driverLocationService, websocketService, redisLockManager, documentOcrProvider, deliveryStateMachine, DELIVERY_STATES, enforceSecurityChecks, enforceDriverAccess, parseJsonBody });
const handleAdminCancellationRoute = createAdminCancellationRoutes({ db, paymentProvider, enforceSecurityChecks, parseJsonBody, walletService, tripCancellationService, websocketService });
const handlePaymentRoute = createPaymentRoutes({ db, paymentProvider, enforceSecurityChecks, parseJsonBody, validateFields });
const handleRadarRoute = createRadarRoutes({ db, enforceSecurityChecks });
const handleProofRoute = createProofRoutes({ db, enforceDriverAccess, enforceSecurityChecks });
const handleMerchantRoute = createMerchantRoutes({ db, createTextPdf, parseJsonBody, validateFields });
const handleMerchantBatchRoute = createMerchantBatchRoutes({ db, authService, fareQuoteProvider, dispatchService, slaService, parseJsonBody, validateFields });
const handleFleetVendorRoute = createFleetVendorRoutes({ db, parseJsonBody, validateFields });
const handleShareRoute = createShareRoutes();
const handleSafetyRoute = createSafetyRoutes({ db, enforceSecurityChecks, enforceDriverAccess, parseJsonBody, validateFields, isLatitude, isLongitude, websocketService });
const handleSupportRoute = createSupportRoutes({ db, enforceSecurityChecks, parseJsonBody, validateFields, websocketService, walletService });

const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || '127.0.0.1';
const configuredOrigins = (process.env.CORS_ALLOWED_ORIGINS || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000,http://127.0.0.1:4000'))
  .split(',').map(origin => origin.trim()).filter(Boolean);
function isAdminFeatureEnabled(key) {
  const settings = db.getSystemSettings ? db.getSystemSettings() : {};
  const flags = settings.featureFlags || {};
  // Missing flags retain legacy behavior; only an explicit false disables a feature.
  return flags[key] !== false;
}

const securityHeaders = require('helmet');
const helmetHandler = securityHeaders({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'script-src': ["'self'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com', 'https://maps.googleapis.com', 'https://maps.gstatic.com'],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'media-src': ["'self'", 'blob:'],
      'connect-src': ["'self'", 'https:', 'wss:', 'ws:'],
      'worker-src': ["'self'", 'blob:'],
      'child-src': ["'self'", 'blob:'],
      'frame-ancestors': ["'none'"],
      // Only a production site is served over https. In development/test (plain http) this rule makes
      // Safari/WebKit turn every script and stylesheet request into https and fail.
      'upgrade-insecure-requests': process.env.NODE_ENV === 'production' ? [] : null
    }
  },
  strictTransportSecurity: process.env.NODE_ENV === 'production',
  crossOriginEmbedderPolicy: false
});

// Durable responses: a response is sent only after every write made while handling the request is
// committed to PostgreSQL. If the commit fails, the client gets 503 instead of a false success.
function holdResponseUntilCommitted(res) {
  const rawEnd = res.end.bind(res);
  let held = false;
  res.end = function durableEnd(...args) {
    if (held || !db.hasPendingWrites()) return rawEnd(...args);
    held = true;
    db.waitForCommit().then(
      () => rawEnd(...args),
      (error) => {
        console.error('[VAAYU] Commit failed; response withheld:', error.message);
        if (!res.headersSent) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
        }
        rawEnd(JSON.stringify({ success: false, error: 'Data could not be saved. Please retry.' }));
      }
    );
    return res;
  };
}

// Emails an admin's support reply to the customer when their account has an address and email is set
// up. The outcome is kept on the reply (emailStatus SENT / FAILED / NOT_SENT with the reason), so staff
// can see whether the customer was told outside the app.
function emailSupportReply(ticket, replyText) {
  const mailer = require('./services/mailer');
  const setStatus = (status, detail) => {
    const store = db.getDb();
    const row = (store.support_tickets || []).find(t => t.id === ticket.id);
    const reply = row && row.replies && row.replies[row.replies.length - 1];
    if (!reply) return;
    reply.emailStatus = status;
    reply.emailDetail = detail ? String(detail).slice(0, 200) : null;
    db.saveDb(store);
  };
  const users = db.getDb().users || [];
  const phone = String(ticket.customerPhone || '').replace(/\D/g, '').slice(-10);
  const customer = users.find(u => ticket.customerId && u.id === ticket.customerId)
    || users.find(u => phone && String(u.phone || '').replace(/\D/g, '').slice(-10) === phone && mailer.isValidEmail(u.email));
  if (!mailer.configured()) return setStatus('NOT_SENT', 'Email is not set up on this server.');
  if (!customer || !mailer.isValidEmail(customer.email)) return setStatus('NOT_SENT', 'The customer has no email address on their account.');
  setStatus('QUEUED', null);
  const name = customer.name || ticket.customerName || 'there';
  const subject = `Re: ${ticket.subject || 'Your Vaayu support request'}`;
  mailer.sendMail({
    to: customer.email,
    category: 'SUPPORT',
    subject,
    text: `Hi ${name},\n\n${replyText}\n\nYou can also see this reply in the VAAYU app under Support > My tickets.\n\nVAAYU Support\nTicket ${ticket.id}`,
  }).then(() => setStatus('SENT', mailer.maskEmail(customer.email)))
    .catch(error => setStatus('FAILED', error.message));
}

// Reads the whole request body before routing. Handlers attach their own 'data'/'end' listeners,
// sometimes after an await; a stream that already ended would never fire 'end' again and the
// request would hang. This buffers the body, enforces the size cap, and replays it to listeners.
// Returns the replay function, or null after answering 413 when the body is too large.
async function readBodyOnce(req, res, limit) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > limit) {
    res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
    res.end(JSON.stringify({ success: false, error: 'Request body exceeds the 1 MB limit.' }));
    req.on('data', () => {});
    req.resume();
    return null;
  }
  const chunks = [];
  let size = 0;
  const result = await new Promise((resolve) => {
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(null));
  });
  if (result === null) {
    if (!res.headersSent) {
      res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
      res.end(JSON.stringify({ success: false, error: 'Request body exceeds the 1 MB limit.' }));
    }
    req.on('data', () => {});
    req.resume();
    return null;
  }
  const body = result;
  const originalOn = req.on.bind(req);
  req.on = (event, listener) => {
    if (event === 'data') {
      setImmediate(() => { if (body.length) listener(body); });
      return req;
    }
    if (event === 'end') {
      setImmediate(() => listener());
      return req;
    }
    return originalOn(event, listener);
  };
  return true;
}

const { installResponseRedaction, redactTripSecrets } = require('./security/tripSecretRedaction');
const WEB_DIST_PAGES = new Set(['/customer-v2.html', '/merchant-v2.html', '/public-track.html', '/admin.html', '/business-info.html', '/legal.html', '/register.html', '/otp-console.html', '/driver/index.html']);
const WEB_DIST_FILES = new Set(['/vaayu-i18n.js', '/map-engine.js', '/map-dark-style.json', '/manifest.json', '/favicon.ico', '/favicon.svg']);
const server = http.createServer(async (req, res) => {
  try {
  // Redaction sits underneath the durable-commit barrier so both normal and 503 paths pass through it.
  installResponseRedaction(req, res);
  holdResponseUntilCommitted(res);
  await new Promise((resolve) => helmetHandler(req, res, resolve));
  const requestUrl = new URL(req.url, 'http://localhost');
  const parsedUrl = { pathname: requestUrl.pathname, query: Object.fromEntries(requestUrl.searchParams) };
  const rawPathname = parsedUrl.pathname;
  const pathname = routeRegistryService.resolvePath(rawPathname);

  // Global body cap: 1 MB for every route, except the routes that enforce their own larger limit.
  const ownLimitRoutes = new Set(['/api/trip/emergency-reject', '/api/webhooks/razorpayx', '/api/trip/proof-photo']);
  const declaredLength = Number(req.headers['content-length'] || 0);
  if (!ownLimitRoutes.has(pathname) && declaredLength > 1024 * 1024) {
    res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
    res.end(JSON.stringify({ success: false, error: 'Request body exceeds the 1 MB limit.' }));
    return;
  }
  if (!ownLimitRoutes.has(pathname) && req.method !== 'GET' && req.method !== 'HEAD') {
    const replay = await readBodyOnce(req, res, 1024 * 1024);
    if (!replay) return;
  }

  if (pathname === '/api/webhooks/razorpayx' && req.method === 'POST') {
    const webhookSecret = process.env.RAZORPAYX_WEBHOOK_SECRET || '';
    let rawBody = Buffer.alloc(0);
    let tooLarge = false;
    req.on('data', chunk => {
      if (rawBody.length + chunk.length > 1024 * 1024) { tooLarge = true; return; }
      rawBody = Buffer.concat([rawBody, chunk]);
    });
    req.on('end', () => {
      if (tooLarge) { res.writeHead(413); return res.end(); }
      if (webhookSecret.length < 32) { res.writeHead(503); return res.end(); }
      const supplied = String(req.headers['x-razorpay-signature'] || '');
      const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest();
      let actual;
      try { actual = Buffer.from(supplied, 'hex'); } catch (_) { actual = Buffer.alloc(0); }
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) { res.writeHead(401); return res.end(); }
      let event;
      try { event = JSON.parse(rawBody.toString('utf8')); } catch (_) { res.writeHead(400); return res.end(); }
      const payout = event?.payload?.payout?.entity;
      if (!payout?.id || !['payout.processed', 'payout.reversed', 'payout.failed', 'payout.rejected', 'payout.queued', 'payout.pending', 'payout.processing'].includes(String(event.event || ''))) {
        res.writeHead(200); return res.end(JSON.stringify({ received: true, ignored: true }));
      }
      const local = db.getPayoutByProviderId ? db.getPayoutByProviderId(payout.id) : null;
      if (!local) { res.writeHead(200); return res.end(JSON.stringify({ received: true, ignored: true })); }
      const updated = db.updatePayoutTransfer(local.id, {
        provider: 'razorpayx', payoutId: payout.id, status: payout.status,
        utr: payout.utr || null, amount: Number(payout.amount || 0) / 100
      });
      res.writeHead(updated ? 200 : 409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ received: Boolean(updated) }));
    });
    return;
  }

  // CORS Headers & Portal Disambiguation Headers
  const requestOrigin = req.headers && req.headers.origin;
  if (requestOrigin && configuredOrigins.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID, X-Idempotency-Key, X-Client-Portal, X-Client-Channel, X-Client-Version, X-Correlation-ID');
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-ID, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Client-Portal, X-Correlation-ID');

  // Extract or Generate Request Correlation ID & Multi-Portal Context
  const incomingReqId = req.headers ? (req.headers['x-request-id'] || req.headers['X-Request-ID']) : null;
  const requestId = (incomingReqId && typeof incomingReqId === 'string' && incomingReqId.trim().length > 0)
    ? incomingReqId.trim()
    : `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  req.requestId = requestId;
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('X-Request-ID', requestId);

  // Attach Portal Context
  const portalContext = portalContextService.extractPortalContext(req);
  res.setHeader('X-Client-Portal', portalContext.portalId);
  res.setHeader('X-Correlation-ID', portalContext.correlationId);

  if (req.method === 'OPTIONS') {
    if (requestOrigin && !configuredOrigins.includes(requestOrigin)) {
      res.writeHead(403);
      res.end();
      return;
    }
    res.writeHead(204);
    res.end();
    return;
  }


  // Global Admin Endpoint Security Filter
  if (pathname.startsWith('/api/admin/') && req.method !== 'OPTIONS' && pathname !== '/api/admin/login') {
    // Strict default: an /api/admin/ path not listed below is reachable by ADMIN and SUPER_ADMIN only.
    // Widen a path by adding an explicit branch, never by changing this default.
    let requiredRoles = ['ADMIN', 'SUPER_ADMIN'];
    const dispatchReadPaths = ['/api/admin/fleet/live', '/api/admin/trips', '/api/admin/trips/active', '/api/admin/drivers', '/api/admin/analytics', '/api/admin/search', '/api/admin/alerts'];
    const adminOnlyPaths = pathname === '/api/admin/settings' || pathname.startsWith('/api/admin/settings/') || pathname.startsWith('/api/admin/advertisements') || pathname.startsWith('/api/admin/automations/') || pathname.startsWith('/api/admin/payouts') || pathname.startsWith('/api/admin/export/') || pathname.startsWith('/api/admin/broadcasts') || pathname === '/api/admin/otp/requests';
    if (adminOnlyPaths) {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN'];
    } else if (pathname.startsWith('/api/admin/dispatch/') || dispatchReadPaths.includes(pathname) || pathname === '/api/admin/trips/update-status' || pathname === '/api/admin/trips/cancel-override' || pathname === '/api/admin/drivers/update-kyc' || pathname === '/api/admin/drivers/update-status') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'];
    } else if (pathname === '/api/admin/businesses' && req.method === 'GET') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT', 'DISPATCH_OPERATOR'];
    } else if (pathname === '/api/admin/fleet-owners' && req.method === 'GET') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'SUPPORT_AGENT', 'DISPATCH_OPERATOR'];
    } else if (pathname === '/api/admin/merchant-vehicles' || pathname === '/api/admin/merchant-vehicles/review') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'];
    } else if (pathname === '/api/admin/fleet-owners/review' || pathname === '/api/admin/fleet/assign-driver') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'];
    } else if (pathname.startsWith('/api/admin/rejections')) {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'];
    } else if (pathname.startsWith('/api/admin/support/') || pathname.startsWith('/api/admin/disputes') || pathname === '/api/admin/customers' || pathname === '/api/admin/customers/wallet-credit') {
      requiredRoles = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'];
    }
    const secPassed = await enforceSecurityChecks(req, res, { requiredRoles });
    if (!secPassed) return;
  }

  if (pathname.startsWith('/api/merchant/') && pathname !== '/api/merchant/register') {
    const requestedMerchantId = parsedUrl.query.merchant_id || parsedUrl.query.merchantId || null;
    if (!await enforceMerchantAccess(req, res, requestedMerchantId)) return;
  }
  if (pathname === '/api/merchant/register' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'merchant:register', requiredRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'] })) return;
  }
  if (pathname.startsWith('/api/fleet/')) {
    const requestedOwnerId = parsedUrl.query.owner_id || parsedUrl.query.ownerId || null;
    if (!await enforceFleetOwnerAccess(req, res, requestedOwnerId)) return;
  }

  if (pathname === '/api/trips/reset-test' && req.method === 'POST') {
    if (process.env.NODE_ENV === 'production' || process.env.ENABLE_TEST_ENDPOINTS !== 'true') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Not found' }));
      return;
    }
    if (!await enforceSecurityChecks(req, res, { routeName: 'trips:reset-test', requiredRoles: ['SUPER_ADMIN'] })) return;
  }

  // 1. Health & Readiness Endpoints
  if ((pathname.startsWith('/api/system/') || pathname === '/metrics' || pathname === '/api/metrics') && req.method !== 'OPTIONS') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'ops:introspection', requiredRoles: ['ADMIN', 'SUPER_ADMIN'] })) return;
  }

  if (await handleOpsRoute(req, res, { pathname, parsedUrl })) return;

  // 2. SEND OTP ENDPOINT
  if (await handleAuthRoute(req, res, { pathname, parsedUrl })) return;

  if (pathname.startsWith('/api/auth/otp-display/') && req.method === 'GET') {
    res.writeHead(410, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Use the OTP console. Login codes are not exposed through this endpoint.' }));
  }

  if (await handleGeocodingRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleDriverTelemetryRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleCatalogRoute(req, res, { pathname, parsedUrl })) return;


  if (await handleDriverRegistrationRoute(req, res, { pathname, parsedUrl })) return;

  // 7B. Reset Test Trips (Testing Utility)
  if (pathname === '/api/trips/reset-test' && req.method === 'POST') {
    const dbStore = db.getDb();
    dbStore.trips = [];
    if (dbStore.driver_profiles) {
      dbStore.driver_profiles = dbStore.driver_profiles.filter(d => !d.id.startsWith('drv_hotspot_') && !d.id.startsWith('drv_large_pool_'));
      const p1 = dbStore.driver_profiles.find(d => d.id === null);
      if (p1) { p1.totalTrips = 0; p1.todayTrips = 0; }
    }
    db.saveDb(dbStore);
    if (dispatchService.resetDispatchState) {
      await dispatchService.resetDispatchState();
    }
    if (driverLocationService.clearDriverLocation) {
      await driverLocationService.clearDriverLocation(null);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, message: 'Test trips and temporary drivers cleared' }));
  }

  if (await handleTripBookingRoute(req, res, { pathname })) return;

  if (await handleDispatchRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleProofRoute(req, res, { pathname, parsedUrl })) return;
  if (await handleOrderRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleCustomerRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleAdminAuthRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleAdminOpsRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleAdminDispatchRoute(req, res, { pathname })) return;

  if (await handleBreakdownRoute(req, res, { pathname })) return;

  if (await handleTrackingRoute(req, res, { pathname })) return;

  if (await handleKycReviewRoute(req, res, { pathname, parsedUrl })) return;
  if (await handleKycFleetRoute(req, res, { pathname, parsedUrl })) return;
  if (await handleLegalRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleAdminFareRoute(req, res, { pathname })) return;
  if (await handleAdminPricingPolicyRoute(req, res, { pathname })) return;
  if (await handleAdminContentRoute(req, res, { pathname })) return;

  if (await handleDriverPartnerRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleAdminCancellationRoute(req, res, { pathname, parsedUrl })) return;

  if (await handlePaymentRoute(req, res, { pathname, parsedUrl })) return;


  if (await handleRadarRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleMerchantRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleMerchantBatchRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleFleetVendorRoute(req, res, { pathname })) return;

  if (await handleShareRoute(req, res, { pathname, parsedUrl })) return;

  if (await handleSafetyRoute(req, res, { pathname })) return;

  if (await handleSupportRoute(req, res, { pathname })) return;

  if (pathname === '/api/admin/analytics' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      analytics: db.getAdminAnalytics ? db.getAdminAnalytics() : {}
    }));
  }

  if (pathname === '/api/admin/trips' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      trips: db.getTrips ? db.getTrips() : []
    }));
  }

  if (pathname === '/api/admin/trips/update-status' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'admin:trip-status-update', requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'] })) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      let data = {};
      try { data = JSON.parse(body); } catch(e) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' })); }
      // Staff may only end a trip: cancel it (through the cancellation service, which refunds a wallet payment and
      // releases the driver) or mark a failed delivery at the drop point (through the delivery state machine).
      // Moving a trip forward (assigned, in transit, delivered) is the driver's job, with OTPs; staff cannot skip it.
      const status = String(data.status || '').toUpperCase();
      const reason = String(data.reason || '').trim();
      if (!data.tripId || !['CANCELLED', 'FAILED'].includes(status) || !reason || reason.length > 300) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'tripId, a status of CANCELLED or FAILED, and a reason (up to 300 characters) are required.' }));
      }
      if (status === 'CANCELLED') {
        const result = await tripCancellationService.cancelByStaff(String(data.tripId), { operator: req.user, reason, source: 'ADMIN_CANCEL' });
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(result.success ? { success: true, trip: result.trip, paymentRefund: result.paymentRefund } : { success: false, error: result.error }));
      }
      const trip = db.getTripById ? db.getTripById(String(data.tripId)) : null;
      if (!trip) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Trip not found.' })); }
      const failed = await deliveryStateMachine.transition(String(data.tripId), 'FAILED', { type: 'ADMIN', id: req.user.id }, { reason, idempotencyKey: `staff-fail:${data.tripId}` });
      // Staff closing a return (the sender confirmed the parcel is back): settle it exactly as the
      // driver's own close would, so a wallet fare is not left held and the driver is paid.
      let settlement = null;
      if (failed.success) {
        try { settlement = await settleReturnedTrip({ db, paymentService: require('./services/ledger/paymentIntegrationService').paymentIntegrationService, orderId: String(data.tripId) }); } catch (e) { settlement = { settled: false, error: e.message }; }
      }
      res.writeHead(failed.success ? 200 : 409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(failed.success ? { success: true, trip: db.getTripById(String(data.tripId)) || failed.trip, ...(settlement && settlement.settled ? { paymentSettlement: settlement.paymentSettlement, driverEarnings: settlement.driverEarnings } : {}) } : { success: false, error: failed.error?.message || `A trip in ${trip.status} cannot be marked failed.` }));
    });
    return;
  }

  // Driver self-registration review queue (admin).
  if (pathname === '/api/admin/driver-applications' && req.method === 'GET') {
    const status = parsedUrl.query.status ? String(parsedUrl.query.status).toUpperCase() : null;
    const applications = (db.getDb().driver_applications || [])
      .filter(a => !status || a.status === status)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ success: true, applications }));
  }

  // A photo the applicant took during sign-up (admin review only; files live outside the web root).
  const applicationDocMatch = pathname.match(/^\/api\/admin\/driver-applications\/([^/]+)\/documents\/([a-z_]+)$/);
  if (applicationDocMatch && req.method === 'GET') {
    const { APPLICATION_DOCUMENTS } = require('./http/driverRegistrationRoutes');
    const application = (db.getDb().driver_applications || []).find(a => a.id === decodeURIComponent(applicationDocMatch[1]));
    const ref = application && application.capturedDocuments && application.capturedDocuments[applicationDocMatch[2]];
    const record = ref && typeof ref === 'object' ? (db.getDb().registration_documents || []).find(d => d.id === ref.id) : null;
    if (!record) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'No photo for this document.' }));
    }
    const filePath = path.resolve(APPLICATION_DOCUMENTS, path.basename(record.fileName));
    return fs.readFile(filePath, (error, file) => {
      if (error) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'The photo file is missing.' })); }
      res.writeHead(200, { 'Content-Type': record.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(file);
    });
  }

  // Approve or reject a driver application (admin). Approval creates the driver profile
  // with the same OFFLINE and KYC PENDING state as an admin-created driver.
  if (pathname.startsWith('/api/admin/driver-applications/') && pathname.endsWith('/decision') && req.method === 'POST') {
    const applicationId = pathname.slice('/api/admin/driver-applications/'.length, -'/decision'.length);
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const data = parseJsonBody(res, body);
      if (!data) return;
      const decision = String(data.decision || '').toUpperCase();
      if (!['APPROVE', 'REJECT'].includes(decision)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Decision must be APPROVE or REJECT.' }));
      }
      const application = (db.getDb().driver_applications || []).find(a => a.id === applicationId);
      if (!application) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Application not found.' }));
      }
      if (application.status !== 'PENDING') {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: `This application is already ${application.status.toLowerCase()}.` }));
      }
      if (decision === 'REJECT' && !String(data.note || '').trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'A reason is required to reject an application.' }));
      }

      let driver = null;
      if (decision === 'APPROVE') {
        const result = db.createDriverProfile({
          name: application.name,
          phone: application.phone,
          vehicleId: application.vehicleId,
          vehicleNumber: application.vehicleNumber,
          licenseNumber: application.licenseNumber,
          city: application.city,
          email: application.email,
        });
        if (!result.success) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(result));
        }
        driver = result.driver;
      }

      const target = db.decideDriverApplication(applicationId, {
        status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        reviewedBy: req.user.id,
        reviewNote: String(data.note || '').slice(0, 300) || null,
        driverId: driver ? driver.id : null,
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        message: decision === 'APPROVE' ? 'Application approved. Driver can now sign in and go online.' : 'Application rejected.',
        application: target,
        driver,
      }));
    });
    return;
  }

  if (pathname === '/api/admin/customers' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      customers: db.getCustomers ? db.getCustomers() : []
    }));
  }

  if (pathname === '/api/admin/pricing/update' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'admin:pricing-update', requiredRoles: ['ADMIN', 'SUPER_ADMIN'] })) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch(e) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' })); }
      const fields = ['baseFare', 'includedKm', 'perKmRate', 'perMinRate', 'helperCharge'];
      if (!data.vehicleId || !fields.some(field => data[field] !== undefined) || fields.some(field => data[field] !== undefined && (!Number.isFinite(Number(data[field])) || Number(data[field]) < 0))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'A vehicle and non-negative numeric pricing values are required.' }));
      }
      const updated = db.updateVehiclePricing ? db.updateVehiclePricing(data.vehicleId, data) : null;
      res.writeHead(updated ? 200 : 404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(updated ? { success: true, vehicle: updated } : { success: false, error: 'Vehicle not found.' }));
    });
    return;
  }

  if (pathname === '/api/admin/customers/wallet-credit' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'admin:customer-wallet-credit', requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'] })) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      let data = {};
      try { data = JSON.parse(body); } catch (_) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
      }
      try {
        // Goodwill credit goes through the ledger like every other wallet movement.
        const result = await walletService.adminCredit({ customerId: data.customerId, amount: data.amount, reason: data.reason, adminId: req.user.id, idempotencyKey: data.idempotencyKey || req.headers['x-idempotency-key'] });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, ...result }));
      } catch (error) {
        res.writeHead(error.status || 400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: { code: error.code || 'CREDIT_FAILED', message: error.message } }));
      }
    });
    return;
  }

  if (pathname === '/api/admin/settings' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      settings: db.getSystemSettings ? db.getSystemSettings() : {}
    }));
  }

  if (pathname === '/api/admin/settings/update' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'admin:settings-update', requiredRoles: ['ADMIN', 'SUPER_ADMIN'] })) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch(e) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' })); }
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Settings payload cannot be empty.' }));
      }
      if (data.maintenanceMode !== undefined && req.user.role !== 'SUPER_ADMIN') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Only a Super Admin can change maintenance mode.' }));
      }
      if (data.surgeMultiplier !== undefined && (!Number.isFinite(Number(data.surgeMultiplier)) || Number(data.surgeMultiplier) < 1 || Number(data.surgeMultiplier) > 3)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Surge multiplier must be between 1.0 and 3.0.' }));
      }
      if (data.featureFlags && (typeof data.featureFlags !== 'object' || Array.isArray(data.featureFlags) || Object.values(data.featureFlags).some(value => typeof value !== 'boolean'))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Feature flags must be a map of boolean values.' }));
      }
      if (Object.keys(data).some(key => !['maintenanceMode', 'surgeMultiplier', 'featureFlags'].includes(key)) || (data.maintenanceMode !== undefined && typeof data.maintenanceMode !== 'boolean')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Unsupported or invalid settings field.' }));
      }
      const updated = db.updateSystemSettings ? db.updateSystemSettings(data) : null;
      res.writeHead(updated ? 200 : 500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(updated ? { success: true, settings: updated } : { success: false, error: 'Could not save settings.' }));
    });
    return;
  }

  if (pathname === '/api/admin/support/tickets' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      tickets: db.getSupportTickets ? db.getSupportTickets() : []
    }));
  }

  if (pathname === '/api/admin/support/update' && req.method === 'POST') {
    if (!await enforceSecurityChecks(req, res, { routeName: 'admin:support-update', requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'] })) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch(e) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' })); }
      if (!data.ticketId || (data.reply !== undefined && !String(data.reply).trim()) || (data.status !== undefined && !['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(String(data.status).toUpperCase()))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'ticketId, a non-empty reply, and a valid status are required.' }));
      }
      const updated = db.updateSupportTicket ? db.updateSupportTicket(data.ticketId, data) : null;
      if (updated && data.reply) emailSupportReply(updated, String(data.reply).trim());
      res.writeHead(updated ? 200 : 404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(updated ? { success: true, ticket: db.getDb().support_tickets.find(t => t.id === updated.id) || updated } : { success: false, error: 'Support ticket not found.' }));
    });
    return;
  }

  if (pathname === '/api/admin/automations/logs' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      logs: db.getAutomationLogs ? db.getAutomationLogs() : []
    }));
  }

  // 21. B2B CORPORATE MERCHANT & BATCH BOOKING APIs
  // Static Frontend File Serving
  if (pathname.startsWith('/driver/uploads/documents/')) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: false, error: 'Use the authenticated document preview endpoint.' }));
    return;
  }
  if (pathname === '/fleet' || pathname === '/fleet/' || pathname === '/fleet.html') {
    res.writeHead(302, { Location: '/driver/#/fleet', 'Cache-Control': 'no-store' });
    return res.end();
  }
  let targetPath = pathname;
  // The new designs (Brand Guidelines v1.0) are the main pages. The earlier designs stay reachable at
  // /classic and /merchant-classic as a fallback. The driver website is a fresh build (public/driver/).
  // The driver pages load files relative to /driver/, so /driver goes to /driver/.
  if (targetPath === '/driver') {
    res.writeHead(302, { Location: '/driver/', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (targetPath === '/driver/' || targetPath === '/driver/index.html' || targetPath === '/driver-new' || targetPath === '/driver-new/') {
    if (targetPath.startsWith('/driver-new')) {
      res.writeHead(302, { Location: '/driver/', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    targetPath = '/driver/index.html';
  }
  if (targetPath === '/' || targetPath === '/index.html' || targetPath === '/new' || targetPath === '/new/') {
    targetPath = '/customer-v2.html';
  } else if (targetPath === '/classic' || targetPath === '/classic/') {
    targetPath = '/index.html';
  }
  // Product pages shown before anyone signs in.
  if (targetPath === '/for-business' || targetPath === '/for-business/') targetPath = '/business-info.html';
  if (['/merchant', '/merchant/', '/merchant.html', '/business', '/business/', '/business-new', '/business-new/'].includes(targetPath)) {
    targetPath = '/merchant-v2.html';
  } else if (targetPath === '/merchant-classic' || targetPath === '/merchant-classic/') {
    targetPath = '/merchant.html';
  }
  if (targetPath === '/register' || targetPath === '/register/') {
    targetPath = '/register.html';
  }
  if (targetPath === '/legal' || targetPath === '/legal/') {
    targetPath = '/legal.html';
  }
  if (targetPath === '/otp' || targetPath === '/otp/' || targetPath === '/otp-console' || targetPath === '/otp-console/') {
    targetPath = '/otp-console.html';
  }

  // The React website (apps/web, built with Vite) is served from its dist folder when it has been built.
  // Set VAAYU_WEB_DIST=0 to fall back to the earlier pages in public/.
  if (process.env.VAAYU_WEB_DIST !== '0' && WEB_DIST_PAGES.has(targetPath)) {
    const distRoot = path.resolve(__dirname, '../../web/dist');
    if (fs.existsSync(path.join(distRoot, '.' + targetPath))) targetPath = '@dist' + targetPath;
  } else if (process.env.VAAYU_WEB_DIST !== '0' && (targetPath.startsWith('/assets/') || targetPath.startsWith('/driver/') || WEB_DIST_FILES.has(targetPath) || targetPath.startsWith('/brand/'))) {
    const distRoot = path.resolve(__dirname, '../../web/dist');
    if (fs.existsSync(path.join(distRoot, '.' + targetPath))) targetPath = '@dist' + targetPath;
  }
  if (targetPath.startsWith('@dist/')) {
    const distRoot = path.resolve(__dirname, '../../web/dist');
    const rel = targetPath.slice(5);
    const distFile = path.resolve(distRoot, '.' + rel);
    if (!distFile.startsWith(distRoot + path.sep)) { res.writeHead(404); res.end('Not Found'); return; }
    return fs.readFile(distFile, (derr, dcontent) => {
      if (derr) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not Found'); }
      const dext = path.extname(distFile).toLowerCase();
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
      const headers = { 'Content-Type': types[dext] || 'application/octet-stream' };
      if (rel.startsWith('/assets/')) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      res.writeHead(200, headers);
      res.end(dcontent);
    });
  }

  // Only the portal pages and assets are public. Scripts, databases, tests, and uploads under
  // public/ must never be served, so anything not on this list gets a plain 404.
  const PUBLIC_ASSETS = new Set([
    '/', '/index.html', '/admin.html', '/merchant.html', '/public-track.html',
    '/business-info.html', '/site.css', '/site.js', '/legal.html', '/legal.js', '/legal.css', '/register.html', '/register.js', '/register.css', '/customer-v2.html', '/built/customer-v2.js', '/brand-v2.css', '/vaayu-i18n.js',
    '/merchant-v2.html', '/built/merchant-v2.js',
    '/brand.css', '/brand/logo.png', '/brand/logo-reversed.png', '/brand/monogram.png', '/brand/monogram-reversed.png', '/brand/icon.png', '/otp-console.html', '/otp-console.js', '/map-engine.js', '/map-dark-style.json', '/delivery-proof.js', '/manifest.json', '/favicon.ico', '/favicon.svg',
    '/driver/index.html', '/driver/driver.css', '/driver/driver-i18n.js', '/driver/core.js', '/driver/duty.js', '/driver/money.js', '/driver/more.js', '/driver/apply.js',
    '/driver/leaflet.js', '/driver/leaflet.css', '/driver/manifest.json',
    '/built/index.js', '/built/merchant.js', '/built/fleet.js', '/built/admin.js', '/built/public-track.js', '/built/tailwind.css', '/built/portal.css',
  ]);
  const publicRoot = path.resolve(__dirname, '../public');
  if (!PUBLIC_ASSETS.has(targetPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }
  let filePath = path.resolve(publicRoot, `.${targetPath}`);
  if (filePath !== publicRoot && !filePath.startsWith(publicRoot + path.sep)) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      fs.readFile(path.join(__dirname, '../public/customer-v2.html'), (err2, indexContent) => {
        if (err2) {
          res.writeHead(404);
          res.end('Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(indexContent);
        }
      });
    } else {
      let ext = path.extname(filePath).toLowerCase();
      let contentType = 'text/html; charset=utf-8';
      if (ext === '.js') contentType = 'text/javascript; charset=utf-8';
      if (ext === '.css') contentType = 'text/css; charset=utf-8';
      if (ext === '.json') contentType = 'application/json; charset=utf-8';
      if (ext === '.png') contentType = 'image/png';
      if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
      if (ext === '.svg') contentType = 'image/svg+xml; charset=utf-8';
      if (ext === '.webm') contentType = 'video/webm';
      if (ext === '.mp4') contentType = 'video/mp4';

      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
  } catch (err) {
    logger.error('http_request_unhandled_error', 'Unhandled error in HTTP router', { url: req.url, method: req.method, error: err?.message || String(err) });
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
    }
    if (!res.writableEnded) {
      res.end(JSON.stringify({ success: false, error: 'Internal server error' }));
    }
  }
});

// Slow clients cannot hold sockets open indefinitely. keepAliveTimeout stays below headersTimeout, as Node requires.
server.headersTimeout = 20_000;
server.requestTimeout = 60_000;
server.keepAliveTimeout = 5_000;

let merchantScheduleRunInProgress = false;
async function processDueMerchantSchedules() {
  if (merchantScheduleRunInProgress || !db.getDueMerchantSchedules) return;
  merchantScheduleRunInProgress = true;
  try {
    const dueSchedules = db.getDueMerchantSchedules(new Date());
    for (const schedule of dueSchedules) {
      try {
        const quote = await fareQuoteProvider.getFareQuote(schedule.pickupLat, schedule.pickupLng, schedule.dropLat, schedule.dropLng, { vehicleId: schedule.vehicleType || 'v_ace' });
        if (!quote.success || !quote.selectedEstimate) throw new Error(quote.error || 'No fare quote is available for this scheduled vehicle.');
        const estimate = quote.selectedEstimate;
        const result = db.createBatchBookings(schedule.merchantId, [{
          merchantName: (db.getMerchants(schedule.merchantId) || [])[0]?.businessName,
          pickupAddress: schedule.pickupAddress,
          pickupLat: schedule.pickupLat,
          pickupLng: schedule.pickupLng,
          dropAddress: schedule.dropAddress,
          dropLat: schedule.dropLat,
          dropLng: schedule.dropLng,
          vehicleId: estimate.vehicleId,
          vehicleName: estimate.vehicleName,
          fare: estimate.totalFare,
          fareBreakdown: estimate.fareBreakdown,
          distanceKm: quote.distanceKm,
          durationMin: quote.durationMin,
          goodsCategory: schedule.itemDescription || 'Scheduled Commercial Goods',
          businessOrderId: `SCHED-${schedule.id}-${schedule.dueDate}`,
          poReference: schedule.id
        }], { scheduleId: schedule.id, runDate: schedule.dueDate });
        if (!result.success) throw new Error(result.error || 'The scheduled shipment could not be created.');
        const trip = result.trips[0];
        const dispatch = await dispatchService.findAndOfferDriver(trip.id);
        logger.info('merchant_schedule_executed', `Scheduled shipment ${trip.id} created from schedule ${schedule.id}`, { scheduleId: schedule.id, orderId: trip.id, dispatchStarted: Boolean(dispatch?.success) });
      } catch (error) {
        logger.error('merchant_schedule_failed', `Scheduled run ${schedule.id} failed: ${error.message}`, { scheduleId: schedule.id, dueDate: schedule.dueDate });
      }
    }
  } catch (error) {
    logger.error('merchant_schedule_poll_failed', error.message || 'Could not poll merchant schedules.');
  } finally {
    merchantScheduleRunInProgress = false;
  }
}

// An order nobody accepted within the dispatch window is cancelled with a clear reason, and a wallet payment returned,
// instead of leaving the customer on "Finding driver" indefinitely.
const NO_DRIVER_REASON = 'No driver was available nearby. Your booking was cancelled and any payment returned. Please try booking again.';
async function cancelOrdersWithNoDriver() {
  const expired = ordersWithNoDriverFound(db.getTrips ? db.getTrips() : [], Date.now(), dispatchService.activeOffers);
  for (const trip of expired) {
    const result = await tripCancellationService.cancelByStaff(trip.id, { operator: { id: 'SYSTEM', role: 'SYSTEM' }, reason: NO_DRIVER_REASON, source: 'NO_DRIVER_FOUND' });
    logger.info('dispatch_no_driver_cancelled', `Order ${trip.id} cancelled: no driver accepted in time`, { orderId: trip.id, cancelled: Boolean(result && result.success) });
  }
}

// Customer bookings for a later slot are held in CREATED; send each one to drivers once its dispatch time arrives.
let customerScheduleRunInProgress = false;
async function processDueCustomerSchedules() {
  if (customerScheduleRunInProgress) return;
  customerScheduleRunInProgress = true;
  try {
    const due = dueScheduledTrips(db.getTrips ? db.getTrips() : [], new Date());
    for (const trip of due) {
      try {
        const dispatch = await dispatchService.findAndOfferDriver(trip.id);
        logger.info('customer_schedule_dispatched', `Scheduled booking ${trip.id} sent to drivers`, { orderId: trip.id, scheduledFor: trip.scheduledFor, matched: Boolean(dispatch && dispatch.success) });
      } catch (error) {
        logger.error('customer_schedule_dispatch_failed', `Scheduled booking ${trip.id} could not be dispatched: ${error.message}`, { orderId: trip.id });
      }
    }
  } catch (error) {
    logger.error('customer_schedule_poll_failed', error.message || 'Could not poll scheduled bookings.');
  } finally {
    customerScheduleRunInProgress = false;
  }
}

const ENABLE_CLUSTER = process.env.ENABLE_CLUSTER === 'true';
if (ENABLE_CLUSTER) {
  // Each worker keeps its own in-memory state, so workers would diverge. Refuse until state is shared.
  throw new Error('ENABLE_CLUSTER=true is not supported: state is per process and would diverge across workers.');
}

// Keep serving when a single request or background task fails; log it for triage.
process.on('unhandledRejection', (reason) => {
  logger.error('unhandled_rejection', 'Unhandled promise rejection', { message: reason && reason.message ? reason.message : String(reason) });
});
process.on('uncaughtException', (error) => {
  logger.error('uncaught_exception', 'Uncaught exception', { message: error.message, stack: error.stack });
});

// The external Redis client is lazy: commands issued before connect() queue forever. Connect it up
// front so rate limiting and locks respond, and refuse to start in production if Redis is down.
const redisReady = redisRateLimiter.redis.connect().then((ok) => {
  if (!ok && process.env.NODE_ENV === 'production') throw new Error('Redis is unreachable; refusing to start without rate limiting.');
  return ok;
});

// -------------------------------------------------------------
// Real-Time WebSocket Server Gateway
// -------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const requestUrl = new URL(req.url, 'http://localhost');
  const pathname = requestUrl.pathname;

  // Only upgrade on /ws or /socket.io paths
  if (pathname !== '/ws' && pathname !== '/socket.io' && !pathname.startsWith('/socket.io/')) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  // Extract auth token from query params or Authorization header
  const token = requestUrl.searchParams.get('token') || authService.extractToken(req);
  if (!token) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  const user = authService.verifyToken(token);
  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, user, token);
  });
});

wss.on('connection', (ws, req, user, token) => {
  const clientId = websocketService.registerClient(ws, user.role, user.id, user.role, token);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message.toString());
      if (data.action === 'join' && data.room) {
        const joinRes = websocketService.joinRoom(clientId, data.room);
        ws.send(JSON.stringify({ event: 'room_joined', room: data.room, success: joinRes.success, error: joinRes.error }));
      } else if (data.action === 'leave' && data.room) {
        websocketService.leaveRoom(clientId, data.room);
        ws.send(JSON.stringify({ event: 'room_left', room: data.room, success: true }));
      } else if (data.action === 'ping') {
        const client = websocketService.clients.get(clientId);
        if (client) client.lastPingMs = Date.now();
        ws.send(JSON.stringify({ event: 'pong', timestamp: new Date().toISOString() }));
      }
    } catch (_) {}
  });

  ws.on('close', () => {
    websocketService.unregisterClient(clientId);
  });

  ws.on('error', () => {
    websocketService.unregisterClient(clientId);
  });

  ws.send(JSON.stringify({
    event: 'connected',
    clientId,
    user: { id: user.id, role: user.role, name: user.name },
    timestamp: new Date().toISOString()
  }));
});

Promise.all([db.initPersistence(), redisReady]).then(() => server.listen(PORT, HOST, () => {
    console.log(`VAAYU server ${process.pid} running on http://localhost:${PORT} (Hyderabad and custom locations)`);
    const runSchedules = () => { processDueMerchantSchedules(); processDueCustomerSchedules(); };
    const scheduleTimer = setInterval(runSchedules, 30_000);
    scheduleTimer.unref();
    const initialSchedulePoll = setTimeout(runSchedules, 5_000);
    initialSchedulePoll.unref();
    // Orders booked while no driver was free get matched once one comes online.
    let retryRunning = false;
    const retryTimer = setInterval(async () => {
      if (retryRunning) return;
      retryRunning = true;
      try { await cancelOrdersWithNoDriver(); } catch (error) { logger.error('dispatch_no_driver_cancel_failed', error.message || 'No-driver cancellation failed.'); }
      try { await dispatchService.retryWaitingOrders(); } catch (error) { logger.error('dispatch_retry_poll_failed', error.message || 'Dispatch retry failed.'); }
      finally { retryRunning = false; }
    }, 10_000);
    retryTimer.unref();
    // Drivers who stopped part-way through joining are reminded once each at 1, 3 and 7 days.
    const reminderTimer = setInterval(() => { try { driverOnboarding.runReminders(); } catch (error) { logger.error('driver_reminders_failed', error.message || 'Driver reminders failed.'); } }, 60 * 60 * 1000);
    reminderTimer.unref();
  })).catch((error) => {
    // pg reports connection failures as AggregateError, whose own message is empty.
    const causes = Array.isArray(error.errors) ? error.errors.map((e) => e.message).join('; ') : '';
    console.error('[VAAYU] Persistence failed to start; refusing to serve:', error.message || causes || error.code || 'unknown error');
    process.exit(1);
  });

  const shutdown = (signal) => {
    console.log(`[VAAYU] ${signal} received; flushing data before exit.`);
    server.close(() => {
      db.shutdownPersistence().then(() => process.exit(0), (error) => {
        console.error('[VAAYU] Shutdown flush failed:', error.message);
        process.exit(1);
      });
    });
  };
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
