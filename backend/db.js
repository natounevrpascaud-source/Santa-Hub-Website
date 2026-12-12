const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const dbPath = process.env.DATABASE_PATH || './data/santahub.db';
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_value TEXT UNIQUE NOT NULL,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | frozen | revoked | used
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
  role TEXT NOT NULL DEFAULT 'buyer', -- buyer | admin
  blacklisted INTEGER NOT NULL DEFAULT 0,
  blacklist_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_id INTEGER,
  roblox_user_id TEXT,
  action TEXT NOT NULL, -- verify | activate | revoke | deny
  success INTEGER NOT NULL,
  ip TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (key_id) REFERENCES keys(id)
);

CREATE INDEX IF NOT EXISTS idx_keys_value ON keys(key_value);
CREATE INDEX IF NOT EXISTS idx_users_discord ON users(discord_user_id);
CREATE INDEX IF NOT EXISTS idx_users_roblox ON users(roblox_user_id);
`);

module.exports = db;
