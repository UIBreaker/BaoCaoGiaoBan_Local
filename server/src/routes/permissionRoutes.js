const express = require('express');
const router = express.Router();
const { auth, requirePermission } = require('../middleware/auth');
const {
  getCatalog,
  getMyPermissions,
  getPermissionsMatrix,
  updateAccountPermissions,
  resetAccountPermissions
} = require('../controllers/permissionController');

router.use(auth);

router.get('/catalog', getCatalog);
router.get('/me', getMyPermissions);
router.get('/matrix', requirePermission('admin_permissions', 'view'), getPermissionsMatrix);
router.put('/accounts/:source/:id', requirePermission('admin_permissions', 'edit'), updateAccountPermissions);
router.post('/accounts/:source/:id/reset', requirePermission('admin_permissions', 'edit'), resetAccountPermissions);

module.exports = router;
