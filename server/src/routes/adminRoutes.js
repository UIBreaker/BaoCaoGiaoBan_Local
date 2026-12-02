const express = require('express');
const router = express.Router();
const { 
  getDepartmentStatus, 
  getReportCalendar,
  getPresentationData,
  getDatabaseStats,
  getReportsPayloadSize,
  getAuditLogs,
  exportReports,
  getAllAccounts,
  updateAccountPassword,
  createAccount,
  toggleReportLock,
  toggleLockAllReports,
  checkTargetDate,
  moveReportDate
} = require('../controllers/adminController');
const {
  getAccountRequestCount,
  getAccountDirectory,
  getAllSystemUsers,
  approveUser,
  rejectUser,
  toggleUserStatus,
  toggleCoreStatus,
  adminResetPassword,
  resetCorePassword,
  deleteSystemUser,
  deleteCoreUser
} = require('../controllers/userManageController');
const { getHospitalAnalytics } = require('../controllers/analyticsController');
const { getShiftReportHistory, getShiftReportVersion, getCustomFormsHistory } = require('../controllers/submissionHistoryController');
const { auth, adminOnly: requireAdmin } = require('../middleware/auth');

router.get('/departments/:date', auth, requireAdmin, getDepartmentStatus);
router.get('/report-calendar', auth, requireAdmin, getReportCalendar);
router.get('/presentation/:date', auth, requireAdmin, getPresentationData);
router.get('/analytics/stats', auth, requireAdmin, getHospitalAnalytics);
router.get('/database-stats', auth, requireAdmin, getDatabaseStats);
router.get('/reports-payload-size', auth, requireAdmin, getReportsPayloadSize);
router.get('/audit-logs', auth, requireAdmin, getAuditLogs);
router.get('/export-reports', auth, requireAdmin, exportReports);

// Submission History & Realtime Monitoring
router.get('/submission-history/shift-reports', auth, requireAdmin, getShiftReportHistory);
router.get('/submission-history/shift-reports/:reportId/versions/:versionId', auth, requireAdmin, getShiftReportVersion);
router.get('/submission-history/custom-forms', auth, requireAdmin, getCustomFormsHistory);

// Core 13 Accounts
router.get('/accounts', auth, requireAdmin, getAllAccounts);
router.get('/account-directory', auth, requireAdmin, getAccountDirectory);
router.get('/account-requests', auth, requireAdmin, getAccountRequestCount);
router.put('/accounts/:id/password', auth, requireAdmin, updateAccountPassword);
router.post('/accounts', auth, requireAdmin, createAccount);
router.put('/accounts/:id/status', auth, requireAdmin, toggleCoreStatus);
router.post('/accounts/:id/reset-password', auth, requireAdmin, resetCorePassword);
router.delete('/accounts/:id', auth, requireAdmin, deleteCoreUser);

// Extended System Users (Pending, Approval, Temporary Reset Password)
router.get('/system-users', auth, requireAdmin, getAllSystemUsers);
router.put('/system-users/:id/approve', auth, requireAdmin, approveUser);
router.put('/system-users/:id/reject', auth, requireAdmin, rejectUser);
router.put('/system-users/:id/status', auth, requireAdmin, toggleUserStatus);
router.post('/system-users/:id/reset-password', auth, requireAdmin, adminResetPassword);
router.delete('/system-users/:id', auth, requireAdmin, deleteSystemUser);

// Locks & Date Movement
router.put('/reports/:departmentCode/:date/toggle-lock', auth, requireAdmin, toggleReportLock);
router.put('/reports/toggle-lock-all/:date', auth, requireAdmin, toggleLockAllReports);
router.get('/reports/check-target-date', auth, requireAdmin, checkTargetDate);
router.post('/reports/move-date', auth, requireAdmin, moveReportDate);

// Version Changelog Management
const { getChangelogHistory, publishChangelog, deleteChangelog } = require('../controllers/changelogController');
router.get('/changelog/history', auth, requireAdmin, getChangelogHistory);
router.post('/changelog', auth, requireAdmin, publishChangelog);
router.delete('/changelog/:id', auth, requireAdmin, deleteChangelog);

// Hospital Data Archive & Explorer
const { getArchiveTree, getArchiveDayDetails } = require('../controllers/dataArchiveController');
const { importArchiveDay } = require('../controllers/archiveImportController');
router.get('/data-archive/tree', auth, requireAdmin, getArchiveTree);
router.get('/data-archive/day/:date', auth, requireAdmin, getArchiveDayDetails);
if (require('../../../lan-trial/config.cjs').database === 'hospital_report_restore_ops') {
  router.post('/data-archive/import', auth, requireAdmin, importArchiveDay);
}
router.post('/data-archive/send-email', auth, requireAdmin, (req, res) => {
  res.status(503).json({ success: false, error: 'Bản thử LAN đã tắt gửi email.' });
});
const archiveTrash = require('../controllers/archiveTrashController');
router.get('/data-archive/trash', auth, requireAdmin, archiveTrash.listTrash);
router.post('/data-archive/trash/preview-delete', auth, requireAdmin, archiveTrash.previewDelete);
router.post('/data-archive/trash/delete-selected', auth, requireAdmin, archiveTrash.deleteSelected);
router.post('/data-archive/trash/:date', auth, requireAdmin, archiveTrash.moveToTrash);
router.delete('/data-archive/trash/:date', auth, requireAdmin, archiveTrash.restoreFromTrash);

module.exports = router;
