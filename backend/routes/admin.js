const express = require('express');
const { Keys, Users, AccessLog } = require('../models/store');
const { Notify } = require('../utils/discordWebhook');
const { requireAdminSession } = require('../middleware/auth');

const router = express.Router();
router.use(requireAdminSession);

// ---------- Keys ----------

router.get('/keys', (req, res) => {
  const { status, limit, offset } = req.query;
  res.json(Keys.list({ status, limit: Number(limit) || 100, offset: Number(offset) || 0 }));
});

router.post('/keys', (req, res) => {
  const { label, maxUses, expiresAt } = req.body || {};
  const key = Keys.create({
    label,
    maxUses: Number(maxUses) || 1,
    expiresAt: expiresAt ? Number(expiresAt) : null,
    createdBy: req.admin.username,
  });
  Notify.keyCreated(key);
  res.status(201).json(key);
});

router.post('/keys/:value/freeze', (req, res) => {
  const key = Keys.getByValue(req.params.value);
  if (!key) return res.status(404).json({ error: 'not_found' });
  const updated = Keys.setStatus(req.params.value, 'frozen');
  Notify.keyFrozen(updated);
  res.json(updated);
});

router.post('/keys/:value/unfreeze', (req, res) => {
  const key = Keys.getByValue(req.params.value);
  if (!key) return res.status(404).json({ error: 'not_found' });
  const updated = Keys.setStatus(req.params.value, 'active');
  Notify.keyUnfrozen(updated);
  res.json(updated);
});

router.post('/keys/:value/revoke', (req, res) => {
  const key = Keys.getByValue(req.params.value);
  if (!key) return res.status(404).json({ error: 'not_found' });
  const updated = Keys.setStatus(req.params.value, 'revoked');
  Notify.keyRevoked(updated);
  res.json(updated);
});

// ---------- Users ----------

router.get('/users', (req, res) => {
  const { limit, offset } = req.query;
  res.json(Users.list({ limit: Number(limit) || 100, offset: Number(offset) || 0 }));
});

router.post('/users/:discordId/blacklist', (req, res) => {
  const { reason } = req.body || {};
  const user = Users.setBlacklist(req.params.discordId, true, reason || null);
  Notify.userBlacklisted(req.params.discordId, reason);
  res.json(user);
});

router.post('/users/:discordId/unblacklist', (req, res) => {
  const user = Users.setBlacklist(req.params.discordId, false, null);
  res.json(user);
});

router.post('/users/:discordId/revoke-access', (req, res) => {
  const { reason } = req.body || {};
  // Revoke access = blacklist + freeze any keys bound to their roblox id
  const user = Users.setBlacklist(req.params.discordId, true, reason || 'access_revoked');
  if (user && user.roblox_user_id) {
    const db = require('../db');
    db.prepare("UPDATE keys SET status = 'revoked', updated_at = ? WHERE roblox_user_id = ?")
      .run(Date.now(), user.roblox_user_id);
  }
  Notify.accessRevoked(req.params.discordId, reason);
  res.json(user);
});

// ---------- Logs ----------

router.get('/logs', (req, res) => {
  res.json(AccessLog.recent(Number(req.query.limit) || 50));
});

// ---------- Dashboard stats ----------

router.get('/stats', (req, res) => {
  const db = require('../db');
  const keyCounts = db.prepare(`
    SELECT status, COUNT(*) as count FROM keys GROUP BY status
  `).all();
  const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const blacklisted = db.prepare('SELECT COUNT(*) as count FROM users WHERE blacklisted = 1').get().count;
  res.json({ keyCounts, totalUsers, blacklisted });
});

module.exports = router;
