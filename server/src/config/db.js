const mysql = require('mysql2/promise');
const { poolOptions } = require('../../../lan-trial/config.cjs');
const { boundedPool } = require('./boundedPool');
const pool = boundedPool(mysql.createPool({
  ...poolOptions(), waitForConnections: true, connectionLimit: 10, queueLimit: 50,
  maxIdle: 10, idleTimeout: 60000, enableKeepAlive: true
}));

let schemaInitialized = false;

const ensureSchema = async (connOrPool) => {
  if (schemaInitialized) return;
  let connection = connOrPool;
  let shouldRelease = false;

  try {
    if (!connection || typeof connection.beginTransaction !== 'function') {
      connection = await pool.getConnection();
      shouldRelease = true;
    }

    // 2. Extended System Users Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS system_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(100) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(150) NOT NULL,
        role ENUM('admin', 'department', 'staff') NOT NULL DEFAULT 'staff',
        department_code VARCHAR(50) NOT NULL,
        department_name VARCHAR(150) DEFAULT NULL,
        status ENUM('pending', 'active', 'suspended', 'rejected') NOT NULL DEFAULT 'pending',
        must_change_password TINYINT(1) NOT NULL DEFAULT 0,
        reset_requested TINYINT(1) NOT NULL DEFAULT 0,
        reset_requested_at TIMESTAMP NULL DEFAULT NULL,
        reset_zalo_phone VARCHAR(20) DEFAULT NULL,
        last_login_at TIMESTAMP NULL DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_dept_code (department_code),
        INDEX idx_status (status),
        INDEX idx_reset_requested (reset_requested),
        INDEX idx_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const alters = [
      'ALTER TABLE transfer_cases ADD COLUMN clinical_symptoms TEXT DEFAULT NULL AFTER reason',
      'ALTER TABLE transfer_cases ADD COLUMN clinical_tests TEXT DEFAULT NULL AFTER clinical_symptoms',
      'ALTER TABLE surgery_cases ADD COLUMN clinical_symptoms TEXT DEFAULT NULL AFTER reason',
      'ALTER TABLE surgery_cases ADD COLUMN clinical_tests TEXT DEFAULT NULL AFTER clinical_symptoms',
      'ALTER TABLE death_cases ADD COLUMN clinical_symptoms TEXT DEFAULT NULL AFTER admission_status',
      'ALTER TABLE death_cases ADD COLUMN clinical_tests TEXT DEFAULT NULL AFTER medical_history',
      'ALTER TABLE critical_cases ADD COLUMN clinical_symptoms TEXT DEFAULT NULL AFTER medical_history',
      'ALTER TABLE critical_cases ADD COLUMN clinical_tests TEXT DEFAULT NULL AFTER clinical_symptoms',
      // Senior DBA Optimization Indexes & Locking Columns
      'ALTER TABLE reports ADD COLUMN is_locked TINYINT(1) DEFAULT 0 AFTER status',
      'ALTER TABLE reports ADD COLUMN locked_at TIMESTAMP NULL DEFAULT NULL AFTER is_locked',
      'ALTER TABLE reports ADD COLUMN locked_by VARCHAR(150) NULL DEFAULT NULL AFTER locked_at',
      'ALTER TABLE reports ADD INDEX idx_is_locked (is_locked)',
      'ALTER TABLE reports ADD UNIQUE INDEX uq_dept_date (department_code, report_date)',
      'ALTER TABLE reports ADD INDEX idx_report_date (report_date)',
      'ALTER TABLE reports ADD INDEX idx_dept_code (department_code)',
      'ALTER TABLE transfer_cases ADD INDEX idx_report_id (report_id)',
      'ALTER TABLE surgery_cases ADD INDEX idx_report_id (report_id)',
      'ALTER TABLE death_cases ADD INDEX idx_report_id (report_id)',
      'ALTER TABLE critical_cases ADD INDEX idx_report_id (report_id)',
      'ALTER TABLE users ADD INDEX idx_dept_code (department_code)',
      // P0 Foreign Keys with ON DELETE CASCADE
      'ALTER TABLE transfer_cases ADD CONSTRAINT fk_transfer_cases_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE',
      'ALTER TABLE surgery_cases ADD CONSTRAINT fk_surgery_cases_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE',
      'ALTER TABLE death_cases ADD CONSTRAINT fk_death_cases_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE',
      'ALTER TABLE critical_cases ADD CONSTRAINT fk_critical_cases_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE',
      // User Profile & Medical Credentials Columns
      'ALTER TABLE users ADD COLUMN full_name VARCHAR(150) DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN reset_requested TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE users ADD COLUMN reset_requested_at TIMESTAMP NULL DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN reset_zalo_phone VARCHAR(20) DEFAULT NULL',
      "ALTER TABLE users ADD COLUMN status ENUM('active', 'suspended') NOT NULL DEFAULT 'active'",
      'ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE users ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0',
      'ALTER TABLE users ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN avatar_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN phone VARCHAR(50) DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN email VARCHAR(150) DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN certificate VARCHAR(100) DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN position VARCHAR(100) DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN signature_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE users ADD COLUMN bio TEXT DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN avatar_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0',
      'ALTER TABLE system_users ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL',
      "ALTER TABLE system_users ADD COLUMN status_before_lock ENUM('active', 'pending', 'rejected') DEFAULT NULL",
      'ALTER TABLE system_users ADD COLUMN phone VARCHAR(50) DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN reset_zalo_phone VARCHAR(20) DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN email VARCHAR(150) DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN certificate VARCHAR(100) DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN position VARCHAR(100) DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN signature_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE system_users ADD COLUMN bio TEXT DEFAULT NULL',
      // Ensure existing tables are upgraded to LONGTEXT for avatar & signature data URLs
      'ALTER TABLE users MODIFY COLUMN avatar_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE system_users MODIFY COLUMN avatar_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE users MODIFY COLUMN signature_url LONGTEXT DEFAULT NULL',
      'ALTER TABLE system_users MODIFY COLUMN signature_url LONGTEXT DEFAULT NULL'
    ];

    for (const sql of alters) {
      try {
        await connection.query(sql);
      } catch (e) {
        if (!['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME', 'ER_FK_DUP_NAME'].includes(e.code)) throw e;
      }
    }

    // Create Audit Logs Table for Medical Compliance
    const createAuditSql = `
      CREATE TABLE IF NOT EXISTS report_audit_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        report_id INT NOT NULL,
        department_code VARCHAR(50) NOT NULL,
        report_date DATE NOT NULL,
        action_type ENUM('CREATE', 'UPDATE', 'DELETE') NOT NULL,
        doctor_name VARCHAR(150) DEFAULT NULL,
        nurse_name VARCHAR(150) DEFAULT NULL,
        ip_address VARCHAR(45) DEFAULT NULL,
        changes_summary TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_report_id (report_id),
        INDEX idx_dept_date (department_code, report_date),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `;

    await connection.query(createAuditSql);
    for (const sql of [
      "ALTER TABLE report_audit_logs ADD COLUMN submission_kind ENUM('initial', 'revision') DEFAULT NULL",
      'ALTER TABLE report_audit_logs ADD COLUMN report_snapshot LONGBLOB NULL',
      'ALTER TABLE report_audit_logs ADD INDEX idx_report_submission (report_id, submission_kind)'
    ]) {
      try {
        await connection.query(sql);
      } catch (error) {
        if (!['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME'].includes(error.code)) throw error;
      }
    }

    
    // 3. Dynamic Custom Forms Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS custom_forms (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(100) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        description TEXT DEFAULT NULL,
        form_type ENUM('input', 'tracker') NOT NULL DEFAULT 'input',
        theme_color VARCHAR(50) NOT NULL DEFAULT '#2563EB',
        schema_json LONGTEXT NOT NULL,
        tracker_config LONGTEXT DEFAULT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_by VARCHAR(100) DEFAULT 'Admin',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_code (code),
        INDEX idx_is_active (is_active),
        INDEX idx_form_type (form_type)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 4. Custom Form Permissions Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS custom_form_permissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        form_id INT NOT NULL,
        target_type ENUM('all', 'role', 'department', 'user') NOT NULL,
        target_value VARCHAR(100) NOT NULL,
        permission ENUM('view', 'edit') NOT NULL DEFAULT 'edit',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_form_id (form_id),
        INDEX idx_target (target_type, target_value),
        CONSTRAINT fk_custom_perm_form FOREIGN KEY (form_id) REFERENCES custom_forms(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 5. Custom Form Submissions Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS custom_form_submissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        form_id INT NOT NULL,
        submitted_by_user VARCHAR(100) NOT NULL,
        department_code VARCHAR(50) NOT NULL,
        submission_date DATE NOT NULL,
        submission_data LONGTEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'submitted',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_form_sub_form (form_id),
        INDEX idx_form_sub_dept_date (department_code, submission_date),
        INDEX idx_form_sub_date (submission_date),
        CONSTRAINT fk_custom_sub_form FOREIGN KEY (form_id) REFERENCES custom_forms(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 6. Granular Account Permissions Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS user_permissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        account_source ENUM('core', 'system') NOT NULL,
        account_id INT NOT NULL,
        username VARCHAR(100) NOT NULL,
        page_key VARCHAR(64) NOT NULL,
        actions_json TEXT NOT NULL,
        department_scope TEXT DEFAULT NULL,
        updated_by VARCHAR(100) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_account_page (account_source, account_id, page_key),
        INDEX idx_username (username),
        INDEX idx_page_key (page_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 7. Overtime Reallocations (non-destructive C08-HD billing adjustments decoupled from 08:30 clinical lock)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS overtime_reallocations (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        report_id INT NOT NULL,
        department_code VARCHAR(50) NOT NULL,
        report_date DATE NOT NULL,
        month_key CHAR(7) NOT NULL,
        source_entry_index INT NOT NULL,
        source_sub_index INT NOT NULL DEFAULT 0,
        from_person_key VARCHAR(160) NOT NULL,
        from_staff_name VARCHAR(255) NOT NULL,
        from_certificate VARCHAR(100) DEFAULT NULL,
        to_staff_id INT DEFAULT NULL,
        to_person_key VARCHAR(160) NOT NULL,
        to_staff_name VARCHAR(255) NOT NULL,
        to_certificate VARCHAR(100) DEFAULT NULL,
        original_start_time CHAR(5) NOT NULL,
        original_end_time CHAR(5) NOT NULL,
        transferred_start_time CHAR(5) NOT NULL,
        transferred_end_time CHAR(5) NOT NULL,
        transferred_hours DECIMAL(5,2) NOT NULL,
        work_content VARCHAR(500) DEFAULT NULL,
        reason VARCHAR(255) DEFAULT 'Điều tiết giờ vượt trần 20h/tháng',
        created_by_username VARCHAR(100) NOT NULL,
        created_by_name VARCHAR(150) DEFAULT NULL,
        status ENUM('active', 'reverted') NOT NULL DEFAULT 'active',
        reverted_at TIMESTAMP NULL DEFAULT NULL,
        reverted_by VARCHAR(100) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ot_realloc_month_dept (month_key, department_code, status),
        INDEX idx_ot_realloc_report (report_id, status),
        INDEX idx_ot_realloc_from (from_person_key, month_key, status),
        INDEX idx_ot_realloc_to (to_person_key, month_key, status),
        CONSTRAINT fk_ot_realloc_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 8. Monthly Overtime Payroll Locks (single monthly lock controlled by Admin)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS overtime_month_locks (
        month_key CHAR(7) PRIMARY KEY,
        is_locked TINYINT(1) NOT NULL DEFAULT 1,
        locked_by VARCHAR(150) DEFAULT NULL,
        locked_at TIMESTAMP NULL DEFAULT NULL,
        unlocked_by VARCHAR(150) DEFAULT NULL,
        unlocked_at TIMESTAMP NULL DEFAULT NULL,
        note VARCHAR(255) DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    schemaInitialized = true;

  } finally {
    if (shouldRelease && connection) {
      connection.release();
    }
  }
};

pool.ensureSchema = ensureSchema;

module.exports = pool;
