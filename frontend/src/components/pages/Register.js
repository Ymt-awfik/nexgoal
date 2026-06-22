import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { plansAPI } from '../../services/api';
import toast from 'react-hot-toast';
import '../../styles/Auth.css';
import usePageTitle from '../../hooks/usePageTitle';

// Fallback if the /plans endpoint is unreachable.
const FALLBACK_PLANS = [
  { tier: 'free', name: 'Fan', price: 0, accent: '#64748b', tagline: 'Get started for free',
    features: ['AI match predictions', 'Live scores & fixtures', '3 AI picks per day'] },
  { tier: 'scout', name: 'Scout', price: 9.99, accent: '#3b82f6', tagline: 'For the serious fan',
    features: ['Unlimited AI picks', 'Player ratings', 'Power rankings'] },
  { tier: 'analyst', name: 'Analyst', price: 29.99, accent: '#8b5cf6', tagline: 'Deep insights', popular: true,
    features: ['Advanced analytics', 'Deep-dives', 'AI performance dashboard'] },
  { tier: 'club', name: 'Club', price: 79.99, accent: '#22c55e', tagline: 'For coaches & clubs',
    features: ['Coach dashboard', 'Formation recommender', 'Scouting & fitness'] },
];

function Register() {
  usePageTitle('Create Account');
  const [step, setStep] = useState(1);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [plans, setPlans] = useState(FALLBACK_PLANS);
  const [selectedTier, setSelectedTier] = useState(null);
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    plansAPI.getPlans()
      .then(res => { if (res.data?.plans?.length) setPlans(res.data.plans); })
      .catch(() => {/* keep fallback */});
  }, []);

  const goToPlans = (e) => {
    e.preventDefault();
    if (!fullName || !email || password.length < 6) {
      return toast.error('Fill in all fields (password min 6 chars).');
    }
    if (password !== confirmPassword) {
      return toast.error('Passwords do not match');
    }
    setStep(2);
  };

  const handleCreate = async () => {
    if (!selectedTier) return toast.error('Please choose a plan to continue.');
    setLoading(true);
    try {
      await register(email, password, fullName, selectedTier);
      const planName = plans.find(p => p.tier === selectedTier)?.name || 'Fan';
      toast.success(`Welcome! You're on the ${planName} plan.`);
      navigate('/onboarding');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={step === 2 ? { maxWidth: 920 } : undefined}>
        <h2>{step === 1 ? 'Create your account' : 'Choose your plan'}</h2>

        {step === 1 && (
          <>
            <form onSubmit={goToPlans}>
              <div className="form-group">
                <label>Full Name</label>
                <input type="text" value={fullName} onChange={e => setFullName(e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Email</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Password</label>
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
              </div>
              <div className="form-group">
                <label>Confirm Password</label>
                <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required />
              </div>
              <button type="submit" className="btn btn-primary">Continue → Choose a plan</button>
            </form>
            <p className="auth-link">Already have an account? <Link to="/login">Login</Link></p>
          </>
        )}

        {step === 2 && (
          <>
            <p style={{ textAlign: 'center', color: 'var(--text-secondary)', marginTop: -8, marginBottom: 18, fontSize: '0.9rem' }}>
              Every account picks a plan. You can change or upgrade it anytime — it's free in this demo.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
              {plans.map(plan => {
                const sel = selectedTier === plan.tier;
                return (
                  <button
                    type="button"
                    key={plan.tier}
                    onClick={() => setSelectedTier(plan.tier)}
                    style={{
                      textAlign: 'left', cursor: 'pointer', borderRadius: 14, padding: 16,
                      background: 'var(--bg-surface)',
                      border: `2px solid ${sel ? plan.accent : 'var(--border-subtle)'}`,
                      boxShadow: sel ? `0 0 0 3px ${plan.accent}33` : 'none',
                      transition: 'all .15s',
                    }}
                  >
                    {plan.popular && (
                      <span style={{ fontSize: 10, fontWeight: 800, color: plan.accent, letterSpacing: 0.5 }}>
                        ★ POPULAR
                      </span>
                    )}
                    <div style={{ fontSize: 17, fontWeight: 800, color: plan.accent }}>{plan.name}</div>
                    <div style={{ fontSize: 22, fontWeight: 900, color: 'var(--text-primary)', margin: '4px 0' }}>
                      ${plan.price}<span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>/mo</span>
                    </div>
                    <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                      {(plan.features || []).slice(0, 4).map((f, i) => (
                        <li key={i} style={{ margin: '4px 0' }}>
                          <span style={{ color: plan.accent, fontWeight: 700 }}>✓</span> {f}
                        </li>
                      ))}
                    </ul>
                    {sel && (
                      <div style={{ marginTop: 10, fontSize: 12, fontWeight: 700, color: plan.accent }}>
                        ● Selected
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn" style={{ flex: '0 0 auto' }} onClick={() => setStep(1)} disabled={loading}>
                ← Back
              </button>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={handleCreate} disabled={loading || !selectedTier}>
                {loading ? 'Creating account…' : selectedTier ? `Create account — ${plans.find(p => p.tier === selectedTier)?.name}` : 'Select a plan to continue'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default Register;
