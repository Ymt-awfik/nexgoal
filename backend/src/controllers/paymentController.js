/**
 * Payment Controller — NexGoal demo payment gateway.
 *
 * A realistic card-checkout flow (validation, brand detection, declines,
 * invoices, receipts, history) that processes no real money. Behaves like a
 * Stripe-style gateway so the product flow is production-shaped end-to-end:
 *   POST /api/payments/checkout  → validate card → "process" → record → upgrade tier
 *   GET  /api/payments/history   → the user's invoices
 *
 * Test cards (industry-standard numbers):
 *   4242 4242 4242 4242  → success (Visa)
 *   4000 0000 0000 0002  → card_declined
 *   4000 0000 0000 9995  → insufficient_funds
 */

const { query } = require('../config/database');
const logger = require('../utils/logger');

// Single source of truth for plan pricing (must match config/tiers.js labels).
const PLAN_PRICES = {
  scout:   { amount: 9.99,  label: 'Scout'   },
  analyst: { amount: 29.99, label: 'Analyst' },
  club:    { amount: 79.99, label: 'Club'    },
};

// ── Schema (idempotent, runs once at module load) ────────────────────────────
(async () => {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS payments (
        id             SERIAL PRIMARY KEY,
        user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        invoice_number VARCHAR(24) UNIQUE NOT NULL,
        tier           VARCHAR(20) NOT NULL,
        amount         NUMERIC(8,2) NOT NULL,
        currency       VARCHAR(3) NOT NULL DEFAULT 'USD',
        card_brand     VARCHAR(16),
        card_last4     VARCHAR(4),
        status         VARCHAR(20) NOT NULL DEFAULT 'succeeded',
        created_at     TIMESTAMP NOT NULL DEFAULT NOW()
      )`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0`);
  } catch (e) {
    logger.error(`payments schema init failed: ${e.message}`);
  }
})();

// ── Card validation helpers ───────────────────────────────────────────────────
function luhnValid(num) {
  let sum = 0, dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = parseInt(num[i], 10);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return sum % 10 === 0;
}

function cardBrand(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if (/^3[47]/.test(num)) return 'Amex';
  if (/^6(011|5)/.test(num)) return 'Discover';
  return 'Card';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── POST /api/payments/checkout ───────────────────────────────────────────────
const checkout = async (req, res) => {
  const { tier, card } = req.body || {};

  const plan = PLAN_PRICES[tier];
  if (!plan) {
    return res.status(400).json({ success: false, error: 'Unknown plan.' });
  }

  // Card field validation — same rules a real gateway enforces.
  const number = String(card?.number || '').replace(/[\s-]/g, '');
  const expMonth = parseInt(card?.exp_month, 10);
  const expYear  = parseInt(card?.exp_year, 10);
  const cvc      = String(card?.cvc || '');
  const name     = String(card?.name || '').trim();

  const fail = (code, msg) =>
    res.status(402).json({ success: false, error: msg, decline_code: code });

  if (!/^\d{13,19}$/.test(number)) return fail('invalid_number', 'Card number is invalid.');
  if (!luhnValid(number))          return fail('invalid_number', 'Card number failed validation.');
  if (!(expMonth >= 1 && expMonth <= 12)) return fail('invalid_expiry', 'Expiry month is invalid.');
  const fullYear = expYear < 100 ? 2000 + expYear : expYear;
  const now = new Date();
  if (fullYear < now.getFullYear() ||
      (fullYear === now.getFullYear() && expMonth < now.getMonth() + 1)) {
    return fail('expired_card', 'This card has expired.');
  }
  if (!/^\d{3,4}$/.test(cvc)) return fail('invalid_cvc', 'Security code is invalid.');
  if (name.length < 2)        return fail('invalid_name', 'Cardholder name is required.');

  // Simulated gateway latency — feels like a real authorization round-trip.
  await sleep(1200);

  // Industry-standard test decline numbers.
  if (number === '4000000000000002') return fail('card_declined', 'Your card was declined.');
  if (number === '4000000000009995') return fail('insufficient_funds', 'Insufficient funds.');

  // Success → record invoice + upgrade the subscription.
  const invoice = `NG-${now.getFullYear()}-${String(Date.now()).slice(-8)}`;
  const brand = cardBrand(number);
  const last4 = number.slice(-4);

  try {
    await query(
      `INSERT INTO payments (user_id, invoice_number, tier, amount, card_brand, card_last4)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [req.user.id, invoice, tier, plan.amount, brand, last4]
    );
    await query(
      `UPDATE users SET subscription_tier=$1, updated_at=NOW() WHERE id=$2`,
      [tier, req.user.id]
    );
  } catch (e) {
    logger.error(`payment record failed: ${e.message}`);
    return res.status(500).json({ success: false, error: 'Payment could not be recorded.' });
  }

  res.success({
    message: 'Payment successful',
    receipt: {
      invoice_number: invoice,
      plan: plan.label,
      tier,
      amount: plan.amount,
      currency: 'USD',
      card: { brand, last4 },
      paid_at: now.toISOString(),
    },
  });
};

// ── GET /api/payments/history ─────────────────────────────────────────────────
const history = async (req, res) => {
  const r = await query(
    `SELECT invoice_number, tier, amount, currency, card_brand, card_last4, status, created_at
     FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.success({ payments: r.rows });
};

module.exports = { checkout, history };
