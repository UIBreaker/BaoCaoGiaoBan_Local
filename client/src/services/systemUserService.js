import api from './api';

const systemUserService = {
  getAllSystemUsers: async () => {
    const response = await api.get('/admin/system-users', { useCache: false });
    return response.data;
  },
  getAccountRequestCount: async (signal) => {
    const response = await api.get('/admin/account-requests', { useCache: false, signal });
    return response.data.data.count;
  },
  approveUser: async (id) => {
    const response = await api.put(`/admin/system-users/${id}/approve`);
    return response.data;
  },
  rejectUser: async (id) => {
    const response = await api.put(`/admin/system-users/${id}/reject`);
    return response.data;
  },
  toggleUserStatus: async (id, status) => {
    const response = await api.put(`/admin/system-users/${id}/status`, { status });
    return response.data;
  },
  adminResetPassword: async (id) => {
    const response = await api.post(`/admin/system-users/${id}/reset-password`);
    return response.data;
  },
  deleteSystemUser: async (id, { adminPassword, confirmation }) => {
    const response = await api.delete(`/admin/system-users/${id}`, { data: { adminPassword, confirmation } });
    return response.data;
  }
};

export default systemUserService;
