const assert = require('node:assert/strict');
const { test } = require('node:test');

test('12: real Axios cache expires from network fetch, prunes idle entries, and respects session/TTL/invalidation', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 0 });
  let token = 'session-a';
  global.localStorage = { getItem: key => key === 'token' ? token : null };
  const { default: api, clearApiCache } = await import('./api.js');
  let requests = 0;
  api.defaults.adapter = async config => ({ config, status: 200, headers: {}, data: { version: ++requests } });
  const first = await api.get('/ttl');
  t.mock.timers.tick(20000);
  assert.equal((await api.get('/ttl')).data.version, first.data.version);
  t.mock.timers.tick(5000);
  assert.equal((await api.get('/ttl')).data.version, first.data.version + 1, 'cache hit must not renew the original timestamp');

  const deletions = t.mock.method(Map.prototype, 'delete');
  await api.get('/idle-expiration', { cacheTTL: 1000 });
  t.mock.timers.tick(25000);
  assert(deletions.mock.calls.some(call => String(call.arguments[0]).includes('/idle-expiration')), 'idle entry must be removed by the cleanup timer');
  deletions.mock.restore();

  const short = await api.get('/short', { cacheTTL: 1000 });
  t.mock.timers.tick(1000);
  assert.notEqual((await api.get('/short', { cacheTTL: 1000 })).data.version, short.data.version);
  const before = requests;
  await api.get('/no-cache', { useCache: false });
  await api.get('/no-cache', { useCache: false });
  assert.equal(requests, before + 2);
  const zero = requests;
  await api.get('/zero', { cacheTTL: 0 });
  await api.get('/zero', { cacheTTL: 0 });
  assert.equal(requests, zero + 2);

  const a = await api.get('/private');
  token = 'session-b';
  assert.notEqual((await api.get('/private')).data.version, a.data.version, 'another session cannot receive cached patient data');
  const b = await api.get('/private');
  await api.post('/mutation', {});
  assert.notEqual((await api.get('/private')).data.version, b.data.version);
  clearApiCache();
});
