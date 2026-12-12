const express = require('express');
const rateLimit = require('express-rate-limit');
const { Keys, Users, AccessLog } = require('../models/store');
const { Notify } = require('../utils/discordWebhook');
const { requireRobloxApiKey } = require('../middleware/auth');

const router = express.Router();

// Prevent brute-forcing key values from the game client -> server call.
const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(requireRobloxApiKey);

/**
 * POST /api/roblox/verify
 * Body: { key, robloxUserId }
 * Called from a SERVER-SIDE Roblox script (never a LocalScript).
 * Validates a key without consuming it.
 */
router.post('/verify', verifyLimiter, (req, res) => {
  const { key, robloxUserId } = req.body || {};
  if (!key || !robloxUserId) return res.status(400).json({ error: 'missing_fields' });

  if (Users.isBlacklistedRoblox(robloxUserId)) {
    AccessLog.record({ roblox_user_id: robloxUserId, action: 'verify', success: false, ip: req.ip });
    return res.status(403).json({ valid: false, reason: 'blacklisted' });
  }

  const result = Keys.validateForUse(key, robloxUserId);
  AccessLog.record({
    key_id: result.key ? result.key.id : null,
    roblox_user_id: robloxUserId,
    action: 'verify',
    success: result.ok,
    ip: req.ip,
  });

  if (!result.ok) return res.status(200).json({ valid: false, reason: result.reason });
  res.json({ valid: true });
});

/**
 * POST /api/roblox/activate
 * Body: { key, robloxUserId }
 * Consumes one use of the key and binds it to the Roblox user.
 */
router.post('/activate', verifyLimiter, (req, res) => {
  const { key, robloxUserId } = req.body || {};
  if (!key || !robloxUserId) return res.status(400).json({ error: 'missing_fields' });

  if (Users.isBlacklistedRoblox(robloxUserId)) {
    AccessLog.record({ roblox_user_id: robloxUserId, action: 'activate', success: false, ip: req.ip });
    return res.status(403).json({ activated: false, reason: 'blacklisted' });
  }

  const result = Keys.validateForUse(key, robloxUserId);
  if (!result.ok) {
    AccessLog.record({
      key_id: result.key ? result.key.id : null,
      roblox_user_id: robloxUserId,
      action: 'activate',
      success: false,
      ip: req.ip,
    });
    return res.status(200).json({ activated: false, reason: result.reason });
  }

  Keys.bindRobloxUser(key, robloxUserId);
  const updated = Keys.incrementUse(key);
  if (updated.use_count >= updated.max_uses) {
    Keys.setStatus(key, 'used');
  }

  AccessLog.record({ key_id: updated.id, roblox_user_id: robloxUserId, action: 'activate', success: true, ip: req.ip });
  Notify.keyUsed(updated, robloxUserId);

  res.json({ activated: true });
});

/**
 * GET /api/roblox/access/:robloxUserId
 * Quick check used on player join to confirm they still have valid access
 * and are not blacklisted / revoked.
 */
router.get('/access/:robloxUserId', (req, res) => {
  const robloxUserId = req.params.robloxUserId;
  if (Users.isBlacklistedRoblox(robloxUserId)) {
    return res.json({ hasAccess: false, reason: 'blacklisted' });
  }
  const db = require('../db');
  const activeKey = db.prepare(`
    SELECT * FROM keys WHERE roblox_user_id = ? AND status IN ('active', 'used') LIMIT 1
  `).get(robloxUserId);
  if (!activeKey) return res.json({ hasAccess: false, reason: 'no_key' });
  res.json({ hasAccess: true });
});

module.exports = router;
