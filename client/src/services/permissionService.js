import api from './api';

const permissionService = {
  getCatalog: async () => {
    const res = await api.get('/permissions/catalog');
    return res.data;
  },

  getMyPermissions: async () => {
    const res = await api.get('/permissions/me');
    return res.data;
  },

  getMatrix: async () => {
    const res = await api.get('/permissions/matrix');
    return res.data;
  },

  updateAccountPermissions: async (source, id, permissions) => {
    const res = await api.put(`/permissions/accounts/${source}/${id}`, { permissions });
    return res.data;
  },

  resetAccountPermissions: async (source, id) => {
    const res = await api.post(`/permissions/accounts/${source}/${id}/reset`);
    return res.data;
  }
};

export default permissionService;
