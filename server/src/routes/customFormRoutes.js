const express = require('express');
const router = express.Router();
const {
  getAllForms,
  getFormByCode,
  createForm,
  updateForm,
  deleteForm,
  submitFormData,
  getFormSubmissions,
  deleteFormSubmission,
  updateFormSubmission,
  getTrackerData,
  getUniversalTrackerFeed
} = require('../controllers/customFormController');
const { auth, adminOnly: requireAdmin } = require('../middleware/auth');

router.use(auth);

router.get('/', getAllForms);
router.get('/feed/tracker-data', getUniversalTrackerFeed);
router.get('/:code', getFormByCode);
router.post('/', requireAdmin, createForm);
router.put('/:id', requireAdmin, updateForm);
router.delete('/:id', requireAdmin, deleteForm);

router.post('/:code/submit', submitFormData);
router.get('/:code/submissions', getFormSubmissions);
router.put('/:code/submissions/:submissionId', updateFormSubmission);
router.delete('/:code/submissions/:submissionId', deleteFormSubmission);
router.get('/:code/tracker', getTrackerData);

module.exports = router;
