const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createLog } = require('./rotating-log.cjs');
const { processLock } = require('./process-lock.cjs');
const { retryDelay, lanAddress } = require('./watchdog.cjs');
const { retain } = require('./backup.cjs');
const { dataDirectory, root } = require('./paths.cjs');

test('production data directory rejects repository/build locations and accepts independent storage', () => {
  assert.throws(() => dataDirectory(path.join(root, 'build', 'data')));
  assert.throws(() => dataDirectory('relative-folder'));
  assert.equal(dataDirectory(path.join(os.tmpdir(), 'giaoban-independent')), path.join(os.tmpdir(), 'giaoban-independent'));
});

test('watchdog recognizes Windows hyphenated MAC addresses after a LAN IP change', t => {
  const readFile = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (filename, ...args) => String(filename).endsWith('service.json')
    ? JSON.stringify({ mac: 'AA-BB-CC-DD-EE-FF', ip: '192.168.1.9' }) : readFile(filename, ...args));
  t.mock.method(os, 'networkInterfaces', () => ({ Ethernet: [{ family: 'IPv4', internal: false, mac: 'aa:bb:cc:dd:ee:ff', address: '192.168.1.10' }] }));
  assert.equal(lanAddress(), '192.168.1.10');
  t.mock.method(os, 'networkInterfaces', () => ({}));
  assert.throws(() => lanAddress(), /configured LAN interface/);
});

test('rotation caps each log at its byte limit, retains at most 14 files, and accepts oversized chunks', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'giaoban-logs-'));
  t.after(() => { assert(path.dirname(directory) === os.tmpdir()); fs.rmSync(directory, { recursive: true }); });
  const filename = path.join(directory, 'web.log');
  const output = createLog(filename, { maxBytes: 32, files: 14 });
  output.end(Buffer.alloc(32 * 25 + 7, 'a')); await once(output, 'finish');
  const files = fs.readdirSync(directory);
  assert.equal(files.length, 14);
  assert(files.every(name => fs.statSync(path.join(directory, name)).size <= 32));
  assert.equal(fs.statSync(filename).size, 7);
});

test('process lock rejects duplicates across processes and allows a clean restart', async () => {
  const first = await processLock(0);
  const port = first.address().port;
  await assert.rejects(processLock(port), { code: 'GIAOBAN_ALREADY_RUNNING' });
  await new Promise(resolve => first.close(resolve));
  const again = await processLock(port); await new Promise(resolve => again.close(resolve));
  assert.equal(retryDelay(1), 1000); assert.equal(retryDelay(9), 60000); assert.equal(retryDelay(10), 900000);
});

test('30-day retention removes only old owned backup files after a successful backup', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'giaoban-retention-'));
  t.after(() => { assert(path.dirname(directory) === os.tmpdir()); fs.rmSync(directory, { recursive: true }); });
  const old = `GiaoBan-20260101-230000-${randomUUID()}.giaoban`;
  const recent = `GiaoBan-20261209-230000-${randomUUID()}.giaoban`;
  for (const name of [old, recent, 'other.giaoban']) fs.writeFileSync(path.join(directory, name), 'synthetic');
  const now = Date.now();
  fs.utimesSync(path.join(directory, old), new Date(now - 31 * 86400000), new Date(now - 31 * 86400000));
  await retain(directory, 30, now);
  assert(!fs.existsSync(path.join(directory, old))); assert(fs.existsSync(path.join(directory, recent))); assert(fs.existsSync(path.join(directory, 'other.giaoban')));
});
