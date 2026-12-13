
const db = require('../db');
const { nanoid } = require('nanoid');

function now() {
  return Date.now();
}

function genKey() {
  const part = () =>
    nanoid(4).toUpperCase().replace(/[^A-Z0-9]/g, '0');

  return `SANTA-${part()}-${part()}-${part()}`;
}

// ==========================================
// SCRIPTS
// ==========================================

const Scripts = {
  create({ name, description = null }) {
    if (!name || !String(name).trim()) {
      throw new Error('script_name_required');
    }

    const t = now();

    const result = db.prepare(`
      INSERT INTO scripts (name, description, status, created_at, updated_at)
      VALUES (?, ?, 'active', ?, ?)
    `).run(String(name).trim(), description, t, t);

    return Scripts.getById(result.lastInsertRowid);
  },

  getById(id) {
    return db.prepare(
      'SELECT * FROM scripts WHERE id = ?'
    ).get(id);
  },

  list({ status, limit = 100, offset = 0 } = {}) {
    if (status) {
      return db.prepare(`
        SELECT * FROM scripts
        WHERE status = ?
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `).all(status, limit, offset);
    }

    return db.prepare(`
      SELECT * FROM scripts
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  },

  update(id, { name, description }) {
    const t = now();

    db.prepare(`
      UPDATE scripts
      SET name = COALESCE(?, name),
          description = COALESCE(?, description),
          updated_at = ?
      WHERE id = ?
    `).run(name ?? null, description ?? null, t, id);

    return Scripts.getById(id);
  },

  setStatus(id, status) {
    if (!['active', 'disabled'].includes(status)) {
      throw new Error('invalid_script_status');
    }

    db.prepare(`
      UPDATE scripts
      SET status = ?, updated_at = ?
      WHERE id = ?
    `).run(status, now(), id);

    return Scripts.getById(id);
  },
};

// ==========================================
// KEYS
// ==========================================

const Keys = {
  create({
    label,
    maxUses = 1,
    expiresAt = null,
    createdBy = 'system',
    scriptId = null,
    discordUserId = null,
  }) {
    const keyValue = genKey();
    const t = now();

    const result = db.prepare(`
      INSERT INTO keys (
        key_value,
        label,
        status,
        max_uses,
        use_count,
        expires_at,
        created_by,
        created_at,
        updated_at,
        script_id,
        discord_user_id
      )
      VALUES (?, ?, 'active', ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      keyValue,
      label || null,
      Math.max(1, Number(maxUses) || 1),
      expiresAt,
      createdBy,
      t,
      t,
      scriptId,
      discordUserId
    );

    return Keys.getById(result.lastInsertRowid);
  },

  getById(id) {
    return db.prepare(
      'SELECT * FROM keys WHERE id = ?'
    ).get(id);
  },

  getByValue(keyValue) {
    return db.prepare(
      'SELECT * FROM keys WHERE key_value = ?'
    ).get(keyValue);
  },

  list({
    status,
    scriptId,
    limit = 100,
    offset = 0,
  } = {}) {
    let sql = 'SELECT * FROM keys WHERE 1 = 1';
    const params = [];

    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }

    if (scriptId !== undefined && scriptId !== null) {
      sql += ' AND script_id = ?';
      params.push(scriptId);
    }

    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    return db.prepare(sql).all(...params);
  },

  setStatus(keyValue, status) {
    if (!['active', 'used', 'frozen', 'revoked'].includes(status)) {
      throw new Error('invalid_key_status');
    }

    db.prepare(`
      UPDATE keys
      SET status = ?, updated_at = ?
      WHERE key_value = ?
    `).run(status, now(), keyValue);

    return Keys.getByValue(keyValue);
  },

  bindRobloxUser(keyValue, robloxUserId) {
    const id = String(robloxUserId);

    db.prepare(`
      UPDATE keys
      SET roblox_user_id = ?, updated_at = ?
      WHERE key_value = ?
        AND (roblox_user_id IS NULL OR roblox_user_id = ?)
    `).run(id, now(), keyValue, id);

    return Keys.getByValue(keyValue);
  },

  bindDiscordUser(keyValue, discordUserId) {
    db.prepare(`
      UPDATE keys
      SET discord_user_id = ?, updated_at = ?
      WHERE key_value = ?
    `).run(String(discordUserId), now(), keyValue);

    return Keys.getByValue(keyValue);
  },

  incrementUse(keyValue) {
    db.prepare(`
      UPDATE keys
      SET use_count = use_count + 1,
          updated_at = ?
      WHERE key_value = ?
    `).run(now(), keyValue);

    return Keys.getByValue(keyValue);
  },

  validateForUse(keyValue, robloxUserId, scriptId = null) {
    const key = Keys.getByValue(keyValue);

    if (!key) {
      return { ok: false, reason: 'not_found' };
    }

    if (key.status === 'revoked') {
      return { ok: false, reason: 'revoked', key };
    }

    if (key.status === 'frozen') {
      return { ok: false, reason: 'frozen', key };
    }

    if (key.expires_at && key.expires_at <= now()) {
      return { ok: false, reason: 'expired', key };
    }

    if (
  key.use_count >= key.max_uses &&
  !(
    key.status === 'used' &&
    key.roblox_user_id === String(robloxUserId)
  )
) {
  return { ok: false, reason: 'max_uses_reached', key };
}

    if (
      scriptId !== null &&
      Number(key.script_id) !== Number(scriptId)
    ) {
      return { ok: false, reason: 'wrong_script', key };
    }

    if (
      key.roblox_user_id &&
      key.roblox_user_id !== String(robloxUserId)
    ) {
      return { ok: false, reason: 'bound_to_other_user', key };
    }

    if (key.script_id) {
      const script = Scripts.getById(key.script_id);

      if (!script || script.status !== 'active') {
        return { ok: false, reason: 'script_disabled', key };
      }
    }

    return { ok: true, key };
  },
};

