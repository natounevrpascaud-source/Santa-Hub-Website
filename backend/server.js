require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const internalRoutes = require('./routes/internal');
const robloxRoutes = require('./routes/roblox');

const app = express();
const PORT = process.env.PORT || 3000;

// --- Security hardening ---
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
    },
  },
}));
app.disable('x-powered-by');
app.use(cors({ origin: false })); // same-origin only; adjust if you host frontend separately
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());

const globalLimiter = rateLimit({ windowMs: 60 * 1000, max: 120 });
app.use('/api/', globalLimiter);

// --- Static frontend ---
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- API routes ---
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);       // cookie-session protected (dashboard)
app.use('/api/internal', internalRoutes); // shared-secret protected (Discord bot)
app.use('/api/roblox', robloxRoutes);     // shared-secret protected (Roblox game server)

app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

// Fallback to SPA index for non-API routes
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// --- Error handler (never leak internals) ---
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});

app.listen(PORT, () => {
  console.log(`Santa Hub backend running on port ${PORT}`);
});
