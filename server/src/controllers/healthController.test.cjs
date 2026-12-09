const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { test } = require('node:test');
const { healthcheck } = require('./healthController');

test('GET /api/health returns 200 for SELECT 1 and 503 when MySQL is unavailable', async t => {
  let alive = true, queries = 0;
  const app = express();
  app.get('/api/health', healthcheck({ query: async options => {
    assert.equal(options.sql, 'SELECT 1'); assert.equal(options.timeout, 2000); queries++;
    if (!alive) throw Object.assign(new Error('synthetic DB down'), { code: 'ECONNREFUSED' });
  } }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/api/health`;
  const healthy = await fetch(url); assert.equal(healthy.status, 200); assert.equal(healthy.headers.get('cache-control'), 'no-store');
  assert.equal((await healthy.json()).database, 'up');
  alive = false;
  const down = await fetch(url); assert.equal(down.status, 503); assert.equal((await down.json()).database, 'unavailable');
  assert.equal(queries, 2);
});
