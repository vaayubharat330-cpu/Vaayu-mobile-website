'use strict';
// Closes the shared Redis and Postgres connections that service modules open when they are loaded, once
// every test in the file has finished, so `node --test` can exit instead of waiting on idle sockets.
const { after } = require('node:test');

after(async () => {
  try { await require('../../src/services/redisClient').disconnectAllRedisClients(); } catch (_) {}
  try {
    const db = require('../../src/db/database');
    if (typeof db.shutdownPersistence === 'function') await db.shutdownPersistence();
  } catch (_) {}
});
