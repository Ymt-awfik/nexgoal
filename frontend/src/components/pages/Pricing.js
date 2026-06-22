import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { authAPI, paymentsAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/Pricing.css';

const PLANS = [
  {
    tier: 'free', name: 'Fan', price: 0, accent: '#64748b',
    tagline: 'Get started for free',
    features: ['AI match predictions', 'Live scores & fixtures', '3 leagues', 'Confidence tiers'],
  },
  {
    tier: 'scout', name: 'Scout', price: 9.99, accent: '#00c4d4',
    tagline: 'For the serious fan',
    features: ['Everything in Fan', 'Unlimited AI picks', 'Player ratings', 'Power rankings', 'High-confidence filter'],
  },
  {
    tier: 'analyst', name: 'Analyst', price: 29.99, accent: '#8b5cf6', popular: true,
    tagline: 'Deep insights & analytics',
    features: ['Everything in Scout', 'Advanced analytics', 'Team & player deep-dives', 'Head-to-head history', 'AI performance dashboard'],
  },
  {
    tier: 'club', name: 'Club', price: 79.99, accent: '#22c55e',
    tagline: 'For coaches & clubs',
    features: ['Everything in Analyst', 'Coach dashboard', 'Formation recommender', 'Opponent scouting reports', 'Squad fitness analysis'],
  },
];

// ── Card checkout modal (demo gateway — validates like a real one) ────────────
function CheckoutModal({ plan, onClose, onSuccess }) {
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const fmtNumber = (v) =>
    v.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim();
  const fmtExpiry = (v) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  };

  const pay = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const [mm, yy] = expiry.split('/');
    try {
      const res = await paymentsAPI.checkout(plan.tier, {
        number, exp_month: parseInt(mm, 10), exp_year: parseInt(yy, 10), cvc, name,
      });
      const receipt = res.data?.data?.receipt || res.data?.receipt;
      onSuccess(receipt);
    } catch (err) {
      setError(err.response?.data?.error || 'Payment failed. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="co-overlay" onClick={onClose}>
      <div className="co-modal" onClick={(e) => e.stopPropagation()}>
        <div className="co-head">
          <span className="co-lock">🔒</span>
          <div>
            <h3>Secure checkout</h3>
            <p>{plan.name} plan · ${plan.price}/month</p>
          </div>
          <button className="co-close" onClick={onClose}>×</button>
        </div>

        <form onSubmit={pay}>
          <label>Card number
            <input value={number} onChange={(e) => setNumber(fmtNumber(e.target.value))}
              placeholder="4242 4242 4242 4242" inputMode="numeric" required />
          </label>
          <div className="co-row">
            <label>Expiry
              <input value={expiry} onChange={(e) => setExpiry(fmtExpiry(e.target.value))}
                placeholder="MM/YY" inputMode="numeric" required />
            </label>
            <label>CVC
              <input value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="123" inputMode="numeric" required />
            </label>
          </div>
          <label>Cardholder name
            <input value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Name on card" required />
          </label>

          {error && <div className="co-error">{error}</div>}

          <button className="co-pay" type="submit" disabled={busy}
            style={{ background: plan.accent }}>
            {busy ? 'Processing…' : `Pay $${plan.price}`}
          </button>
          <p className="co-note">Demo gateway — no real charge. Test card: 4242 4242 4242 4242</p>
        </form>
      </div>
    </div>
  );
}

export default function Pricing() {
  usePageTitle('Pricing & Plans');
  const { user, updateUser, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const [checkoutPlan, setCheckoutPlan] = useState(null);

  const currentTier = user?.subscription_tier || 'free';
  const order = ['free', 'scout', 'analyst', 'club'];

  const handleSelect = async (tier) => {
    if (!isAuthenticated) {
      toast('Please log in to change your plan.');
      navigate('/login');
      return;
    }
    if (tier === currentTier) return;

    // Paid plans go through the card checkout; only "free" is a direct change.
    if (tier !== 'free') {
      setCheckoutPlan(PLANS.find(p => p.tier === tier));
      return;
    }

    setBusy(tier);
    try {
      await authAPI.updateSubscription(tier);
      updateUser({ subscription_tier: tier });
      toast.success("You're now on the Fan (free) plan.");
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not update plan. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const onPaid = (receipt) => {
    const plan = checkoutPlan;
    setCheckoutPlan(null);
    updateUser({ subscription_tier: plan.tier });
    toast.success(`Payment successful — ${receipt?.invoice_number || ''}. Welcome to ${plan.name}! 🎉`);
  };

  const labelFor = (tier) => {
    if (tier === currentTier) return 'Current plan';
    const isUpgrade = order.indexOf(tier) > order.indexOf(currentTier);
    return isUpgrade ? 'Upgrade' : 'Switch to this';
  };

  return (
    <div className="pr-wrap">
      <header className="pr-header">
        <h1>Choose your plan</h1>
        <p>Unlock the full power of AI-driven football insights. Upgrade or downgrade anytime.</p>
        <span className="pr-demo-note">Secure card checkout · cancel anytime · demo gateway (no real charges)</span>
      </header>

      <div className="pr-grid">
        {PLANS.map(plan => {
          const isCurrent = plan.tier === currentTier;
          return (
            <div
              key={plan.tier}
              className={`pr-card ${plan.popular ? 'pr-popular' : ''} ${isCurrent ? 'pr-current' : ''}`}
              style={{ borderColor: isCurrent ? plan.accent : undefined }}
            >
              {plan.popular && <div className="pr-badge">Most popular</div>}
              <h2 style={{ color: plan.accent }}>{plan.name}</h2>
              <p className="pr-tagline">{plan.tagline}</p>
              <div className="pr-price">
                <span className="pr-amount">${plan.price}</span>
                <span className="pr-period">/mo</span>
              </div>
              <ul className="pr-features">
                {plan.features.map((f, i) => (
                  <li key={i}><span className="pr-check" style={{ color: plan.accent }}>✓</span> {f}</li>
                ))}
              </ul>
              <button
                className={`pr-btn ${isCurrent ? 'pr-btn-current' : ''}`}
                style={!isCurrent ? { background: plan.accent } : {}}
                disabled={isCurrent || busy === plan.tier}
                onClick={() => handleSelect(plan.tier)}
              >
                {busy === plan.tier ? 'Updating…' : labelFor(plan.tier)}
              </button>
            </div>
          );
        })}
      </div>

      <p className="pr-disclaimer">
        Payments run through NexGoal's demo gateway: card details are validated like a real
        processor (use test card 4242 4242 4242 4242) but no money is ever charged.
      </p>

      {checkoutPlan && (
        <CheckoutModal
          plan={checkoutPlan}
          onClose={() => setCheckoutPlan(null)}
          onSuccess={onPaid}
        />
      )}
    </div>
  );
}
