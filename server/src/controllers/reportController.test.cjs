const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./reportController');
const realRequire = createRequire(source);

test('06: deleting reports never borrows another connection and always releases on success, lock and error', async () => {
  for (const mode of ['success', 'locked', 'error', 'acquire-error', 'forbidden']) {
    let acquired = 0, released = 0, committed = 0, rolledBack = 0, error;
    const statements = [];
    const connection = {
      beginTransaction: async () => {},
      execute: async sql => {
        statements.push(sql);
        if (mode === 'error') throw new Error('synthetic DB failure');
        return [/^SELECT/.test(sql) ? [{ id: 1, is_locked: mode === 'locked' ? 1 : 0 }] : { affectedRows: 1 }];
      },
      commit: async () => { committed++; }, rollback: async () => { rolledBack++; }, release: () => { released++; }
    };
    const pool = {
      getConnection: async () => { acquired++; if (mode === 'acquire-error') throw new Error('no connection'); return connection; },
      query: async () => { throw new Error('must not borrow another pool connection'); }
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), { module, require: name => name === '../config/db' ? pool : realRequire(name) });
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; } };
    await module.exports.deleteReport({ params: { departmentCode: mode === 'forbidden' ? 'nhi' : 'noi', date: '2026-12-09' }, user: { role: 'department', departmentCode: 'noi' } }, res, value => { error = value; });
    assert.equal(acquired, mode === 'forbidden' ? 0 : 1);
    assert.equal(released, ['forbidden', 'acquire-error'].includes(mode) ? 0 : 1);
    assert.equal(committed, mode === 'success' ? 1 : 0);
    assert.equal(rolledBack, ['locked', 'error'].includes(mode) ? 1 : 0);
    assert.equal(Boolean(error), ['error', 'acquire-error'].includes(mode));
    assert(!statements.some(sql => /OPTIMIZE|ANALYZE/.test(sql)));
  }
});
