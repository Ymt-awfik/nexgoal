import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import '../../styles/NotFound.css';

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <div className="nf-page">
      <div className="nf-orb nf-orb-1" />
      <div className="nf-orb nf-orb-2" />
      <div className="nf-inner">
        <div className="nf-ball">⚽</div>
        <div className="nf-code">404</div>
        <h1 className="nf-title">Page Not Found</h1>
        <p className="nf-sub">
          Looks like this page went wide of the post. It might have been moved, deleted,
          or never existed in the first place.
        </p>
        <div className="nf-actions">
          <button className="nf-btn-primary" onClick={() => navigate(-1)}>← Go Back</button>
          <Link to="/" className="nf-btn-ghost">Home</Link>
          <Link to="/live" className="nf-btn-ghost">Live Matches</Link>
        </div>
        <div className="nf-links">
          <span>Try one of these:</span>
          <Link to="/leagues">Leagues</Link>
          <Link to="/predictions-board">AI Picks</Link>
          <Link to="/power-rankings/39">Rankings</Link>
          <Link to="/scorers">Scorers</Link>
        </div>
      </div>
    </div>
  );
}
