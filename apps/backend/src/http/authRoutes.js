// Login OTP routes: send a code, verify it, and create or find the account.
// Branch logic is moved unchanged from server_production.js. Dependencies come from createAuthRoutes().
// The rate-limit gate is applied inside each handler through enforceAuthRateLimit, as before.

function validateFleetRegistration(data) {
  const company = String(data.companyName || '').trim();
  const size = Number(data.fleetSize);
  if (company.length < 2) return 'Enter your fleet or company name.';
  if (!Number.isInteger(size) || size < 1 || size > 500) return 'Enter how many vehicles your fleet has (1 to 500).';
  return null;
}

// A business or fleet that staff did not approve is blocked; its owner is told why.
function rejectionMessage(kind, record) {
  if (!record || String(record.verificationStatus || '').toUpperCase() !== 'REJECTED') return null;
  return `Your ${kind} was not approved${record.reviewNote ? `: ${record.reviewNote}` : '.'}`;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Sign-in accepts a mobile number or the email on the account. This finds the account's mobile number
// from whichever one was typed; sign-up still needs both. Returns null when no account matches.
function resolveLoginPhone(db, data) {
  const typed = String(data.phone || data.identifier || data.email || '').trim();
  if (!typed) return null;
  if (!typed.includes('@')) {
    const digits = typed.replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : null;
  }
  if (!EMAIL_SHAPE.test(typed)) return null;
  const wanted = typed.toLowerCase();
  const sameEmail = (record) => String((record && record.email) || '').trim().toLowerCase() === wanted;
  const pools = [
    (db.getDb && db.getDb().users) || [],
    (db.getFleetOwners ? db.getFleetOwners() : []),
    (db.getMerchants ? db.getMerchants() : []),
  ];
  // The same email can sit on more than one account (for example a customer and a driver). Prefer the
  // account whose role matches the app signing in, so the driver app finds the driver, not the customer.
  const wantedRole = String(data.appType || '').toUpperCase();
  const hasPhone = (r) => String((r && r.phone) || '').replace(/\D/g, '').length >= 10;
  const matches = [];
  for (const pool of pools) matches.push(...(pool || []).filter((r) => sameEmail(r) && hasPhone(r)));
  const hit = (wantedRole && matches.find((r) => String(r.role || '').toUpperCase() === wantedRole)) || matches[0];
  return hit ? String(hit.phone).replace(/\D/g, '').slice(-10) : null;
}

function createAuthRoutes({ db, otpChallenges, OtpError, authService, logger, parseJsonBody, enforceAuthRateLimit }) {
  return async function handleAuthRoute(req, res, { pathname, parsedUrl }) {
    let handled = false;
    const end = (...args) => {
      handled = true;
      res.end(...args);
      return true;
    };
    if (pathname === '/api/auth/send-otp' && req.method === 'POST') {
      if (!await enforceAuthRateLimit(req, res, 'auth:otp:send')) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
  
        const { isSignUp, name } = data;
        const typedEmail = !isSignUp && String(data.phone || data.identifier || '').includes('@');
        const resolved = isSignUp ? null : resolveLoginPhone(db, data);
        const phone = isSignUp ? data.phone : (resolved || data.phone);

        if (typedEmail && !resolved) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'No account uses that email. Check it, or sign in with your mobile number.' }));
        }
        if (!phone || String(phone).replace(/\D/g, '').length < 10) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: isSignUp ? 'Please enter a valid 10-digit mobile number.' : 'Please enter your mobile number or the email on your account.' }));
        }
        if (isSignUp && (!name || name.trim().length < 2)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'Please enter your full name.' }));
        }
  
        const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
  
        if (isSignUp) {
          const existingUser = db.getUserByPhone(cleanPhone, 'CUSTOMER');
          if (existingUser) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return end(JSON.stringify({
              success: false,
              error: 'Mobile number is already registered. Please click Login instead.'
            }));
          }
        }
  
        const appType = ['CUSTOMER', 'MERCHANT', 'DRIVER', 'FLEET_OWNER'].includes(String(data.appType || '').toUpperCase())
          ? String(data.appType).toUpperCase()
          : 'CUSTOMER';
        otpChallenges.send({ phone: cleanPhone, appType, purpose: 'LOGIN', ip: req.socket.remoteAddress, email: data.email || null }).then((challenge) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({
            success: true,
            message: `OTP sent to ${challenge.maskedEmail || challenge.maskedPhone}`,
            challengeId: challenge.challengeId,
            channel: challenge.channel,
            maskedPhone: challenge.maskedPhone,
            maskedEmail: challenge.maskedEmail || null,
            expiresAt: challenge.expiresAt,
            resendAfterSeconds: challenge.resendAfterSeconds,
          }));
        }).catch(error => {
          if (error instanceof OtpError) {
            const headers = { 'Content-Type': 'application/json' };
            if (error.extra && error.extra.retryAfterSeconds) headers['Retry-After'] = String(error.extra.retryAfterSeconds);
            res.writeHead(error.status, headers);
            return end(JSON.stringify({ success: false, error: error.message, code: error.code }));
          }
          logger.error('otp_delivery_failed', 'OTP delivery failed', { message: error.message });
          res.writeHead(503, { 'Content-Type': 'application/json' });
          end(JSON.stringify({ success: false, error: 'OTP delivery is temporarily unavailable.' }));
        });
      });
      return true;
    }
  
    // 3. VERIFY OTP & LOGIN / SIGNUP ENDPOINT
    if (pathname === '/api/auth/verify-otp' && req.method === 'POST') {
      if (!await enforceAuthRateLimit(req, res, 'auth:otp:verify')) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
  
        const { otp, isSignUp, name, email, city } = data;
        const phone = isSignUp ? data.phone : (resolveLoginPhone(db, data) || data.phone);
  
        if (!phone || String(phone).replace(/\D/g, '').length < 10 || !/^\d{6}$/.test(String(otp || ''))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'Please enter the 6-digit verification code.' }));
        }
  
        const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
        let verifiedChallenge;
        try {
          verifiedChallenge = otpChallenges.verify({ phone: cleanPhone, code: otp });
        } catch (error) {
          if (!(error instanceof OtpError)) throw error;
          res.writeHead(error.status, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: error.message, code: error.code, ...(error.extra || {}) }));
        }
  
        const challengeApp = String(verifiedChallenge.app || verifiedChallenge.appType || data.appType || 'CUSTOMER').toUpperCase();
        const matchingMerchants = (db.getMerchants ? db.getMerchants(null, cleanPhone) : [])
          .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
        const matchingFleetOwner = (db.getFleetOwners ? db.getFleetOwners() : []).find(owner =>
          String(owner.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone
        );
        let user = null;
        if (challengeApp === 'MERCHANT' && matchingMerchants[0]) {
          user = { id: matchingMerchants[0].id, phone: matchingMerchants[0].phone, name: matchingMerchants[0].contactName || matchingMerchants[0].businessName, role: 'MERCHANT' };
        } else if (challengeApp === 'FLEET_OWNER' && matchingFleetOwner) {
          user = { id: matchingFleetOwner.userId || matchingFleetOwner.id, phone: matchingFleetOwner.phone, name: matchingFleetOwner.ownerName || matchingFleetOwner.companyName, role: 'FLEET_OWNER' };
        } else if (challengeApp === 'DRIVER') {
          user = db.getUserByPhone(cleanPhone, 'DRIVER');
          if (!user && matchingFleetOwner) {
            // One driver app: a fleet owner who does not drive signs in here and gets only My Fleet.
            user = { id: matchingFleetOwner.userId || matchingFleetOwner.id, phone: matchingFleetOwner.phone, name: matchingFleetOwner.ownerName || matchingFleetOwner.companyName, role: 'FLEET_OWNER' };
          }
        } else if (challengeApp === 'CUSTOMER') {
          user = db.getUserByPhone(cleanPhone, 'CUSTOMER');
          if (!user && matchingMerchants[0]) {
            // One customer app: a business owner signs in here too and gets a personal profile on the same number.
            user = { id: `usr_cust_${Date.now()}`, phone: `+91 ${cleanPhone}`, name: matchingMerchants[0].contactName || 'Customer', email: null, city: matchingMerchants[0].city || 'Hyderabad', role: 'CUSTOMER', createdAt: new Date().toISOString() };
            db.createUser(user);
          }
        } else {
          user = matchingMerchants[0]
            ? { id: matchingMerchants[0].id, phone: matchingMerchants[0].phone, name: matchingMerchants[0].contactName || matchingMerchants[0].businessName, role: 'MERCHANT' }
            : (matchingFleetOwner
              ? { id: matchingFleetOwner.userId || matchingFleetOwner.id, phone: matchingFleetOwner.phone, name: matchingFleetOwner.ownerName || matchingFleetOwner.companyName, role: 'FLEET_OWNER' }
              : (db.getUserByPhone(cleanPhone, 'CUSTOMER') || db.getUserByPhone(cleanPhone, 'DRIVER')));
        }
  
        if (user && ['FLEET_OWNER', 'MERCHANT'].includes(user.role)) {
          const blocked = user.role === 'FLEET_OWNER' ? rejectionMessage('fleet', matchingFleetOwner) : rejectionMessage('business', matchingMerchants[0]);
          if (blocked) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            return end(JSON.stringify({ success: false, code: 'PROFILE_REJECTED', error: blocked }));
          }
        }

        if (!user && isSignUp && challengeApp === 'FLEET_OWNER') {
          const fleetError = validateFleetRegistration(data);
          if (fleetError) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return end(JSON.stringify({ success: false, error: fleetError }));
          }
          const owner = db.createFleetOwner({ companyName: data.companyName, ownerName: data.name, phone: `+91 ${cleanPhone}`, city: data.city, fleetSize: Number(data.fleetSize) });
          user = { id: owner.userId, phone: owner.phone, name: owner.ownerName || owner.companyName, role: 'FLEET_OWNER' };
        }

        if (!user && challengeApp === 'DRIVER') {
          // Drivers join through the application (/api/driver/register) and an admin's approval, never by a
          // sign-in code alone. Without this a "sign up" in the driver app quietly made a customer account.
          const application = (db.getDb().driver_applications || [])
            .filter(a => a.phone === cleanPhone)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
          const waiting = application && application.status === 'PENDING';
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({
            success: false,
            code: waiting ? 'DRIVER_APPLICATION_PENDING' : 'DRIVER_NOT_REGISTERED',
            error: waiting
              ? 'Your driver application is waiting for approval. You can sign in once it is approved.'
              : 'There is no driver account for this number yet. Apply to drive with VAAYU first.'
          }));
        }

        if (!user && !isSignUp) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'Account not found. Please register first.' }));
        }
  
        if (!user) {
          user = {
            id: `usr_cust_${Date.now()}`,
            phone: `+91 ${cleanPhone}`,
            name: name ? name.trim() : 'Customer',
            email: email || null,
            city: city || 'Hyderabad',
            role: 'CUSTOMER',
            createdAt: new Date().toISOString()
          };
          db.createUser(user);
        }
  
        if (['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR', 'SUPPORT_AGENT'].includes(user.role)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'Administrator accounts must authenticate through the configured admin login.' }));
        }
  
        otpChallenges.recordSignIn(verifiedChallenge.challengeId, user.role);
        const token = authService.generateToken(user);
        const driverProfile = user.role === 'DRIVER'
          ? (db.getDrivers() || []).find(profile => profile.userId === user.id || profile.id === user.id)
          : null;
  
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return end(JSON.stringify({
          success: true,
          message: 'OTP verified successfully!',
          user,
          ...(driverProfile ? { driverProfileId: driverProfile.id } : {}),
          token
        }));
      });
      return true;
    }

    // 5. PROFILES: one app per side of VAAYU. The customer app holds a personal and a business profile; the driver
    // app holds a driver and a fleet-owner profile. Both belong to the phone number verified at sign-in (it is in
    // the token), so switching needs no second OTP and can only reach profiles registered to that same number.
    const APP_OF_ROLE = { CUSTOMER: 'CUSTOMER', MERCHANT: 'CUSTOMER', DRIVER: 'DRIVER', FLEET_OWNER: 'DRIVER' };
    const last10 = (value) => String(value || '').replace(/\D/g, '').slice(-10);
    const profilesFor = (phone10) => {
      const personal = db.getUserByPhone ? db.getUserByPhone(phone10, 'CUSTOMER') : null;
      const merchant = (db.getMerchants ? db.getMerchants(null, phone10) : [])
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
      const driver = db.getUserByPhone ? db.getUserByPhone(phone10, 'DRIVER') : null;
      const fleetOwner = (db.getFleetOwners ? db.getFleetOwners() : []).find(o => last10(o.phone) === phone10) || null;
      return { personal, merchant, driver, fleetOwner };
    };
    const describeProfiles = (app, found) => app === 'CUSTOMER'
      ? [
        { profile: 'PERSONAL', role: 'CUSTOMER', available: true, name: found.personal ? found.personal.name : null },
        { profile: 'BUSINESS', role: 'MERCHANT', available: Boolean(found.merchant), name: found.merchant ? found.merchant.businessName || found.merchant.contactName : null, status: found.merchant ? found.merchant.verificationStatus || 'PENDING_REVIEW' : null, reviewNote: found.merchant ? found.merchant.reviewNote || null : null },
      ]
      : [
        { profile: 'DRIVER', role: 'DRIVER', available: Boolean(found.driver), name: found.driver ? found.driver.name : null },
        { profile: 'FLEET', role: 'FLEET_OWNER', available: Boolean(found.fleetOwner), name: found.fleetOwner ? found.fleetOwner.companyName || found.fleetOwner.ownerName : null, status: found.fleetOwner ? found.fleetOwner.verificationStatus || 'PENDING_REVIEW' : null, reviewNote: found.fleetOwner ? found.fleetOwner.reviewNote || null : null },
      ];
    const readSession = (req) => {
      const payload = authService.verifyToken ? authService.verifyToken(authService.extractToken(req)) : null;
      if (!payload || !payload.id || !APP_OF_ROLE[payload.role]) return null;
      const phone10 = last10(payload.phone);
      return phone10.length === 10 ? { payload, phone10, app: APP_OF_ROLE[payload.role] } : null;
    };

    if (pathname === '/api/auth/register-fleet' && req.method === 'POST') {
      if (!await enforceAuthRateLimit(req, res, 'auth:register-fleet')) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body || '{}');
        if (!data) return;
        const session = readSession(req);
        if (!session || session.payload.role !== 'DRIVER') { res.writeHead(401, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: 'Sign in to the driver app first.' })); }
        const found = profilesFor(session.phone10);
        if (found.fleetOwner) { res.writeHead(409, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: 'A fleet is already registered to this phone number.' })); }
        const fleetError = validateFleetRegistration(data);
        if (fleetError) { res.writeHead(400, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: fleetError })); }
        const owner = db.createFleetOwner({ companyName: data.companyName, ownerName: session.payload.name, phone: `+91 ${session.phone10}`, city: data.city || session.payload.city, fleetSize: Number(data.fleetSize), driverUserId: session.payload.id });
        const token = authService.generateToken({ id: owner.userId, phone: owner.phone, name: owner.ownerName || owner.companyName, role: 'FLEET_OWNER', city: owner.city });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return end(JSON.stringify({ success: true, fleetOwner: owner, token }));
      });
      return true;
    }

    if (pathname === '/api/auth/profiles' && req.method === 'GET') {
      const session = readSession(req);
      if (!session) { res.writeHead(401, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: 'Please sign in again.' })); }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return end(JSON.stringify({ success: true, app: session.app, current: session.payload.role, profiles: describeProfiles(session.app, profilesFor(session.phone10)) }));
    }

    if (pathname === '/api/auth/switch-profile' && req.method === 'POST') {
      if (!await enforceAuthRateLimit(req, res, 'auth:switch-profile')) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body || '{}');
        if (!data) return;
        const session = readSession(req);
        if (!session) { res.writeHead(401, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: 'Please sign in again.' })); }
        const target = String(data.profile || '').toUpperCase();
        const allowed = session.app === 'CUSTOMER' ? ['PERSONAL', 'BUSINESS'] : ['DRIVER', 'FLEET'];
        if (!allowed.includes(target)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return end(JSON.stringify({ success: false, error: `profile must be one of ${allowed.join(', ')}.` })); }
        const found = profilesFor(session.phone10);
        let user = null;
        if (target === 'PERSONAL') {
          user = found.personal;
          if (!user) {
            // A business owner opening their personal side for the first time: same verified number, new personal profile.
            const owner = found.merchant;
            user = { id: `usr_cust_${Date.now()}`, phone: `+91 ${session.phone10}`, name: (owner && owner.contactName) || session.payload.name || 'Customer', email: null, city: session.payload.city || 'Hyderabad', role: 'CUSTOMER', createdAt: new Date().toISOString() };
            db.createUser(user);
          }
        } else if (target === 'BUSINESS' && rejectionMessage('business', found.merchant)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, code: 'PROFILE_REJECTED', error: rejectionMessage('business', found.merchant) }));
        } else if (target === 'FLEET' && rejectionMessage('fleet', found.fleetOwner)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, code: 'PROFILE_REJECTED', error: rejectionMessage('fleet', found.fleetOwner) }));
        } else if (target === 'BUSINESS' && found.merchant) {
          const m = found.merchant;
          user = { id: m.id, phone: m.phone, name: m.contactName || m.businessName, role: 'MERCHANT', merchantId: m.id, city: m.city || session.payload.city };
        } else if (target === 'DRIVER' && found.driver) {
          user = found.driver;
        } else if (target === 'FLEET' && found.fleetOwner) {
          const o = found.fleetOwner;
          user = { id: o.userId || o.id, phone: o.phone, name: o.ownerName || o.companyName, role: 'FLEET_OWNER', city: o.city || session.payload.city };
        }
        if (!user) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, code: 'PROFILE_NOT_REGISTERED', error: target === 'BUSINESS' ? 'No business is registered to this phone number yet.' : target === 'FLEET' ? 'No fleet is registered to this phone number yet.' : 'No driver account is registered to this phone number.' }));
        }
        if (user.status && ['SUSPENDED', 'BLOCKED', 'DELETED'].includes(String(user.status).toUpperCase())) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: 'This account is not active.' }));
        }
        const token = authService.generateToken(user);
        const driverProfile = user.role === 'DRIVER' ? (db.getDrivers() || []).find(p => p.userId === user.id || p.id === user.id) : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return end(JSON.stringify({ success: true, token, profile: target, user: { id: user.id, name: user.name || null, phone: user.phone || null, role: user.role, city: user.city || null }, ...(driverProfile ? { driverProfileId: driverProfile.id } : {}) }));
      });
      return true;
    }

    // 4. REFRESH: swap a valid (or recently expired, up to 7 days) token for a fresh one.
    // The account is read again, so a removed account or a changed role takes effect.
    if (pathname === '/api/auth/refresh' && req.method === 'POST') {
      if (!await enforceAuthRateLimit(req, res, 'auth:refresh')) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body || '{}');
        if (!data) return;
        const presented = authService.extractToken(req) || (typeof data.token === 'string' ? data.token : null);
        const payload = authService.verifyTokenForRefresh(presented);
        const refuse = (status, message) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          return end(JSON.stringify({ success: false, error: { code: 'REFRESH_REJECTED', message } }));
        };
        if (!payload || !payload.id) return refuse(401, 'Session expired. Please sign in again.');
        if (['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR', 'SUPPORT_AGENT', 'OPS_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN'].includes(payload.role)) {
          return refuse(403, 'Administrator sessions cannot be refreshed here.');
        }
        const store = db.getDb ? db.getDb() : {};
        let user = (store.users || []).find(u => u.id === payload.id);
        if (!user && payload.role === 'MERCHANT') {
          const merchant = (store.merchants || []).find(m => m.id === payload.id);
          if (merchant) user = { id: merchant.id, phone: merchant.phone, name: merchant.contactName || merchant.businessName, role: 'MERCHANT', merchantId: merchant.id };
        }
        if (!user) return refuse(401, 'Account not found. Please sign in again.');
        if (user.status && ['SUSPENDED', 'BLOCKED', 'DELETED'].includes(String(user.status).toUpperCase())) return refuse(403, 'This account is not active.');
        const token = authService.generateToken({ ...user, role: user.role || payload.role });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return end(JSON.stringify({ success: true, token, user: { id: user.id, name: user.name || null, phone: user.phone || null, role: user.role || payload.role, city: user.city || null } }));
      });
      return true;
    }

    return handled;
  };
}

module.exports = { createAuthRoutes };
