const express = require('express');
const router = express.Router();
const { login, getMe } = require('../controllers/authController');
const { register, requestPasswordReset, changePassword } = require('../controllers/userManageController');
const { getProfile, updateProfile, updateAvatar, updateSignature } = require('../controllers/profileController');
const { auth } = require('../middleware/auth');
const { presence } = require('../services/accountPresence');
const pool = require('../config/db');
const officialDepartments = require('../config/officialDepartments');

router.get('/department-logins', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT department_code, username FROM users WHERE role = 'department' AND status = 'active' AND deleted_at IS NULL ORDER BY id",
    );
    const data = officialDepartments.map(({ code, name }) => {
      const accounts = rows.filter(row => row.department_code?.trim().toLowerCase() === code);
      const account = accounts.find(row => row.username.toLowerCase() === code + '.bvbl') || accounts[0];
      return { key: code, name, code: account?.username || null };
    });
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/login', login);
router.get('/me', auth, getMe);
router.put('/presence/:tab', auth, presence);
router.delete('/presence/:tab', auth, presence);
router.post('/register', register);
router.post('/forgot-password', requestPasswordReset);
router.post('/change-password', changePassword);

// User Profile Endpoints
router.get('/profile', auth, getProfile);
router.put('/profile', auth, updateProfile);
router.post('/profile/avatar', auth, updateAvatar);
router.post('/profile/signature', auth, updateSignature);

module.exports = router;
