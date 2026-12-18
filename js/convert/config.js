// Project-1 style config.js adapted for Project-2 (token key compatibility)
const API_BASE_URL = 'https://venusdigital-backend.onrender.com';

// const API_BASE_URL = 'http://127.0.0.1:3000';

window.API_BASE_URL = API_BASE_URL;

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  }
});

// Expose for any Project-2 scripts that use window.api
window.api = api;

api.interceptors.request.use(
  (config) => {
    // Support both Project-1 "token" and Project-2 "jwt_token" keys
    const token =
      localStorage.getItem('token') ||
      localStorage.getItem('jwt_token') ||
      null;
    if (token) {
      config.headers.Authorization = 'Bearer ' + token;
    }
    return config;
  },
  (err) => Promise.reject(err)
);

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response && err.response.status === 401) {
      // Do not force-logout on the login endpoint itself
      try {
        const url = String((err.config && err.config.url) || '');
        if (/\/auth\/(admin-)?login\b/.test(url)) {
          return Promise.reject(err);
        }
      } catch (_) {}

      localStorage.removeItem('user');
      localStorage.removeItem('token');
      localStorage.removeItem('jwt_token');
      const path = window.location.pathname || '';
      if (!/login\.html$|register\.html$|forgot-password\.html$|reset-password\.html$|admin-login\.html$/i.test(path)) {
        if (path.includes('/user/') || path.includes('/admin/')) {
          window.location.href = '../login.html';
        } else {
          window.location.href = './login.html';
        }
      }
    }
    return Promise.reject(err);
  }
);
