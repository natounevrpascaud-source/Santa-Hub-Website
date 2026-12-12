const express = require('express');
const { Keys, Users } = require('../models/store');
const { Notify } = require('../utils/discordWebhook');
const { requireInternalApiKey } = require('../middleware/auth');

const router = express.Router();
router.use(requireInternalApiKey);

// Bot: create a key (e.g. from a /createkey slash command)
router.post('/keys', (req, res) => {
  const { label, maxUses, expiresAt, createdBy } = req.body || {};
  const key = Keys.create({
    label,
    maxUses: Number(maxUses) || 1,
    expiresAt: expiresAt ? Number(expiresAt) : null,
    createdBy: createdBy || 'discord-bot',
  });
  Notify.keyCreated(key);
  res.status(201).json(key);
});

// Bot: look up a key
router.get('/keys/:value', (req, res) => {
  const key = Keys.getByValue(req.params.value);
  if (!key) return res.status(404).json({ error: 'not_found' });
  res.json(key);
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

// Bot: register/update a Buyer user (fires "new buyer" notification if new)
router.post('/users', (req, res) => {
  const { discord_user_id, username, roblox_user_id, role } = req.body || {};
  if (!discord_user_id || !username) return res.status(400).json({ error: 'missing_fields' });

  const existing = Users.getByDiscordId(discord_user_id);
  const user = Users.upsertByDiscordId({ discord_user_id, username, role: role || 'buyer', roblox_user_id });
  if (!existing) Notify.newBuyer(discord_user_id, username);
  res.json(user);
});

router.get('/users/:discordId', (req, res) => {
  const user = Users.getByDiscordId(req.params.discordId);
  if (!user) return res.status(404).json({ error: 'not_found' });
  res.json(user);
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

module.exports = router;
