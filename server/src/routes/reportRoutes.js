const express = require('express');
const router = express.Router();
const { createOrUpdateReport, getReport, deleteReport, getOvertimeUsage } = require('../controllers/reportController');
const { exportDepartmentDailyOvertime } = require('../controllers/overtimeController');
const { auth } = require('../middleware/auth');

router.get('/overtime-usage', auth, getOvertimeUsage);
router.get('/:departmentCode/:date/overtime-export', auth, exportDepartmentDailyOvertime);
router.post('/', auth, createOrUpdateReport);
router.get('/:departmentCode/:date', auth, getReport);
router.delete('/:departmentCode/:date', auth, deleteReport);

module.exports = router;
