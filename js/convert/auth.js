// Project-1 style auth.js adapted for Project-2 paths and role login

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

async function logout() {
  try {
    const client = (typeof api !== 'undefined' && api) || window.api;
    await client.get('/auth/logout');
  } catch (_) {}
  localStorage.removeItem('user');
  localStorage.removeItem('token');
  localStorage.removeItem('jwt_token');
  const path = window.location.pathname || '';
  if (path.includes('/user/') || path.includes('/admin/')) {
    window.location.href = '../login.html';
  } else {
    window.location.href = './login.html';
  }
}

async function requireAuthPage() {
  const ok = await isLoggedIn();
  if (!ok) {
    const path = window.location.pathname || '';
    if (path.includes('/user/') || path.includes('/admin/')) {
      window.location.href = '../login.html';
    } else {
      window.location.href = './login.html';
    }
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
      // Non-admin → send to user area (Project-1 style role gate)
      window.location.href = '../user/dashboard.html';
      return false;
    }
    return true;
  } catch {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    localStorage.removeItem('jwt_token');
    window.location.href = '../login.html';
    return false;
  }
}

// Project-2 pages may call protectCurrentFrontendPage — keep a thin compatible wrapper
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

// Expose for inline scripts and Project-2 pages
window.isLoggedIn = isLoggedIn;
window.getCurrentUser = getCurrentUser;
window.getToken = getToken;
window.logout = logout;
window.requireAuthPage = requireAuthPage;
window.requireAdmin = requireAdmin;
window.protectCurrentFrontendPage = protectCurrentFrontendPage;
