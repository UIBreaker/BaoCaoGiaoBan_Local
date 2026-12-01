const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET;

const auth = async (req, res, next) => {
  let decoded;
  try {
    const token = req.header('Authorization')?.replace(/^Bearer /, '');
    if (token) decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    // Invalid and expired tokens use the same response.
  }
  const invalidSession = () => res.status(401).json({
    success: false, error: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.'
  });
  if (!Number.isSafeInteger(decoded?.userId) || typeof decoded.username !== 'string' ||
      !['core', 'system'].includes(decoded.source)) return invalidSession();

  try {
    const { source } = decoded;
    const table = source === 'system' ? 'system_users' : 'users';
    const [[user]] = await pool.query(
      "SELECT role, department_code, auth_version FROM ?? WHERE id = ? AND username = ? AND status = 'active' AND deleted_at IS NULL",
      [table, decoded.userId, decoded.username]
    );
    if (!user || user.auth_version !== (decoded.authVersion ?? 0)) return invalidSession();
    req.user = { ...decoded, source, role: user.role, departmentCode: user.department_code, authVersion: user.auth_version };
    next();
  } catch (error) {
    next(error);
  }
};

const adminOnly = (req, res, next) => {
  if (req.user?.role === 'admin') return next();
  res.status(403).json({ success: false, error: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này.' });
};

module.exports = { auth, adminOnly, requireAdmin: adminOnly };
