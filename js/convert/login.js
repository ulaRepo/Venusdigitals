// Project-1 style login flow adapted for Project-2 register/login form fields & redirects

function storeAuthSession(user, token) {
  try {
    if (user) localStorage.setItem('user', JSON.stringify(user));
    if (token) {
      localStorage.setItem('token', token);       // Project-1 key
      localStorage.setItem('jwt_token', token);   // Project-2 compatibility
    }
  } catch (_) {}
}

function clearAuthSession() {
  try {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    localStorage.removeItem('jwt_token');
  } catch (_) {}
}

function isAdminUser(user) {
  if (!user) return false;
  const role = String(user.role || '').toUpperCase();
  if (role === 'ADMIN') return true;
  if (user.isAdmin === true) return true;
  return false;
}

function goToApp(user, redirectFromServer) {
  // Project-1 role login: ADMIN → admin dashboard, else user dashboard
  var dest;
  if (redirectFromServer && typeof redirectFromServer === 'string') {
    dest = redirectFromServer;
    // Normalize absolute URLs to relative paths when possible
    if (/^https?:\/\//i.test(dest)) {
      try {
        var u = new URL(dest);
        if (u.pathname.indexOf('/admin/') >= 0) dest = './admin/manageusers.html';
        else if (u.pathname.indexOf('/user/') >= 0) dest = './user/dashboard.html';
      } catch (_) {}
    }
  } else if (isAdminUser(user)) {
    dest = './admin/manageusers.html';
  } else {
    dest = './user/dashboard.html';
  }
  window.location.href = dest;
}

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
  var form = document.getElementById('loginForm') || document.querySelector('form');
  if (form) form.parentNode.insertBefore(box, form);
}

document.addEventListener('DOMContentLoaded', function () {
  var form = document.getElementById('loginForm') || document.querySelector('form');
  if (!form) return;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearAlert();

    var values = new FormData(form);
    var email = String(values.get('email') || '').trim();
    var password = values.get('password') || '';
    if (!email) return showAlert('error', 'Email or username is required');
    if (!password) return showAlert('error', 'Password is required');

    var submitBtn = form.querySelector('button[type="submit"]');
    var prevLabel = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = 'Signing in…';
    }

    try {
      var client = (typeof api !== 'undefined' && api) || window.api;
      var response = await client.post('/auth/login', {
        email: email,
        password: password,
        remember: values.get('remember') === 'on'
      });
      var body = response.data || {};
      if (body.success && body.user) {
        if (body.token) {
          storeAuthSession(body.user, body.token);
        } else {
          storeAuthSession(body.user, null);
        }
        showAlert('success', body.message || 'Login successful');
        window.setTimeout(function () {
          goToApp(body.user, body.redirect);
        }, 400);
      } else {
        showAlert('error', body.error || body.message || 'Login failed');
      }
    } catch (err) {
      var data = (err && err.response && err.response.data) || {};
      var msg = data.error || data.message || 'Invalid credentials or server error';
      showAlert('error', msg);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = prevLabel || 'Sign In';
      }
    }
  });
});
