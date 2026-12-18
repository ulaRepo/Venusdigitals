// Project-1 style auth.js + Project-2 data-auth-logout binding
// Clears localStorage tokens/user and server JWT cookie on logout

async function isLoggedIn() {
  try {
    const client = (typeof api !== 'undefined' && api) || window.api;
    const { data } = await client.get('/auth/me');
    localStorage.setItem('user', JSON.stringify(data));
    return true;
  } catch {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('authToken');
    return false;
  }
}

function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem('user'));
  } catch {
    return null;
  }
}

function getToken() {
  return localStorage.getItem('token') || localStorage.getItem('jwt_token') || null;
}

function clearClientSession() {
  try {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('authToken');
    sessionStorage.removeItem('dg_just_logged_in');
  } catch (_) {}
}

function pageLoginPath() {
  const path = window.location.pathname || '';
  if (path.includes('/user/') || path.includes('/admin/')) {
    return '../login.html';
  }
  return './login.html';
}

function goToLoginAfterLogout() {
  var dest = pageLoginPath();
  try {
    window.location.replace(dest);
  } catch (_) {
    window.location.href = dest;
  }
}

/**
 * Logout:
 * 1) Clear client storage immediately (token + user)
 * 2) Ask backend to clear the httpOnly jwt cookie
 * 3) Hard-navigate to login (never stay on dashboard)
 */
async function logout() {
  // 1) Clear client-side session first so a failed network call still logs the user out locally
  clearClientSession();

  // 2) Clear server cookie (fire-and-forget style with short await when possible)
  try {
    const client = (typeof api !== 'undefined' && api) || window.api;
    if (client) {
      try {
        await client.post('/auth/logout');
      } catch (_) {
        try {
          await client.get('/auth/logout');
        } catch (__) {}
      }
    } else {
      var base = '';
      try { base = String(window.API_BASE_URL || '').replace(/\/$/, ''); } catch (_) {}
      var url = (base || '') + '/auth/logout';
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(url);
        }
      } catch (_) {}
      try {
        fetch(url, { method: 'POST', credentials: 'include', keepalive: true }).catch(function () {});
      } catch (_) {}
    }
  } catch (_) {}

  // 3) Leave the page
  goToLoginAfterLogout();
}

async function requireAuthPage() {
  const ok = await isLoggedIn();
  if (!ok) {
    window.location.href = pageLoginPath();
    return false;
  }
  return true;
}

async function requireAdmin() {
  try {
    const client = (typeof api !== 'undefined' && api) || window.api;
    const { data } = await client.get('/auth/me');
    localStorage.setItem('user', JSON.stringify(data));
    const role = String((data && data.role) || '').toUpperCase();
    const isAdminFlag = !!(data && data.isAdmin);
    if (!data || (role !== 'ADMIN' && !isAdminFlag)) {
      window.location.href = '../user/dashboard.html';
      return false;
    }
    return true;
  } catch {
    clearClientSession();
    window.location.href = pageLoginPath();
    return false;
  }
}

async function protectCurrentFrontendPage() {
  const path = window.location.pathname || '';
  if (path.includes('/admin/')) {
    return requireAdmin();
  }
  if (path.includes('/user/')) {
    return requireAuthPage();
  }
  return true;
}

/**
 * Wire every Project-2 logout control:
 * - form[data-auth-logout]
 * - a/button [data-auth-logout]
 * - links whose href contains /logout
 * - elements with text "Log out" / "Logout"
 */
function bindLogoutControls() {
  if (window.__dg_logout_bound) return;
  window.__dg_logout_bound = true;

  function isLogoutTarget(el) {
    if (!el || !el.closest) return null;
    var hit =
      el.closest('form[data-auth-logout], form[action*="/logout"], form[action="logout"]') ||
      el.closest('[data-auth-logout]') ||
      el.closest('a[href*="/logout"]') ||
      el.closest('button.sb-logout, .sb-logout, [data-logout], #logout-btn, #admin-sidebar-logout-form, a.sb-logout');
    if (hit) return hit;

    var node = el.closest('a, button, [role="button"], .sb-cell, div.cursor-pointer');
    if (!node) return null;
    var text = (node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (text === 'logout' || text === 'log out' || text === 'sign out' || text === 'signout') {
      return node;
    }
    return null;
  }

  document.addEventListener('submit', function (event) {
    var form = event.target && event.target.closest
      ? event.target.closest('form[data-auth-logout], form[action*="/logout"], form[action="logout"]')
      : null;
    if (!form) return;
    event.preventDefault();
    event.stopPropagation();
    logout();
  }, true);

  document.addEventListener('click', function (event) {
    var control = isLogoutTarget(event.target);
    if (!control) return;
    // If it's a normal nav link that is not logout, ignore
    event.preventDefault();
    event.stopPropagation();
    logout();
  }, true);
}

// Bind as early as possible so dashboard logout buttons work even before full page scripts finish
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () {
    bindLogoutControls();
  });
} else {
  bindLogoutControls();
}

// Also bind on DOMContentLoaded for protect + push-compatible entry
document.addEventListener('DOMContentLoaded', async function () {
  bindLogoutControls();
  // Only auto-protect when on /user/ or /admin/ paths
  try {
    var path = window.location.pathname || '';
    if (path.includes('/user/') || path.includes('/admin/')) {
      await protectCurrentFrontendPage();
    }
  } catch (_) {}
});

// Expose for inline scripts and Project-2 pages
window.isLoggedIn = isLoggedIn;
window.getCurrentUser = getCurrentUser;
window.getToken = getToken;
window.logout = logout;
window.clearClientSession = clearClientSession;
window.requireAuthPage = requireAuthPage;
window.requireAdmin = requireAdmin;
window.protectCurrentFrontendPage = protectCurrentFrontendPage;
window.bindLogoutControls = bindLogoutControls;
