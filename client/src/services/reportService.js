import api from './api';

const reportService = {
  createOrUpdateReport: async (data) => {
    const response = await api.post('/reports', data);
    return response.data;
  },
  saveReport: async (data) => {
    const response = await api.post('/reports', data);
    return response.data;
  },
  getReport: async (departmentCode, date) => {
    const response = await api.get(`/reports/${departmentCode}/${date}`, { useCache: false });
    return response.data;
  },
  getOvertimeUsage: async (date, excludeDepartment = '', excludeDate = '') => {
    const response = await api.get('/reports/overtime-usage', {
      params: { date, excludeDepartment, excludeDate },
      useCache: false
    });
    return response.data;
  },
  exportDailyOvertimeExcel: async (departmentCode, date) => {
    try {
      const response = await api.get(`/reports/${departmentCode}/${date}/overtime-export`, {
        responseType: 'blob',
        useCache: false
      });
      const disposition = response.headers?.['content-disposition'] || '';
      const match = /filename="?([^"]+)"?/i.exec(disposition);
      const filename = match?.[1] || `Giay_Bao_Lam_Them_Gio_C08HD_${String(departmentCode || '').toUpperCase()}_${date}.xlsx`;

      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      return filename;
    } catch (err) {
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.error) throw new Error(parsed.error);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
      throw new Error(err?.response?.data?.error || err?.message || 'Không thể xuất file làm thêm giờ Mẫu C08-HD.');
    }
  },
  getReportsByDate: async (date) => {
    const response = await api.get(`/admin/departments/${date}`);
    return response.data;
  },
  getAllReportsByDate: async (date) => {
    const response = await api.get(`/admin/presentation/${date}`);
    return response.data;
  },
  getPresentationData: async (date) => {
    const response = await api.get(`/admin/presentation/${date}`);
    return response.data;
  },
  getHospitalAnalytics: async (range = 'day', date = '') => {
    const response = await api.get('/admin/analytics/stats', {
      params: { range, date }
    });
    return response.data;
  },
  getDepartmentStatus: async (date) => {
    const response = await api.get(`/admin/departments/${date}`);
    return response.data;
  },
  getReportCalendar: async (month) => {
    const response = await api.get('/admin/report-calendar', { params: { month }, useCache: false });
    return response.data;
  },
  deleteReport: async (departmentCode, date) => {
    const response = await api.delete(`/reports/${departmentCode}/${date}`);
    return response.data;
  },
  getDatabaseStats: async () => {
    const response = await api.get('/admin/database-stats', { useCache: false });
    return response.data;
  },
  getReportsPayloadSize: async (date) => {
    const response = await api.get('/admin/reports-payload-size', { params: { date }, useCache: false });
    return response.data;
  },
  exportHospitalReportExcel: async (date) => {
    const response = await api.get(`/admin/export-reports?date=${date}`, {
      responseType: 'blob',
    });
    return response;
  },
  toggleReportLock: async (departmentCode, date, isLocked) => {
    const response = await api.put(`/admin/reports/${departmentCode}/${date}/toggle-lock`, { isLocked });
    return response.data;
  },
  toggleLockReport: async (departmentCode, date, isLocked) => {
    const response = await api.put(`/admin/reports/${departmentCode}/${date}/toggle-lock`, { isLocked });
    return response.data;
  },
  toggleLockAllReports: async (date, isLocked) => {
    const response = await api.put(`/admin/reports/toggle-lock-all/${date}`, { isLocked });
    return response.data;
  },
  toggleLockAll: async (date, isLocked) => {
    const response = await api.put(`/admin/reports/toggle-lock-all/${date}`, { isLocked });
    return response.data;
  },
  checkTargetDate: async (departmentCode, targetDate) => {
    const response = await api.get('/admin/reports/check-target-date', {
      params: { departmentCode, targetDate }
    });
    return response.data;
  },
  moveReportDate: async ({ departmentCode, fromDate, toDate }) => {
    const response = await api.post('/admin/reports/move-date', {
      departmentCode,
      fromDate,
      toDate
    });
    return response.data;
  }
};

export default reportService;
