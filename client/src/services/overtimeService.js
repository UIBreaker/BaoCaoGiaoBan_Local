import api from './api';

async function parseBlobError(err) {
  if (err?.response?.data instanceof Blob) {
    try {
      const text = await err.response.data.text();
      const parsed = JSON.parse(text);
      err.response.data = parsed;
    } catch {
      // Keep original error if response body is not JSON.
    }
  }
  throw err;
}

const overtimeService = {
  getOverview: async (params = {}, signal) => {
    const res = await api.get('/overtime', { params, signal });
    return res.data;
  },

  getDepartmentLedger: async (departmentCode, month, signal) => {
    const res = await api.get('/overtime/department-ledger', {
      params: { departmentCode, month },
      signal,
      useCache: false
    });
    return res.data;
  },

  createReallocation: async (payload) => {
    const res = await api.post('/overtime/reallocations', payload);
    return res.data;
  },

  revertReallocation: async (id) => {
    const res = await api.delete(`/overtime/reallocations/${id}`);
    return res.data;
  },

  toggleMonthLock: async ({ month, isLocked, note = '' }) => {
    const res = await api.put('/overtime/month-lock', { month, isLocked, note });
    return res.data;
  },

  exportC08Excel: async (params = {}) => {
    let response;
    try {
      response = await api.get('/overtime/export', {
        params,
        responseType: 'blob'
      });
    } catch (err) {
      await parseBlobError(err);
    }
    const disposition = response.headers?.['content-disposition'] || '';
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || `Giay_Bao_Lam_Them_Gio_C08HD.xlsx`;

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
  }
};

export default overtimeService;
