// Auth guard — JWT only (Bearer localStorage + httpOnly cookie).
// Slow network must NEVER kick a user with a valid JWT off protected pages.

/** Max attempts to reach /auth/me before treating network as weak */
var AUTH_ME_MAX_ATTEMPTS = 8;
/** Base delay between retries (ms); grows each attempt */
var AUTH_ME_BASE_DELAY_MS = 1500;
/** Cap between retries (ms) */
var AUTH_ME_MAX_DELAY_MS = 6000;
/** Per-request axios timeout (ms) */
var AUTH_ME_TIMEOUT_MS = 25000;

function pageLoginPath() {
  const path = window.location.pathname || '';
  return path.includes('/user/') || path.includes('/admin/') ? '../login.html' : './login.html';
}

function pageLandingPath() {
  const path = window.location.pathname || '';
  if (path.includes('/user/') || path.includes('/admin/')) return '../index.html';
  return './index.html';
}

/** JWT in localStorage (primary for cross-origin API calls) */
function getStoredJwt() {
  try {
    return localStorage.getItem('jwt_token') || localStorage.getItem('token') || '';
  } catch (_) {
    return '';
  }
}

/** True when browser exposes non-httpOnly jwt cookie name (best-effort) */
function hasJwtCookie() {
  try {
    const raw = document.cookie || '';
    return /(?:^|;\s*)jwt=/.test(raw);
  } catch (_) {
    return false;
  }
}

function hasCachedUser() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return !!(u && (u._id || u.id || u.email));
  } catch (_) {
    return false;
  }
}

/** Any sign that this browser holds a JWT session */
function hasAuthToken() {
  if (getStoredJwt()) return true;
  if (hasJwtCookie()) return true;
  if (hasCachedUser()) return true;
  try {
    const ts = Number(sessionStorage.getItem('dg_just_logged_in') || 0);
    if (ts && (Date.now() - ts) < 5 * 60 * 1000) return true;
  } catch (_) {}
  return false;
}

function justLoggedInRecently() {
  try {
    const ts = Number(sessionStorage.getItem('dg_just_logged_in') || 0);
    if (!ts) return false;
    return (Date.now() - ts) < 5 * 60 * 1000;
  } catch (_) {
    return false;
  }
}

function isNetworkOrTimeoutError(error) {
  if (!error) return true;
  if (!error.response) return true;
  const code = error.code || '';
  if (code === 'ECONNABORTED' || code === 'ERR_NETWORK' || code === 'ETIMEDOUT') return true;
  const msg = String(error.message || '').toLowerCase();
  if (msg.includes('network') || msg.includes('timeout') || msg.includes('failed to fetch')) return true;
  return false;
}

function isUnauthorizedError(error) {
  return !!(error && error.response && error.response.status === 401);
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/** Clear local JWT markers and ask server to clear httpOnly jwt cookie */
async function hardForceLogout(options) {
  options = options || {};
  const redirect = options.redirect !== false;
  try { sessionStorage.removeItem('dg_just_logged_in'); } catch (_) {}
  try {
    localStorage.removeItem('user');
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('token');
  } catch (_) {}
  try {
    const client = (typeof api !== 'undefined' && api) || window.api;
    if (client) {
      await client.get('/auth/logout', { timeout: 8000 }).catch(function () {});
      await client.post('/auth/logout', {}, { timeout: 8000 }).catch(function () {});
    } else if (typeof fetch === 'function' && window.API_BASE_URL) {
      const base = String(window.API_BASE_URL || '').replace(/\/$/, '');
      await fetch(base + '/auth/logout', { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } }).catch(function () {});
      await fetch(base + '/auth/logout', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } }).catch(function () {});
    }
  } catch (_) {}
  if (redirect && isProtectedFrontendPath()) {
    window.location.href = pageLoginPath();
  }
}

function showNetworkStayToast(message) {
  try {
    var id = 'auth-network-stay-toast';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99998;max-width:min(92vw,420px);padding:12px 16px;border-radius:12px;background:#111;color:#fff;border:1px solid #2a2a2a;font:500 13px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;';
      document.body.appendChild(el);
    }
    el.textContent = message || 'Connection is slow. You are still signed in — reload the page when your network improves.';
    el.style.display = 'block';
    clearTimeout(el.__t);
    el.__t = setTimeout(function () { el.style.display = 'none'; }, 8000);
  } catch (_) {}
}

/**
 * Call /auth/me with retries.
 * - Definitive 401 → fail (invalid JWT)
 * - Network/timeouts → retry; caller keeps user on page if JWT present
 */
