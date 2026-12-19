import axios from 'axios';

/**
 * API Service
 * Centralized Axios instance with:
 * - In-memory access token attachment (never localStorage)
 * - Scoped 401 auto-refresh (never triggers on public share or auth endpoints)
 * - Concurrent refresh queuing and 409 retry handling
 * - Blob error parsing so download endpoints surface server error messages
 */

const API_BASE_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000/api';

let currentToken = null;
let tokenUpdater = null;

export const setApiToken = (token) => {
  const previousToken = currentToken;
  currentToken = token;

  if (tokenUpdater && token !== previousToken) {
    tokenUpdater(token);
  }
};

export const setTokenUpdater = (updater) => {
  tokenUpdater = updater;
};

export const getApiToken = () => currentToken;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

const isNonRefreshableUrl = (url = '') => {
  return (
    url.includes('/auth/refresh') ||
    url.includes('/auth/login') ||
    url.includes('/auth/register') ||
    url.includes('/auth/logout') ||
    url.includes('/share/')
  );
};

// Parse JSON error body when Axios requested responseType: 'blob'
const parseBlobError = async (error) => {
  const data = error?.response?.data;
  if (data instanceof Blob && data.type?.includes('application/json')) {
    try {
      const text = await data.text();
      error.response.data = JSON.parse(text);
    } catch {
      // Keep original error if blob isn't valid JSON
    }
  }
  return error;
};

// ─── Request Interceptor: Attach auth token from memory ───
api.interceptors.request.use(
  (config) => {
    const token = currentToken;
    if (token && !config.skipAuth) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// ─── Response Interceptor: Scoped Auto-Refresh ───
let isRefreshing = false;
let failedQueue = [];
let globalRefreshPromise = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const doRefresh = () => {
  if (!globalRefreshPromise) {
    globalRefreshPromise = api
      .post('/auth/refresh', null, { skipAuth: true })
      .catch(async (err) => {
        // If another tab just rotated the token within the narrow grace window,
        // retry once after a short delay to pick up the updated cookie.
        if (err.response?.status === 409 && err.response?.data?.code === 'CONCURRENT_REFRESH') {
          await sleep(150);
          return api.post('/auth/refresh', null, { skipAuth: true });
        }
        throw err;
      })
      .finally(() => {
        globalRefreshPromise = null;
      });
  }
  return globalRefreshPromise;
};

const processQueue = (error, token = null) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) {
      reject(error);
    } else {
      resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (rawError) => {
    const error = await parseBlobError(rawError);
    const originalRequest = error.config;

    // If an authenticated user's account is suspended/disabled mid-session, clear auth cleanly
    const errorCode = error.response?.data?.code;
    if (
      error.response?.status === 403 &&
      (errorCode === 'ACCOUNT_SUSPENDED' || errorCode === 'ACCOUNT_DISABLED') &&
      !isNonRefreshableUrl(originalRequest?.url)
    ) {
      setApiToken(null);
      window.dispatchEvent(new Event('sv_logout'));
      return Promise.reject(error);
    }

    if (
      originalRequest &&
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !isNonRefreshableUrl(originalRequest.url) &&
      Boolean(originalRequest.headers?.Authorization)
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await doRefresh();
        const newToken = res.data.data.token;

        setApiToken(newToken);
        processQueue(null, newToken);

        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);

        // Only clear session & redirect if the server rejected the refresh (not transient network errors)
        if (refreshError.response) {
          setApiToken(null);
          window.dispatchEvent(new Event('sv_logout'));
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// ──────────────────────────────────────────────
// Auth API
// ──────────────────────────────────────────────

export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  getMe: () => api.get('/auth/me'),
  refresh: () => doRefresh(),
  logout: () => api.post('/auth/logout'),
  changePassword: (data) => api.put('/auth/change-password', data),
};

// ──────────────────────────────────────────────
// Files API
// ──────────────────────────────────────────────

export const filesAPI = {
  upload: (formData, config = {}) =>
    api.post('/files/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    }),

  getAll: (params = {}, config = {}) => api.get('/files', { params, ...config }),

  delete: (id) => api.delete(`/files/${id}`),

  rename: (id, newName) => api.put(`/files/${id}/rename`, { newName }),

  download: async (id, fileName) => {
    const response = await api.get(`/files/download/${id}`, {
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      link.remove();
      window.URL.revokeObjectURL(url);
    }, 100);
  },

  move: (id, folderId) => api.put(`/files/${id}/move`, { folderId }),

  copy: (id, folderId) => api.post(`/files/${id}/copy`, { folderId }),

  getBlob: async (id, config = {}) => {
    const res = await api.get(`/files/download/${id}`, { responseType: 'blob', ...config });
    return res.data;
  },
};

// ──────────────────────────────────────────────
// Folders API
// ──────────────────────────────────────────────

export const foldersAPI = {
  create: (name) => api.post('/folders', { name }),
  getAll: (config = {}) => api.get('/folders', config),
  delete: (id) => api.delete(`/folders/${id}`),
};

// ──────────────────────────────────────────────
// Share API
// ──────────────────────────────────────────────

export const shareAPI = {
  create: (fileId, options = {}) => api.post(`/share/${fileId}`, options),
  getFileLinks: (fileId) => api.get(`/share/file/${fileId}`),
  revoke: (linkId) => api.patch(`/share/${linkId}/revoke`),
  getInfo: (token) => api.get(`/share/${token}/info`, { skipAuth: true }),
  download: async (token, fileName, password = null) => {
    const payload = password ? { password } : {};
    const response = await api.post(
      `/share/${token}/download`,
      payload,
      {
        responseType: 'blob',
        skipAuth: true,
      }
    );
    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      link.remove();
      window.URL.revokeObjectURL(url);
    }, 100);
  },
};

// ──────────────────────────────────────────────
// Activity API
// ──────────────────────────────────────────────

export const activityAPI = {
  getLogs: (params = {}, config = {}) => api.get('/activity', { params, ...config }),
  getAnalytics: (config = {}) => api.get('/activity/analytics', config),
};

// ──────────────────────────────────────────────
// Admin API
// ──────────────────────────────────────────────

export const adminAPI = {
  getStats: (config = {}) => api.get('/admin/stats', config),
  getUsers: (params = {}, config = {}) => api.get('/admin/users', { params, ...config }),
  updateUserStatus: (id, status) => api.patch(`/admin/users/${id}/status`, { status }),
  updateUserRole: (id, role) => api.patch(`/admin/users/${id}/role`, { role }),
};

export default api;
