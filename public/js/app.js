
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char]);
}

// AFFICHAGE

function setVisible(element, visible) {
  if (!element) return;

  element.hidden = !visible;
  element.classList.toggle('hidden', !visible);
}

function showLogin() {
  setVisible($('#dashboard-screen'), false);
  setVisible($('#login-screen'), true);
}

function showDashboard() {
  setVisible($('#login-screen'), false);
  setVisible($('#dashboard-screen'), true);

  loadAll();
}

// NOTIFICATIONS

function notify(message) {
  let box = $('#notification');

  if (!box) {
    box = document.createElement('div');
    box.id = 'notification';
    document.body.appendChild(box);
  }

  box.textContent = message;
  box.className = 'notification-visible';

  clearTimeout(box._timer);

  box._timer = setTimeout(() => {
    box.className = '';
  }, 3000);
}

// API

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    if (!path.includes('/auth/login')) {
      showLogin();
    }

    throw new Error(
      data.error || 'Session expirée'
    );
  }

  if (!res.ok) {
    throw new Error(data.error || 'Erreur serveur');
  }

  return data;
}

// CHARGEMENT COMPLET

async function loadAll() {
  await Promise.allSettled([
    loadStats(),
    loadKeys(),
    loadUsers(),
    loadLogs()
  ]);
}

// CONNEXION

$('#login-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();

  const error = $('#login-error');
  const button = $('#login-form button[type="submit"]');

  if (error) error.textContent = '';

  if (button) button.disabled = true;

  try {
    await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: $('#login-username').value.trim(),
        password: $('#login-password').value
      })
    });

    $('#login-password').value = '';

    showDashboard();
    notify('Connexion réussie');

  } catch (err) {
    if (error) {
      error.textContent =
        err.message === 'invalid_credentials'
          ? 'Identifiant ou mot de passe incorrect.'
          : 'Impossible de se connecter. Vérifie le serveur.';
    }
  } finally {
    if (button) button.disabled = false;
  }
});

// DÉCONNEXION

$('#logout-btn')?.addEventListener('click', async () => {
  try {
    await api('/auth/logout', {
      method: 'POST'
    });

    showLogin();
    notify('Déconnexion effectuée');

  } catch (error) {
    notify(error.message);
  }
});

// INITIALISATION

(async function init() {
  try {
    const me = await api('/auth/me');

    if (me.authenticated) {
      showDashboard();
    } else {
      showLogin();
    }

  } catch {
    showLogin();
  }
})();

// NAVIGATION

$$('.tab-btn').forEach((button) => {
  button.addEventListener('click', () => {

    $$('.tab-btn').forEach((item) => {
      item.classList.remove('active');
    });

    button.classList.add('active');

    $$('.tab-panel').forEach((panel) => {
      setVisible(panel, false);
      panel.classList.remove('active');
    });

    const target = $(`#tab-${button.dataset.tab}`);

    if (target) {
      setVisible(target, true);
      target.classList.add('active');
    }

    if (button.dataset.tab === 'keys') loadKeys();
    if (button.dataset.tab === 'users') loadUsers();
    if (button.dataset.tab === 'logs') loadLogs();
    if (button.dataset.tab === 'stats') loadStats();
  });
});

// STATISTIQUES

async function loadStats() {
  try {
    const stats = await api('/admin/stats');

    const counts = Object.fromEntries(
      (stats.keyCounts || []).map((item) => [
        item.status,
        item.count
      ])
    );

    const container = $('#stats-row');

    if (!container) return;

    container.innerHTML = `
      <div class="stat-box">
        <div class="num">${Number(counts.active || 0)}</div>
        <div class="label">Clés actives</div>
      </div>

      <div class="stat-box">
        <div class="num">${Number(counts.frozen || 0)}</div>
        <div class="label">Clés gelées</div>
      </div>

      <div class="stat-box">
        <div class="num">${Number(counts.used || 0)}</div>
        <div class="label">Clés utilisées</div>
      </div>

      <div class="stat-box">
        <div class="num">${Number(stats.totalUsers || 0)}</div>
        <div class="label">Utilisateurs</div>
      </div>

      <div class="stat-box">
        <div class="num">${Number(stats.blacklisted || 0)}</div>
        <div class="label">Blacklist</div>
      </div>
    `;

  } catch (error) {
    console.error('Stats:', error);
  }
}

// FORMULAIRE NOUVELLE CLÉ

$('#new-key-btn')?.addEventListener('click', () => {
  const form = $('#new-key-form');

  setVisible(form, form.hidden);
});

$('#create-key-cancel')?.addEventListener('click', () => {
  setVisible($('#new-key-form'), false);
});

// IMPORTANT : gestion du formulaire avec submit

$('#new-key-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  await createKey();
});

// CRÉATION CLÉ

