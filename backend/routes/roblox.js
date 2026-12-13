
const express = require('express');
const rateLimit = require('express-rate-limit');

const db = require('../db');

const {
  Scripts,
  Keys,
  Users,
  AccessLog,
} = require('../models/store');

const { requireRobloxApiKey } = require('../middleware/auth');
const { Notify } = require('../utils/discordWebhook');

const router = express.Router();

router.use(requireRobloxApiKey);

const robloxLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(robloxLimiter);

// ==========================================
// HELPERS
// ==========================================

function validId(value) {
  return /^\d{1,20}$/.test(String(value || ''));
}

function deny(res, reason, status = 403) {
  return res.status(status).json({
    valid: false,
    hasAccess: false,
    reason,
  });
}

function isScriptActive(scriptId) {
  const script = Scripts.getById(Number(scriptId));
  return !!(script && script.status === 'active');
}

// ==========================================
// VERIFY KEY
// ==========================================

router.post('/verify', (req, res) => {
  try {
    const {
      key,
      robloxUserId,
      scriptId,
    } = req.body || {};

    if (!key || !validId(robloxUserId) || !validId(scriptId)) {
      return res.status(400).json({
        valid: false,
        reason: 'missing_or_invalid_fields',
      });
    }

    if (!isScriptActive(scriptId)) {
      return deny(res, 'script_disabled');
    }

    if (Users.isBlacklistedRoblox(robloxUserId)) {
      AccessLog.record({
        roblox_user_id: robloxUserId,
        action: 'deny',
        success: false,
        ip: req.ip,
      });

      return deny(res, 'blacklisted');
    }

    const result = Keys.validateForUse(
      key,
      robloxUserId,
      Number(scriptId)
    );

    if (!result.ok) {
      AccessLog.record({
        key_id: result.key ? result.key.id : null,
        roblox_user_id: robloxUserId,
        action: 'verify',
        success: false,
        ip: req.ip,
      });

      return deny(res, result.reason);
    }

    AccessLog.record({
      key_id: result.key.id,
      roblox_user_id: robloxUserId,
      action: 'verify',
      success: true,
      ip: req.ip,
    });

    return res.json({
      valid: true,
      reason: 'valid',
      scriptId: Number(scriptId),
    });

  } catch (error) {
    console.error('[Roblox Verify]', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// ==========================================
// ACTIVATE KEY
// ==========================================

router.post('/activate', (req, res) => {
  try {
    const {
      key,
      robloxUserId,
      scriptId,
    } = req.body || {};

    if (!key || !validId(robloxUserId) || !validId(scriptId)) {
      return res.status(400).json({
        activated: false,
        reason: 'missing_or_invalid_fields',
      });
    }

    if (!isScriptActive(scriptId)) {
      return res.status(403).json({
        activated: false,
        reason: 'script_disabled',
      });
    }

    if (Users.isBlacklistedRoblox(robloxUserId)) {
      return res.status(403).json({
        activated: false,
        reason: 'blacklisted',
      });
    }

    const result = Keys.validateForUse(
      key,
      robloxUserId,
      Number(scriptId)
    );

    if (!result.ok) {
      AccessLog.record({
        key_id: result.key ? result.key.id : null,
        roblox_user_id: robloxUserId,
        action: 'activate',
        success: false,
        ip: req.ip,
      });

      return res.status(403).json({
        activated: false,
        reason: result.reason,
      });
    }

    // Lie la clé au compte Roblox lors de sa première activation.
    const boundKey = Keys.bindRobloxUser(key, robloxUserId);

    if (!boundKey || boundKey.roblox_user_id !== String(robloxUserId)) {
      return res.status(403).json({
        activated: false,
        reason: 'bound_to_other_user',
      });
    }

    let updatedKey = boundKey;

// Ne consomme pas une nouvelle utilisation
// si le propriétaire possède déjà sa clé.
if (boundKey.status !== 'used') {
  updatedKey = Keys.incrementUse(key);

  if (updatedKey.use_count >= updatedKey.max_uses) {
    Keys.setStatus(key, 'used');
  }
}

    const finalKey = Keys.getByValue(key);

    AccessLog.record({
      key_id: finalKey.id,
      roblox_user_id: robloxUserId,
      action: 'activate',
      success: true,
      ip: req.ip,
    });

    Notify.keyUsed(finalKey, robloxUserId);

    return res.json({
      activated: true,
      hasAccess: true,
      scriptId: Number(scriptId),
      expiresAt: finalKey.expires_at,
    });

  } catch (error) {
    console.error('[Roblox Activate]', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// ==========================================
// CHECK EXISTING ACCESS
// ==========================================

router.get('/access/:robloxUserId', (req, res) => {
  try {
    const { robloxUserId } = req.params;
    const { scriptId } = req.query;

    if (!validId(robloxUserId) || !validId(scriptId)) {
      return res.status(400).json({
        hasAccess: false,
        reason: 'missing_or_invalid_fields',
      });
    }

    if (!isScriptActive(scriptId)) {
      return res.json({
        hasAccess: false,
        reason: 'script_disabled',
      });
    }

    if (Users.isBlacklistedRoblox(robloxUserId)) {
      return res.json({
        hasAccess: false,
        reason: 'blacklisted',
      });
    }

    const currentTime = Date.now();

    const access = db.prepare(`
      SELECT id, expires_at
      FROM keys
      WHERE roblox_user_id = ?
        AND script_id = ?
        AND status IN ('active', 'used')
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at DESC
      LIMIT 1
    `).get(
      String(robloxUserId),
      Number(scriptId),
      currentTime
    );

    if (!access) {
      return res.json({
        hasAccess: false,
        reason: 'no_valid_key',
      });
    }

    return res.json({
      hasAccess: true,
      scriptId: Number(scriptId),
      expiresAt: access.expires_at,
    });

  } catch (error) {
    console.error('[Roblox Access]', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
