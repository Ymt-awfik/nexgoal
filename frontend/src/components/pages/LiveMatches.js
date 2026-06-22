import React, { useState, useEffect } from 'react';
import { matchesAPI } from '../../services/api';
import { subscribeLiveMatches } from '../../services/socket';
import MatchCard from '../common/MatchCard';
import { isSupportedMatch } from '../../utils/supportedLeagues';
import '../../styles/LiveMatches.css';

function LiveMatches() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadLiveMatches();
    const unsubscribe = subscribeLiveMatches((updatedMatches) => {
      setMatches((updatedMatches || []).filter(isSupportedMatch));
    });
    return unsubscribe;
  }, []);

  const loadLiveMatches = async () => {
    try {
      const res = await matchesAPI.getLive();
      setMatches((res.data.matches || []).filter(isSupportedMatch));
    } catch (error) {
      console.error('Failed to load live matches:', error);
    } finally {
      setLoading(false);
    }
  };

  // Group matches by league
  const groupedMatches = matches.reduce((groups, match) => {
    const leagueName = match.league?.name || 'Other';
    if (!groups[leagueName]) groups[leagueName] = [];
    groups[leagueName].push(match);
    return groups;
  }, {});

  if (loading) return <div className="loading">Loading live matches...</div>;

  return (
    <div className="live-matches-page">
      <h1>Live Matches</h1>
      {matches.length === 0 ? (
        <div className="no-matches">
          <p>No live matches at the moment.</p>
          <p>Check back later for live updates!</p>
        </div>
      ) : (
        Object.entries(groupedMatches).map(([league, leagueMatches]) => (
          <div key={league} className="league-group">
            <h3 className="league-title">{league}</h3>
            <div className="match-grid">
              {leagueMatches.map((match, index) => (
                <MatchCard key={match.fixture?.id || index} match={match} />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default LiveMatches;