async function createKey() {
  const label = $('#key-label')?.value.trim() || '';
  const maxUses = Number($('#key-maxuses')?.value) || 1;

  try {
    await api('/admin/keys', {
      method: 'POST',
      body: JSON.stringify({
        label,
        maxUses
      })
    });

    $('#key-label').value = '';
    $('#key-maxuses').value = 1;

    setVisible($('#new-key-form'), false);

    notify('Clé créée avec succès');

    await Promise.all([
      loadKeys(),
      loadStats()
    ]);

  } catch (error) {
    notify(error.message);
  }
}

// BADGES

function badgeFor(status) {
  const classes = {
    active: 'badge-active',
    frozen: 'badge-frozen',
    revoked: 'badge-revoked',
    used: 'badge-used'
  };

  return `
    <span class="badge ${classes[status] || ''}">
      ${escapeHTML(status)}
    </span>
  `;
}

// CHARGEMENT CLÉS

async function loadKeys() {
  try {
    const keys = await api('/admin/keys');
    const tbody = $('#keys-table tbody');

    if (!tbody) return;

    tbody.innerHTML = keys.map((key) => `
      <tr>
        <td><code>${escapeHTML(key.key_value)}</code></td>
        <td>${escapeHTML(key.label || '—')}</td>
        <td>${badgeFor(key.status)}</td>
        <td>${Number(key.use_count)}/${Number(key.max_uses)}</td>
        <td>${escapeHTML(key.roblox_user_id || '—')}</td>

        <td class="row-actions">

          ${key.status !== 'frozen' && key.status !== 'revoked'
            ? `<button class="ghost" data-action="freeze" data-key="${escapeHTML(key.key_value)}">Geler</button>`
            : ''}

          ${key.status === 'frozen'
            ? `<button class="ghost" data-action="unfreeze" data-key="${escapeHTML(key.key_value)}">Dégeler</button>`
            : ''}

          ${key.status !== 'revoked'
            ? `<button class="ghost" data-action="revoke" data-key="${escapeHTML(key.key_value)}">Révoquer</button>`
            : ''}

        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', async () => {

        const action = button.dataset.action;
        const key = button.dataset.key;

        if (
          action === 'revoke' &&
          !confirm('Révoquer définitivement cette clé ?')
        ) {
          return;
        }

        try {
          await api(
            `/admin/keys/${encodeURIComponent(key)}/${action}`,
            { method: 'POST' }
          );

          notify('Clé mise à jour');

          await Promise.all([
            loadKeys(),
            loadStats()
          ]);

        } catch (error) {
          notify(error.message);
        }
      });
    });

  } catch (error) {
    console.error('Keys:', error);
  }
}

// UTILISATEURS

async function loadUsers() {
  try {
    const users = await api('/admin/users');
    const tbody = $('#users-table tbody');

    if (!tbody) return;

    tbody.innerHTML = users.map((user) => `
      <tr>
        <td>${escapeHTML(user.discord_user_id)}</td>
        <td>${escapeHTML(user.username || '—')}</td>
        <td>${escapeHTML(user.role)}</td>
        <td>${escapeHTML(user.roblox_user_id || '—')}</td>
        <td>${user.blacklisted ? '🚫 Oui' : 'Non'}</td>

        <td class="row-actions">

          ${!user.blacklisted
            ? `<button class="ghost" data-action="blacklist" data-id="${escapeHTML(user.discord_user_id)}">Blacklist</button>`
            : `<button class="ghost" data-action="unblacklist" data-id="${escapeHTML(user.discord_user_id)}">Retirer</button>`}

          <button
            class="ghost"
            data-action="revoke-access"
            data-id="${escapeHTML(user.discord_user_id)}"
          >
            Révoquer accès
          </button>

        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', async () => {

        const action = button.dataset.action;
        const id = button.dataset.id;

        if (
          action === 'revoke-access' &&
          !confirm('Révoquer les accès de cet utilisateur ?')
        ) {
          return;
        }

        try {
          await api(
            `/admin/users/${encodeURIComponent(id)}/${action}`,
            {
              method: 'POST',
              body: JSON.stringify({})
            }
          );

          notify('Utilisateur mis à jour');

          await Promise.all([
            loadUsers(),
            loadStats()
          ]);

        } catch (error) {
          notify(error.message);
        }
      });
    });

  } catch (error) {
    console.error('Users:', error);
  }
}

// LOGS

async function loadLogs() {
  try {
    const logs = await api('/admin/logs');
    const tbody = $('#logs-table tbody');

    if (!tbody) return;

    tbody.innerHTML = logs.map((log) => `
      <tr>
        <td>${escapeHTML(new Date(log.created_at).toLocaleString('fr-FR'))}</td>
        <td>${escapeHTML(log.action)}</td>
        <td>${log.success ? '✅' : '❌'}</td>
        <td>${escapeHTML(log.roblox_user_id || '—')}</td>
        <td>${escapeHTML(log.ip || '—')}</td>
      </tr>
    `).join('');

  } catch (error) {
    console.error('Logs:', error);
  }
}
