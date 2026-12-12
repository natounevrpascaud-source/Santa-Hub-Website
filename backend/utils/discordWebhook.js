const fetch = require('node-fetch');
require('dotenv').config();

const WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;

// Colors (decimal) for embeds
const COLORS = {
  created: 0x2ecc71,
  used: 0x3498db,
  frozen: 0x95a5a6,
  unfrozen: 0x1abc9c,
  blacklisted: 0xe74c3c,
  newBuyer: 0xf1c40f,
  revoked: 0x992d22,
};

/**
 * Sends a notification embed to the configured Discord webhook.
 * This function NEVER receives or logs the raw webhook URL to the frontend.
 * It is fire-and-forget: a failure here must not break the calling request.
 */
async function sendWebhookNotification({ title, description, color = 0x7289da, fields = [] }) {
  if (!WEBHOOK_URL) {
    console.warn('[discordWebhook] DISCORD_WEBHOOK_URL not configured, skipping notification.');
    return;
  }
  try {
    await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Santa Hub',
        embeds: [
          {
            title,
            description,
            color,
            fields,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch (err) {
    console.error('[discordWebhook] Failed to send notification:', err.message);
  }
}

const Notify = {
  keyCreated: (key) => sendWebhookNotification({
    title: '🔑 Nouvelle clé créée',
    description: `Une nouvelle clé vient d'être générée.`,
    color: COLORS.created,
    fields: [
      { name: 'Clé', value: `\`${key.key_value}\``, inline: true },
      { name: 'Label', value: key.label || '—', inline: true },
      { name: 'Utilisations max', value: String(key.max_uses), inline: true },
    ],
  }),

  keyUsed: (key, roblox_user_id) => sendWebhookNotification({
    title: '✅ Clé utilisée',
    description: `Une clé a été activée par un joueur Roblox.`,
    color: COLORS.used,
    fields: [
      { name: 'Clé', value: `\`${key.key_value}\``, inline: true },
      { name: 'Roblox User ID', value: String(roblox_user_id), inline: true },
      { name: 'Utilisations', value: `${key.use_count}/${key.max_uses}`, inline: true },
    ],
  }),

  keyFrozen: (key) => sendWebhookNotification({
    title: '🧊 Clé gelée',
    description: `La clé \`${key.key_value}\` a été gelée.`,
    color: COLORS.frozen,
  }),

  keyUnfrozen: (key) => sendWebhookNotification({
    title: '🔥 Clé dégelée',
    description: `La clé \`${key.key_value}\` a été réactivée.`,
    color: COLORS.unfrozen,
  }),

  keyRevoked: (key) => sendWebhookNotification({
    title: '⛔ Clé révoquée',
    description: `La clé \`${key.key_value}\` a été révoquée définitivement.`,
    color: COLORS.revoked,
  }),

  userBlacklisted: (discord_user_id, reason) => sendWebhookNotification({
    title: '🚫 Utilisateur ajouté à la blacklist',
    description: `<@${discord_user_id}> a été blacklist.`,
    color: COLORS.blacklisted,
    fields: reason ? [{ name: 'Raison', value: reason }] : [],
  }),

  newBuyer: (discord_user_id, username) => sendWebhookNotification({
    title: '🆕 Nouvel utilisateur Buyer',
    description: `**${username}** (<@${discord_user_id}>) a été ajouté en tant que Buyer.`,
    color: COLORS.newBuyer,
  }),

  accessRevoked: (target, reason) => sendWebhookNotification({
    title: '🔒 Accès révoqué',
    description: `L'accès pour \`${target}\` a été révoqué.`,
    color: COLORS.revoked,
    fields: reason ? [{ name: 'Raison', value: reason }] : [],
  }),
};

module.exports = { Notify, sendWebhookNotification };
