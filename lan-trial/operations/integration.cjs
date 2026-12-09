// Destructive actions in this test are confined to a new, private, external fixture directory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, createHash } = require('node:crypto');
const mysql = require('mysql2/promise');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const executable = path.resolve(process.argv[2] || '.lan-trial/mysql-8.4.13-winx64/bin/mysqld.exe');
  const base = path.resolve(process.argv[3] || (process.platform === 'win32' ? path.join(process.env.SystemRoot, 'Temp') : os.tmpdir()));
  const state = path.join(base, 'p2-' + randomUUID().slice(0, 8));
  assert(!fs.existsSync(state));
  process.env.GIAOBAN_DATA_DIR = state;
  process.env.GIAOBAN_PROFILE = 'operations';
  const trial = require('./config.cjs');
  const { processLock } = require('./process-lock.cjs');
  const { createBackup, restoreBackup } = require('./backup.cjs');
  const evidence = { state, tests: [] };
  let daemon;
  let tail = '';
  function run(args, options = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
      let output = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output = (output + bytes).slice(-8192); });
      child.once('error', reject);
      child.once('exit', code => code === 0 ? resolve(output) : reject(new Error(output || `exit ${code}`)));
    });
  }
  async function wait(predicate, label, timeout = 60000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) { if (await predicate()) return; if (daemon?.exitCode != null) throw new Error('Watchdog exited: ' + tail); await delay(100); }
    throw new Error('Timed out: ' + label + '\n' + tail);
  }
  function health() {
    return new Promise(resolve => {
      const req = http.get('http://127.0.0.1:3019/api/health', { agent: false, timeout: 6000 }, res => { res.resume(); resolve(res.statusCode); });
      req.on('timeout', () => req.destroy()); req.on('error', () => resolve(0));
    });
  }
  function status() { try { return JSON.parse(fs.readFileSync(path.join(state, 'status.json'), 'utf8')); } catch { return {}; } }
  async function start() {
    daemon = spawn(process.execPath, [path.join(__dirname, 'run.cjs'), 'start', '127.0.0.1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [daemon.stdout, daemon.stderr]) stream.on('data', bytes => { tail = (tail + bytes).slice(-8192); });
    await wait(async () => status().webPid && status().mysqlPid && await health() === 200, 'watchdog readiness');
  }
  async function stop() {
    if (!daemon || daemon.exitCode !== null) { daemon = null; return; }
    const exited = once(daemon, 'exit');
    await run([path.join(__dirname, 'run.cjs'), 'stop']);
    await exited; daemon = null;
  }
  const record = name => { evidence.tests.push(name); console.log('PASS:', name); };
  try {
    for (const port of [3019, 33319, 33320, 33321, 33322]) { const probe = await processLock(port); await new Promise(resolve => probe.close(resolve)); }
    console.log('Initializing a new external fixture:', state);
    await run([path.join(__dirname, 'run.cjs'), 'init', executable]);
    await new Promise((resolve, reject) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'Setup-OfficeHttps.ps1'),
        '-LanIp', '192.168.254.240', '-DataDirectory', state], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = ''; child.stderr.on('data', bytes => { output += bytes; }); child.stdout.resume();
      child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error(output)));
    });
    await start(); record('actual App/MySQL health 200 with external data');
    const first = status();
    await assert.rejects(run([path.join(__dirname, 'run.cjs'), 'start', '127.0.0.1']), /GIAOBAN_ALREADY_RUNNING/);
    assert.equal(status().watchdogPid, first.watchdogPid); record('duplicate watchdog rejected without replacing running processes');
    process.kill(first.webPid);
    await wait(async () => status().webPid && status().webPid !== first.webPid && await health() === 200, 'web crash recovery');
    record('Node crash automatically recovered');
    const beforeMysql = status();
    process.kill(beforeMysql.mysqlPid);
    await wait(async () => await health() === 503, 'health 503 while DB is down', 15000);
    record('actual health 503 while MySQL is stopped');
    await wait(async () => status().mysqlPid && status().mysqlPid !== beforeMysql.mysqlPid && await health() === 200, 'MySQL crash recovery');
    assert.equal(status().webPid, beforeMysql.webPid); record('MySQL crash recovered; existing web process remained alive');

    const config = trial.readConfig();
    const db = await mysql.createConnection(trial.settings(config));
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVK0AAAAASUVORK5CYII=';
    let reportId;
    try {
      const [report] = await db.execute("INSERT INTO reports (department_code, report_date, doctor_name, report_data, status) VALUES ('noi', '2026-12-09', 'SYNTHETIC', ?, 'submitted')", ['{"snapshot":"before"}']);
      reportId = report.insertId;
      await db.execute('INSERT INTO transfer_cases (report_id, patient_name, images) VALUES (?, ?, ?)', [reportId, 'SYNTHETIC ONLY', JSON.stringify([{ url: image }])]);
      await db.query('CREATE TABLE hot_backup_probe (id INT AUTO_INCREMENT PRIMARY KEY, value INT) ENGINE=InnoDB');
      const password = Buffer.from('synthetic-fixture-password-2026');
      const publicHash = createHash('sha256').update(fs.readFileSync(path.join(state, 'giao-ban-lan-ca.cer'))).digest('hex');
      const pid = status().mysqlPid;
      let writing = true, writes = 0, healthyReads = 0;
      const concurrent = (async () => { while (writing) { await db.execute('INSERT INTO hot_backup_probe (value) VALUES (?)', [writes]); writes++; assert.equal(await health(), 200); healthyReads++; await delay(50); } })();
      let backup;
      try { backup = await createBackup(path.join(state, 'backups'), password); }
      finally { writing = false; await concurrent; }
      assert(writes > 0 && healthyReads > 0); assert.equal(status().mysqlPid, pid);
      evidence.concurrentWritesDuringBackup = writes;
      record('encrypted hot backup completed with concurrent writes/health 200 and unchanged MySQL PID');
      await db.execute('UPDATE reports SET report_data = ? WHERE id = ?', ['{"snapshot":"after"}', reportId]);
      await db.end();
      await stop();
      await assert.rejects(restoreBackup(backup, executable, Buffer.from('wrong-password-synthetic')));
      record('wrong backup password rejected before changing active data');
      const previous = await restoreBackup(backup, executable, password);
      assert(fs.existsSync(path.join(previous, 'mysql-data', 'auto.cnf')));
      assert.equal(createHash('sha256').update(fs.readFileSync(path.join(state, 'giao-ban-lan-ca.cer'))).digest('hex'), publicHash);
      await start();
      const restored = await mysql.createConnection(trial.settings(trial.readConfig()));
      try {
        const [[row]] = await restored.execute('SELECT CAST(report_data AS CHAR) AS data FROM reports WHERE id = ?', [reportId]);
        assert.equal(JSON.parse(row.data).snapshot, 'before');
        const [[clinical]] = await restored.execute('SELECT images FROM transfer_cases WHERE report_id = ?', [reportId]);
        assert.equal(JSON.parse(clinical.images)[0].url, image);
      } finally { await restored.end(); }
      record('hot backup restored original report, exact attachment, CA/private HTTPS material; previous data preserved');

      const app = require('express')();
      const pool = mysql.createPool(trial.settings(trial.readConfig()));
      app.get('/api/health', require('../../server/src/controllers/healthController').healthcheck(pool));
      const server = require('./run.cjs').createHttpsWeb({ pfx: fs.readFileSync(path.join(state, 'office-tls/server.pfx')),
        passphrase: fs.readFileSync(path.join(state, 'office-tls/passphrase.txt'), 'utf8').trim() }, 'giaoban-ttytbinhlong.local', app).listen(0, '127.0.0.1');
      await once(server, 'listening');
      try {
        const address = Object.values(os.networkInterfaces()).flat().find(item => item.family === 'IPv4' && !item.internal &&
          /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(item.address));
        assert(address, 'HTTPS renewal integration needs a local private IPv4 interface.');
        await require('./run.cjs').renewHttps(address.address, [server]);
        assert.equal(createHash('sha256').update(fs.readFileSync(path.join(state, 'giao-ban-lan-ca.cer'))).digest('hex'), publicHash);
        const code = await new Promise((resolve, reject) => {
          https.get({ host: '127.0.0.1', servername: 'giaoban-ttytbinhlong.local', port: server.address().port, path: '/api/health',
            ca: new (require('node:crypto').X509Certificate)(fs.readFileSync(path.join(state, 'giao-ban-lan-ca.cer'))).toString(), agent: false, headers: { Host: 'giaoban-ttytbinhlong.local' } }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject);
        });
        assert.equal(code, 200);
      } finally { await new Promise(resolve => server.close(resolve)); await pool.end(); }
      record('restored HTTPS key works with the original public CA without importing any Windows certificate store');
      record('HTTPS leaf renewal reloads the live server and preserves the original CA');
      password.fill(0);
    } finally { await db.end().catch(() => {}); }
  } finally {
    await stop();
    if (fs.existsSync(state)) fs.writeFileSync(path.join(state, 'integration-result.json'), JSON.stringify(evidence, null, 2));
  }
  console.log('PASS: production integration fixture stopped cleanly. Evidence:', path.join(state, 'integration-result.json'));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
