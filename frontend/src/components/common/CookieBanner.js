import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import './CookieBanner.css';

export default function CookieBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('cookie_consent')) {
      setTimeout(() => setVisible(true), 1200);
    }
  }, []);

  const accept = () => {
    localStorage.setItem('cookie_consent', 'accepted');
    setVisible(false);
  };

  const decline = () => {
    localStorage.setItem('cookie_consent', 'declined');
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="cookie-banner">
      <div className="cookie-inner">
        <div className="cookie-icon">🍪</div>
        <div className="cookie-text">
          <strong>We use cookies</strong>
          <span>
            We use essential cookies to keep you logged in and remember your preferences.
            No tracking or advertising cookies. See our{' '}
            <Link to="/privacy">Privacy Policy</Link>.
          </span>
        </div>
        <div className="cookie-actions">
          <button className="cookie-btn-accept" onClick={accept}>Accept</button>
          <button className="cookie-btn-decline" onClick={decline}>Decline</button>
        </div>
      </div>
    </div>
  );
}
