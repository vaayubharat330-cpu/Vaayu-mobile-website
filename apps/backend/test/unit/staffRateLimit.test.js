'use strict';
const test = require('node:test');
const assert = require('node:assert');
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
