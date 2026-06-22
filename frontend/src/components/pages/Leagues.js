import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { leaguesAPI } from '../../services/api';
import { SUPPORTED_LEAGUES } from '../../utils/supportedLeagues';
import '../../styles/Leagues.css';

function Leagues() {
  const [leagueMap, setLeagueMap] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    leaguesAPI.getSupported()
      .then(res => {
        const all = res.data.leagues || [];
        const map = {};
        all.forEach(l => { map[l.api_id] = l; });
        setLeagueMap(map);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="loading">Loading leagues...</div>;

  return (
    <div className="leagues-page">
      <div className="leagues-hero">
        <div className="leagues-hero-text">
          <h1>Competitions</h1>
          <p>Live standings, AI predictions &amp; power rankings for the world's premier competitions</p>
        </div>
      </div>

      <div className="top5-grid">
        {SUPPORTED_LEAGUES.map(meta => {
          const api = leagueMap[meta.id] || {};
          return (
            <Link
              to={`/league/${meta.id}`}
              key={meta.id}
              className="top5-card"
              style={{ '--league-accent': meta.accentColor }}
            >
              <div className="top5-card-inner">
                <div className="top5-logo-wrap">
                  {api.logo_url
                    ? <img src={api.logo_url} alt={meta.name} className="top5-logo" />
                    : <div className="top5-logo-placeholder">{meta.shortName}</div>
                  }
                </div>

                <div className="top5-card-body">
                  <h2 className="top5-name">{meta.name}</h2>
                  <div className="top5-country-row">
                    {api.country_flag && (
                      <img src={api.country_flag} alt="" className="top5-flag" />
                    )}
                    <span className="top5-country">{meta.country}</span>
                    {api.season && (
                      <span className="top5-season">{api.season}/{parseInt(api.season) + 1}</span>
                    )}
                  </div>
                  <div className="top5-features">
                    <span className="top5-feature-chip">Standings</span>
                    <span className="top5-feature-chip">AI Predictions</span>
                    <span className="top5-feature-chip">Title Race</span>
                  </div>
                </div>

                <div className="top5-arrow">→</div>
              </div>
              <div className="top5-accent-bar" style={{ background: meta.accentColor }} />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default Leagues;
