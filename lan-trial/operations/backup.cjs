const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const mysql = require('mysql2/promise');
const trial = require('./config.cjs');
const { processLock } = require('./process-lock.cjs');
const { initialize, startMysql, stop, privateDirectory } = require('./run.cjs');
const { createLog } = require('./rotating-log.cjs');
const cryptoFile = fs.existsSync(path.join(__dirname, '../backup-crypto.cjs')) ? '../backup-crypto.cjs' : './backup-crypto.cjs';
const { encrypt, decrypt } = require(cryptoFile);
const tlsFiles = ['office-tls/server.pfx', 'office-tls/ca.pfx', 'office-tls/passphrase.txt',
  'office-tls/hostname.txt', 'giao-ban-lan-ca.cer', 'giao-ban-lan.mobileconfig'];
const metadata = ['config.json', ...tlsFiles];
const restoreNames = ['mysql-data', 'config.json', 'initialized', 'office-tls', 'giao-ban-lan-ca.cer', 'giao-ban-lan.mobileconfig', 'service.json'];

async function run(executable, args, options = {}) {
  const { input, output, ...spawnOptions } = options;
  const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...spawnOptions });
  let error = '';
  child.stderr.on('data', bytes => { error = (error + bytes).slice(-4096); });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`Backup tool exited ${code}: ${error}`)));
  });
  const streams = [];
  if (output) streams.push(pipeline(child.stdout, fs.createWriteStream(output, { flags: 'wx' })));
  else child.stdout.resume();
  if (input) streams.push(pipeline(fs.createReadStream(input), child.stdin));
  const deadline = setTimeout(() => child.kill(), 2 * 3600000);
  try { await Promise.all([exited, ...streams]); }
  catch (reason) { child.kill(); await exited.catch(() => {}); throw reason; }
  finally { clearTimeout(deadline); }
}

const archive = (action, source, target) => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
  path.join(__dirname, 'archive.ps1'), '-Action', action, '-Source', source, '-Target', target]);

async function hash(filename) {
  const digest = createHash('sha256');
  for await (const bytes of fs.createReadStream(filename)) digest.update(bytes);
  return digest.digest('hex');
}

function stage(kind) {
  const directory = path.join(trial.state, 'work', `${kind}-${randomUUID()}`);
  privateDirectory(directory);
  return directory;
}

function removeStage(directory) {
  const resolved = path.resolve(directory);
  if (path.dirname(resolved) !== path.join(trial.state, 'work') || !/^(backup|restore)-[a-f0-9-]{36}$/.test(path.basename(resolved)) ||
      fs.lstatSync(resolved).isSymbolicLink()) throw new Error('Invalid backup staging directory.');
  fs.rmSync(resolved, { recursive: true });
}

function defaults(directory, config, databaseReady = true) {
  const filename = path.join(directory, 'mysql-client.cnf');
  fs.writeFileSync(filename, `[client]\nuser=root\npassword=${databaseReady ? config.rootPassword : ''}\nhost=127.0.0.1\nport=${trial.port}\nprotocol=tcp\ndefault-character-set=utf8mb4\n`, { flag: 'wx' });
  return filename;
}

async function retain(destination, days = 30, now = Date.now()) {
  if (!Number.isInteger(days) || days < 1) throw new Error('Invalid backup retention.');
  for (const entry of await fsp.readdir(destination, { withFileTypes: true })) {
    if (!entry.isFile() || !/^GiaoBan-\d{8}-\d{6}-[a-f0-9-]{36}\.giaoban$/.test(entry.name)) continue;
    const filename = path.join(destination, entry.name);
    if ((await fsp.stat(filename)).mtimeMs < now - days * 86400000) await fsp.unlink(filename);
  }
}