async function fetchAuthMeWithRetry(options) {
  options = options || {};
  const maxAttempts = options.maxAttempts != null ? options.maxAttempts : AUTH_ME_MAX_ATTEMPTS;
  const client = (typeof api !== 'undefined' && api) || window.api;
  if (!client) throw new Error('API client not ready');

  let lastError = null;
  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await client.get('/auth/me', { timeout: AUTH_ME_TIMEOUT_MS });
      if (response && response.data) {
        localStorage.setItem('user', JSON.stringify(response.data));
        return response.data;
      }
      throw new Error('Empty /auth/me response');
    } catch (error) {
      lastError = error;

      if (isUnauthorizedError(error)) {
        await hardForceLogout({ redirect: false });
        throw error;
      }

      const canRetry =
        isNetworkOrTimeoutError(error) ||
        (error.response && error.response.status >= 500) ||
        (error.response && error.response.status === 429);

      if (!canRetry || attempt >= maxAttempts) {
        throw error;
      }

      var delay = Math.min(
        AUTH_ME_BASE_DELAY_MS * Math.pow(1.4, attempt - 1),
        AUTH_ME_MAX_DELAY_MS
      );
      delay = Math.round(delay + Math.random() * 300);
      console.warn(
        '[auth] /auth/me attempt ' + attempt + '/' + maxAttempts +
        ' failed (' + (error.message || 'network') + '). Retrying in ' + delay + 'ms…'
      );
      await sleep(delay);
    }
  }
  throw lastError || new Error('Auth check failed');
}

/**
 * Returns true if JWT auth should be treated as active.
 * Network failures with a stored JWT → true (stay on dashboard).
 * Only definitive 401 / no token → false.
 */
async function isLoggedIn() {
  try {
    await fetchAuthMeWithRetry();
    return true;
  } catch (error) {
    if (isUnauthorizedError(error)) {
      await hardForceLogout({ redirect: false });
      return false;
    }
    // Slow / offline network — keep JWT session alive on the client
    if (hasAuthToken()) {
      console.warn('[auth] Network weak; keeping JWT session. User stays on page.');
      showNetworkStayToast('Connection is slow. You are still signed in — try reloading this page.');
      return true;
    }
    try { localStorage.removeItem('user'); } catch (_) {}
    return false;
  }
}

function getCurrentUser() {
  try { return JSON.parse(localStorage.getItem('user')); } catch (_) { return null; }
}

async function logout() {
  await hardForceLogout({ redirect: false });
  window.location.href = pageLoginPath();
}

async function requireAuthPage() {
  // JWT present but /auth/me cannot be reached → still allow protected page
  if (hasAuthToken()) {
    try {
      await fetchAuthMeWithRetry({ maxAttempts: AUTH_ME_MAX_ATTEMPTS });
      return true;
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await hardForceLogout({ redirect: false });
        window.location.href = pageLoginPath();
        return false;
      }
      // Network / server errors — stay put
      showNetworkStayToast('Some data could not load because of a slow connection. You are still signed in — reload when ready.');
      return true;
    }
  }
  // No token at all
  window.location.href = pageLoginPath();
  return false;
}

async function requireAdmin() {
  try {
    const user = await fetchAuthMeWithRetry();
    if (!user || user.role !== 'ADMIN') {
      window.location.href = pageLandingPath();
      return false;
    }
    return true;
  } catch (error) {
    if (isUnauthorizedError(error)) {
      await hardForceLogout({ redirect: false });
      window.location.href = '../login.html';
      return false;
    }
    // Network weak: trust cached admin user + JWT
    if (isNetworkOrTimeoutError(error) || (error.response && error.response.status >= 500)) {
      const cached = getCurrentUser();
      if (cached && cached.role === 'ADMIN' && hasAuthToken()) {
        console.warn('[auth] Network weak; keeping admin JWT session from cache.');
        showNetworkStayToast('Connection is slow. You are still signed in as admin — reload to refresh data.');
        return true;
      }
      if (hasAuthToken()) {
        showNetworkStayToast('Connection is slow. You are still signed in — reload to refresh data.');
        return true;
      }
    }
    if (hasAuthToken()) {
      showNetworkStayToast('Connection is slow. You are still signed in — reload to refresh data.');
      return true;
    }
    window.location.href = '../login.html';
    return false;
  }
}

function isProtectedFrontendPath() {
  const path = window.location.pathname || '';
  return path.includes('/user/') || path.includes('/admin/');
}

function showAuthWaitOverlay(show) {
  var id = 'auth-network-wait';
  var el = document.getElementById(id);
  if (!show) {
    if (el) el.remove();
    return;
  }
  if (el) return;
  el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);color:#fff;font:500 14px system-ui,sans-serif;';
  el.innerHTML = '<div style="text-align:center;padding:20px 28px;border-radius:14px;background:#111;border:1px solid #1e1e1e;max-width:300px;">' +
    '<div style="margin-bottom:10px;font-size:22px;">⏳</div>' +
    '<div style="margin-bottom:6px;">Connecting to server…</div>' +
    '<div style="font-size:12px;color:#888;">Slow network detected. Please wait — you will not be logged out.</div>' +
    '</div>';
  document.documentElement.appendChild(el);
}

