import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { aiAPI } from '../../services/api';
import '../../styles/PredictionsBoard.css';

const LEAGUES = [
  { id: 39,  name: 'Premier League',   flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', country: 'England' },
  { id: 140, name: 'La Liga',          flag: '🇪🇸', country: 'Spain'   },
  { id: 135, name: 'Serie A',          flag: '🇮🇹', country: 'Italy'   },
  { id: 78,  name: 'Bundesliga',       flag: '🇩🇪', country: 'Germany' },
  { id: 61,  name: 'Ligue 1',          flag: '🇫🇷', country: 'France'  },
  { id: 2,   name: 'Champions League', flag: '⭐', country: 'Europe'  },
  { id: 3,   name: 'Europa League',    flag: '🟠', country: 'Europe'  },
];

function outcomeColor(outcome) {
  if (outcome === 'Home Win') return '#60a5fa';
  if (outcome === 'Away Win') return '#f87171';
  return '#fbbf24';
}

function outcomeLabel(outcome, homeTeam, awayTeam) {
  if (outcome === 'Home Win') return `${homeTeam || 'Home'} Win`;
  if (outcome === 'Away Win') return `${awayTeam || 'Away'} Win`;
  if (outcome === 'Draw') return 'Draw';
  return null; // AI unavailable — caller should hide the chip
}

function ConfidenceBar({ probs }) {
  if (!probs) return null;
  const rawHome = (probs['Home Win'] || 0) * 100;
  const rawDraw = (probs['Draw']     || 0) * 100;
  const rawAway = (probs['Away Win'] || 0) * 100;
  const total   = rawHome + rawDraw + rawAway || 100;
  // Normalize so segments always fill exactly 100% despite float rounding
  const home = Math.round((rawHome / total) * 100);
  const draw = Math.round((rawDraw / total) * 100);
  const away = 100 - home - draw; // absorb rounding remainder in the last segment
  return (
    <div className="pb-conf-wrap">
      <div className="pb-conf-bar">
        <div className="pb-conf-home" style={{ width: `${home}%` }} title={`Home Win ${home}%`} />
        <div className="pb-conf-draw" style={{ width: `${draw}%` }} title={`Draw ${draw}%`} />
        <div className="pb-conf-away" style={{ width: `${away}%` }} title={`Away Win ${away}%`} />
      </div>
      <div className="pb-conf-labels">
        <span className="pb-cl-home">{home}%</span>
        <span className="pb-cl-draw">{draw}%</span>
        <span className="pb-cl-away">{away}%</span>
      </div>
    </div>
  );
}

// Confidence tier → display metadata. Thresholds match the AI model's
// back-tested accuracy bands (High ≈ 76% correct, Lean ≈ 60% correct).
function tierMeta(tier, conf) {
  const t = tier || (conf >= 60 ? 'High' : conf >= 45 ? 'Lean' : 'Toss-up');
  if (t === 'High')    return { label: '🔥 High confidence', color: '#22c55e', hint: 'Historically ~76% accurate at this confidence' };
  if (t === 'Lean')    return { label: 'Lean',               color: '#3b82f6', hint: 'Historically ~60% accurate at this confidence' };
  return { label: 'Toss-up', color: '#94a3b8', hint: 'Close match — low confidence' };
}

function MatchCard({ match }) {
  const date = new Date(match.match_date);
  const dateStr = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const timeStr = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const color = outcomeColor(match.predicted_outcome);
  const conf = Math.round((match.confidence || 0) * 100);
  const label = outcomeLabel(match.predicted_outcome, match.home_team?.name, match.away_team?.name);
  const aiAvailable = conf > 0 && label !== null;
  const tier = tierMeta(match.confidence_tier, conf);

  return (
    <div className="pb-card">
      {/* Date + Round */}
      <div className="pb-card-meta">
        <span className="pb-date">{dateStr} · {timeStr}</span>
        {match.round && <span className="pb-round">{match.round}</span>}
      </div>

      {/* Teams */}
      <div className="pb-teams">
        <Link to={`/team/${match.home_team_api_id}`} className="pb-team pb-team-home">
          {match.home_team?.logo && (
            <img src={match.home_team.logo} alt="" className="pb-team-logo"
              onError={e => { e.target.style.display = 'none'; }} />
          )}
          <span className="pb-team-name">{match.home_team?.name || 'Home'}</span>
        </Link>

        <div className="pb-vs-block">
          <span className="pb-vs">VS</span>
          {aiAvailable ? (
            <span
              className="pb-prediction-chip"
              style={{ background: `${color}1a`, color, borderColor: `${color}80` }}
            >
              {label}
            </span>
          ) : (
            <span className="pb-prediction-chip" style={{ background: '#1e293b', color: '#64748b', borderColor: '#334155' }}>
              AI loading…
            </span>
          )}
        </div>

        <Link to={`/team/${match.away_team_api_id}`} className="pb-team pb-team-away">
          <span className="pb-team-name">{match.away_team?.name || 'Away'}</span>
          {match.away_team?.logo && (
            <img src={match.away_team.logo} alt="" className="pb-team-logo"
              onError={e => { e.target.style.display = 'none'; }} />
          )}
        </Link>
      </div>

      {/* Probability Bar — only when AI has real data */}
      {aiAvailable && <ConfidenceBar probs={match.probabilities} />}

      {/* Confidence tier badge */}
      {aiAvailable && (
        <div className="pb-tier-row">
          <span
            className="pb-tier-badge"
            style={{ background: `${tier.color}1a`, color: tier.color, borderColor: `${tier.color}66` }}
            title={tier.hint}
          >
            {tier.label}
          </span>
        </div>
      )}

      {/* Why — key factors behind the prediction */}
      {aiAvailable && Array.isArray(match.key_factors) && match.key_factors.length > 0 && (
        <ul className="pb-why">
          {match.key_factors.map((f, i) => {
            const c = f.favors === 'home' ? '#60a5fa' : f.favors === 'away' ? '#f87171' : '#94a3b8';
            return (
              <li key={i}><span className="pb-why-dot" style={{ background: c }} />{f.text}</li>
            );
          })}
        </ul>
      )}

      {/* Confidence + Match link */}
      <div className="pb-card-footer">
        <span className="pb-conf-label">
          {aiAvailable
            ? <><span title="Highest single-outcome probability (3-way market: Home/Draw/Away)">Top outcome prob: <strong style={{ color: '#e2e8f0' }}>{conf}%</strong></span></>
            : <span style={{ color: '#64748b' }}>AI service unavailable</span>
          }
        </span>
        <Link to={`/match/${match.match_id}`} className="pb-match-link">View match →</Link>
      </div>
    </div>
  );
}

export default function PredictionsBoard() {
  const [leagueId, setLeagueId] = useState(39);
  const [matches, setMatches]   = useState([]);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [highOnly, setHighOnly] = useState(false);

  const fetchPredictions = useCallback(async (lid) => {
    setLoading(true);
    setError(null);
    try {
      const res = await aiAPI.leagueUpcoming(lid);
      // API now returns { success, data: { predictions, league_id } }
      const payload = res.data?.data ?? res.data;
      setMatches(payload?.predictions || []);
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to load predictions. Make sure the AI service is running.';
      setError(msg);
      setMatches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPredictions(leagueId); }, [leagueId, fetchPredictions]);

  const activeLeague = LEAGUES.find(l => l.id === leagueId) || LEAGUES[0];

  const isHigh = (m) => (m.confidence_tier === 'High') || ((m.confidence || 0) >= 0.60);
  const visibleMatches = highOnly ? matches.filter(isHigh) : matches;
  const highCount = matches.filter(isHigh).length;

  return (
    <div className="pb-page">
      {/* Header */}
      <div className="pb-header">
        <h1>AI Predictions Board</h1>
        <p className="pb-header-sub">
          Upcoming fixtures with AI-predicted outcomes and win probability breakdowns.
          Each match has 3 possible outcomes (Home Win / Draw / Away Win), so probabilities naturally
          sit between 30–60% — even for strong favourites. The coloured bar shows the full split.
        </p>
      </div>

      {/* League Tabs */}
      <div className="pb-league-tabs">
        {LEAGUES.map(l => (
          <button
            key={l.id}
            className={`pb-league-tab ${leagueId === l.id ? 'pb-tab-active' : ''}`}
            onClick={() => setLeagueId(l.id)}
          >
            <span>{l.flag}</span>
            <span className="pb-tab-name">{l.name}</span>
          </button>
        ))}
      </div>

      {/* Legend + high-confidence filter */}
      <div className="pb-legend">
        <span className="pb-legend-item pb-legend-home">■ Home Win</span>
        <span className="pb-legend-item pb-legend-draw">■ Draw</span>
        <span className="pb-legend-item pb-legend-away">■ Away Win</span>
        <button
          className={`pb-high-toggle ${highOnly ? 'pb-high-on' : ''}`}
          onClick={() => setHighOnly(v => !v)}
          title="Show only the model's high-confidence picks (historically ~76% accurate)"
        >
          🔥 High confidence only{highCount > 0 ? ` (${highCount})` : ''}
        </button>
      </div>

      {/* Loading */}
      {loading && (
        <div className="pb-loading">
          <div className="pb-spinner" />
          Computing AI predictions for {activeLeague.name}…
        </div>
      )}

      {/* Error */}
      {error && <div className="pb-error">{error}</div>}

      {/* Cards grid */}
      {!loading && !error && visibleMatches.length > 0 && (
        <div className="pb-grid">
          {visibleMatches.map(m => (
            <MatchCard key={m.match_id} match={m} />
          ))}
        </div>
      )}

      {/* Empty — no high-confidence picks */}
      {!loading && !error && matches.length > 0 && visibleMatches.length === 0 && (
        <div className="pb-empty">
          <div className="pb-empty-icon">🔥</div>
          No high-confidence picks in {activeLeague.name} right now.
          <br />
          <span>The model isn't confident enough on these fixtures — turn off the filter to see all.</span>
        </div>
      )}

      {/* Empty — no fixtures at all */}
      {!loading && !error && matches.length === 0 && (
        <div className="pb-empty">
          <div className="pb-empty-icon">📅</div>
          No upcoming fixtures found for {activeLeague.name}.
          <br />
          <span>Fixtures may not be scheduled yet for this league.</span>
        </div>
      )}
    </div>
  );
}
