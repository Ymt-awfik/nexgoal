/**
 * Web Push Service
 * Manages VAPID keys, subscriptions, and push notification delivery.
 *
 * Setup:
 *   1. Run `node src/services/pushService.js --generate` once to create VAPID keys
 *   2. Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT to .env
 */

const webpush = require('web-push');
const path    = require('path');
const fs      = require('fs');
const { query } = require('../config/database');
const logger  = require('../utils/logger');

let initialized = false;

function init() {
  if (initialized) return;
  const pub  = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subj = process.env.VAPID_SUBJECT || 'mailto:admin@football-analytics.local';
  if (!pub || !priv) {
    logger.warn('pushService: VAPID keys not set — push notifications disabled. Run: node src/services/pushService.js --generate');
    return;
  }
  webpush.setVapidDetails(subj, pub, priv);
  initialized = true;
}

init();

// ── VAPID public key (sent to frontend for subscription) ──────────────────
function getPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

// ── Save a push subscription for a user ───────────────────────────────────
async function saveSubscription(userId, subscription) {
  const endpoint  = subscription.endpoint;
  const p256dh    = subscription.keys?.p256dh;
  const auth      = subscription.keys?.auth;

  await query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, endpoint) DO UPDATE
       SET p256dh=$3, auth=$4, updated_at=NOW()`,
    [userId, endpoint, p256dh, auth]
  );
}

// ── Remove a push subscription ────────────────────────────────────────────
async function removeSubscription(userId, endpoint) {
  await query(
    'DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2',
    [userId, endpoint]
  );
}

// ── Send a push notification to a single user ─────────────────────────────
async function sendToUser(userId, payload) {
  if (!initialized) return;
  const res = await query(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id=$1',
    [userId]
  );
  if (!res.rows.length) return;

  const payloadStr = JSON.stringify(payload);
  for (const sub of res.rows) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payloadStr
      );
    } catch (err) {
      if (err.statusCode === 410 || err.statusCode === 404) {
        // Subscription expired — remove it
        await query('DELETE FROM push_subscriptions WHERE endpoint=$1', [sub.endpoint]).catch(() => {});
      } else {
        logger.warn(`pushService: sendToUser(${userId}) failed: ${err.message}`);
      }
    }
  }
}

// ── Broadcast to all subscribed users ─────────────────────────────────────
async function broadcast(payload) {
  if (!initialized) return;
  const res = await query('SELECT DISTINCT user_id FROM push_subscriptions');
  for (const { user_id } of res.rows) {
    await sendToUser(user_id, payload).catch(() => {});
  }
}

// ── CLI: generate VAPID keys ───────────────────────────────────────────────
if (require.main === module && process.argv.includes('--generate')) {
  const keys = webpush.generateVAPIDKeys();
  const envFile = path.join(__dirname, '../../.env');
  const lines = [
    `VAPID_PUBLIC_KEY=${keys.publicKey}`,
    `VAPID_PRIVATE_KEY=${keys.privateKey}`,
    `VAPID_SUBJECT=mailto:admin@football-analytics.local`,
  ];
  console.log('\n=== VAPID Keys Generated ===');
  console.log(lines.join('\n'));
  console.log('\nAdd these lines to your .env file.\n');
  // Append to .env if it exists and keys are not already set
  try {
    const existing = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
    if (!existing.includes('VAPID_PUBLIC_KEY')) {
      fs.appendFileSync(envFile, '\n# Web Push (VAPID)\n' + lines.join('\n') + '\n');
      console.log('Auto-appended to .env ✓');
    }
  } catch (_) {}
}

module.exports = { init, getPublicKey, saveSubscription, removeSubscription, sendToUser, broadcast };
