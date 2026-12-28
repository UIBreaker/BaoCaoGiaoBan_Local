const express = require('express');
const router = express.Router();
const { auth, adminOnly, requirePermission } = require('../middleware/auth');
const {
  getOvertimeOverview,
  exportOvertimeC08,
  getDepartmentOvertimeLedger,
  createOvertimeReallocation,
  revertOvertimeReallocation,
  toggleOvertimeMonthLock
} = require('../controllers/overtimeController');

router.use(auth);

router.get('/', requirePermission('overtime', 'view'), getOvertimeOverview);
router.get('/export', requirePermission('overtime', 'export'), exportOvertimeC08);
router.get('/department-ledger', getDepartmentOvertimeLedger);
router.post('/reallocations', createOvertimeReallocation);
router.delete('/reallocations/:id', revertOvertimeReallocation);
router.put('/month-lock', adminOnly, toggleOvertimeMonthLock);

module.exports = router;
