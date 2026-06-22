import React from 'react';
import { Link } from 'react-router-dom';
import '../../styles/Footer.css';

const LINKS = [
  {
    heading: 'Platform',
    items: [
      { label: 'Live Matches',     to: '/live' },
      { label: 'Match Calendar',   to: '/calendar' },
      { label: 'Leagues',          to: '/leagues' },
      { label: 'Standings',        to: '/standings/39' },
    ],
  },
  {
    heading: 'AI & Analytics',
    items: [
      { label: 'AI Predictions',  to: '/predictions-board' },
      { label: 'Power Rankings',  to: '/power-rankings/39' },
      { label: 'AI Accuracy',     to: '/accuracy' },
      { label: 'AI Performance',  to: '/ai-performance' },
    ],
  },
  {
    heading: 'Tools',
    items: [
      { label: 'Player Compare',   to: '/compare' },
      { label: 'Top Scorers',      to: '/scorers' },
      { label: 'Manager Mode',     to: '/manager' },
      { label: 'Football News',    to: '/news' },
    ],
  },
  {
    heading: 'Info',
    items: [
      { label: 'Terms of Service', to: '/terms' },
      { label: 'Privacy Policy',   to: '/privacy' },
      { label: 'Register',         to: '/register' },
      { label: 'Login',            to: '/login' },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="footer-container">
        <div className="footer-top">
          <div className="footer-brand">
            <div className="footer-logo">
              <img src="/logo.png" alt="NexGoal" className="footer-logo-img" />
              <span>NexGoal</span>
            </div>
            <p className="footer-tagline">
              Predict. Analyze. Win.<br />
              Built for football fans who want more than just the score.
            </p>
            <p className="footer-data-note">
              Data provided by <a href="https://www.api-football.com" target="_blank" rel="noopener noreferrer">API-Football</a>.
              Predictions are for informational purposes only.
            </p>
          </div>

          <div className="footer-link-groups">
            {LINKS.map(group => (
              <div key={group.heading} className="footer-link-group">
                <div className="footer-group-heading">{group.heading}</div>
                <ul>
                  {group.items.map(item => (
                    <li key={item.to}>
                      <Link to={item.to}>{item.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} NexGoal. Senior Graduation Project.</span>
          <div className="footer-bottom-links">
            <Link to="/terms">Terms</Link>
            <Link to="/privacy">Privacy</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
