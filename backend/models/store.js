const db = require('../db');
const { nanoid } = require('nanoid');

function now() { return Date.now(); }

function genKey() {
  // Format: SANTA-XXXX-XXXX-XXXX
  const part = () => nanoid(4).toUpperCase().replace(/[^A-Z0-9]/g, '0');
  return `SANTA-${part()}-${part()}-${part()}`;
}

const Keys = {
  create({ label, maxUses = 1, expiresAt = null, createdBy = 'system' }) {
    const key_value = genKey();
    const stmt = db.prepare(`
      INSERT INTO keys (key_value, label, status, max_uses, use_count, expires_at, created_by, created_at, updated_at)
      VALUES (?, ?, 'active', ?, 0, ?, ?, ?, ?)
    `);
    const t = now();
    const info = stmt.run(key_value, label || null, maxUses, expiresAt, createdBy, t, t);
    return Keys.getById(info.lastInsertRowid);
  },

  getById(id) {
    return db.prepare('SELECT * FROM keys WHERE id = ?').get(id);
  },

  getByValue(key_value) {
    return db.prepare('SELECT * FROM keys WHERE key_value = ?').get(key_value);
  },

  list({ status, limit = 100, offset = 0 } = {}) {
    if (status) {
      return db.prepare('SELECT * FROM keys WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(status, limit, offset);
    }
    return db.prepare('SELECT * FROM keys ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset);
  },

  setStatus(key_value, status) {
    const t = now();
    db.prepare('UPDATE keys SET status = ?, updated_at = ? WHERE key_value = ?').run(status, t, key_value);
    return Keys.getByValue(key_value);
  },

  bindRobloxUser(key_value, roblox_user_id) {
    const t = now();
    db.prepare('UPDATE keys SET roblox_user_id = ?, updated_at = ? WHERE key_value = ?')
      .run(roblox_user_id, t, key_value);
    return Keys.getByValue(key_value);
  },

  incrementUse(key_value) {
    const t = now();
    db.prepare('UPDATE keys SET use_count = use_count + 1, updated_at = ? WHERE key_value = ?').run(t, key_value);
    return Keys.getByValue(key_value);
  },

  /**
   * Validates a key for Roblox redemption. Returns { ok, reason, key }
   */
  validateForUse(key_value, roblox_user_id) {
    const key = Keys.getByValue(key_value);
    if (!key) return { ok: false, reason: 'not_found' };
    if (key.status === 'revoked') return { ok: false, reason: 'revoked', key };
    if (key.status === 'frozen') return { ok: false, reason: 'frozen', key };
    if (key.expires_at && key.expires_at < now()) return { ok: false, reason: 'expired', key };
    if (key.use_count >= key.max_uses) return { ok: false, reason: 'max_uses_reached', key };
    if (key.roblox_user_id && key.roblox_user_id !== String(roblox_user_id)) {
      return { ok: false, reason: 'bound_to_other_user', key };
    }
    return { ok: true, key };
  },
};

const Users = {
  upsertByDiscordId({ discord_user_id, username, role = 'buyer', roblox_user_id = null }) {
    const existing = db.prepare('SELECT * FROM users WHERE discord_user_id = ?').get(discord_user_id);
    const t = now();
    if (existing) {
      db.prepare(`UPDATE users SET username = ?, role = ?, roblox_user_id = COALESCE(?, roblox_user_id), updated_at = ? WHERE discord_user_id = ?`)
        .run(username, role, roblox_user_id, t, discord_user_id);
      return Users.getByDiscordId(discord_user_id);
    }
    const info = db.prepare(`
      INSERT INTO users (discord_user_id, roblox_user_id, username, role, blacklisted, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?)
    `).run(discord_user_id, roblox_user_id, username, role, t, t);
    return Users.getById(info.lastInsertRowid);
  },

  getById(id) { return db.prepare('SELECT * FROM users WHERE id = ?').get(id); },
  getByDiscordId(discord_user_id) { return db.prepare('SELECT * FROM users WHERE discord_user_id = ?').get(discord_user_id); },
  getByRobloxId(roblox_user_id) { return db.prepare('SELECT * FROM users WHERE roblox_user_id = ?').get(roblox_user_id); },

  list({ limit = 100, offset = 0 } = {}) {
    return db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset);
  },

  setBlacklist(discord_user_id, blacklisted, reason = null) {
    const t = now();
    db.prepare('UPDATE users SET blacklisted = ?, blacklist_reason = ?, updated_at = ? WHERE discord_user_id = ?')
      .run(blacklisted ? 1 : 0, reason, t, discord_user_id);
    return Users.getByDiscordId(discord_user_id);
  },

  isBlacklistedRoblox(roblox_user_id) {
    const u = Users.getByRobloxId(roblox_user_id);
    return !!(u && u.blacklisted);
  },
};

const AccessLog = {
  record({ key_id = null, roblox_user_id = null, action, success, ip = null }) {
    db.prepare(`
      INSERT INTO access_log (key_id, roblox_user_id, action, success, ip, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key_id, roblox_user_id, action, success ? 1 : 0, ip, now());
  },
  recent(limit = 50) {
    return db.prepare('SELECT * FROM access_log ORDER BY created_at DESC LIMIT ?').all(limit);
  },
};

module.exports = { Keys, Users, AccessLog };
