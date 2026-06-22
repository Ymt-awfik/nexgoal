import React from 'react';
import { Link } from 'react-router-dom';
import '../../styles/MatchCard.css';

function MatchCard({ match }) {
  const fixture = match.fixture;
  const teams = match.teams;
  const goals = match.goals;
  const league = match.league;

  const isLive = ['1H', '2H', 'HT', 'ET', 'P'].includes(fixture?.status?.short);
  const isFinished = fixture?.status?.short === 'FT';

  const formatTime = (dateStr) => {
    return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <Link to={`/match/${fixture?.id}`} className={`match-card ${isLive ? 'live' : ''}`}>
      <div className="match-league">
        {league?.logo && <img src={league.logo} alt="" className="league-icon" />}
        <span>{league?.name}</span>
      </div>

      <div className="match-teams">
        <div className="team">
          <img src={teams?.home?.logo} alt="" className="team-logo" />
          <span className="team-name">{teams?.home?.name}</span>
        </div>

        <div className="match-score">
          {isLive || isFinished ? (
            <>
              <span className="score">{goals?.home ?? '-'} - {goals?.away ?? '-'}</span>
              {isLive && (
                <span className="live-badge">{fixture?.status?.elapsed}'</span>
              )}
              {isFinished && <span className="status-badge">FT</span>}
            </>
          ) : (
            <span className="match-time">{formatTime(fixture?.date)}</span>
          )}
        </div>

        <div className="team">
          <img src={teams?.away?.logo} alt="" className="team-logo" />
          <span className="team-name">{teams?.away?.name}</span>
        </div>
      </div>
    </Link>
  );
}

export default MatchCard;