async function protectCurrentFrontendPage() {
  const path = window.location.pathname || '';
  if (!isProtectedFrontendPath()) return true;

  document.documentElement.style.visibility = 'hidden';
  var hadToken = hasAuthToken();
  if (hadToken) showAuthWaitOverlay(true);

  var allowed = false;
  try {
    allowed = path.includes('/admin/') ? await requireAdmin() : await requireAuthPage();
  } finally {
    showAuthWaitOverlay(false);
  }

  // Always show the shell if JWT is present — even when data fetch is slow
  if (allowed || hasAuthToken()) {
    document.documentElement.style.visibility = 'visible';
    return true;
  }
  return false;
}

function pushSupported() {
  return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;
}

function requestPushPermission() {
  if (!pushSupported() || Notification.permission === 'denied') return Promise.resolve(Notification.permission);
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Promise.resolve(Notification.permission);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

async function getOrCreatePushSubscription() {
  if (!pushSupported() || Notification.permission !== 'granted') return null;
  const configResponse = await api.get('/auth/push-config');
  if (!configResponse.data?.enabled || !configResponse.data?.publicKey) return null;
  const registration = await navigator.serviceWorker.register('../sw.js').catch(() => navigator.serviceWorker.ready);
  const reg = registration && registration.active ? registration : await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(configResponse.data.publicKey)
    });
  }
  return subscription;
}

async function setupPushIfNeeded(opts) {
  opts = opts || {};
  try {
    const permission = opts.permission || Notification.permission;
    if (permission !== 'granted') return false;
    const subscription = await getOrCreatePushSubscription();
    if (!subscription) return false;
    const payload = { subscription: subscription.toJSON ? subscription.toJSON() : subscription };
    try {
      await api.post('/auth/push-subscribe', payload);
      try { localStorage.removeItem('pendingPushSubscription'); } catch (_) {}
      return true;
    } catch (error) {
      try { localStorage.setItem('pendingPushSubscription', JSON.stringify(payload.subscription)); } catch (_) {}
      if (error.response?.status !== 401) throw error;
      return false;
    }
  } catch (error) {
    console.warn('[push] setup failed', error && error.message);
    return false;
  }
}

async function setupPublicPush(opts) {
  return setupPushIfNeeded(opts);
}

function addNotificationButton() {
  if (!pushSupported() || !document.body || document.getElementById('enable-browser-notifications')) return;
  if (Notification.permission === 'granted' || Notification.permission === 'denied') return;

  const button = document.createElement('button');
  button.id = 'enable-browser-notifications';
  button.type = 'button';
  button.setAttribute('aria-label', 'Enable browser notifications');
  button.innerHTML = '<span aria-hidden="true">🔔</span><span>Enable notifications</span>';
  button.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:9999;display:flex;align-items:center;gap:8px;padding:12px 16px;border:1px solid rgba(0,212,154,.45);border-radius:999px;background:#111;color:#fff;font:600 13px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);cursor:pointer;';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.style.opacity = '0.65';
    const permission = await requestPushPermission();
    let enabled = false;
    if (permission === 'granted') {
      enabled = isProtectedFrontendPath() ? await setupPushIfNeeded({ permission }) : await setupPublicPush({ permission });
    }
    if (enabled || permission === 'denied') {
      button.remove();
      return;
    }
    button.disabled = false;
    button.style.opacity = '1';
  });
  document.body.appendChild(button);
}

async function initializePushForCurrentPage() {
  if (!pushSupported()) return;
  if (Notification.permission === 'granted' && isProtectedFrontendPath()) {
    await setupPushIfNeeded({ permission: 'granted' });
    return;
  }
  if (Notification.permission === 'default') addNotificationButton();
}

function bindLogoutControls() {
  document.addEventListener('submit', async (event) => {
    const form = event.target.closest('form[data-auth-logout], form[action*="/logout"], form[action="logout"]');
    if (!form) return;
    event.preventDefault();
    await logout();
  });
  document.addEventListener('click', async (event) => {
    const control = event.target.closest('[data-auth-logout], a[href*="/logout"]');
    if (!control) return;
    event.preventDefault();
    await logout();
  });
}

try {
  window.hardForceLogout = hardForceLogout;
  window.logout = logout;
  window.isLoggedIn = isLoggedIn;
  window.requireAuthPage = requireAuthPage;
  window.requireAdmin = requireAdmin;
  window.hasAuthToken = hasAuthToken;
  window.showNetworkStayToast = showNetworkStayToast;
} catch (_) {}

document.addEventListener('DOMContentLoaded', async () => {
  bindLogoutControls();
  const allowed = await protectCurrentFrontendPage();
  if (!allowed) return;
  await initializePushForCurrentPage();
});
