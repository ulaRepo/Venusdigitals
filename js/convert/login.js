// digital-grownt\frontend\js\convert\login.js
// Login with network retries + Bearer token so "Unauthorized. Please login." does not appear after a valid login

var LOGIN_MAX_ATTEMPTS = 4;
var LOGIN_BASE_DELAY_MS = 1500;
var LOGIN_MAX_DELAY_MS = 5000;
// iOS + cold backend can exceed 25s; keep login attempt open longer
var LOGIN_TIMEOUT_MS = 60000;

function loginSleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function loginHasJwtCookie() {
  try {
    return /(?:^|;\s*)jwt=/.test(document.cookie || '');
  } catch (_) {
    return false;
  }
}

function loginIsTimeoutError(error) {
  if (!error) return false;
  var code = String(error.code || '');
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ERR_CANCELED') return true;
  var msg = String(error.message || '').toLowerCase();
  return msg.indexOf('timeout') >= 0 || msg.indexOf('timed out') >= 0;
}

function loginIsNetworkError(error) {
  if (!error) return false;
  if (loginIsTimeoutError(error)) return false;
  var code = String(error.code || '');
  if (code === 'ERR_NETWORK' || code === 'ERR_INTERNET_DISCONNECTED' || code === 'ENOTFOUND' || code === 'ECONNREFUSED') return true;
  if (!error.response) {
    var msg = String(error.message || '').toLowerCase();
    if (msg.indexOf('network') >= 0 || msg.indexOf('failed to fetch') >= 0 || msg.indexOf('load failed') >= 0) return true;
    // Safari often surfaces CORS/credential failures as TypeError with no response
    if (msg.indexOf('cors') >= 0) return true;
    return true; // retryable transport failure without HTTP response
  }
  return false;
}

function loginRetryMessage(error, attempt, maxAttempts) {
  var n = attempt + '/' + maxAttempts;
  if (loginIsTimeoutError(error)) {
    return 'Server is taking longer than usual. Retrying sign-in (' + n + ')…';
  }
  if (error && error.response && error.response.status >= 500) {
    return 'Server is temporarily unavailable. Retrying sign-in (' + n + ')…';
  }
  return 'Connecting to server. Retrying sign-in (' + n + ')…';
}

function loginIsUnauthorized(error) {
  return !!(error && error.response && error.response.status === 401);
}

function loginDestinationForUser(user) {
  user = user || {};
  if (user.role === 'ADMIN') return './admin/manageusers.html';
  return './user/dashboard.html';
}

function storeAuthSession(user, token) {
  // Persist JWT in both localStorage and sessionStorage for iOS Safari reliability
  var now = String(Date.now());
  try {
    if (user) localStorage.setItem('user', JSON.stringify(user));
    if (token) {
      localStorage.setItem('jwt_token', token);
      localStorage.setItem('token', token);
    }
    localStorage.setItem('dg_auth_ts', now);
  } catch (_) {}
  try {
    if (user) sessionStorage.setItem('user', JSON.stringify(user));
    if (token) {
      sessionStorage.setItem('jwt_token', token);
      sessionStorage.setItem('token', token);
    }
    sessionStorage.setItem('dg_just_logged_in', now);
  } catch (_) {}
}

function clearAuthSession() {
  try {
    localStorage.removeItem('user');
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('token');
    localStorage.removeItem('dg_auth_ts');
  } catch (_) {}
  try {
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('jwt_token');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('dg_just_logged_in');
  } catch (_) {}
}

/**
 * POST /auth/login with retries on weak network.
 * Real 400/401 validation (wrong password, unknown user) fail immediately — those messages stay accurate.
 * "Unauthorized. Please login." is NOT a login-credential error; it comes from missing token on other routes.
 */