async function createBackup(destination, password, retention = 30) {
  if (!path.isAbsolute(destination)) throw new Error('Backup destination must be an absolute local or UNC path.');
  const lock = await processLock(33322);
  let work, connection, tempMysql, ddlLocked = false, log;
  try {
    const config = trial.readConfig();
    const workRoot = path.join(trial.state, 'work');
    if (fs.existsSync(workRoot)) {
      for (const entry of fs.readdirSync(workRoot, { withFileTypes: true })) {
        if (entry.isDirectory() && /^backup-[a-f0-9-]{36}$/.test(entry.name)) removeStage(path.join(workRoot, entry.name));
      }
    }
    work = stage('backup');
    log = createLog(path.join(trial.logs, 'backup.log'));
    log.on('error', error => { console.error('Backup log failure:', error.code); });
    log.write(JSON.stringify({ time: new Date().toISOString(), status: 'started' }) + '\n');
    destination = require('./paths.cjs').dataDirectory(destination);
    try {
      connection = await mysql.createConnection(trial.settings(config, true));
    } catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error;
      // Allow manual backups even when the LAN service is currently stopped.
      tempMysql = await startMysql(config, false);
      connection = await mysql.createConnection(trial.settings(config, true));
    }
    await trial.verify(connection);
    const [[{ total }]] = await connection.query("SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' AND ENGINE <> 'InnoDB'", [trial.database]);
    if (Number(total)) throw new Error('Hot backup requires all application tables to use InnoDB.');
    await connection.query({ sql: 'LOCK INSTANCE FOR BACKUP', timeout: 5000 });
    ddlLocked = true;
    const payload = path.join(work, 'payload'); fs.mkdirSync(payload);
    const hasTls = tlsFiles.every(file => fs.existsSync(path.join(trial.state, file)));
    const files = ['config.json', ...(hasTls ? tlsFiles : []), ...(fs.existsSync(path.join(trial.state, 'service.json')) ? ['service.json'] : [])];
    const hashes = {};
    for (const file of files) {
      const source = path.join(trial.state, file);
      if (!fs.existsSync(source) || fs.lstatSync(source).isSymbolicLink()) throw new Error('Missing or invalid recovery material: ' + file);
      hashes[file] = await hash(source);
      const target = path.join(payload, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target);
      if (await hash(target) !== hashes[file]) throw new Error('Recovery material changed while copying.');
    }
    if (hasTls) await archive('validate-tls', payload, '');
    const ini = defaults(work, config);
    await run(path.join(path.dirname(config.executable), 'mysqldump.exe'), [`--defaults-extra-file=${ini}`,
      '--single-transaction', '--quick', '--skip-lock-tables', '--routines', '--events', '--triggers', '--hex-blob',
      '--no-tablespaces', '--set-gtid-purged=OFF', '--databases', trial.database], { output: path.join(payload, 'database.sql') });
    for (const file of files) if (await hash(path.join(trial.state, file)) !== hashes[file]) throw new Error('Recovery material changed during the snapshot; retry backup.');
    await connection.query('UNLOCK INSTANCE'); ddlLocked = false;
    hashes['database.sql'] = await hash(path.join(payload, 'database.sql'));
    fs.writeFileSync(path.join(payload, 'manifest.json'), JSON.stringify({ format: 2, method: 'mysqldump-single-transaction',
      database: trial.database, hasTls, createdAt: new Date().toISOString(), hashes }, null, 2));
    const zip = path.join(work, 'payload.zip'); await archive('create', payload, zip);
    await fsp.mkdir(destination, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const output = path.join(destination, `GiaoBan-${stamp}-${randomUUID()}.giaoban`);
    await encrypt(zip, output, password);
    await retain(destination, retention);
    fs.writeFileSync(path.join(trial.state, 'backup-status.json'), JSON.stringify({ status: 'success', time: new Date().toISOString(), file: output }));
    log.write(JSON.stringify({ time: new Date().toISOString(), status: 'success', file: output }) + '\n');
    return output;
  } catch (error) {
    if (log) log.write(JSON.stringify({ time: new Date().toISOString(), status: 'failed', error: error.message }) + '\n');
    fs.writeFileSync(path.join(trial.state, 'backup-status.json'), JSON.stringify({ status: 'failed', time: new Date().toISOString(), error: error.message }));
    throw error;
  } finally {
    if (connection) { try { if (ddlLocked) await connection.query('UNLOCK INSTANCE'); } finally { await connection.end(); } }
    if (tempMysql) { try { await stop(trial.readConfig()); } catch { tempMysql.child.kill(); } finally { await tempMysql.exited; } }
    if (log) await new Promise(resolve => log.end(resolve));
    if (work) removeStage(work);
    await new Promise(resolve => lock.close(resolve));
  }
}

