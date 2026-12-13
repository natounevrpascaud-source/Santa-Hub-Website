
const express = require('express');

const {
  Scripts,
  Keys,
  Users,
  ScriptAccess,
} = require('../models/store');

const { requireInternalApiKey } = require('../middleware/auth');
const { Notify } = require('../utils/discordWebhook');

const router = express.Router();

router.use(requireInternalApiKey);

// ==========================================
// HELPERS
// ==========================================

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
  console.error('[Internal API]', error);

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
    res.json({
      scripts: Scripts.list(),
    });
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

    const script = Scripts.create({
      name,
      description,
    });

    res.status(201).json({
      ok: true,
      script,
    });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// KEYS
// ==========================================

// Créer une clé
router.post('/keys', (req, res) => {
  try {
    const {
      label,
      maxUses = 1,
      duration = 'lifetime',
      scriptId,
      discordUserId = null,
      createdBy = 'discord_bot',
    } = req.body || {};

    const parsedScriptId = Number(scriptId);
    const parsedMaxUses = Number(maxUses);

    if (
      !Number.isInteger(parsedScriptId) ||
      parsedScriptId <= 0 ||
      !Scripts.getById(parsedScriptId)
    ) {
      return res.status(400).json({
        error: 'invalid_script',
      });
    }

    if (
      !Number.isInteger(parsedMaxUses) ||
      parsedMaxUses < 1 ||
      parsedMaxUses > 10000
    ) {
      return res.status(400).json({
        error: 'invalid_max_uses',
      });
    }

    if (
      discordUserId !== null &&
      !/^\d{17,20}$/.test(String(discordUserId))
    ) {
      return res.status(400).json({
        error: 'invalid_discord_id',
      });
    }

    const expiresAt = getExpiry(duration);

    const key = Keys.create({
      label,
      maxUses: parsedMaxUses,
      expiresAt,
      createdBy,
      scriptId: parsedScriptId,
      discordUserId,
    });

    Notify.keyCreated(key);

    res.status(201).json({
      ok: true,
      key,
    });
  } catch (error) {
    handleError(res, error);
  }
});

// Consulter une clé
router.get('/keys/:value', (req, res) => {
  try {
    const key = Keys.getByValue(req.params.value);

    if (!key) {
      return res.status(404).json({
        error: 'key_not_found',
      });
    }

    res.json({ key });
  } catch (error) {
    handleError(res, error);
  }
});

// Geler une clé
router.post('/keys/:value/freeze', (req, res) => {
  try {
    const key = Keys.setStatus(
      req.params.value,
      'frozen'
    );

    if (!key) {
      return res.status(404).json({
        error: 'key_not_found',
      });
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
    const key = Keys.setStatus(
      req.params.value,
      'active'
    );

    if (!key) {
      return res.status(404).json({
        error: 'key_not_found',
      });
    }

    Notify.keyUnfrozen(key);

    res.json({ ok: true, key });
  } catch (error) {
    handleError(res, error);
  }
});

// Révoquer une clé
router.post('/keys/:value/revoke', (req, res) => {
  try {
    const key = Keys.setStatus(
      req.params.value,
      'revoked'
    );

    if (!key) {
      return res.status(404).json({
        error: 'key_not_found',
      });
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

// Ajouter ou actualiser un utilisateur Discord
router.post('/users', (req, res) => {
  try {
    const {
      discord_user_id,
      username,
      roblox_user_id = null,
      role = 'buyer',
    } = req.body || {};

    if (
      !discord_user_id ||
      !/^\d{17,20}$/.test(String(discord_user_id))
    ) {
      return res.status(400).json({
        error: 'invalid_discord_id',
      });
    }

    if (!username || !String(username).trim()) {
      return res.status(400).json({
        error: 'missing_username',
      });
    }

    if (!['buyer', 'admin'].includes(role)) {
      return res.status(400).json({
        error: 'invalid_role',
      });
    }

    if (
      roblox_user_id !== null &&
      !/^\d{1,20}$/.test(String(roblox_user_id))
    ) {
      return res.status(400).json({
        error: 'invalid_roblox_id',
      });
    }

    const existing = Users.getByDiscordId(
      String(discord_user_id)
    );

    const user = Users.upsertByDiscordId({
      discord_user_id: String(discord_user_id),
      username: String(username).trim(),
      roblox_user_id:
        roblox_user_id === null
          ? null
          : String(roblox_user_id),
      role,
    });

    if (!existing) {
      Notify.newBuyer(discord_user_id, username);
    }

    res.status(existing ? 200 : 201).json({
      ok: true,
      user,
    });
  } catch (error) {
    handleError(res, error);
  }
});

// Consulter un utilisateur
router.get('/users/:discordId', (req, res) => {
  try {
    const user = Users.getByDiscordId(
      req.params.discordId
    );

    if (!user) {
      return res.status(404).json({
        error: 'user_not_found',
      });
    }

    res.json({ user });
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
      return res.status(404).json({
        error: 'user_not_found',
      });
    }

    Notify.userBlacklisted(
      req.params.discordId,
      reason
    );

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
      return res.status(404).json({
        error: 'user_not_found',
      });
    }

    res.json({ ok: true, user });
  } catch (error) {
    handleError(res, error);
  }
});

// ==========================================
// SCRIPT ACCESS
// ==========================================

// Donner accès à un script
router.post(
  '/users/:discordId/scripts/:scriptId/grant',
  (req, res) => {
    try {
      const user = Users.getByDiscordId(
        req.params.discordId
      );

      const scriptId = Number(req.params.scriptId);

      if (!user) {
        return res.status(404).json({
          error: 'user_not_found',
        });
      }

      if (
        !Number.isInteger(scriptId) ||
        scriptId <= 0 ||
        !Scripts.getById(scriptId)
      ) {
        return res.status(404).json({
          error: 'script_not_found',
        });
      }

      const result = ScriptAccess.grant(
        user.id,
        scriptId
      );

      res.json({
        ok: true,
        ...result,
      });
    } catch (error) {
      handleError(res, error);
    }
  }
);

// Retirer l'accès à un script
router.post(
  '/users/:discordId/scripts/:scriptId/revoke',
  (req, res) => {
    try {
      const user = Users.getByDiscordId(
        req.params.discordId
      );

      const scriptId = Number(req.params.scriptId);

      if (!user) {
        return res.status(404).json({
          error: 'user_not_found',
        });
      }

      if (!Scripts.getById(scriptId)) {
        return res.status(404).json({
          error: 'script_not_found',
        });
      }

      const result = ScriptAccess.revoke(
        user.id,
        scriptId
      );

      res.json({
        ok: true,
        ...result,
      });
    } catch (error) {
      handleError(res, error);
    }
  }
);

// Voir les scripts autorisés d'un utilisateur
router.get(
  '/users/:discordId/scripts',
  (req, res) => {
    try {
      const user = Users.getByDiscordId(
        req.params.discordId
      );

      if (!user) {
        return res.status(404).json({
          error: 'user_not_found',
        });
      }

      res.json({
        scripts: ScriptAccess.listForUser(user.id),
      });
    } catch (error) {
      handleError(res, error);
    }
  }
);

module.exports = router;
