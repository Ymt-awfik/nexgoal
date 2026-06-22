import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { authAPI } from '../../services/api';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/Auth.css';

export default function ForgotPassword() {
  usePageTitle('Forgot Password');
  const [email, setEmail]       = useState('');
  const [loading, setLoading]   = useState(false);
  const [token, setToken]       = useState('');
  const [sent, setSent]         = useState(false);
  const [error, setError]       = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await authAPI.forgotPassword(email);
      setToken(res.data.reset_token || '');
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">⚽</div>
        <h2>Forgot Password</h2>

        {!sent ? (
          <>
            <p className="auth-desc">Enter your email and we'll generate a reset token for you.</p>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>
              {error && <div className="auth-error">{error}</div>}
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Sending…' : 'Get Reset Token'}
              </button>
            </form>
          </>
        ) : (
          <div className="auth-success-box">
            <div className="auth-success-icon">✅</div>
            <p>Your reset token has been generated. Copy it and use it on the reset page.</p>
            <div className="auth-token-box">
              <code>{token}</code>
              <button
                className="auth-copy-btn"
                onClick={() => { navigator.clipboard.writeText(token); }}
              >
                Copy
              </button>
            </div>
            <Link to="/reset-password" className="btn btn-primary" style={{ marginTop: 16, display: 'block', textAlign: 'center' }}>
              Go to Reset Password →
            </Link>
          </div>
        )}

        <p className="auth-link">
          Remember your password? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
