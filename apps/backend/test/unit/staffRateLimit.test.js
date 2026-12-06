'use strict';
const test = require('node:test');
const assert = require('node:assert');
// Hermetic: a developer's .env (OTP console / QA limits) must not change the production limits under test.
process.env.NODE_ENV = 'test';
process.env.VAAYU_OTP_CONSOLE = 'false';
const RedisRateLimiterModule = require('../../src/services/redisRateLimiter');
const RedisRateLimiter = RedisRateLimiterModule.RedisRateLimiter || RedisRateLimiterModule;

function limiterWithoutRedis() {
  const fake = { isConnected: () => false, eval: async () => { throw new Error('down'); }, evalsha: async () => { throw new Error('down'); } };
  return new RedisRateLimiter(fake);
}

test('a staff account gets 300/min on general routes; a customer keeps 60', async () => {
  const rl = limiterWithoutRedis();
  const staff = await rl.checkRateLimit({ user: { id: 'a1', role: 'ADMIN' }, headers: {}, socket: {} }, null, 'default');
  const cust = await rl.checkRateLimit({ user: { id: 'c1', role: 'CUSTOMER' }, headers: {}, socket: {} }, null, 'default');
  assert.strictEqual(staff.limit, 300);
  assert.strictEqual(cust.limit, 60);
  const login = await rl.checkRateLimit({ user: { id: 'a1', role: 'ADMIN' }, headers: {}, socket: {} }, null, 'auth:admin-login');
  assert.strictEqual(login.limit, 5);
});

test('the staff quota applies before the route sets req.user (signed-in token only)', async () => {
  const rl = limiterWithoutRedis();
  rl.setUserResolver(req => (req.headers.authorization === 'Bearer good-admin' ? { id: 'adm_1', role: 'ADMIN' } : null));
  const admin = await rl.checkRateLimit({ headers: { authorization: 'Bearer good-admin' }, socket: {} }, null, 'default');
  assert.strictEqual(admin.limit, 300);
  const forged = await rl.checkRateLimit({ headers: { authorization: 'Bearer made-up' }, socket: { remoteAddress: '1.2.3.4' } }, null, 'default');
  assert.strictEqual(forged.limit, 60);
});
