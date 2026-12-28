const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { loadUserPermissions } = require('../config/permissionCatalog');

async function findLogin(username, allowAdminAlias = false) {
  const [[core]] = await pool.execute('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND deleted_at IS NULL', [username]);
  if (core) return { account: core, source: 'core' };

  if (allowAdminAlias && ['admin', 'khnv'].includes(username.toLowerCase())) {
    const [[admin]] = await pool.execute("SELECT * FROM users WHERE role = 'admin' AND status = 'active' AND deleted_at IS NULL ORDER BY id LIMIT 1");
    if (admin) return { account: admin, source: 'core' };
  }

  const [[staff]] = await pool.execute('SELECT * FROM system_users WHERE LOWER(username) = LOWER(?) AND deleted_at IS NULL', [username]);
  return staff ? { account: staff, source: 'system' } : null;
}

const accountData = (user, source, permissions = {}) => ({
  id: user.id,
  username: user.username,
  full_name: user.full_name || user.department_name,
  departmentCode: user.department_code,
  departmentName: user.department_name,
  role: user.role,
  avatar_url: user.avatar_url || '',
  phone: user.phone || '',
  email: user.email || '',
  certificate: user.certificate || '',
  position: user.position || '',
  signature_url: user.signature_url || '',
  bio: user.bio || '',
  source,
  permissions
});

function sessionData(user, source, permissions = {}) {
  return {
    token: jwt.sign({
      userId: user.id,
      username: user.username,
      departmentCode: user.department_code,
      role: user.role,
      source,
      authVersion: user.auth_version
    }, process.env.JWT_SECRET, { expiresIn: '30d' }),
    user: accountData(user, source, permissions)
  };
}

const inactiveMessages = {
  pending: 'Tài khoản đang chờ quản trị viên phê duyệt.',
  rejected: 'Tài khoản đã bị từ chối phê duyệt.',
  suspended: 'Tài khoản đang bị khóa. Vui lòng liên hệ quản trị viên.'
};

const login = async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
    }

    const login = await findLogin(username.trim(), true);
    if (!login || !(await bcrypt.compare(password, login.account.password_hash))) {
      return res.status(401).json({ success: false, error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
    }

    const { account, source } = login;
    if (account.status !== 'active') {
      return res.status(403).json({ success: false, error: inactiveMessages[account.status] });
    }
    if (Number(account.must_change_password) === 1) {
      return res.json({
        success: true,
        mustChangePassword: true,
        data: accountData(account, source)
      });
    }
    if (source === 'system') {
      await pool.execute('UPDATE system_users SET last_login_at = NOW() WHERE id = ? AND auth_version = ?', [account.id, account.auth_version]);
    }
    const permissions = await loadUserPermissions(pool, {
      id: account.id,
      source,
      role: account.role,
      departmentCode: account.department_code
    });
    return res.json({ success: true, data: sessionData(account, source, permissions) });
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    const { userId, source } = req.user;
    const table = source === 'system' ? 'system_users' : 'users';
    const [[user]] = await pool.query(
      'SELECT id, username, full_name, department_code, department_name, role, avatar_url, phone, email, certificate, position, signature_url, bio, status FROM ?? WHERE id = ? AND deleted_at IS NULL',
      [table, userId]
    );
    if (!user) return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: { ...user, source, permissions: req.user.permissions || {} }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { login, getMe, findLogin, sessionData };
