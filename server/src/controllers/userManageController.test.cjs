const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./userManageController');
const realRequire = createRequire(source);

async function submit(body, sourceName = 'core', found = true) {
  const calls = [];
  const lookup = [];
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
    module,
    require: name => {
      if (name === '../config/db') return { query: async (...args) => { calls.push(args); return [{ affectedRows: 1 }]; } };
      if (name === './authController') return { findLogin: async username => {
        lookup.push(username);
        return found ? { source: sourceName, account: { id: 19 } } : null;
      } };
      return realRequire(name);
    },
  });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await module.exports.requestPasswordReset({ body }, res, error => { throw error; });
  return { res, calls, lookup };
}

test('requires a usable Zalo contact before creating a password reset request', async () => {
  for (const zaloPhone of [undefined, null, [], 900000001, '', 'abc', '0900', "0900000001'; DROP TABLE users;--", '0'.repeat(40)]) {
    const { res, calls, lookup } = await submit({ username: 'synthetic.account', zaloPhone });
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
    assert.equal(lookup.length, 0);
  }
  assert.equal((await submit({ username: '', zaloPhone: '0900000001' })).res.statusCode, 400);
});

test('keeps the requested account and stores a normalized Zalo number for both account sources', async () => {
  for (const sourceName of ['core', 'system']) {
    for (const phone of ['0900000001', '0900 000 001', '+84 900 000 001', '84900000001']) {
      const { res, calls, lookup } = await submit({ username: ' synthetic.account ', zaloPhone: phone }, sourceName);
      assert.equal(res.statusCode, 200);
      assert.equal(lookup[0], 'synthetic.account');
      assert.equal(calls.length, 1);
      const [sql, params] = calls[0];
      assert.deepEqual(Array.from(params), [sourceName === 'core' ? 'users' : 'system_users', '0900000001', 19]);
      assert(sql.includes('reset_zalo_phone = ?'));
      assert(!/\bphone\s*=/.test(sql), 'Request contact must not replace the account profile phone.');
      assert.equal(res.body.success, true);
      assert(!JSON.stringify(res.body).includes('0900000001'), 'Public response should not expose contact data.');
    }
  }
});

test('a missing account cannot create a reset request', async () => {
  const { res, calls } = await submit({ username: 'missing.account', zaloPhone: '0900000001' }, 'core', false);
  assert.equal(res.statusCode, 404);
  assert.equal(calls.length, 0);
});