// ==========================================
// USERS
// ==========================================

const Users = {
  upsertByDiscordId({
    discord_user_id,
    username,
    role = 'buyer',
    roblox_user_id = null,
  }) {
    const existing = Users.getByDiscordId(discord_user_id);
    const t = now();

    if (existing) {
      db.prepare(`
        UPDATE users
        SET username = ?,
            role = ?,
            roblox_user_id = COALESCE(?, roblox_user_id),
            updated_at = ?
        WHERE discord_user_id = ?
      `).run(
        username,
        role,
        roblox_user_id,
        t,
        discord_user_id
      );

      return Users.getByDiscordId(discord_user_id);
    }

    const result = db.prepare(`
      INSERT INTO users (
        discord_user_id,
        roblox_user_id,
        username,
        role,
        blacklisted,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, 0, ?, ?)
    `).run(
      discord_user_id,
      roblox_user_id,
      username,
      role,
      t,
      t
    );

    return Users.getById(result.lastInsertRowid);
  },

  getById(id) {
    return db.prepare(
      'SELECT * FROM users WHERE id = ?'
    ).get(id);
  },

  getByDiscordId(discordUserId) {
    return db.prepare(
      'SELECT * FROM users WHERE discord_user_id = ?'
    ).get(discordUserId);
  },

  getByRobloxId(robloxUserId) {
    return db.prepare(
      'SELECT * FROM users WHERE roblox_user_id = ?'
    ).get(String(robloxUserId));
  },

  list({ limit = 100, offset = 0 } = {}) {
    return db.prepare(`
      SELECT * FROM users
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  },

  setBlacklist(discordUserId, blacklisted, reason = null) {
    db.prepare(`
      UPDATE users
      SET blacklisted = ?,
          blacklist_reason = ?,
          updated_at = ?
      WHERE discord_user_id = ?
    `).run(
      blacklisted ? 1 : 0,
      reason,
      now(),
      discordUserId
    );

    return Users.getByDiscordId(discordUserId);
  },

  isBlacklistedRoblox(robloxUserId) {
    const user = Users.getByRobloxId(robloxUserId);
    return !!(user && user.blacklisted);
  },
};

// ==========================================
// SCRIPT ACCESS
// ==========================================

const ScriptAccess = {
  grant(userId, scriptId) {
    const result = db.prepare(`
      INSERT OR IGNORE INTO script_access (user_id, script_id)
      VALUES (?, ?)
    `).run(userId, scriptId);

    return {
      granted: result.changes > 0,
      userId,
      scriptId,
    };
  },

  revoke(userId, scriptId) {
    const result = db.prepare(`
      DELETE FROM script_access
      WHERE user_id = ? AND script_id = ?
    `).run(userId, scriptId);

    return { revoked: result.changes > 0 };
  },

  hasAccess(userId, scriptId) {
    return !!db.prepare(`
      SELECT 1 FROM script_access
      WHERE user_id = ? AND script_id = ?
    `).get(userId, scriptId);
  },

  listForUser(userId) {
    return db.prepare(`
      SELECT scripts.*
      FROM script_access
      JOIN scripts ON scripts.id = script_access.script_id
      WHERE script_access.user_id = ?
    `).all(userId);
  },

  listForScript(scriptId) {
    return db.prepare(`
      SELECT users.*
      FROM script_access
      JOIN users ON users.id = script_access.user_id
      WHERE script_access.script_id = ?
    `).all(scriptId);
  },
};

// ==========================================
// ACCESS LOGS
// ==========================================

const AccessLog = {
  record({
    key_id = null,
    roblox_user_id = null,
    action,
    success,
    ip = null,
  }) {
    db.prepare(`
      INSERT INTO access_log (
        key_id,
        roblox_user_id,
        action,
        success,
        ip,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      key_id,
      roblox_user_id,
      action,
      success ? 1 : 0,
      ip,
      now()
    );
  },

  recent(limit = 50) {
    return db.prepare(`
      SELECT * FROM access_log
      ORDER BY created_at DESC
      LIMIT ?
    `).all(limit);
  },
};

module.exports = {
  Scripts,
  Keys,
  Users,
  ScriptAccess,
  AccessLog,
};