async function restoreWorker(executable, payload) {
  const sourceConfig = JSON.parse(fs.readFileSync(path.join(payload, 'config.json'), 'utf8'));
  if (sourceConfig.database !== trial.database || sourceConfig.host !== trial.host || sourceConfig.port !== trial.port ||
      sourceConfig.user !== 'restore_ops_app' || !['password', 'rootPassword', 'jwtSecret'].every(key => /^[a-f0-9]{64}$/.test(sourceConfig[key]))) throw new Error('Invalid backup database configuration.');
  const isLegacyV1 = fs.existsSync(path.join(payload, 'backup.json')) && !fs.existsSync(path.join(payload, 'manifest.json'));
  let config, database;
  if (isLegacyV1) {
    const version = execFileSync(executable, ['--no-defaults', '--version'], { encoding: 'utf8', windowsHide: true });
    if (!/8\.4\.\d+.*MySQL Community Server/.test(version)) throw new Error('Local MySQL must be 8.4 Community Server.');
    privateDirectory(trial.state);
    config = { ...sourceConfig, executable, jwtSecret: randomBytes(32).toString('hex') };
    fs.writeFileSync(trial.configFile, JSON.stringify(config, null, 2), { flag: 'wx' });
    fs.cpSync(path.join(payload, 'mysql-data'), trial.data, { recursive: true, errorOnExist: true });
    database = await startMysql(config, false);
  } else {
    config = initialize(executable, { ...sourceConfig, jwtSecret: randomBytes(32).toString('hex') });
    database = await startMysql(config, true);
  }
  try {
    if (!isLegacyV1) {
      const admin = await mysql.createConnection({ ...trial.settings(config, true), password: '' });
      try {
        await trial.verify(admin);
        await admin.query("ALTER USER 'root'@'localhost' IDENTIFIED BY ?", [config.rootPassword]);
        await admin.query("CREATE USER 'restore_ops_app'@'127.0.0.1' IDENTIFIED BY ?", [config.password]);
        await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`${trial.database}\`.* TO 'restore_ops_app'@'127.0.0.1'`);
      } finally { await admin.end(); }
      const ini = defaults(trial.state, config);
      try {
        await run(path.join(path.dirname(executable), 'mysql.exe'), [`--defaults-extra-file=${ini}`, '--binary-mode=1'],
          { input: path.join(payload, 'database.sql'), stdio: ['pipe', 'pipe', 'pipe'] });
      } finally { fs.unlinkSync(ini); }
    }
    const check = await mysql.createConnection(trial.settings(config));
    try {
      await trial.verify(check);
      const [cols] = await check.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'", [trial.database]);
      const colNames = new Set(cols.map(row => row.COLUMN_NAME));
      const adminWhere = ["role = 'admin'", ...(colNames.has('status') ? ["(status IS NULL OR status = 'active')"] : []), ...(colNames.has('deleted_at') ? ['deleted_at IS NULL'] : [])].join(' AND ');
      const [[{ total }]] = await check.query(`SELECT COUNT(*) AS total FROM users WHERE ${adminWhere}`);
      if (!Number(total)) throw new Error('Restored database has no active administrator.');
      for (const table of ['reports', 'transfer_cases', 'surgery_cases', 'death_cases', 'critical_cases', 'custom_form_submissions']) await check.query('SELECT 1 FROM ?? LIMIT 1', [table]);
    } finally { await check.end(); }
    const hasTls = tlsFiles.every(file => fs.existsSync(path.join(payload, file)));
    if (hasTls) {
      for (const file of tlsFiles) {
        const target = path.join(trial.state, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(path.join(payload, file), target);
      }
      require('node:tls').createSecureContext({ pfx: fs.readFileSync(path.join(trial.state, 'office-tls/server.pfx')),
        passphrase: fs.readFileSync(path.join(trial.state, 'office-tls/passphrase.txt'), 'utf8').trim() });
      await archive('validate-tls', trial.state, '');
    }
    if (fs.existsSync(path.join(payload, 'service.json'))) fs.copyFileSync(path.join(payload, 'service.json'), path.join(trial.state, 'service.json'));
    fs.writeFileSync(path.join(trial.state, 'initialized'), 'ready\n');
  } finally { await stop(config); await database.exited; }
}