async function postLoginWithFetch(payload) {
  var base = String((typeof window !== 'undefined' && window.API_BASE_URL) || '').replace(/\/$/, '');
  if (!base) throw new Error('API base URL not configured');

  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = null;
  if (controller) {
    timer = setTimeout(function () { try { controller.abort(); } catch (_) {} }, LOGIN_TIMEOUT_MS);
  }

  try {
    var res = await fetch(base + '/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error((data && (data.message || data.error)) || ('Login failed (' + res.status + ')'));
      err.response = { status: res.status, data: data };
      throw err;
    }
    // Normalize to axios-like shape used by the rest of login.js
    return { data: data, status: res.status };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function postLoginOnce(payload) {
  var client = (typeof api !== 'undefined' && api) || window.api;
  // Prefer axios when available; on transport failure fall back to fetch (more reliable on some iOS WebKits)
  if (client && typeof client.post === 'function') {
    try {
      return await client.post('/auth/login', payload, { timeout: LOGIN_TIMEOUT_MS });
    } catch (error) {
      if (error && error.response && error.response.status >= 400 && error.response.status < 500) {
        throw error;
      }
      // Fall through to fetch for network/timeout/CORS-shaped failures
      console.warn('[login] axios login failed, trying fetch fallback', error && (error.code || error.message));
    }
  }
  return await postLoginWithFetch(payload);
}

async function postLoginWithRetry(payload) {
  var lastError = null;
  for (var attempt = 1; attempt <= LOGIN_MAX_ATTEMPTS; attempt++) {
    try {
      var response = await postLoginOnce(payload);
      var body = (response && response.data) || {};
      // Success requires a JWT for iOS (cookie may be blocked)
      if (body && body.token) {
        return response;
      }
      if (body && body.success && body.user) {
        // Unusual but accept if server marked success
        return response;
      }
      throw new Error((body && body.message) || 'Login response missing token');
    } catch (error) {
      lastError = error;

      // Wrong credentials / validation — do not retry
      if (error.response && error.response.status >= 400 && error.response.status < 500) {
        throw error;
      }

      var retryable =
        loginIsNetworkError(error) ||
        loginIsTimeoutError(error) ||
        (error.response && error.response.status >= 500);

      if (!retryable || attempt >= LOGIN_MAX_ATTEMPTS) {
        break;
      }

      var delay = Math.min(LOGIN_BASE_DELAY_MS * Math.pow(1.35, attempt - 1), LOGIN_MAX_DELAY_MS);
      delay = Math.round(delay + Math.random() * 250);
      console.warn('[login] attempt ' + attempt + '/' + LOGIN_MAX_ATTEMPTS + ' failed; retrying in ' + delay + 'ms…', error && (error.code || error.message));
      showAlert('error', loginRetryMessage(error, attempt, LOGIN_MAX_ATTEMPTS));
      await loginSleep(delay);
    }
  }
  throw lastError || new Error('Login failed');
}

async function confirmJwtOrContinue(userFromLogin) {
  var client = (typeof api !== 'undefined' && api) || window.api;
  if (!client) return userFromLogin;

  for (var attempt = 1; attempt <= 6; attempt++) {
    try {
      var response = await client.get('/auth/me', { timeout: LOGIN_TIMEOUT_MS });
      if (response && response.data) {
        localStorage.setItem('user', JSON.stringify(response.data));
        return response.data;
      }
    } catch (error) {
      if (loginIsUnauthorized(error) && !loginHasJwtCookie() && !localStorage.getItem('jwt_token')) {
        throw error;
      }
      if (attempt < 6 && (loginIsNetworkError(error) || (error.response && error.response.status >= 500))) {
        var delay = Math.min(1500 * attempt, 6000);
        await loginSleep(delay);
        continue;
      }
      if (loginHasJwtCookie() || localStorage.getItem('jwt_token') || userFromLogin) {
        return userFromLogin || null;
      }
      throw error;
    }
  }
  return userFromLogin;
}

function goToApp(user, redirectFromServer) {
  // Always stay on the same origin with relative paths so iOS keeps localStorage/sessionStorage
  var dest = loginDestinationForUser(user);
  try {
    if (redirectFromServer && typeof redirectFromServer === 'string') {
      var r = String(redirectFromServer);
      if (r.indexOf('/admin/') >= 0) dest = './admin/manageusers.html';
      else if (r.indexOf('/user/') >= 0) dest = './user/dashboard.html';
    }
  } catch (_) {}
  try {
    var now = String(Date.now());
    localStorage.setItem('dg_auth_ts', now);
    sessionStorage.setItem('dg_just_logged_in', now);
  } catch (_) {}
  // Small delay helps iOS flush storage before navigation
  window.setTimeout(function () {
    window.location.replace(dest);
  }, 50);
}

function friendlyLoginError(error) {
  var data = (error && error.response && error.response.data) || {};
  var msg = data.message || data.error || (error && error.message) || 'Login failed';
  if (/unauthorized\.?\s*please login/i.test(String(msg))) {
    return 'Could not complete sign-in. Please try again.';
  }
  if (loginIsTimeoutError(error)) {
    return 'The server took too long to respond. Please try again in a moment.';
  }
  if (loginIsNetworkError(error)) {
    return 'Cannot reach the server from this device. Check your connection and try again.';
  }
  return String(msg);
}

document.addEventListener('DOMContentLoaded', function () {
  // Auth is JWT-only. No auto-redirect from login page; user must submit the form.

  var form = document.getElementById('loginForm') || document.querySelector('form');
  if (!form) return;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearAlert();

    var values = new FormData(form);
    var payload = {
      email: values.get('email'),
      password: values.get('password'),
      remember: values.get('remember') === 'on'
    };
    if (!String(payload.email || '').trim()) return showAlert('error', 'Email or username is required');
    if (!payload.password) return showAlert('error', 'Password is required');

    var submitBtn = form.querySelector('button[type="submit"]');
    var prevLabel = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = 'Signing in…';
    }

    var permissionPromise = Promise.resolve('default');
    try {
      if (typeof requestPushPermission === 'function') {
        permissionPromise = requestPushPermission();
      }
    } catch (_) {
      permissionPromise = Promise.resolve('default');
    }

    try {
      var response = await postLoginWithRetry(payload);
      var body = response.data || {};
      var user = body.user || {};
      var token = body.token || '';

      // Persist JWT BEFORE any follow-up authenticated calls (push, /me)
      storeAuthSession(user, token);

      try {
        user = (await confirmJwtOrContinue(user)) || user;
      } catch (confirmErr) {
        // Only abort if we have no token/cookie at all
        if (loginIsUnauthorized(confirmErr) && !token && !loginHasJwtCookie()) {
          clearAuthSession();
          throw confirmErr;
        }
      }

      // Push must never block or surface "Unauthorized. Please login."
      try {
        var permission = await permissionPromise;
        if (typeof setupPushIfNeeded === 'function') {
          await setupPushIfNeeded({ permission: permission });
        }
      } catch (pushErr) {
        console.warn('[login] push setup skipped:', pushErr && pushErr.message);
      }

      if (!token) {
        // Should not happen; login must return JWT for iOS (cookie may be blocked)
        throw new Error('Login succeeded but no token was returned');
      }

      showAlert('success', body.message || 'Login successful');

      window.setTimeout(function () {
        goToApp(user, body.redirect);
      }, 500);
    } catch (error) {
      // If token/cookie exists despite an error (secondary request failed), still enter app
      var tokenNow = null;
      try { tokenNow = localStorage.getItem('jwt_token'); } catch (_) {}
      if (tokenNow || loginHasJwtCookie()) {
        var cachedUser = null;
        try { cachedUser = JSON.parse(localStorage.getItem('user') || 'null'); } catch (_) {}
        showAlert('success', 'Connected. Opening your dashboard…');
        window.setTimeout(function () {
          goToApp(cachedUser, null);
        }, 400);
      } else {
        showAlert('error', friendlyLoginError(error));
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = prevLabel || 'Sign In';
      }
    }
  });
});

function clearAlert() {
  var el = document.getElementById('form-alert');
  if (el) el.remove();
}

function showAlert(type, text) {
  clearAlert();
  var box = document.createElement('div');
  box.id = 'form-alert';
  box.className = type === 'success'
    ? 'mb-4 flex items-start gap-3 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-300'
    : 'mb-4 flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300';
  var message = document.createElement('span');
  message.className = 'flex-1 leading-relaxed';
  message.textContent = String(text || '');
  var close = document.createElement('button');
  close.type = 'button';
  close.className = 'text-current opacity-70 hover:opacity-100 bg-transparent border-0 cursor-pointer text-lg leading-none';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  close.addEventListener('click', function () { box.remove(); });
  box.append(message, close);
  var form = document.querySelector('form');
  if (form) form.parentNode.insertBefore(box, form);
}
