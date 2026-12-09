import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 25000,
});

// High-speed In-Memory Cache Storage
const memoryCache = new Map();
const defaultTtl = 25000;

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of memoryCache) {
    if (entry.expiresAt <= now) memoryCache.delete(key);
  }
}

const cacheCleanup = setInterval(pruneCache, defaultTtl);
cacheCleanup.unref?.();
const cacheKeyFor = config => `${config.headers?.Authorization || ''}_${config.url}_${JSON.stringify(config.params || {})}`;

export const clearApiCache = (urlPattern) => {
  if (!urlPattern) {
    memoryCache.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key.includes(urlPattern)) {
      memoryCache.delete(key);
    }
  }
};

api.interceptors.request.use((config) => {
  pruneCache();
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Mutating requests (POST/PUT/DELETE) automatically invalidate relevant cache
  const method = config.method?.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH') {
    clearApiCache();
  }

  // In-Memory Fast Cache for GET requests
  if (method === 'GET' && config.useCache !== false) {
    const cacheKey = cacheKeyFor(config);
    const cached = memoryCache.get(cacheKey);
    const ttl = config.cacheTTL ?? defaultTtl;

    if (cached && (Date.now() - cached.timestamp < ttl)) {
      config.adapter = () => Promise.resolve({
        data: cached.data,
        status: 200,
        statusText: 'OK (From Fast Cache)',
        headers: config.headers,
        config,
        request: {},
        fromApiCache: true
      });
    }
  }

  return config;
});

api.interceptors.response.use(
  (response) => {
    // Cache successful GET responses
    const config = response.config;
    if (config.method?.toUpperCase() === 'GET' && config.useCache !== false && response.status === 200 && !response.fromApiCache) {
      const cacheKey = cacheKeyFor(config);
      memoryCache.set(cacheKey, {
        data: response.data,
        timestamp: Date.now(),
        expiresAt: Date.now() + (config.cacheTTL ?? defaultTtl)
      });
    }
    return response;
  },
  (error) => {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      error.message = 'Máy chủ phản hồi quá chậm. Hãy kiểm tra kết quả đã lưu trước khi thử lại.';
    }
    if (error.response && error.response.status === 401) {
      const isAuthEndpoint = ['/auth/login', '/auth/register', '/auth/change-password'].includes(error.config?.url);
      const sentAuthorization = error.config?.headers?.Authorization;
      const currentToken = localStorage.getItem('token');
      // Only clear token and redirect if an authenticated session expired, NOT on a failed login attempt
      if (!isAuthEndpoint && currentToken && sentAuthorization === `Bearer ${currentToken}`) {
        localStorage.removeItem('token');
        clearApiCache();
        if (window.location.pathname !== '/' && window.location.pathname !== '/login') {
          window.location.href = '/';
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
