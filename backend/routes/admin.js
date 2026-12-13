
const express = require('express');

const {
  Scripts,
  Keys,
  Users,
  ScriptAccess,
  AccessLog,
} = require('../models/store');

const { requireAdminSession } = require('../middleware/auth');
const { Notify } = require('../utils/discordWebhook');

const router = express.Router();

router.use(requireAdminSession);

function getExpiry(duration) {
  const durations = {
    lifetime: null,
    '1h': 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '1m': 30 * 24 * 60 * 60 * 1000,
    '3m': 90 * 24 * 60 * 60 * 1000,
    '6m': 180 * 24 * 60 * 60 * 1000,
    '1y': 365 * 24 * 60 * 60 * 1000,
  };

  if (!Object.prototype.hasOwnProperty.call(durations, duration)) {
    throw new Error('invalid_duration');
  }

  return durations[duration] === null
    ? null
    : Date.now() + durations[duration];
}

function handleError(res, error) {
  console.error('[Admin API]', error);

  if (error.message === 'invalid_duration') {
    return res.status(400).json({ error: 'invalid_duration' });
  }

  return res.status(500).json({ error: 'internal_error' });
}

// ==========================================
// SCRIPTS
// ==========================================

// Liste des scripts
router.get('/scripts', (req, res) => {
  try {
    res.json({ scripts: Scripts.list() });
  } catch (error) {
    handleError(res, error);
  }
});

// Créer un script
router.post('/scripts', (req, res) => {
  try {
    const { name, description } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'missing_name' });
    }

    const script = Scripts.create({ name, description });

    res.status(201).json({ ok: true, script });
  } catch (error) {
    handleError(res, error);
  }
});

// Modifier un script
router.patch('/scripts/:id', (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_script_id' });
    }

    const existing = Scripts.getById(id);

    if (!existing) {
      return res.status(404).json({ error: 'script_not_found' });
    }

    const { name, description } = req.body || {};

    const script = Scripts.update(id, {
      name,
      description,
    });

    res.json({ ok: true, script });
  } catch (error) {
    handleError(res, error);
  }
});

