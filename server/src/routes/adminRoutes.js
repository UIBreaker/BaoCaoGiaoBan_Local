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
const { getShiftReportHistory, getShiftReportVersion } = require('../controllers/submissionHistoryController');
const { auth, adminOnly: requireAdmin, requirePermission } = require('../middleware/auth');

// Reports & Overview
router.get('/departments/:date', auth, requirePermission('admin_reports', 'view'), getDepartmentStatus);
router.get('/report-calendar', auth, requirePermission('admin_reports', 'view'), getReportCalendar);
router.get('/presentation/:date', auth, requirePermission('admin_presentation', 'view'), getPresentationData);
router.get('/analytics/stats', auth, requirePermission('admin_analytics', 'view'), getHospitalAnalytics);
router.get('/database-stats', auth, requirePermission('admin_database', 'view'), getDatabaseStats);
router.get('/reports-payload-size', auth, requirePermission('admin_database', 'view'), getReportsPayloadSize);
router.get('/audit-logs', auth, requirePermission('admin_database', 'view'), getAuditLogs);
router.get('/export-reports', auth, requirePermission('admin_reports', 'export'), exportReports);

// Submission History & Realtime Monitoring
router.get('/submission-history/shift-reports', auth, requirePermission('admin_reports', 'view'), getShiftReportHistory);
router.get('/submission-history/shift-reports/:reportId/versions/:versionId', auth, requirePermission('admin_reports', 'view'), getShiftReportVersion);

// Core 13 Accounts
router.get('/accounts', auth, requirePermission('admin_accounts', 'view'), getAllAccounts);
router.get('/account-directory', auth, requirePermission('admin_accounts', 'view'), getAccountDirectory);
router.get('/account-requests', auth, requirePermission('admin_accounts', 'view'), getAccountRequestCount);
router.put('/accounts/:id/password', auth, requirePermission('admin_accounts', 'edit'), updateAccountPassword);
router.post('/accounts', auth, requirePermission('admin_accounts', 'edit'), createAccount);
router.put('/accounts/:id/status', auth, requirePermission('admin_accounts', 'edit'), toggleCoreStatus);
router.post('/accounts/:id/reset-password', auth, requirePermission('admin_accounts', 'edit'), resetCorePassword);
router.delete('/accounts/:id', auth, requireAdmin, deleteCoreUser);

// Extended System Users
router.get('/system-users', auth, requirePermission('admin_accounts', 'view'), getAllSystemUsers);
router.put('/system-users/:id/approve', auth, requirePermission('admin_accounts', 'edit'), approveUser);
router.put('/system-users/:id/reject', auth, requirePermission('admin_accounts', 'edit'), rejectUser);
router.put('/system-users/:id/status', auth, requirePermission('admin_accounts', 'edit'), toggleUserStatus);
router.post('/system-users/:id/reset-password', auth, requirePermission('admin_accounts', 'edit'), adminResetPassword);
router.delete('/system-users/:id', auth, requireAdmin, deleteSystemUser);

// Locks & Date Movement
router.put('/reports/:departmentCode/:date/toggle-lock', auth, requirePermission('admin_reports', 'edit'), toggleReportLock);
router.put('/reports/toggle-lock-all/:date', auth, requirePermission('admin_reports', 'edit'), toggleLockAllReports);
router.get('/reports/check-target-date', auth, requirePermission('admin_reports', 'edit'), checkTargetDate);
router.post('/reports/move-date', auth, requirePermission('admin_reports', 'edit'), moveReportDate);

// Version Changelog Management
const { getChangelogHistory, publishChangelog, deleteChangelog } = require('../controllers/changelogController');
router.get('/changelog/history', auth, requireAdmin, getChangelogHistory);
router.post('/changelog', auth, requireAdmin, publishChangelog);
router.delete('/changelog/:id', auth, requireAdmin, deleteChangelog);

// Hospital Data Archive & Explorer
const { getArchiveTree, getArchiveDayDetails } = require('../controllers/dataArchiveController');
const { importArchiveDay } = require('../controllers/archiveImportController');
router.get('/data-archive/tree', auth, requirePermission('admin_archive', 'view'), getArchiveTree);
router.get('/data-archive/day/:date', auth, requirePermission('admin_archive', 'view'), getArchiveDayDetails);
if (require('../../../lan-trial/config.cjs').database === 'hospital_report_restore_ops') {
  router.post('/data-archive/import', auth, requirePermission('admin_archive', 'edit'), importArchiveDay);
}
router.post('/data-archive/send-email', auth, requirePermission('admin_archive', 'view'), (req, res) => {
  res.status(503).json({ success: false, error: 'Bản thử LAN đã tắt gửi email.' });
});
const archiveTrash = require('../controllers/archiveTrashController');
router.get('/data-archive/trash', auth, requirePermission('admin_archive', 'view'), archiveTrash.listTrash);
router.post('/data-archive/trash/preview-delete', auth, requirePermission('admin_archive', 'edit'), archiveTrash.previewDelete);
router.post('/data-archive/trash/delete-selected', auth, requirePermission('admin_archive', 'edit'), archiveTrash.deleteSelected);
router.post('/data-archive/trash/:date', auth, requirePermission('admin_archive', 'edit'), archiveTrash.moveToTrash);
router.delete('/data-archive/trash/:date', auth, requirePermission('admin_archive', 'edit'), archiveTrash.restoreFromTrash);

module.exports = router;
