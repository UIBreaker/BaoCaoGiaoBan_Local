const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const pool = require('../config/db');
const { findLogin, sessionData } = require('./authController');
const { loadUserPermissions } = require('../config/permissionCatalog');
const { accountKey, onlineAccounts } = require('../services/accountPresence');
const officialDepartments = require('../config/officialDepartments');

const deleteConfirmation = 'XAC NHAN XOA';
const protectedCodes = new Set([...officialDepartments.map(department => department.code), 'admin', 'khnv']);
const protectedAdminNames = new Set(['admin', 'khnv', 'khnv.bvbl']);

function isCoreAccount(source, account) {
  return source === 'core' && (
    protectedCodes.has(String(account.department_code).trim().toLowerCase()) ||
    protectedAdminNames.has(String(account.username).trim().toLowerCase())
  );
}

const DEPARTMENT_NAMES = {
  personal: 'Tài khoản cá nhân',
  lck: 'Khoa Liên Chuyên Khoa',
  xn: 'Khoa Xét nghiệm',
  cdha: 'Khoa Chẩn đoán hình ảnh',
  hscc_tnt: 'Khoa Hồi sức cấp cứu - Thận nhân tạo',
  noi: 'Khoa Nội',
  nhi: 'Khoa Nhi',
  nhiem: 'Khoa Nhiễm',
  san: 'Khoa Sản',
  yhct_phcn: 'Khoa Y học cổ truyền - Phục hồi chức năng',
  ngoai_th: 'Khoa Ngoại tổng hợp',
  ctch: 'Khoa Chấn thương chỉnh hình',
  gmhs: 'Khoa Gây mê Hồi sức',
  admin: 'Phòng Kế Hoạch Nghiệp Vụ'
};

// Public Registration
const register = async (req, res, next) => {
  try {
    const { full_name, username, password, department_code } = req.body;

    if (!full_name || !username || !password || !department_code) {
      return res.status(400).json({
        success: false,
        error: 'Vui lòng điền đầy đủ: Họ tên, Tên đăng nhập, Mật khẩu và Khoa phòng.'
      });
    }

    const cleanUsername = String(username).trim().toLowerCase();

    if (cleanUsername.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Tên đăng nhập phải có ít nhất 3 ký tự.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Mật khẩu phải có ít nhất 6 ký tự.'
      });
    }

    // Check collision in both users (core 13) and system_users
    const [existingCore] = await pool.execute(
      'SELECT id FROM users WHERE LOWER(username) = ?',
      [cleanUsername]
    );
    if (existingCore.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Tên đăng nhập này đã được sử dụng trong hệ thống. Vui lòng chọn tên khác.'
      });
    }

    const [existingSys] = await pool.execute(
      'SELECT id FROM system_users WHERE LOWER(username) = ?',
      [cleanUsername]
    );
    if (existingSys.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Tên đăng nhập này đã được đăng ký. Vui lòng chọn tên khác hoặc yêu cầu cấp lại mật khẩu.'
      });
    }

    const deptName = DEPARTMENT_NAMES[department_code] || department_code;
    const passwordHash = await bcrypt.hash(password, 10);

    const [result] = await pool.execute(
      `INSERT INTO system_users (username, password_hash, full_name, role, department_code, department_name, status, must_change_password)
       VALUES (?, ?, ?, 'staff', ?, ?, 'pending', 0)`,
      [cleanUsername, passwordHash, full_name.trim(), department_code, deptName]
    );

    res.json({
      success: true,
      message: 'Đăng ký tài khoản thành công! Hồ sơ của bạn đang chờ Quản trị viên (Admin) phê duyệt trước khi có thể đăng nhập.',
      data: {
        id: result.insertId,
        username: cleanUsername,
        full_name: full_name.trim(),
        department_name: deptName,
        status: 'pending'
      }
    });
  } catch (error) {
    next(error);
  }
};

