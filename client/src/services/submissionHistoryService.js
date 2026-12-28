import api from './api';

const submissionHistoryService = {
  getShiftReportHistory: async (params, signal) => {
    const res = await api.get('/admin/submission-history/shift-reports', { params, signal, useCache: false });
    return res.data;
  },

  getShiftReportVersion: async (reportId, versionId, signal) => {
    const res = await api.get(`/admin/submission-history/shift-reports/${reportId}/versions/${versionId}`, {
      signal, useCache: false
    });
    return res.data;
  }
};

export default submissionHistoryService;
