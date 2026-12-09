const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const https = require('node:https');
const os = require('node:os');
const { spawn, execFile, execFileSync } = require('node:child_process');
const execute = require('node:util').promisify(execFile);
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const mysql = require('mysql2/promise');
const trial = require('./config.cjs');
const { createLog } = require('./rotating-log.cjs');
const { processLock } = require('./process-lock.cjs');

function createHttpsWeb(tls, authority, app) {
  return https.createServer(tls, (req, res) => {
    if (req.headers.host?.toLowerCase() !== authority ||
        (req.headers.origin && req.headers.origin.toLowerCase() !== 'https://' + authority)) {
      res.writeHead(403).end();
      return;
    }
    app(req, res);
  });
}

async function closeWebServers(servers, sockets) {
  // Browsers can leave a TLS connection open without sending an HTTP request.
  const deadline = setTimeout(() => {
    for (const socket of sockets) socket.destroy();
  }, 5000);
  try {
    await Promise.all(servers.filter(Boolean).map(server => new Promise((resolve, reject) => {
      server.close(error => error && error.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve());
    })));
  } finally {
    clearTimeout(deadline);
  }
}

function webSettings(ip) {
  assert(net.isIPv4(ip) && (ip === trial.host || Object.values(os.networkInterfaces()).flat()
    .some(adapter => !adapter.internal && adapter.address === ip)), 'Supply an IPv4 address on this host.');
  if (ip === trial.host) return { ip };

  const dir = path.join(trial.state, 'office-tls');
  assert(fs.existsSync(path.join(dir, 'hostname.txt')), 'Configure the internal HTTPS certificate before starting the LAN web service.');
  const name = fs.readFileSync(path.join(dir, 'hostname.txt'), 'utf8').trim().toLowerCase();
  const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);
  assert(net.isIP(name) ? name === ip : dnsName, 'The HTTPS name must be a DNS name or the same IPv4 address as the server.');

  return { ip, authority: name + ':' + trial.webPort, tls: {
    pfx: fs.readFileSync(path.join(dir, 'server.pfx')),
    passphrase: fs.readFileSync(path.join(dir, 'passphrase.txt'), 'utf8').trim(),
    minVersion: 'TLSv1.2',
  } };
}

async function renewHttps(ip, servers) {
  await execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(__dirname, 'Setup-OfficeHttps.ps1'), '-LanIp', ip, '-DataDirectory', trial.state, '-Renew'],
  { windowsHide: true, timeout: 60000 });
  const updated = webSettings(ip);
  for (const server of servers.filter(Boolean)) server.setSecureContext(updated.tls);
}

function mysqlArgs(config) {
  return [
    '--no-defaults',
    '--no-monitor',
    `--basedir=${path.dirname(path.dirname(config.executable))}`,
    `--datadir=${trial.data}`,
    `--tmpdir=${trial.state}`,
    `--pid-file=${path.join(trial.state, 'mysql.pid')}`,
    `--bind-address=${trial.host}`,
    `--port=${trial.port}`,
    '--mysqlx=OFF',
    '--skip-log-bin',
    '--persisted-globals-load=OFF',
    '--local-infile=OFF',
    '--max-allowed-packet=64M',
    '--character-set-server=utf8mb4',
    '--collation-server=utf8mb4_unicode_ci',
    '--default-time-zone=+07:00',
    '--console',
  ];
}


function privateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
  if (process.platform === 'win32') {
    const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).match(/S-1-5-[0-9-]+/)?.[0];
    assert(sid, 'Cannot determine Windows identity.');
    execFileSync('icacls.exe', [directory, '/inheritance:r', '/grant:r',
      ...[...new Set([sid, 'S-1-5-18', 'S-1-5-32-544'])].map(id => `*${id}:(OI)(CI)F`)], { windowsHide: true, stdio: 'pipe' });
  }
}

function initialize(executable, credentials) {
  assert(executable && path.isAbsolute(executable), 'Supply an absolute mysqld.exe path.');
  assert.match(execFileSync(executable, ['--no-defaults', '--version'], { encoding: 'utf8', windowsHide: true }), /8\.4\.\d+.*MySQL Community Server/);
  privateDirectory(trial.state);
  assert(!fs.existsSync(trial.data) && !fs.existsSync(trial.configFile), 'Data/config already exists; refusing to initialize over it.');
  const config = { executable, host: trial.host, port: trial.port, database: trial.database, user: 'restore_ops_app',
    password: randomBytes(32).toString('hex'), rootPassword: randomBytes(32).toString('hex'), jwtSecret: randomBytes(32).toString('hex'), ...credentials };
  config.executable = executable;
  fs.writeFileSync(trial.configFile, JSON.stringify(config, null, 2), { flag: 'wx' });
  execFileSync(executable, [...mysqlArgs(config), '--initialize-insecure'], { windowsHide: true, stdio: 'pipe', timeout: 120000 });
  return trial.readConfig();
}

async function stop(config) {
  const admin = await mysql.createConnection(trial.settings(config, true));
  try { await trial.verify(admin); await admin.query({ sql: 'SHUTDOWN', timeout: 10000 }); }
  finally { await admin.end(); }
}

async function startMysql(config, initializing = false) {
  const log = createLog(path.join(trial.logs, 'mysql.log'));
  log.on('error', error => { console.error('MySQL log failed:', error.code); child.kill(); });
  const child = spawn(config.executable, mysqlArgs(config), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => { child.once('exit', (code, signal) => resolve({ code, signal })); child.once('error', resolve); });
  for (const stream of [child.stdout, child.stderr]) stream.pipe(log, { end: false });
  child.once('close', () => log.end());
  try {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('MySQL exited before readiness.');
      let connection;
      try {
        connection = await mysql.createConnection({ ...trial.settings(config, true), ...(initializing ? { password: '' } : {}) });
        await trial.verify(connection);
        return { child, exited };
      } catch (error) {
        if (!['ECONNREFUSED', 'ER_SERVER_SHUTDOWN', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'EHOSTUNREACH'].includes(error.code)) throw error;
        await delay(250);
      }
      finally { if (connection) await connection.end(); }
    }
    throw new Error('MySQL startup timeout. See mysql.log.');
  } catch (error) { child.kill(); await exited; throw error; }
}