// Public Password Reset Request
const requestPasswordReset = async (req, res, next) => {
  try {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    if (!username) return res.status(400).json({ success: false, error: 'Vui lòng nhập tên đăng nhập.' });
    const rawPhone = typeof req.body.zaloPhone === 'string' ? req.body.zaloPhone.trim() : '';
    const zaloPhone = rawPhone.replace(/[\s().-]/g, '').replace(/^\+?84(?=\d{9}$)/, '0');
    if (rawPhone.length > 32 || !/^0[35789]\d{8}$/.test(zaloPhone)) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập SĐT Zalo hợp lệ gồm 10 chữ số, bắt đầu bằng 03, 05, 07, 08 hoặc 09. Có thể dùng đầu số +84.' });
    }
    const target = await findLogin(username);
    if (!target) return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });

    const table = target.source === 'core' ? 'users' : 'system_users';
    const [result] = await pool.query(
      'UPDATE ?? SET reset_requested = 1, reset_requested_at = COALESCE(reset_requested_at, CURRENT_TIMESTAMP), reset_zalo_phone = ? WHERE id = ? AND deleted_at IS NULL',
      [table, zaloPhone, target.account.id]
    );
    if (!result.affectedRows) return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    res.json({ success: true, message: 'Đã gửi yêu cầu và SĐT Zalo đến quản trị viên phòng KHNV. Admin sẽ dùng số này để liên hệ với bạn.' });
  } catch (error) {
    next(error);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { username, currentPassword, newPassword } = req.body;
    if (typeof username !== 'string' || !username.trim() || typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập tên đăng nhập và mật khẩu hiện tại.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6 || Buffer.byteLength(newPassword) > 72) {
      return res.status(400).json({ success: false, error: 'Mật khẩu mới phải có ít nhất 6 ký tự và tối đa 72 byte.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ success: false, error: 'Mật khẩu mới không được trùng mật khẩu hiện tại.' });
    }

    const target = await findLogin(username.trim());
    if (!target || !(await bcrypt.compare(currentPassword, target.account.password_hash))) {
      return res.status(401).json({ success: false, error: 'Tên đăng nhập hoặc mật khẩu hiện tại không chính xác.' });
    }
    const { account, source } = target;
    if (account.status !== 'active') {
      return res.status(403).json({ success: false, error: 'Tài khoản chưa được phép đổi mật khẩu.' });
    }
    const table = source === 'core' ? 'users' : 'system_users';
    const [updated] = await pool.query(
      "UPDATE ?? SET password_hash = ?, must_change_password = 0, reset_requested = 0, reset_requested_at = NULL, reset_zalo_phone = NULL, auth_version = auth_version + 1 WHERE id = ? AND auth_version = ? AND status = 'active' AND deleted_at IS NULL",
      [table, await bcrypt.hash(newPassword, 10), account.id, account.auth_version]
    );
    if (!updated.affectedRows) {
      return res.status(409).json({ success: false, error: 'Tài khoản vừa thay đổi. Vui lòng thử lại.' });
    }

    const permissions = await loadUserPermissions(pool, {
      id: account.id,
      source,
      role: account.role,
      departmentCode: account.department_code
    });

    res.set('Cache-Control', 'no-store').json({
      success: true,
      message: 'Đổi mật khẩu thành công!',
      data: sessionData({ ...account, auth_version: account.auth_version + 1 }, source, permissions)
    });
  } catch (error) {
    next(error);
  }
};

const getAccountRequestCount = async (req, res, next) => {
  try {
    const [[{ count }]] = await pool.query(
      "SELECT (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND reset_requested = 1) + (SELECT COUNT(*) FROM system_users WHERE deleted_at IS NULL AND (status = 'pending' OR reset_requested = 1)) AS count"
    );
    res.set('Cache-Control', 'no-store').json({ success: true, data: { count: Number(count) } });
  } catch (error) {
    next(error);
  }
};

const getAccountDirectory = async (req, res, next) => {
  try {
    const fields = 'id, username, full_name, role, department_code, department_name, status, reset_requested, reset_zalo_phone, created_at, auth_version';
    const [[core], [staff]] = await Promise.all([
      pool.query(`SELECT ${fields}, 'core' AS source FROM users WHERE deleted_at IS NULL`),
      pool.query(`SELECT ${fields}, 'system' AS source FROM system_users WHERE deleted_at IS NULL`)
    ]);
    const rows = [...core, ...staff].sort((a, b) => (
      (b.created_at || '').localeCompare(a.created_at || '') || b.id - a.id
    ));
    const online = onlineAccounts();
    const data = rows.map(({ auth_version, ...row }) => ({
      ...row,
      online: row.status === 'active' && online.has(accountKey(row.source, row.id, auth_version)),
      current: row.id === req.user.userId && row.source === req.user.source,
      deleteProtected: isCoreAccount(row.source, row)
    }));
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getAllSystemUsers = async (req, res, next) => {
  try {
    const [data] = await pool.execute(
      `SELECT id, username, full_name, role, department_code, department_name, status, must_change_password, reset_requested, reset_requested_at, reset_zalo_phone, last_login_at, created_at, updated_at
       FROM system_users WHERE deleted_at IS NULL
       ORDER BY reset_requested DESC, (status = 'pending') DESC, created_at DESC`
    );
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const updateApproval = status => async (req, res, next) => {
  try {
    const [result] = await pool.execute(
      "UPDATE system_users SET status = ? WHERE id = ? AND status = 'pending' AND deleted_at IS NULL",
      [status, req.params.id]
    );
    if (!result.affectedRows) return res.status(409).json({ success: false, error: 'Tài khoản không còn chờ duyệt.' });
    res.json({ success: true, message: status === 'active' ? 'Đã duyệt tài khoản.' : 'Đã từ chối đăng ký.' });
  } catch (error) {
    next(error);
  }
};

const changeAccess = (source, remove = false) => async (req, res, next) => {
  const id = Number(req.params.id);
  const { status, adminPassword, confirmation } = req.body || {};
  if (!Number.isSafeInteger(id) || id < 1 || (!remove && !['active', 'suspended'].includes(status))) {
    return res.status(400).json({ success: false, error: 'Yêu cầu thay đổi trạng thái không hợp lệ.' });
  }
  if (source === req.user.source && id === req.user.userId) {
    return res.status(409).json({ success: false, error: 'Không thể khóa hoặc xóa tài khoản bạn đang sử dụng.' });
  }
  if (remove && (confirmation !== deleteConfirmation ||
      typeof adminPassword !== 'string' || !adminPassword || adminPassword.length > 256)) {
    return res.status(400).json({ success: false, error: 'Hãy nhập mật khẩu quản trị và đúng cụm XAC NHAN XOA.' });
  }

  const table = source === 'core' ? 'users' : 'system_users';
  const connection = await pool.getConnection().catch(next);
  if (!connection) return;
  try {
    if (remove) {
      const actorTable = req.user.source === 'core' ? 'users' : 'system_users';
      const [[actor]] = await connection.query(
        "SELECT password_hash FROM ?? WHERE id = ? AND auth_version = ? AND role = 'admin' AND status = 'active' AND deleted_at IS NULL",
        [actorTable, req.user.userId, req.user.authVersion]
      );
      if (!actor || !(await bcrypt.compare(adminPassword, actor.password_hash))) {
        return res.status(403).json({ success: false, error: 'Mật khẩu quản trị không đúng hoặc phiên đăng nhập đã thay đổi.' });
      }
    }
    await connection.beginTransaction();
    // Lock administrator rows in the same order so simultaneous actions leave an active administrator.
    const [coreAdmins] = await connection.query("SELECT id, auth_version FROM users WHERE role = 'admin' AND status = 'active' AND deleted_at IS NULL FOR UPDATE");
    const [systemAdmins] = await connection.query("SELECT id, auth_version FROM system_users WHERE role = 'admin' AND status = 'active' AND deleted_at IS NULL FOR UPDATE");
    const activeAdmins = req.user.source === 'core' ? coreAdmins : systemAdmins;
    if (remove && !activeAdmins.some(admin => admin.id === req.user.userId && admin.auth_version === req.user.authVersion)) {
      await connection.rollback();
      return res.status(403).json({ success: false, error: 'Phiên quản trị đã thay đổi. Vui lòng đăng nhập lại.' });
    }
    const [[account]] = await connection.query('SELECT username, department_code, role, status FROM ?? WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [table, id]);
    if (!account) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    }
    if (remove && isCoreAccount(source, account)) {
      await connection.rollback();
      return res.status(403).json({ success: false, error: 'Tài khoản cốt lõi được bảo vệ khỏi thao tác xóa.' });
    }
    if ((remove || status === 'suspended') && account.role === 'admin' && account.status === 'active' && coreAdmins.length + systemAdmins.length < 2) {
      await connection.rollback();
      return res.status(409).json({ success: false, error: 'Hệ thống cần ít nhất một tài khoản quản trị đang hoạt động.' });
    }
    if (!remove && status === 'active' && account.status !== 'suspended') {
      await connection.rollback();
      return res.status(409).json({ success: false, error: 'Chỉ tài khoản đang khóa mới có thể mở khóa.' });
    }

    if (remove) {
      await connection.query(
        "UPDATE ?? SET deleted_at = CURRENT_TIMESTAMP, password_hash = '', must_change_password = 0, reset_requested = 0, reset_requested_at = NULL, reset_zalo_phone = NULL, auth_version = auth_version + 1 WHERE id = ?",
        [table, id]
      );
    } else if (source === 'system' && status === 'suspended') {
      await connection.query("UPDATE system_users SET status_before_lock = status, status = 'suspended', auth_version = auth_version + 1 WHERE id = ? AND status <> 'suspended'", [id]);
    } else if (source === 'system') {
      await connection.query("UPDATE system_users SET status = COALESCE(status_before_lock, 'active'), status_before_lock = NULL, auth_version = auth_version + 1 WHERE id = ?", [id]);
    } else {
      await connection.query('UPDATE users SET status = ?, auth_version = auth_version + 1 WHERE id = ? AND status <> ?', [status, id, status]);
    }

    await connection.commit();
    const message = remove ? 'Đã xóa tài khoản.' : status === 'active' ? 'Đã mở khóa tài khoản.' : 'Đã khóa tài khoản.';
    res.json({ success: true, message });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

const resetAccount = source => async (req, res, next) => {
  try {
    const { id } = req.params;
    if (source === req.user.source && Number(id) === req.user.userId) {
      return res.status(409).json({ success: false, error: 'Hãy dùng chức năng đổi mật khẩu cho tài khoản của bạn.' });
    }
    const table = source === 'core' ? 'users' : 'system_users';
    const [[user]] = await pool.query('SELECT username, full_name, auth_version FROM ?? WHERE id = ? AND deleted_at IS NULL', [table, id]);
    if (!user) return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    const temporaryPassword = randomBytes(15).toString('base64url');
    const [updated] = await pool.query(
      'UPDATE ?? SET password_hash = ?, must_change_password = 1, reset_requested = 0, reset_requested_at = NULL, reset_zalo_phone = NULL, auth_version = auth_version + 1 WHERE id = ? AND auth_version = ? AND deleted_at IS NULL',
      [table, await bcrypt.hash(temporaryPassword, 10), id, user.auth_version]
    );
    if (!updated.affectedRows) {
      return res.status(409).json({ success: false, error: 'Tài khoản vừa thay đổi. Vui lòng thử lại.' });
    }
    res.set('Cache-Control', 'no-store').json({
      success: true,
      message: 'Đã cấp mật khẩu tạm thời.',
      data: { id: Number(id), username: user.username, full_name: user.full_name, temporaryPassword }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  requestPasswordReset,
  changePassword,
  getAccountRequestCount,
  getAccountDirectory,
  getAllSystemUsers,
  approveUser: updateApproval('active'),
  rejectUser: updateApproval('rejected'),
  toggleUserStatus: changeAccess('system'),
  toggleCoreStatus: changeAccess('core'),
  adminResetPassword: resetAccount('system'),
  resetCorePassword: resetAccount('core'),
  deleteSystemUser: changeAccess('system', true),
  deleteCoreUser: changeAccess('core', true)
};
