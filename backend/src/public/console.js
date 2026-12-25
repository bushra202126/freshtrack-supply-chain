/**
 * Client script for the FreshTrack Faculty Evaluation Console.
 */
let authToken = '';

const outputEl = document.getElementById('output');
const authStatusEl = document.getElementById('auth-status');
const dbBadgeEl = document.getElementById('db-badge');
const mlBadgeEl = document.getElementById('ml-badge');
const swaggerLinkEl = document.querySelector('.btn-link');
const qrPreviewWrap = document.getElementById('qr-preview-wrap');
const qrPreviewImg = document.getElementById('qr-preview-img');

function showJson(label, status, data) {
  outputEl.textContent = `${label} (HTTP ${status})\n\n${JSON.stringify(data, null, 2)}`;
}

async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({ message: 'Non-JSON response' }));
  return { status: res.status, ok: res.ok, data };
}

async function loadHealth() {
  const { status, data } = await apiRequest('/api/health');
  const dbOk = Boolean(data?.database?.connected);
  const mlOk = Boolean(data?.ml_service?.available);

  dbBadgeEl.textContent = dbOk ? 'PostgreSQL: Connected' : 'PostgreSQL: Disconnected';
  dbBadgeEl.className = `badge ${dbOk ? 'badge-ok' : 'badge-warn'}`;

  mlBadgeEl.textContent = mlOk
    ? `ML Service: Online (${data.ml_service.model_version || 'RF'})`
    : 'ML Service: Fallback Mode';
  mlBadgeEl.className = `badge ${mlOk ? 'badge-ok' : 'badge-warn'}`;

  if (swaggerLinkEl && data?.ml_service?.url) {
    swaggerLinkEl.href = `${data.ml_service.url}/docs`;
  }

  showJson('GET /api/health', status, data);
}

async function demoLogin(email) {
  const { status, ok, data } = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'FreshTrack@123' })
  });

  if (ok && data?.data?.token) {
    authToken = data.data.token;
    const u = data.data.user;
    authStatusEl.textContent = `Logged in as ${u.full_name} (${u.role}) — JWT active`;
  } else {
    authStatusEl.textContent = `Login failed: ${data?.error?.message || 'Check PostgreSQL connection'}`;
  }

  showJson(`POST /api/auth/login (${email})`, status, data);
}

document.querySelectorAll('[data-login]').forEach((btn) => {
  btn.addEventListener('click', () => demoLogin(btn.getAttribute('data-login')));
});

document.getElementById('ml-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    food_type: document.getElementById('ml-food').value,
    temperature: Number(document.getElementById('ml-temp').value),
    transportation_time: Number(document.getElementById('ml-transit').value),
    humidity: Number(document.getElementById('ml-humidity').value)
  };
  const { status, data } = await apiRequest('/api/predictions/estimate', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  showJson('POST /api/predictions/estimate', status, data);
});

document.getElementById('qr-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = document.getElementById('qr-code-input').value.trim();
  const { status, data } = await apiRequest(`/api/qr/${encodeURIComponent(code)}`);
  showJson(`GET /api/qr/${code}`, status, data);
});

document.querySelectorAll('[data-quick]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const action = btn.getAttribute('data-quick');
    if (action === 'dashboard') {
      const res = await apiRequest('/api/dashboard/summary');
      showJson('GET /api/dashboard/summary', res.status, res.data);
    } else if (action === 'batches') {
      const res = await apiRequest('/api/batches');
      showJson('GET /api/batches', res.status, res.data);
    } else if (action === 'alerts') {
      const res = await apiRequest('/api/alerts?unresolved=true');
      showJson('GET /api/alerts?unresolved=true', res.status, res.data);
    } else if (action === 'qr-img') {
      const res = await apiRequest('/api/batches/1/qr?format=json');
      if (res.ok && res.data?.data?.qr_data_url) {
        qrPreviewImg.src = res.data.data.qr_data_url;
        qrPreviewWrap.classList.remove('hidden');
      }
      showJson('GET /api/batches/1/qr?format=json', res.status, res.data);
    }
  });
});

document.getElementById('refresh-health').addEventListener('click', loadHealth);

loadHealth();
