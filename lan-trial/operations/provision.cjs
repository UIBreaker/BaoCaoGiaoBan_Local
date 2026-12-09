const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const trial = require('./config.cjs');
const departments = require(require('node:path').join(trial.root, 'server/src/config/officialDepartments'));

async function provision(admin, config) {
  await admin.query("ALTER USER 'root'@'localhost' IDENTIFIED BY ?", [config.rootPassword]);
  const base = fs.readFileSync(path.join(trial.root, 'database/schema.sql'), 'utf8')
    .replace(/\bhospital_report\b/g, trial.database);
  const extensions = fs.readFileSync(path.join(trial.root, 'lan-trial/schema-extension.sql'), 'utf8');
  for (const sql of [base, extensions]) {
    for (const statement of sql.split(';').map(text => text.trim()).filter(Boolean)) await admin.query(statement);
  }
  // Match the report attributes accepted by the day archive.
  await admin.query('ALTER TABLE reports MODIFY COLUMN nurse_name TEXT NULL');
  for (const table of ['surgery_cases', 'death_cases', 'critical_cases']) {
    await admin.query(`ALTER TABLE ${table} MODIFY address VARCHAR(500), MODIFY admission_time VARCHAR(255)`);
  }
  for (const table of ['surgery_cases', 'death_cases']) {
    await admin.query(`ALTER TABLE ${table} MODIFY reason VARCHAR(500)`);
  }
  await admin.query("CREATE USER 'restore_ops_app'@'127.0.0.1' IDENTIFIED BY ?", [config.password]);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`${trial.database}\`.* TO 'restore_ops_app'@'127.0.0.1'`);
}

async function provisionAccounts(pool) {
  const { ensureArchiveTables } = require(path.join(trial.root, 'server/src/controllers/archiveTrashController'));
  await ensureArchiveTables(pool);
  const accounts = [
    { username: 'Khnv', department_code: 'khnv', department_name: 'Kế hoạch Nghiệp vụ', role: 'admin' },
    ...departments.map(({ code, name }) => ({
      username: code + '.bvbl', department_code: code, department_name: name, role: 'department'
    }))
  ].map(account => ({ ...account, password: randomBytes(18).toString('base64url') }));
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const account of accounts) {
      const { username, password, department_code, department_name, role } = account;
      await connection.execute('INSERT INTO users (username, password_hash, department_code, department_name, role) VALUES (?, ?, ?, ?, ?)',
        [username, await bcrypt.hash(password, 10), department_code, department_name, role]);
    }
    fs.writeFileSync(path.join(trial.state, 'ops-logins.json'), JSON.stringify(accounts, null, 2), { flag: 'wx' });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { provision, provisionAccounts };
