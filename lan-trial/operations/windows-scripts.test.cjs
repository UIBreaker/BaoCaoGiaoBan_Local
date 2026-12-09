const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const quote = value => "'" + value.replaceAll("'", "''") + "'";
const run = script => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop';" + script], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

test('SYSTEM startup and backup task plans use explicit data paths and IgnoreNew without registering tasks', { skip: process.platform !== 'win32' }, () => {
  const startup = path.join(__dirname, 'Install-WindowsService.ps1');
  const backup = path.join(__dirname, 'Install-BackupSchedule.ps1');
  const task = JSON.parse(run(`& ${quote(startup)} -DataDirectory 'C:\\GiaoBan_Plan' -PlanOnly | ConvertTo-Json -Compress`));
  assert.equal(task.UserId, 'SYSTEM'); assert.equal(task.LogonType, 'ServiceAccount'); assert.equal(task.Trigger, 'AtStartup');
  assert.equal(task.MultipleInstances, 'IgnoreNew'); assert.equal(task.ExecutionTimeLimit, 'PT0S');
  assert(task.Arguments.includes('-DataDirectory')); assert(task.Arguments.includes('tools\\node\\node.exe'));
  const daily = JSON.parse(run(`& ${quote(backup)} -DataDirectory 'C:\\GiaoBan_Plan' -Destination '\\\\NAS\\Backup' -At '12:30' -PlanOnly | ConvertTo-Json -Compress`));
  assert.equal(daily.UserId, 'SYSTEM'); assert.equal(daily.At, '12:30'); assert.equal(daily.RetentionDays, 30);
  assert.equal(daily.TimeZone, '+07:00');
  assert.equal(daily.MultipleInstances, 'IgnoreNew'); assert(daily.Arguments.includes('-PasswordFile'));
});

test('PowerShell protects runtime folders and bounds bootstrap/backup job logs', { skip: process.platform !== 'win32' }, t => {
  const build = path.resolve(__dirname, '../../build'); fs.mkdirSync(build, { recursive: true });
  const directory = fs.mkdtempSync(path.join(build, 'acl-log-unit-'));
  t.after(() => { assert.equal(path.dirname(directory), build); fs.rmSync(directory, { recursive: true }); });
  const helper = path.resolve(__dirname, '../operations-paths.ps1');
  const filename = path.join(directory, 'job.log');
  const result = JSON.parse(run(`. ${quote(helper)}; New-OperationsPrivateDirectory ${quote(directory)}; $acl=[IO.DirectoryInfo]::new(${quote(directory)}).GetAccessControl(); 1..16 | ForEach-Object { Add-OperationsLog ${quote(filename)} ('x' * 1048576) }; [pscustomobject]@{Protected=$acl.AreAccessRulesProtected; Rules=@($acl.Access | ForEach-Object {$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value})} | ConvertTo-Json -Compress`));
  assert.equal(result.Protected, true);
  assert(result.Rules.includes('S-1-5-18')); assert(result.Rules.includes('S-1-5-32-544'));
  assert(!result.Rules.includes('S-1-1-0')); assert(result.Rules.length <= 3);
  assert.equal(fs.statSync(filename).size, 6 * 1024 * 1024);
  assert.equal(fs.statSync(filename + '.1').size, 10 * 1024 * 1024);
});

test('manual backup password reaches Node intact in Windows PowerShell 5.1', { skip: process.platform !== 'win32' }, t => {
  const build = path.resolve(__dirname, '../../build'); fs.mkdirSync(build, { recursive: true });
  const directory = fs.mkdtempSync(path.join(build, 'password-unit-'));
  t.after(() => { assert.equal(path.dirname(directory), build); fs.rmSync(directory, { recursive: true }); });
  fs.mkdirSync(path.join(directory, 'lan-trial/operations'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'lan-trial/operations/backup.cjs'), "let value='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>value+=x);process.stdin.on('end',()=>console.log(Buffer.from(value.replace(/\\r?\\n$/, '')).toString('base64')));");
  const password = 'Mật khẩu khôi phục 2026!';
  const script = path.resolve(__dirname, '../backup-operations.ps1');
  const encoded = run(`. ${quote(script)}; Invoke-OperationsBackup ${quote(directory)} 'create' 'unused' '' ${quote(password)}`).trim();
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), password);
});

test('Windows PowerShell creates portable ZIP paths, restores allowed files and rejects traversal', { skip: process.platform !== 'win32' }, t => {
  const build = path.resolve(__dirname, '../../build'); fs.mkdirSync(build, { recursive: true });
  const directory = fs.mkdtempSync(path.join(build, 'archive-unit-'));
  t.after(() => { assert.equal(path.dirname(directory), build); fs.rmSync(directory, { recursive: true }); });
  const source = path.join(directory, 'source'), output = path.join(directory, 'output'), zip = path.join(directory, 'backup.zip');
  fs.mkdirSync(path.join(source, 'office-tls'), { recursive: true });
  fs.writeFileSync(path.join(source, 'office-tls/server.pfx'), 'synthetic-private-material');
  fs.writeFileSync(path.join(source, 'manifest.json'), '{}');
  const archive = path.join(__dirname, 'archive.ps1');
  run(`& ${quote(archive)} -Action create -Source ${quote(source)} -Target ${quote(zip)}`);
  run(`& ${quote(archive)} -Action extract -Source ${quote(zip)} -Target ${quote(output)}`);
  assert.equal(fs.readFileSync(path.join(output, 'office-tls/server.pfx'), 'utf8'), 'synthetic-private-material');
  const bad = path.join(directory, 'bad.zip');
  run(`Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::Open(${quote(bad)},'Create'); try { [void]$zip.CreateEntry('../escaped.txt') } finally {$zip.Dispose()}`);
  assert.throws(() => run(`& ${quote(archive)} -Action extract -Source ${quote(bad)} -Target ${quote(path.join(directory, 'bad-output'))}`));
  assert(!fs.existsSync(path.join(directory, 'escaped.txt')));

  // Legacy Format 1 backup (backup.json + config.json + mysql-data/* with >32 entries) extracts cleanly and still blocks traversal.
  const legacySrc = path.join(directory, 'legacy-src'), legacyOut = path.join(directory, 'legacy-out'), legacyZip = path.join(directory, 'legacy.zip');
  fs.mkdirSync(path.join(legacySrc, 'mysql-data/#innodb_redo'), { recursive: true });
  fs.writeFileSync(path.join(legacySrc, 'backup.json'), '{"format":1,"mysql":"8.4.13","database":"hospital_report_restore_ops"}');
  fs.writeFileSync(path.join(legacySrc, 'config.json'), '{}');
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(legacySrc, `mysql-data/#innodb_redo/#ib_redo${i}`), 'x');
  run(`& ${quote(archive)} -Action create -Source ${quote(legacySrc)} -Target ${quote(legacyZip)}`);
  run(`& ${quote(archive)} -Action extract -Source ${quote(legacyZip)} -Target ${quote(legacyOut)}`);
  assert.equal(fs.readFileSync(path.join(legacyOut, 'mysql-data/#innodb_redo/#ib_redo39'), 'utf8'), 'x');
});
