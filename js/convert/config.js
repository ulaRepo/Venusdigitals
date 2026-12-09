(() => {
  // const API_BASE_URL = 'http://127.0.0.1:3000';
  const API_BASE_URL = 'https://venusdigital-backend.onrender.com';
  window.API_BASE_URL = API_BASE_URL;

  /**
   * Read JWT from localStorage first, then sessionStorage.
   * iOS Safari can be stricter with storage timing after redirects; dual-read is safer.
   */
  function getStoredToken() {
    try {
      var t = localStorage.getItem('jwt_token') || localStorage.getItem('token') || '';
      if (t) return t;
    } catch (_) {}
    try {
      var t2 = sessionStorage.getItem('jwt_token') || sessionStorage.getItem('token') || '';
      if (t2) return t2;
    } catch (_) {}
    return '';
  }

  window.getStoredToken = getStoredToken;

  window.api = axios.create({
    baseURL: API_BASE_URL,
    withCredentials: true,
    timeout: 30000,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
  });

  // Always attach Bearer — required when iOS blocks cross-site jwt cookies
  window.api.interceptors.request.use((config) => {
    const token = getStoredToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = 'Bearer ' + token;
    }
    return config;
  });

  function pageLoginPathFromConfig() {
    const path = window.location.pathname || '';
    return path.includes('/user/') || path.includes('/admin/') ? '../login.html' : './login.html';
  }

  function isPublicPageCfg() {
    const path = window.location.pathname || '';
    return path === '/' || /(?:index|login|register|forgot-password|reset-password|reset)\.html$/i.test(path);
  }

  function isAuthLoginRequest(error) {
    try {
      const url = String((error.config && error.config.url) || '');
      return /\/auth\/login\b/.test(url);
    } catch (_) {
      return false;
    }
  }

  function justLoggedInWindow() {
    // Prefer localStorage (survives better than sessionStorage on some iOS navigations)
    try {
      const ts = Number(localStorage.getItem('dg_auth_ts') || 0);
      if (ts && (Date.now() - ts) < 120 * 1000) return true;
    } catch (_) {}
    try {
      const ts2 = Number(sessionStorage.getItem('dg_just_logged_in') || 0);
      if (ts2 && (Date.now() - ts2) < 120 * 1000) return true;
    } catch (_) {}
    return false;
  }

  window.api.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error && error.response && error.response.status;
      const noResponse = !error || !error.response;

      if (noResponse) {
        return Promise.reject(error);
      }

      if (isAuthLoginRequest(error)) {
        return Promise.reject(error);
      }

      if (status === 401) {
        // After a fresh login, ignore a transient 401 once (iOS cookie race). Keep token.
        if (justLoggedInWindow() && getStoredToken()) {
          return Promise.reject(error);
        }
        try {
          localStorage.removeItem('user');
          localStorage.removeItem('jwt_token');
          localStorage.removeItem('token');
          localStorage.removeItem('dg_auth_ts');
          sessionStorage.removeItem('jwt_token');
          sessionStorage.removeItem('token');
          sessionStorage.removeItem('dg_just_logged_in');
        } catch (_) {}
        try {
          const base = String(window.API_BASE_URL || '').replace(/\/$/, '');
          if (base) {
            fetch(base + '/auth/logout', { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } }).catch(function () {});
            fetch(base + '/auth/logout', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } }).catch(function () {});
          }
        } catch (_) {}
        if (!isPublicPageCfg()) {
          window.location.href = pageLoginPathFromConfig();
        }
      }
      return Promise.reject(error);
    }
  );
})();