async function restoreBackup(filename, executable, password) {
  privateDirectory(trial.state);
  const lock = await processLock(33320);
  let work;
  try {
    // Verify no orphan database/web is using the production ports before touching any active data.
    for (const port of [trial.port, 33321, trial.webPort]) { const probe = await processLock(port); await new Promise(resolve => probe.close(resolve)); }
    work = stage('restore');
    const zip = path.join(work, 'payload.zip'); await decrypt(filename, zip, password);
    const payload = path.join(work, 'payload'); fs.mkdirSync(payload); await archive('extract', zip, payload);
    const hasManifest = fs.existsSync(path.join(payload, 'manifest.json'));
    const hasLegacy = fs.existsSync(path.join(payload, 'backup.json')) && !hasManifest;
    if (hasManifest) {
      const manifest = JSON.parse(fs.readFileSync(path.join(payload, 'manifest.json'), 'utf8'));
      const requiredFiles = manifest.hasTls === false ? ['config.json', 'database.sql'] : [...metadata, 'database.sql'];
      if (manifest.format !== 2 || manifest.database !== trial.database || !manifest.hashes ||
          !requiredFiles.every(file => /^[a-f0-9]{64}$/.test(manifest.hashes[file]))) throw new Error('Invalid or incomplete hot backup.');
      for (const [file, digest] of Object.entries(manifest.hashes)) {
        if (![...metadata, 'database.sql', 'service.json'].includes(file) || await hash(path.join(payload, file)) !== digest) throw new Error('Backup hash mismatch.');
      }
    } else if (hasLegacy) {
      const legacy = JSON.parse(fs.readFileSync(path.join(payload, 'backup.json'), 'utf8'));
      if (legacy.format !== 1 || legacy.database !== trial.database || !fs.existsSync(path.join(payload, 'config.json')) ||
          !fs.existsSync(path.join(payload, 'mysql-data', 'auto.cnf'))) throw new Error('Invalid or incomplete legacy backup.');
    } else {
      throw new Error('Unrecognized backup archive format.');
    }
    const candidate = path.join(work, 'candidate');
    await run(process.execPath, [__filename, 'restore-worker', executable, payload], { env: { ...process.env, GIAOBAN_DATA_DIR: candidate } });
    const previous = path.join(trial.state, 'recovery-before-' + randomUUID()); privateDirectory(previous);
    const swapNames = restoreNames.filter(name => fs.existsSync(path.join(candidate, name)));
    const moves = [];
    try {
      for (const name of swapNames) {
        const active = path.join(trial.state, name);
        if (fs.existsSync(active)) { const target = path.join(previous, name); fs.renameSync(active, target); moves.push([active, target]); }
      }
      for (const name of swapNames) {
        const source = path.join(candidate, name);
        const target = path.join(trial.state, name);
        fs.renameSync(source, target);
        moves.push([source, target]);
      }
    } catch (error) {
      for (const [source, target] of moves.reverse()) fs.renameSync(target, source);
      throw error;
    }
    return previous;
  } finally {
    if (work) removeStage(work);
    await new Promise(resolve => lock.close(resolve));
  }
}

async function passwordInput() {
  const chunks = []; let length = 0;
  for await (const chunk of process.stdin) { length += chunk.length; if (length > 4096) throw new Error('Password input too large.'); chunks.push(chunk); }
  const value = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
  if (value.length < 12 || value.length > 256) throw new Error('Backup password must contain 12–256 characters.');
  return Buffer.from(value, 'utf8');
}

async function main() {
  process.env.GIAOBAN_PROFILE = 'operations';
  const [action, argument, extra] = process.argv.slice(2);
  if (action === 'restore-worker') return restoreWorker(argument, extra);
  const password = action === 'create' && extra ? execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(__dirname, 'archive.ps1'), '-Action', 'read-secret', '-Source', extra], { windowsHide: true }) : await passwordInput();
  try {
    if (action === 'create') console.log(await createBackup(path.resolve(argument || trial.backups), password));
    else if (action === 'restore') console.log('Previous data preserved:', await restoreBackup(path.resolve(argument), path.resolve(extra), password));
    else throw new Error('Use create <destination> [DPAPI password file] or restore <backup> <mysqld.exe>.');
  } finally { password.fill(0); }
}

module.exports = { createBackup, restoreBackup, retain, metadata };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