async function runWeb(ip, namedHost) {
  assert(process.env.GIAOBAN_WEB_CHILD === '1', 'Start the watchdog instead of a standalone web process.');
  const lock = await processLock(33321);
  const sockets = new Set();
  const track = socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); };
  let pool, web, namedWeb, certificateWeb, mdns, shutdown, renewalTimer, renewing;
  try {
    const listener = webSettings(ip);
    if (namedHost) assert(['giaoban.ttytbinhlong.internal', 'giaoban-ttytbinhlong.local'].includes(namedHost) && listener.tls);
    await trial.enableApp(trial.readConfig());
    pool = require(path.join(trial.root, 'server/src/config/db'));
    await pool.ensureSchema();
    const app = require(path.join(trial.root, 'server/src/app'));
    web = listener.tls ? createHttpsWeb(listener.tls, listener.authority, app).listen(trial.webPort, ip) : app.listen(trial.webPort, ip);
    web.on('connection', track); await once(web, 'listening');
    if (listener.tls) {
      const certificates = require('./certificates.cjs');
      certificateWeb = (await certificates.createCertificateServer(ip,
        fs.readFileSync(path.join(trial.state, 'giao-ban-lan-ca.cer')),
        fs.readFileSync(path.join(trial.state, 'giao-ban-lan.mobileconfig')))).listen(certificates.port, ip);
      certificateWeb.on('connection', track); await once(certificateWeb, 'listening');
    }
    if (namedHost) {
      namedWeb = createHttpsWeb(listener.tls, namedHost, app).listen(443, ip);
      namedWeb.on('connection', track); await once(namedWeb, 'listening');
      if (namedHost === 'giaoban-ttytbinhlong.local') {
        mdns = await require('./mdns.cjs').startMdns(ip);
        fs.writeFileSync(path.join(trial.state, 'mdns-ready-ip.txt'), ip);
      }
    }
    if (listener.tls) {
      // Renew even if a healthy web process runs for longer than a certificate's lifetime.
      // This updates the live TLS context without dropping HTTP requests or restarting MySQL.
      renewalTimer = setInterval(() => {
        if (renewing) return;
        renewing = renewHttps(ip, [web, namedWeb])
          .catch(error => { console.error('HTTPS renewal failed:', error.code || error.message); })
          .finally(() => { renewing = undefined; });
      }, 24 * 3600000);
      renewalTimer.unref();
    }
    console.log(`Web ready: ${ip}:${trial.webPort}`);
    await Promise.race([new Promise(resolve => {
      shutdown = resolve;
      process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
      process.stdin.once('end', shutdown); process.stdin.resume();
    }), ...(mdns ? [mdns.failed.then(error => { throw error; })] : [])]);
  } finally {
    clearInterval(renewalTimer);
    if (renewing) await renewing;
    if (shutdown) { process.removeListener('SIGINT', shutdown); process.removeListener('SIGTERM', shutdown); process.stdin.removeListener('end', shutdown); }
    if (mdns) { await mdns.shutdown(); fs.rmSync(path.join(trial.state, 'mdns-ready-ip.txt'), { force: true }); }
    await closeWebServers([namedWeb, web, certificateWeb], sockets);
    if (pool) await pool.end();
    await new Promise(resolve => lock.close(resolve));
  }
}

async function main() {
  process.env.GIAOBAN_PROFILE = 'operations';
  const [command = 'start', argument, namedHost] = process.argv.slice(2);
  trial.rejectOverrides();
  if (command === 'start') return require('./watchdog.cjs').main(argument, namedHost);
  if (command === 'stop' || command === 'status') return require('./watchdog.cjs').control(command);
  if (command === 'web') return runWeb(argument || trial.host, namedHost);
  if (command === 'check') return trial.enableApp(trial.readConfig());
  assert(command === 'init', 'Use init, start, stop, status or check.');
  const lock = await processLock(33320);
  let mysqlProcess, config;
  try {
    const portGuard = await processLock(trial.port); await new Promise(resolve => portGuard.close(resolve));
    config = initialize(argument);
    mysqlProcess = await startMysql(config, true);
    const admin = await mysql.createConnection({ ...trial.settings(config, true), password: '' });
    try { await trial.verify(admin); await require('./provision.cjs').provision(admin, config); }
    finally { await admin.end(); }
    await trial.enableApp(config);
    const pool = require(path.join(trial.root, 'server/src/config/db'));
    try { await pool.ensureSchema(); await require('./provision.cjs').provisionAccounts(pool); }
    finally { await pool.end(); }
    fs.writeFileSync(path.join(trial.state, 'initialized'), 'ready\n', { flag: 'wx' });
  } finally {
    try {
      if (mysqlProcess && mysqlProcess.child.exitCode === null) {
        try { await stop(config); }
        catch (error) { mysqlProcess.child.kill(); throw error; }
        finally { await mysqlProcess.exited; }
      }
    } finally { await new Promise(resolve => lock.close(resolve)); }
  }
}

module.exports = main;
Object.assign(module.exports, { mysqlArgs, startMysql, stop, initialize, privateDirectory, closeWebServers, createHttpsWeb, renewHttps });
if (require.main === module) main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
