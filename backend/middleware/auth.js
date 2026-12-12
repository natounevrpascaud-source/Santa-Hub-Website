const jwt = require('jsonwebtoken');
require('dotenv').config();

function timingSafeEqual(a, b) {
  const crypto = require('crypto');
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Protects the admin dashboard API routes.
 * Expects a JWT in the `santahub_session` httpOnly cookie, issued at login.
 */
function requireAdminSession(req, res, next) {
  const token = req.cookies && req.cookies.santahub_session;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
    req.admin = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'invalid_or_expired_session' });
  }
}

/**
 * Protects internal routes used by the Discord bot to talk to the backend.
 * The bot authenticates with a static shared secret sent as a header.
 * This is separate from the public webhook (notifications only, one-way).
 */
function requireInternalApiKey(req, res, next) {
  const key = req.headers['x-internal-api-key'];
  if (!key || !process.env.INTERNAL_API_KEY || !timingSafeEqual(key, process.env.INTERNAL_API_KEY)) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

/**
 * Protects routes called by the Roblox game server (server-side only).
 * Never embed ROBLOX_API_KEY in a LocalScript - only in server scripts.
 */
function requireRobloxApiKey(req, res, next) {
  const key = req.headers['x-roblox-api-key'];
  if (!key || !process.env.ROBLOX_API_KEY || !timingSafeEqual(key, process.env.ROBLOX_API_KEY)) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

module.exports = { requireAdminSession, requireInternalApiKey, requireRobloxApiKey };
