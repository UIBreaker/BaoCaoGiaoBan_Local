import api from './api';

const submissionHistoryService = {
  /**
   * Lấy lịch sử nộp Báo Cáo Giao Ban 12 Khoa Phòng
   * @param {Object} params - { date, startDate, endDate, departmentCode, searchTerm, status }
   */
  getShiftReportHistory: async (params, signal) => {
    const res = await api.get('/admin/submission-history/shift-reports', { params, signal, useCache: false });
    return res.data;
  },

  getShiftReportVersion: async (reportId, versionId, signal) => {
    const res = await api.get(`/admin/submission-history/shift-reports/${reportId}/versions/${versionId}`, {
      signal, useCache: false
    });
    return res.data;
  },

  /**
   * Lấy lịch sử nộp Bản Ghi Biểu Mẫu Tùy Chỉnh (Custom Forms)
   * @param {Object} params - { date, startDate, endDate, formCode, formId, username, departmentCode, searchTerm }
   */
  getCustomFormsHistory: async (params, signal) => {
    const res = await api.get('/admin/submission-history/custom-forms', { params, signal, useCache: false });
    return res.data;
  }
};

export default submissionHistoryService;