// Activer ou désactiver un script
router.post('/scripts/:id/status', (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_script_id' });
    }

    if (!Scripts.getById(id)) {
      return res.status(404).json({ error: 'script_not_found' });
    }

    if (!['active', 'disabled'].includes(status)) {
      return res.status(400).json({ error: 'invalid_status' });
    }

    const script = Scripts.setStatus(id, status);

    res.json({ ok: true, script });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// KEYS
// ==========================================

// Liste des clés
router.get('/keys', (req, res) => {
  try {
    const { status, scriptId, limit, offset } = req.query;

    const keys = Keys.list({
      status,
      scriptId: scriptId ? Number(scriptId) : undefined,
      limit: Math.min(Number(limit) || 100, 200),
      offset: Math.max(Number(offset) || 0, 0),
    });

    res.json({ keys });
  } catch (error) {
    handleError(res, error);
  }
});

// Créer une clé
router.post('/keys', (req, res) => {
  try {
    const {
      label,
      maxUses = 1,
      duration = 'lifetime',
      scriptId,
      discordUserId = null,
    } = req.body || {};

    if (!scriptId) {
      return res.status(400).json({ error: 'script_required' });
    }

    const parsedScriptId = Number(scriptId);
    const parsedMaxUses = Number(maxUses);

    if (
      !Number.isInteger(parsedScriptId) ||
      parsedScriptId <= 0 ||
      !Scripts.getById(parsedScriptId)
    ) {
      return res.status(400).json({ error: 'invalid_script' });
    }

    if (
      !Number.isInteger(parsedMaxUses) ||
      parsedMaxUses < 1 ||
      parsedMaxUses > 10000
    ) {
      return res.status(400).json({ error: 'invalid_max_uses' });
    }

    if (discordUserId !== null && !/^\d{17,20}$/.test(String(discordUserId))) {
      return res.status(400).json({ error: 'invalid_discord_id' });
    }

    const expiresAt = getExpiry(duration);

    const key = Keys.create({
      label,
      maxUses: parsedMaxUses,
      expiresAt,
      createdBy: req.admin.username,
      scriptId: parsedScriptId,
      discordUserId,
    });

    Notify.keyCreated(key);

    res.status(201).json({ ok: true, key });
  } catch (error) {
    handleError(res, error);
  }
});

// Geler une clé
router.post('/keys/:value/freeze', (req, res) => {
  try {
    const key = Keys.setStatus(req.params.value, 'frozen');

    if (!key) {
      return res.status(404).json({ error: 'key_not_found' });
    }

    Notify.keyFrozen(key);

    res.json({ ok: true, key });
  } catch (error) {
    handleError(res, error);
  }
});

// Réactiver une clé
router.post('/keys/:value/unfreeze', (req, res) => {
  try {
    const key = Keys.setStatus(req.params.value, 'active');

    if (!key) {
      return res.status(404).json({ error: 'key_not_found' });
    }

    Notify.keyUnfrozen(key);

    res.json({ ok: true, key });
  } catch (error) {
    handleError(res, error);
  }
});

// Révoquer définitivement une clé
router.post('/keys/:value/revoke', (req, res) => {
  try {
    const key = Keys.setStatus(req.params.value, 'revoked');

    if (!key) {
      return res.status(404).json({ error: 'key_not_found' });
    }

    Notify.keyRevoked(key);

    res.json({ ok: true, key });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// USERS
// ==========================================

// Liste des utilisateurs
router.get('/users', (req, res) => {
  try {
    res.json({ users: Users.list() });
  } catch (error) {
    handleError(res, error);
  }
});

// Blacklister un utilisateur
router.post('/users/:discordId/blacklist', (req, res) => {
  try {
    const { reason } = req.body || {};
    const user = Users.setBlacklist(
      req.params.discordId,
      true,
      reason || null
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    Notify.userBlacklisted(req.params.discordId, reason);

    res.json({ ok: true, user });
  } catch (error) {
    handleError(res, error);
  }
});

// Retirer de la blacklist
router.post('/users/:discordId/unblacklist', (req, res) => {
  try {
    const user = Users.setBlacklist(
      req.params.discordId,
      false,
      null
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    res.json({ ok: true, user });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// ACCÈS AUX SCRIPTS
// ==========================================

// Donner accès à un script
router.post('/users/:discordId/scripts/:scriptId/grant', (req, res) => {
  try {
    const user = Users.getByDiscordId(req.params.discordId);
    const scriptId = Number(req.params.scriptId);

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    if (
      !Number.isInteger(scriptId) ||
      scriptId <= 0 ||
      !Scripts.getById(scriptId)
    ) {
      return res.status(404).json({ error: 'script_not_found' });
    }

    const result = ScriptAccess.grant(user.id, scriptId);

    res.json({ ok: true, ...result });
  } catch (error) {
    handleError(res, error);
  }
});

// Retirer l'accès à un script
router.post('/users/:discordId/scripts/:scriptId/revoke', (req, res) => {
  try {
    const user = Users.getByDiscordId(req.params.discordId);
    const scriptId = Number(req.params.scriptId);

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    if (!Scripts.getById(scriptId)) {
      return res.status(404).json({ error: 'script_not_found' });
    }

    const result = ScriptAccess.revoke(user.id, scriptId);

    res.json({ ok: true, ...result });
  } catch (error) {
    handleError(res, error);
  }
});

// Voir les scripts autorisés d'un utilisateur
router.get('/users/:discordId/scripts', (req, res) => {
  try {
    const user = Users.getByDiscordId(req.params.discordId);

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    res.json({
      scripts: ScriptAccess.listForUser(user.id),
    });
  } catch (error) {
    handleError(res, error);
  }
});

// Révoquer les clés d'un utilisateur Roblox
router.post('/users/:discordId/revoke-access', (req, res) => {
  try {
    const user = Users.getByDiscordId(req.params.discordId);

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    if (user.roblox_user_id) {
      const keys = require('../db');

      keys.prepare(`
        UPDATE keys
        SET status = 'revoked',
            updated_at = ?
        WHERE roblox_user_id = ?
      `).run(Date.now(), user.roblox_user_id);
    }

    Notify.accessRevoked(
      req.params.discordId,
      'Accès révoqué par un administrateur'
    );

    res.json({ ok: true });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// LOGS
// ==========================================

router.get('/logs', (req, res) => {
  try {
    res.json({ logs: AccessLog.recent(100) });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// STATISTIQUES
// ==========================================

router.get('/stats', (req, res) => {
  try {
    const db = require('../db');

    const keyCounts = db.prepare(`
      SELECT status, COUNT(*) AS count
      FROM keys
      GROUP BY status
    `).all();

    const totalUsers = db.prepare(`
      SELECT COUNT(*) AS count FROM users
    `).get().count;

    const blacklisted = db.prepare(`
      SELECT COUNT(*) AS count
      FROM users
      WHERE blacklisted = 1
    `).get().count;

    const totalScripts = db.prepare(`
      SELECT COUNT(*) AS count FROM scripts
    `).get().count;

    res.json({
      keyCounts,
      totalUsers,
      blacklisted,
      totalScripts,
    });
  } catch (error) {
    handleError(res, error);
  }
});

module.exports = router;
