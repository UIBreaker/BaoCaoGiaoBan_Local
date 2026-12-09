const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const mysql = require('mysql2/promise');
const trial = require('./config.cjs');
const { processLock } = require('./process-lock.cjs');
const { createLog } = require('./rotating-log.cjs');
const { startMysql, stop, privateDirectory } = require('./run.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Ten consecutive failures open a 15-minute cooling period; healthy runs reset the counter.
const retryDelay = failures => failures >= 10 ? 15 * 60000 : Math.min(60000, 1000 * 2 ** Math.max(0, failures - 1));
const normalizeMac = value => value.replace(/[:-]/g, '').toLowerCase();

function lanAddress(explicit) {
  if (explicit) return explicit;
  const service = JSON.parse(fs.readFileSync(path.join(trial.state, 'service.json'), 'utf8'));
  const adapters = Object.values(os.networkInterfaces()).flat().filter(Boolean);
  const adapter = adapters.find(item => item.family === 'IPv4' && !item.internal &&
    (service.mac ? normalizeMac(item.mac) === normalizeMac(service.mac) : item.address === service.ip));
  if (!adapter || !/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(adapter.address)) {
    throw new Error('Waiting for the configured LAN interface.');
  }
  return adapter.address;
}

async function verifiedDatabase(config) {
  const connection = await mysql.createConnection(trial.settings(config, true));
  try { await trial.verify(connection); await connection.query({ sql: 'SELECT 1', timeout: 2000 }); }
  finally { await connection.end(); }
}

async function main(explicitIp, explicitName) {
  process.env.GIAOBAN_PROFILE = 'operations';
  let stopping = false, fatal;
  let config;
  const lock = await processLock(33320, (req, res) => {
    if (!config || req.headers.authorization !== 'Bearer ' + config.jwtSecret || req.headers.origin ||
        req.headers.host !== '127.0.0.1:33320') { res.writeHead(403).end(); return; }
    if (req.method === 'POST' && req.url === '/stop') { stopping = true; res.writeHead(202).end(); return; }
    if (req.method === 'GET' && req.url === '/status') {
      res.setHeader('Content-Type', 'application/json');
      res.end(fs.existsSync(statusFile) ? fs.readFileSync(statusFile) : '{}'); return;
    }
    res.writeHead(404).end();
  });
  const statusFile = path.join(trial.state, 'status.json');
  let log, web, database, adopted = false, mysqlRetry = 0, webRetry = 0, mysqlFailures = 0, webFailures = 0;
  let mysqlStarted = 0, webStarted = 0, lastStatus = 0;
  const terminate = () => { stopping = true; };
  const record = (event, details = {}) => log.write(JSON.stringify({ time: new Date().toISOString(), event, ...details }) + '\n');
  try {
    config = trial.readConfig();
    if (!fs.existsSync(path.join(trial.state, 'initialized'))) throw new Error('Complete Setup before starting the watchdog.');
    privateDirectory(trial.state);
    log = createLog(path.join(trial.logs, 'watchdog.log'));
    log.on('error', error => { fatal = error; stopping = true; });
    process.once('SIGINT', terminate); process.once('SIGTERM', terminate);
    record('watchdog-start', { pid: process.pid });
    while (!stopping) {
      const now = Date.now();
      if (!database && !adopted && now >= mysqlRetry) {
        try {
          try { await verifiedDatabase(config); adopted = true; record('adopt-verified-mysql'); }
          catch {
            // A busy database port belongs to someone else unless UUID/datadir verification passed.
            const probe = await processLock(trial.port); await new Promise(resolve => probe.close(resolve));
            database = await startMysql(config);
            const current = database;
            mysqlStarted = Date.now();
            current.exited.then(() => {
              if (database !== current) return;
              database = null;
              mysqlFailures = Date.now() - mysqlStarted >= 60000 ? 1 : mysqlFailures + 1;
              mysqlRetry = Date.now() + retryDelay(mysqlFailures);
              record('mysql-exit', { failures: mysqlFailures, retryAt: new Date(mysqlRetry).toISOString() });
            });
            record('mysql-start', { pid: database.child.pid });
          }
        } catch (error) {
          mysqlRetry = Date.now() + retryDelay(++mysqlFailures);
          record('mysql-start-failed', { code: error.code || error.message, retryAt: new Date(mysqlRetry).toISOString() });
        }
      }
      if (adopted && now - lastStatus >= 2000) {
        try { await verifiedDatabase(config); }
        catch { adopted = false; mysqlRetry = Date.now() + retryDelay(++mysqlFailures); }
      }
      if (!web && (database || adopted) && now >= webRetry) {
        try {
          const ip = lanAddress(explicitIp);
          const name = explicitName || (ip === '127.0.0.1' ? undefined : 'giaoban-ttytbinhlong.local');
          if (ip !== '127.0.0.1') {
            execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
              path.join(__dirname, 'Setup-OfficeHttps.ps1'), '-LanIp', ip, '-DataDirectory', trial.state, '-Renew'],
            { windowsHide: true, stdio: 'pipe', timeout: 60000 });
          }
          web = spawn(process.execPath, [path.join(__dirname, 'run.cjs'), 'web', ip, ...(name ? [name] : [])], {
            cwd: trial.root, env: { ...process.env, GIAOBAN_WEB_CHILD: '1' }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
          });
          const current = web;
          webStarted = Date.now();
          for (const [stream, filename] of [[web.stdout, 'web.log'], [web.stderr, 'error.log']]) {
            const sink = createLog(path.join(trial.logs, filename));
            sink.on('error', error => { fatal = error; stopping = true; });
            stream.pipe(sink); // End each log sink when its corresponding child stream closes.
          }
          web.stdin.on('error', () => {});
          web.once('error', error => record('web-spawn-error', { code: error.code }));
          web.once('exit', () => {
            if (web !== current) return;
            web = null;
            webFailures = Date.now() - webStarted >= 60000 ? 1 : webFailures + 1;
            webRetry = Date.now() + retryDelay(webFailures);
            record('web-exit', { failures: webFailures, retryAt: new Date(webRetry).toISOString() });
          });
          record('web-start', { pid: web.pid, ip });
        } catch (error) {
          webRetry = Date.now() + retryDelay(++webFailures);
          record('web-start-failed', { code: error.code || error.message, retryAt: new Date(webRetry).toISOString() });
        }
      }
      if (now - lastStatus >= 2000) {
        const status = { watchdogPid: process.pid, webPid: web?.pid || null,
          mysqlPid: database?.child.pid || (adopted && fs.existsSync(path.join(trial.state, 'mysql.pid')) ? Number(fs.readFileSync(path.join(trial.state, 'mysql.pid'), 'utf8')) : null),
          mysqlFailures, webFailures, mysqlRetry, webRetry, checkedAt: new Date().toISOString() };
        fs.writeFileSync(statusFile + '.tmp', JSON.stringify(status));
        fs.renameSync(statusFile + '.tmp', statusFile);
        lastStatus = now;
      }
      await delay(250);
    }
  } finally {
    process.removeListener('SIGINT', terminate); process.removeListener('SIGTERM', terminate);
    if (web) {
      const current = web;
      const exited = new Promise(resolve => current.once('exit', resolve));
      current.stdin.end();
      const deadline = setTimeout(() => current.kill(), 20000);
      try { await exited; } finally { clearTimeout(deadline); }
    }
    if (config && (database || adopted)) {
      try { await stop(config); if (database) await database.exited; }
      catch (error) { if (database) database.child.kill(); if (!fatal) fatal = error; }
    }
    fs.rmSync(statusFile, { force: true });
    if (log) { if (!log.destroyed) record('watchdog-stop'); await new Promise(resolve => log.end(resolve)); }
    await new Promise(resolve => { lock.close(resolve); lock.closeAllConnections(); });
  }
  if (fatal) throw fatal;
}

async function control(command) {
  const config = trial.readConfig();
  const result = await new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: 33320, path: '/' + command,
      method: command === 'stop' ? 'POST' : 'GET', agent: false,
      headers: { Authorization: 'Bearer ' + config.jwtSecret }, timeout: 5000 }, response => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => response.statusCode < 300 ? resolve(Buffer.concat(chunks).toString()) : reject(new Error('Watchdog control denied.')));
    });
    request.on('timeout', () => request.destroy(new Error('Watchdog control timeout.')));
    request.on('error', reject); request.end();
  });
  if (command === 'status') console.log(result);
  else {
    for (let i = 0; i < 160; i++) {
      try { const probe = await processLock(33320); await new Promise(resolve => probe.close(resolve)); return; }
      catch { await delay(250); }
    }
    throw new Error('Watchdog shutdown deadline exceeded. Check logs before restarting.');
  }
}

module.exports = { main, control, retryDelay, lanAddress };
if (require.main === module) main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
