'use strict';
// Signed-in callers are rate limited per account, not per IP: a phone, the driver app and the
// web portals on one Wi-Fi (or behind one NAT) must not share a single quota.
const test = require('node:test');
const assert = require('node:assert/strict');
const { RedisRateLimiter } = require('../../src/services/redisRateLimiter');

const fakeRedis = { isConnected: () => false };
const req = (token) => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, socket: { remoteAddress: '192.168.1.20' } });
const resolver = (r) => {
  const h = r.headers.authorization || '';
  if (h === 'Bearer good-driver') return { id: 'drv_1', role: 'DRIVER' };
  if (h === 'Bearer good-customer') return { id: 'cust_1', role: 'CUSTOMER' };
  return null;
};

test('an already authenticated request is keyed by its account', () => {
  const limiter = new RedisRateLimiter(fakeRedis);
  assert.equal(limiter.getIdentifier({ ...req(), user: { id: 'cust_9' } }), 'usr_cust_9');
});

test('with a resolver, signed-in callers on one IP get separate keys', () => {
  const limiter = new RedisRateLimiter(fakeRedis);
  limiter.setUserResolver(resolver);
  assert.equal(limiter.getIdentifier(req('good-driver')), 'usr_drv_1');
  assert.equal(limiter.getIdentifier(req('good-customer')), 'usr_cust_1');
});

test('anonymous and invalid-token callers fall back to the IP', () => {
  const limiter = new RedisRateLimiter(fakeRedis);
  limiter.setUserResolver(resolver);
  assert.equal(limiter.getIdentifier(req()), 'ip_192.168.1.20');
  assert.equal(limiter.getIdentifier(req('forged')), 'ip_192.168.1.20');
});

test('a resolver that throws falls back to the IP instead of failing the request', () => {
  const limiter = new RedisRateLimiter(fakeRedis);
  limiter.setUserResolver(() => { throw new Error('boom'); });
  assert.equal(limiter.getIdentifier(req('good-driver')), 'ip_192.168.1.20');
});
