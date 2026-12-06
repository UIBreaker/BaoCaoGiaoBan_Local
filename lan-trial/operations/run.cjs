const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const https = require('node:https');
const os = require('node:os');
const { spawn, execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const mysql = require('mysql2/promise');
const trial = require('./config.cjs');

const initialized = path.join(trial.state, 'initialized');
const [command = 'start', argument] = process.argv.slice(2);
const namedHost = process.argv[4];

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

function initialize(executable) {
  assert(executable && path.isAbsolute(executable), 'Supply the absolute path to MySQL 8.4 mysqld.exe.');
  assert.match(execFileSync(executable, ['--no-defaults', '--version'], { encoding: 'utf8' }), /8\.4\.\d+.*MySQL Community Server/);
  fs.mkdirSync(trial.state, { recursive: true });
  assert(!fs.existsSync(trial.data), 'The trial datadir already exists. Use start with the existing trial config.');
  const config = {
    executable,
    host: trial.host,
    port: trial.port,
    database: trial.database,
    user: 'restore_ops_app',
    password: randomBytes(32).toString('hex'),
    rootPassword: randomBytes(32).toString('hex'),
    jwtSecret: randomBytes(32).toString('hex'),
  };
  fs.writeFileSync(trial.configFile, JSON.stringify(config, null, 2), { flag: 'wx' });
  execFileSync(executable, [...mysqlArgs(config), '--initialize-insecure'], { stdio: 'inherit', windowsHide: true });
}

function mysqlArgs(config) {
  return [
    '--no-defaults',
    `--basedir=${path.dirname(path.dirname(config.executable))}`,
    `--datadir=${trial.data}`,
    `--tmpdir=${trial.state}`,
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

async function stop(config) {
  const admin = await mysql.createConnection(trial.settings(config, true));
  try {
    await trial.verify(admin);
    await admin.query('SHUTDOWN');
  } finally {
    await admin.end();
  }
}

async function startMysql(config) {
  const logPath = path.join(trial.state, 'mysql.log');
  const log = fs.createWriteStream(logPath, { flags: 'a' });
  const child = spawn(config.executable, mysqlArgs(config), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => {
    child.once('exit', resolve);
    child.once('error', resolve);
  });
  let output = '';
  let ready = false;
  const readyMessage = new RegExp('ready for connections[^\\r\\n]*port: ' + trial.port + '\\b', 'i');
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => {
      log.write(chunk);
      output = (output + chunk).slice(-8192);
      ready ||= readyMessage.test(output);
    });
  }
  try {
    for (let attempt = 0; attempt < 240 && !ready; attempt++) {
      const result = await Promise.race([exited.then(() => 'exited'), delay(250)]);
      assert.notEqual(result, 'exited', `MySQL did not start. See ${logPath}.`);
    }
    assert(ready && child.exitCode === null, `MySQL readiness not verified. See ${logPath}.`);
    child.once('close', () => log.end());
    return { child, exited };
  } catch (error) {
    if (child.exitCode === null) child.kill();
    log.end();
    throw error;
  }
}

async function main() {
  assert(['init', 'start', 'stop', 'check', 'verify-store'].includes(command), 'Unknown operations command.');
  // Reject inherited connection settings before initializing even an empty datadir.
  trial.rejectOverrides();
  if (command === 'init') initialize(argument);
  const config = trial.readConfig();
  if (command !== 'init') assert(fs.existsSync(initialized), 'Complete trial initialization first.');
  if (command === 'stop') return stop(config);
  if (command === 'check') return trial.enableApp(config);
  const listener = command === 'start' ? webSettings(argument || trial.host) : null;
  if (namedHost) {
    assert(command === 'start' && ['giaoban.ttytbinhlong.internal', 'giaoban-ttytbinhlong.local'].includes(namedHost) && listener.tls,
      'The named endpoint requires the verified LAN HTTPS listener.');
  }

  let pool;
  let web;
  let namedWeb;
  let certificateWeb;
  let mdns;
  let shutdown;
  let mysqlProcess;
  const sockets = new Set();
  const trackSocket = socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  try {
    mysqlProcess = await startMysql(config);
    if (command === 'init') {
      const admin = await mysql.createConnection({ ...trial.settings(config, true), password: '' });
      try {
        await trial.verify(admin);
        await require('../provision.cjs').provision(admin, config);
      } finally {
        await admin.end();
      }
    }

    await trial.enableApp(config);
    if (command === 'verify-store') {
      const connection = await mysql.createConnection(trial.settings(config));
      try {
        await trial.verify(connection);
        const [[admin]] = await connection.query("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
        assert(Number(admin.total) > 0, 'Backup does not contain an administrator.');
        for (const table of ['reports', 'transfer_cases', 'surgery_cases', 'death_cases', 'critical_cases', 'custom_form_submissions']) {
          await connection.query('SELECT 1 FROM ?? LIMIT 1', [table]);
        }
      } finally {
        await connection.end();
      }
      return;
    }
    pool = require('../server/src/config/db');
    await pool.ensureSchema();
    if (command === 'init') {
      await require('../provision.cjs').provisionAccounts(pool);
      fs.writeFileSync(initialized, 'ready\n', { flag: 'wx' });
      return;
    }

    const { ip, authority, tls } = listener;
    assert(fs.existsSync(path.join(trial.root, 'client', 'dist', 'index.html')), 'Build the LAN frontend first.');
    const app = require('../server/src/app');
    if (!tls) {
      web = app.listen(trial.webPort, ip);
    } else {
      web = createHttpsWeb(tls, authority, app).listen(trial.webPort, ip);
    }
    web.on('connection', trackSocket);
    await once(web, 'listening');
    if (listener.tls) {
      const certificates = require('./certificates.cjs');
      certificateWeb = (await certificates.createCertificateServer(ip,
        fs.readFileSync(path.join(trial.root, 'giao-ban-lan-ca.cer')),
        fs.readFileSync(path.join(trial.root, 'giao-ban-lan.mobileconfig')))).listen(certificates.port, ip);
      certificateWeb.on('connection', trackSocket);
      await once(certificateWeb, 'listening');
      console.log('Certificate downloads: ' + certificates.certificateUrl(ip));
    }
    if (namedHost) {
      namedWeb = createHttpsWeb(tls, namedHost, app).listen(443, ip);
      namedWeb.on('connection', trackSocket);
      await once(namedWeb, 'listening');
      if (namedHost === 'giaoban-ttytbinhlong.local') {
        mdns = await require('./mdns.cjs').startMdns(ip);
        fs.writeFileSync(path.join(trial.state, 'mdns-ready-ip.txt'), ip);
      }
      console.log('Use https://' + namedHost + '/');
    }
    if (authority) console.log('Use https://' + authority);
    console.log(`LAN web listening on ${ip}:${trial.webPort}.`);
    const result = await Promise.race([
      new Promise(resolve => {
        shutdown = resolve;
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      }),
      mysqlProcess.exited,
      ...(mdns ? [mdns.failed] : []),
    ]);
    if (result instanceof Error) throw result;
  } finally {
    if (shutdown) {
      process.removeListener('SIGINT', shutdown);
      process.removeListener('SIGTERM', shutdown);
    }
    if (mdns) {
      fs.rmSync(path.join(trial.state, 'mdns-ready-ip.txt'), { force: true });
      await mdns.shutdown();
    }
    await closeWebServers([namedWeb, web, certificateWeb], sockets);
    if (pool) await pool.end();
    if (mysqlProcess && mysqlProcess.child.exitCode === null) {
      try {
        await stop(config);
        await mysqlProcess.exited;
      } catch (error) {
        mysqlProcess.child.kill();
        throw error;
      }
    }
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.code?.startsWith('ER_') ? error.code : error.message);
    process.exitCode = 1;
  });
}

module.exports = main;
