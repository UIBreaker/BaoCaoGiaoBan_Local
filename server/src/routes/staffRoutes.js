const express = require('express');
const router = express.Router();
const { auth, requirePermission } = require('../middleware/auth');
const {
  getAllStaff,
  getStaffByDepartment,
  createStaff,
  updateStaff,
  deleteStaff
} = require('../controllers/staffController');

router.get('/by-department', auth, getStaffByDepartment);
router.get('/', auth, getAllStaff);
router.post('/', auth, requirePermission('admin_staff', 'edit'), createStaff);
router.put('/:id', auth, requirePermission('admin_staff', 'edit'), updateStaff);
router.delete('/:id', auth, requirePermission('admin_staff', 'edit'), deleteStaff);

module.exports = router;
