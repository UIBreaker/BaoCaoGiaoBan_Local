const express = require('express');
const router = express.Router();
const { login, getMe } = require('../controllers/authController');
const { register, requestPasswordReset, changePassword } = require('../controllers/userManageController');
const { getProfile, updateProfile, updateAvatar, updateSignature } = require('../controllers/profileController');
const { auth } = require('../middleware/auth');
const { presence } = require('../services/accountPresence');
const pool = require('../config/db');

router.get('/department-logins', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT department_code AS `key`, department_name AS name, username AS code FROM users WHERE role = 'department' AND status = 'active' AND deleted_at IS NULL ORDER BY department_name, id",
    );
    res.set('Cache-Control', 'no-store').json({ success: true, data: rows });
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
