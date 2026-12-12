const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...options,
  });
  if (res.status === 401) {
    showLogin();
    throw new Error('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'request_failed'), { data });
  return data;
}

function showLogin() {
  $('#dashboard-screen').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
}

function showDashboard() {
  $('#login-screen').classList.add('hidden');
  $('#dashboard-screen').classList.remove('hidden');
  loadStats();
  loadKeys();
  loadUsers();
  loadLogs();
}

// ---------- Login ----------

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-error').textContent = '';
  try {
    await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: $('#login-username').value,
        password: $('#login-password').value,
      }),
    });
    showDashboard();
  } catch (err) {
    $('#login-error').textContent = 'Identifiants invalides.';
  }
});

$('#logout-btn').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  showLogin();
});

(async function init() {
  try {
    const me = await api('/auth/me');
    if (me.authenticated) showDashboard();
    else showLogin();
  } catch {
    showLogin();
  }
})();

// ---------- Tabs ----------

$$('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $$('.tab-panel').forEach((p) => p.classList.add('hidden'));
    $(`#tab-${btn.dataset.tab}`).classList.remove('hidden');
  });
});

// ---------- Stats ----------

async function loadStats() {
  try {
    const stats = await api('/admin/stats');
    const counts = Object.fromEntries((stats.keyCounts || []).map((k) => [k.status, k.count]));
    $('#stats-row').innerHTML = `
      <div class="stat-box"><div class="num">${counts.active || 0}</div><div class="label">Clés actives</div></div>
      <div class="stat-box"><div class="num">${counts.frozen || 0}</div><div class="label">Clés gelées</div></div>
      <div class="stat-box"><div class="num">${counts.used || 0}</div><div class="label">Clés utilisées</div></div>
      <div class="stat-box"><div class="num">${stats.totalUsers || 0}</div><div class="label">Utilisateurs</div></div>
      <div class="stat-box"><div class="num">${stats.blacklisted || 0}</div><div class="label">Blacklist</div></div>
    `;
  } catch {}
}

// ---------- Keys ----------

$('#new-key-btn').addEventListener('click', () => $('#new-key-form').classList.toggle('hidden'));
$('#create-key-cancel').addEventListener('click', () => $('#new-key-form').classList.add('hidden'));

$('#create-key-submit').addEventListener('click', async () => {
  const label = $('#key-label').value.trim();
  const maxUses = Number($('#key-maxuses').value) || 1;
  await api('/admin/keys', { method: 'POST', body: JSON.stringify({ label, maxUses }) });
  $('#key-label').value = '';
  $('#key-maxuses').value = 1;
  $('#new-key-form').classList.add('hidden');
  loadKeys();
  loadStats();
});

function badgeFor(status) {
  const map = { active: 'badge-active', frozen: 'badge-frozen', revoked: 'badge-revoked', used: 'badge-used' };
  return `<span class="badge ${map[status] || ''}">${status}</span>`;
}

async function loadKeys() {
  try {
    const keys = await api('/admin/keys');
    const tbody = $('#keys-table tbody');
    tbody.innerHTML = keys.map((k) => `
      <tr>
        <td><code>${k.key_value}</code></td>
        <td>${k.label || '—'}</td>
        <td>${badgeFor(k.status)}</td>
        <td>${k.use_count}/${k.max_uses}</td>
        <td>${k.roblox_user_id || '—'}</td>
        <td class="row-actions">
          ${k.status !== 'frozen' ? `<button class="ghost" data-action="freeze" data-key="${k.key_value}">Geler</button>` : ''}
          ${k.status === 'frozen' ? `<button class="ghost" data-action="unfreeze" data-key="${k.key_value}">Dégeler</button>` : ''}
          ${k.status !== 'revoked' ? `<button class="ghost" data-action="revoke" data-key="${k.key_value}">Révoquer</button>` : ''}
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/admin/keys/${encodeURIComponent(btn.dataset.key)}/${btn.dataset.action}`, { method: 'POST' });
        loadKeys();
        loadStats();
      });
    });
  } catch {}
}

// ---------- Users ----------

async function loadUsers() {
  try {
    const users = await api('/admin/users');
    const tbody = $('#users-table tbody');
    tbody.innerHTML = users.map((u) => `
      <tr>
        <td>${u.discord_user_id}</td>
        <td>${u.username || '—'}</td>
        <td>${u.role}</td>
        <td>${u.roblox_user_id || '—'}</td>
        <td>${u.blacklisted ? '🚫 Oui' : 'Non'}</td>
        <td class="row-actions">
          ${!u.blacklisted
            ? `<button class="ghost" data-action="blacklist" data-id="${u.discord_user_id}">Blacklist</button>`
            : `<button class="ghost" data-action="unblacklist" data-id="${u.discord_user_id}">Retirer</button>`}
          <button class="ghost" data-action="revoke-access" data-id="${u.discord_user_id}">Révoquer accès</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/admin/users/${btn.dataset.id}/${btn.dataset.action}`, { method: 'POST', body: JSON.stringify({}) });
        loadUsers();
        loadStats();
      });
    });
  } catch {}
}

// ---------- Logs ----------

async function loadLogs() {
  try {
    const logs = await api('/admin/logs');
    const tbody = $('#logs-table tbody');
    tbody.innerHTML = logs.map((l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleString('fr-FR')}</td>
        <td>${l.action}</td>
        <td>${l.success ? '✅' : '❌'}</td>
        <td>${l.roblox_user_id || '—'}</td>
        <td>${l.ip || '—'}</td>
      </tr>
    `).join('');
  } catch {}
}
