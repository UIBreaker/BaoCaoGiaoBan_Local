const assert = require('node:assert/strict');
const { test } = require('node:test');
const { boundedPool } = require('./boundedPool');

test('pool acquire timeout rejects promptly and returns a connection arriving after the deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fulfill, released = 0;
  const pool = boundedPool({ getConnection: () => new Promise(resolve => { fulfill = resolve; }) }, { acquireTimeout: 10 });
  const pending = pool.getConnection();
  const checked = assert.rejects(pending, { code: 'DB_POOL_TIMEOUT' });
  t.mock.timers.tick(10); await checked;
  fulfill({ release: () => released++ }); await Promise.resolve();
  assert.equal(released, 1);
});

test('pool applies query deadlines and destroys timed-out transactions instead of recycling them', async () => {
  let released = 0, destroyed = 0;
  const calls = [];
  const connection = { release: () => released++, destroy: () => destroyed++,
    query: async options => { calls.push(options); if (options.sql === 'SLOW') throw Object.assign(new Error('timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' }); return [[{ ok: 1 }]]; },
    execute: async options => { calls.push(options); return [[]]; } };
  const pool = boundedPool({ getConnection: async () => connection }, { queryTimeout: 15000 });
  await pool.query('SELECT 1');
  assert.equal(released, 1);
  assert.equal(calls[0].timeout, 15000);
  await pool.execute({ sql: 'SELECT 2', timeout: 2000 });
  assert.equal(calls[1].timeout, 2000);
  const held = await pool.getConnection();
  await held.beginTransaction();
  await assert.rejects(held.query('SLOW'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' });
  await held.rollback(); held.release();
  assert.equal(destroyed, 1);
  assert.equal(released, 2);
  assert(!calls.some(call => call.sql === 'ROLLBACK'));
});
