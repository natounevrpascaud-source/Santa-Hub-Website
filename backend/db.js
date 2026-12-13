const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const dbPath = process.env.DATABASE_PATH || './data/santahub.db';
const dbDir = path.dirname(dbPath);

if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// TABLES PRINCIPALES
db.exec(`
CREATE TABLE IF NOT EXISTS scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_value TEXT UNIQUE NOT NULL,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  roblox_user_id TEXT,
  discord_user_id TEXT,
  max_uses INTEGER DEFAULT 1,
  use_count INTEGER DEFAULT 0,
  expires_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_user_id TEXT UNIQUE,
  roblox_user_id TEXT,
  username TEXT,
  role TEXT NOT NULL DEFAULT 'buyer',
  blacklisted INTEGER NOT NULL DEFAULT 0,
  blacklist_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_id INTEGER,
  roblox_user_id TEXT,
  action TEXT NOT NULL,
  success INTEGER NOT NULL,
  ip TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (key_id) REFERENCES keys(id)
);
`);

// MIGRATION : ajouter script_id aux anciennes clés
const keyColumns = db.prepare(
  'PRAGMA table_info(keys)'
).all();

if (!keyColumns.some(column => column.name === 'script_id')) {
  db.exec(`
    ALTER TABLE keys
    ADD COLUMN script_id INTEGER REFERENCES scripts(id)
  `);
}

// AUTORISATIONS UTILISATEURS / SCRIPTS
db.exec(`
CREATE TABLE IF NOT EXISTS script_access (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  script_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,

  UNIQUE(user_id, script_id),

  FOREIGN KEY (user_id)
    REFERENCES users(id)
    ON DELETE CASCADE,

  FOREIGN KEY (script_id)
    REFERENCES scripts(id)
    ON DELETE CASCADE
);
`);

// INDEX
db.exec(`
CREATE INDEX IF NOT EXISTS idx_keys_value
ON keys(key_value);

CREATE INDEX IF NOT EXISTS idx_keys_script
ON keys(script_id);

CREATE INDEX IF NOT EXISTS idx_users_discord
ON users(discord_user_id);

CREATE INDEX IF NOT EXISTS idx_users_roblox
ON users(roblox_user_id);

CREATE INDEX IF NOT EXISTS idx_script_access_user
ON script_access(user_id);

CREATE INDEX IF NOT EXISTS idx_script_access_script
ON script_access(script_id);
`);

module.exports = db;
