import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { matchesAPI, aiAPI } from '../../services/api';
import { subscribeMatch } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import '../../styles/MatchDetail.css';
import '../../styles/AIPrediction.css';

// ─── Improvement Tips per Position ────────────────────────────────────────────
const IMPROVEMENT_TIPS = {
  G: [
    { icon: '🧤', tip: 'Command your box on set pieces — call for crosses earlier and dominate the penalty area.' },
    { icon: '⚡', tip: 'Distribute quickly to launch counter-attacks before the opposition sets up their shape.' },
    { icon: '📐', tip: 'Adjust your starting position to better cover near-post shots and cut off angles.' },
    { icon: '🗣️', tip: 'Organise your defensive line more vocally — communication prevents defensive errors.' },
  ],
  D: [
    { icon: '🛡️', tip: 'Hold the defensive line higher to compress midfield space and catch attackers offside.' },
    { icon: '🎯', tip: 'Attack aerial balls earlier rather than waiting — timing your jump wins more headers.' },
    { icon: '👁️', tip: "Read the striker's shoulder position to anticipate runs before the through ball is played." },
    { icon: '🔄', tip: 'Recover your defensive position faster after overlapping — track the runner on your return.' },
  ],
  M: [
    { icon: '📊', tip: 'Increase pass accuracy by selecting shorter options when under pressure instead of forcing risky balls.' },
    { icon: '💪', tip: 'Win second balls by positioning yourself to be first to rebounds and loose possessions.' },
    { icon: '🚀', tip: 'Add a goal threat by timing late runs into the penalty area from deep positions.' },
    { icon: '🔍', tip: 'Scan your surroundings before receiving the ball to make faster decisions under pressure.' },
  ],
  F: [
    { icon: '🎯', tip: 'Shoot earlier inside the penalty area — reduce over-elaboration when a clear chance appears.' },
    { icon: '🏃', tip: 'Improve off-ball movement to drag defenders out of position and create space for teammates.' },
    { icon: '✋', tip: 'Work on your first touch in tight spaces to settle half-chances and stay in control.' },
    { icon: '📍', tip: 'Position in the near post on crosses — defenders often forget the near-post runner.' },
  ],
};

function generateMatchReport(matchData, events, statistics, aiPrediction) {
  const { fixture, teams, goals, league } = matchData;
  const status = fixture?.status?.short;
  const isFinished = ['FT', 'AET', 'PEN'].includes(status);

  if (!isFinished) {
    return null; // Not finished yet
  }

  const homeGoals = goals?.home ?? 0;
  const awayGoals = goals?.away ?? 0;
  const homeName  = teams?.home?.name || 'Home';
  const awayName  = teams?.away?.name || 'Away';
  const date = new Date(fixture.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const lines = [];

  // Opening result line
  if (homeGoals === awayGoals) {
    lines.push(`${homeName} and ${awayName} played out a ${homeGoals}-${awayGoals} draw${fixture.venue?.name ? ` at ${fixture.venue.name}` : ''} on ${date} in ${league?.name || 'the league'}.`);
  } else {
    const winner = homeGoals > awayGoals ? homeName : awayName;
    const loser  = homeGoals > awayGoals ? awayName : homeName;
    const margin = Math.abs(homeGoals - awayGoals);
    const verb   = margin >= 3 ? 'dominated' : margin >= 2 ? 'comfortably defeated' : 'edged out';
    lines.push(`${winner} ${verb} ${loser} ${homeGoals}-${awayGoals}${fixture.venue?.name ? ` at ${fixture.venue.name}` : ''} on ${date} in ${league?.name || 'the league'}.`);
  }

  // Goals narrative
  const goalEvents = (events || []).filter(e => e.type === 'Goal' && e.detail !== 'Missed Penalty');
  if (goalEvents.length > 0) {
    const goalDescs = goalEvents.map(e => {
      const assist = e.assist?.name ? ` (assist: ${e.assist.name})` : '';
      return `${e.player?.name || 'Unknown'} (${e.time?.elapsed}')${assist}`;
    });
    lines.push(`The goals were scored by ${goalDescs.join(', ')}.`);
  }

  // Cards narrative
  const redCards = (events || []).filter(e => e.type === 'Card' && (e.detail === 'Red Card' || e.detail === 'Second Yellow card'));
  const yellowCards = (events || []).filter(e => e.type === 'Card' && e.detail === 'Yellow Card');
  if (redCards.length > 0) {
    const redDescs = redCards.map(e => `${e.player?.name} (${e.time?.elapsed}')`);
    lines.push(`Red cards were shown to ${redDescs.join(' and ')}, reducing the game to ${11 - redCards.length}v11 at various stages.`);
  } else if (yellowCards.length >= 5) {
    lines.push(`It was a feisty encounter with ${yellowCards.length} yellow cards shown throughout the match.`);
  }

  // Stats narrative
  if (statistics && statistics.length >= 2) {
    const getStat = (teamIdx, type) => statistics[teamIdx]?.statistics?.find(s => s.type === type)?.value ?? null;
    const homePoss   = getStat(0, 'Ball Possession');
    const homeShots  = getStat(0, 'Total Shots');
    const awayShots  = getStat(1, 'Total Shots');
    const homeShotsOn = getStat(0, 'Shots on Goal');
    if (homePoss) {
      lines.push(`${homeName} controlled ${homePoss} of possession${homeShots && awayShots ? `, registering ${homeShots} shots to ${awayName}'s ${awayShots}` : ''}${homeShotsOn ? `, with ${homeShotsOn} on target` : ''}.`);
    }
  }

  // AI prediction verdict
  if (aiPrediction) {
    const confidence = (aiPrediction.confidence * 100).toFixed(0);
    const actualClass = homeGoals > awayGoals ? 0 : awayGoals > homeGoals ? 2 : 1;
    const correct = aiPrediction.predicted_class === actualClass;
    const predLabel = aiPrediction.predicted_outcome === 'Home Win' ? `${homeName} Win`
      : aiPrediction.predicted_outcome === 'Away Win' ? `${awayName} Win` : 'Draw';
    lines.push(`Our AI predicted a ${predLabel} with ${confidence}% confidence — ${correct ? 'a correct call!' : 'the result defied the model this time.'}`);
  }

  return lines;
}

function PlayerImprovements({ lineups }) {
  if (!lineups || lineups.length === 0) return null;

  return (
    <div className="pi-section">
      <h3 className="pi-title">Player Improvement Guide</h3>
      <p className="pi-subtitle">Position-specific coaching insights for each player in this match.</p>
      {lineups.map((lineup, li) => (
        <div key={li} className="pi-team-block">
          <div className="pi-team-header">
            {lineup.team?.logo && <img src={lineup.team.logo} alt="" className="pi-team-logo" />}
            <span className="pi-team-name">{lineup.team?.name}</span>
            <span className="pi-formation-badge">{lineup.formation}</span>
          </div>
          <div className="pi-players-grid">
            {(lineup.startXI || []).map((item, i) => {
              const player  = item.player || {};
              const posKey  = (player.pos || 'M').charAt(0).toUpperCase();
              const tips    = IMPROVEMENT_TIPS[posKey] || IMPROVEMENT_TIPS['M'];
              const tip1    = tips[i % tips.length];
              const tip2    = tips[(i + 1) % tips.length];
              return (
                <div key={i} className="pi-player-card">
                  <div className="pi-player-header">
                    <span className="pi-player-num">{player.number}</span>
                    <span className="pi-player-name">{player.name}</span>
                    <span className={`pi-pos-badge pi-pos-${posKey}`}>{player.pos}</span>
                  </div>
                  <div className="pi-tips">
                    <div className="pi-tip">
                      <span className="pi-tip-icon">{tip1.icon}</span>
                      <span className="pi-tip-text">{tip1.tip}</span>
                    </div>
                    <div className="pi-tip">
                      <span className="pi-tip-icon">{tip2.icon}</span>
                      <span className="pi-tip-text">{tip2.tip}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Formation Pitch Visualizer ───────────────────────────────────────────────
function FormationPitch({ lineup, side }) {
  const formation = lineup?.formation || '4-4-2';
  const players = lineup?.startXI || [];
  const teamName = lineup?.team?.name || '';
  const teamColor = side === 'home' ? '#2563eb' : '#dc2626';

  // Parse grid positions like "1:1" (row:col). Row 1 = GK row.
  // We map rows top-to-bottom for home, bottom-to-top for away.
  const positioned = players
    .filter(p => p.player?.grid && p.player.grid.includes(':'))
    .map(p => {
      const [row, col] = p.player.grid.split(':').map(Number);
      return { ...p.player, row, col };
    })
    .filter(p => !isNaN(p.row) && !isNaN(p.col));

  // Determine grid dimensions
  const rows = formation.split('-').map(Number);
  const numRows = rows.length + 1; // +1 for GK row
  const maxCols = Math.max(...rows, 1);

  const pitchW = 300;
  const pitchH = 400;
  const rowH = pitchH / (numRows + 1);

  return (
    <div className="formation-pitch">
      <h3 style={{ textAlign: 'center', color: teamColor, marginBottom: 8 }}>
        {teamName} <span style={{ fontSize: 13, color: '#64748b' }}>({formation})</span>
      </h3>
      <svg viewBox={`0 0 ${pitchW} ${pitchH}`} width="100%" style={{ maxWidth: 320, display: 'block', margin: '0 auto' }}>
        {/* Pitch background */}
        <rect width={pitchW} height={pitchH} rx={8} fill="#166534" />
        {/* Pitch lines */}
        <rect x={10} y={10} width={pitchW - 20} height={pitchH - 20} rx={4} fill="none" stroke="#ffffff44" strokeWidth={1.5} />
        <line x1={10} y1={pitchH / 2} x2={pitchW - 10} y2={pitchH / 2} stroke="#ffffff44" strokeWidth={1.5} />
        <circle cx={pitchW / 2} cy={pitchH / 2} r={28} fill="none" stroke="#ffffff44" strokeWidth={1.5} />
        {/* Penalty areas */}
        <rect x={pitchW / 2 - 50} y={10} width={100} height={45} fill="none" stroke="#ffffff44" strokeWidth={1} />
        <rect x={pitchW / 2 - 50} y={pitchH - 55} width={100} height={45} fill="none" stroke="#ffffff44" strokeWidth={1} />

        {/* Players */}
        {positioned.map((p, i) => {
          // Map grid row/col to SVG coordinates
          const totalRows = numRows + 1;
          const y = side === 'home'
            ? pitchH - (p.row / totalRows) * pitchH + rowH / 2
            : (p.row / totalRows) * pitchH - rowH / 2;

          // Count players in this row to center them
          const rowPlayers = positioned.filter(pp => pp.row === p.row);
          const colSpacing = pitchW / (rowPlayers.length + 1);
          const sortedRowPlayers = [...rowPlayers].sort((a, b) => a.col - b.col);
          const colIndex = sortedRowPlayers.findIndex(pp => pp.id === p.id);
          const x = colSpacing * (colIndex + 1);

          const clampedY = Math.max(20, Math.min(pitchH - 20, y));

          return (
            <g key={i}>
              <circle cx={x} cy={clampedY} r={14} fill={teamColor} stroke="#fff" strokeWidth={2} />
              <text x={x} y={clampedY + 1} textAnchor="middle" dominantBaseline="middle"
                fill="#fff" fontSize={9} fontWeight="bold">
                {p.number}
              </text>
              <text x={x} y={clampedY + 20} textAnchor="middle" dominantBaseline="middle"
                fill="#fff" fontSize={8} style={{ textShadow: '0 1px 2px #000' }}>
                {(p.name || '').split(' ').pop()}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}


// ─── Live Win Probability Panel ───────────────────────────────────────────────
function LivePredPanel({ matchData, statistics }) {
  const [livePred, setLivePred] = useState(null);
  const [loading, setLoading]   = useState(false);
  const prevElapsedRef = useRef(null);

  const fixture   = matchData?.fixture;
  const goals     = matchData?.goals;
  const teams     = matchData?.teams;
  const elapsed   = fixture?.status?.elapsed || 0;
  const isLiveNow = ['1H', '2H', 'HT', 'ET', 'P'].includes(fixture?.status?.short);

  useEffect(() => {
    if (!isLiveNow) return;
    // Only re-fetch when elapsed changes (new minute) or stats update
    if (prevElapsedRef.current === elapsed && livePred) return;
    prevElapsedRef.current = elapsed;

    setLoading(true);
    // Extract stats from statistics array
    const getStat = (teamIdx, type) =>
      statistics?.[teamIdx]?.statistics?.find(s => s.type === type)?.value ?? 0;

    const payload = {
      fixtureId:    fixture?.id,           // enables 10-min momentum window in backend
      home_goals:   goals?.home ?? 0,
      away_goals:   goals?.away ?? 0,
      elapsed:      elapsed,
      home_shots:   parseInt(getStat(0, 'Total Shots'))       || 0,
      away_shots:   parseInt(getStat(1, 'Total Shots'))       || 0,
      home_sot:     parseInt(getStat(0, 'Shots on Goal'))     || 0,
      away_sot:     parseInt(getStat(1, 'Shots on Goal'))     || 0,
      home_corners: parseInt(getStat(0, 'Corner Kicks'))      || 0,
      away_corners: parseInt(getStat(1, 'Corner Kicks'))      || 0,
      home_yellow:  parseInt(getStat(0, 'Yellow Cards'))      || 0,
      away_yellow:  parseInt(getStat(1, 'Yellow Cards'))      || 0,
      home_red:     parseInt(getStat(0, 'Red Cards'))         || 0,
      away_red:     parseInt(getStat(1, 'Red Cards'))         || 0,
    };

    aiAPI.predictLive(payload)
      .then(r => setLivePred(r.data?.data ?? r.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isLiveNow, elapsed, goals?.home, goals?.away, statistics]);

  if (!isLiveNow) return null;

  const homeName = teams?.home?.name || 'Home';
  const awayName = teams?.away?.name || 'Away';

  const OUTCOME_COLOR = {
    'Home Win': '#60a5fa',
    'Draw':     '#fbbf24',
    'Away Win': '#f87171',
  };

  return (
    <div className="live-pred-panel">
      <div className="lpp-header">
        <span className="lpp-live-dot" />
        <span className="lpp-title">Live Win Probability</span>
        <span className="lpp-minute">{elapsed}'</span>
      </div>

      {loading && !livePred && (
        <div className="lpp-loading">Computing…</div>
      )}

      {livePred && (
        <>
          <div className="lpp-outcome" style={{ color: OUTCOME_COLOR[livePred.predicted_outcome] }}>
            {livePred.predicted_outcome === 'Home Win' ? `${homeName} Win`
              : livePred.predicted_outcome === 'Away Win' ? `${awayName} Win`
              : 'Draw'}
            <span className="lpp-confidence"> · {(livePred.confidence * 100).toFixed(0)}% conf.</span>
          </div>

          <div className="lpp-bars">
            {[
              { label: `${homeName}`, key: 'Home Win', color: '#60a5fa' },
              { label: 'Draw',        key: 'Draw',     color: '#fbbf24' },
              { label: `${awayName}`, key: 'Away Win', color: '#f87171' },
            ].map(({ label, key, color }) => {
              const pct = ((livePred.probabilities?.[key] || 0) * 100).toFixed(1);
              return (
                <div key={key} className="lpp-bar-row">
                  <span className="lpp-bar-label">{label}</span>
                  <div className="lpp-bar-track">
                    <div className="lpp-bar-fill" style={{ width: `${pct}%`, background: color }} />
                  </div>
                  <span className="lpp-bar-pct">{pct}%</span>
                </div>
              );
            })}
          </div>
          <div className="lpp-note">
            Model trained on {'>'}28,000 real match half-time snapshots
          </div>
        </>
      )}
    </div>
  );
}

function MatchDetail() {
  const { id } = useParams();
  const [matchData, setMatchData] = useState(null);
  const [events, setEvents] = useState([]);
  const [statistics, setStatistics] = useState([]);
  const [lineups, setLineups] = useState([]);
  const [activeTab, setActiveTab] = useState('events');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [aiPrediction, setAiPrediction] = useState(null);
  const [liveFlash, setLiveFlash] = useState(false);
  const eventsRefreshRef = useRef(null);

  useEffect(() => {
    loadMatchData();
    const unsubscribe = subscribeMatch(id, {
      onUpdate: (data) => {
        setMatchData(data);
        // Flash the score briefly to signal a live update arrived
        setLiveFlash(true);
        setTimeout(() => setLiveFlash(false), 1500);
      },
      onEvent: (event) => setEvents(prev => [event, ...prev]),
    });
    return () => {
      unsubscribe();
      if (eventsRefreshRef.current) clearInterval(eventsRefreshRef.current);
    };
  }, [id]);

  const loadMatchData = async () => {
    try {
      const matchRes = await matchesAPI.getById(id);
      setMatchData(matchRes.data.match);

      // Load additional data in parallel, don't fail if unavailable
      const [eventsRes, statsRes, lineupsRes] = await Promise.all([
        matchesAPI.getEvents(id).catch(() => ({ data: { events: [] } })),
        matchesAPI.getStatistics(id).catch(() => ({ data: { statistics: [] } })),
        matchesAPI.getLineups(id).catch(() => ({ data: { lineups: [] } })),
      ]);

      setEvents(eventsRes.data.events || []);
      setStatistics(statsRes.data.statistics || []);
      setLineups(lineupsRes.data.lineups || []);

      // Load AI prediction and log it for history tracking
      const matchInfo = matchRes.data.match;
      const homeId = matchInfo?.teams?.home?.id;
      const awayId = matchInfo?.teams?.away?.id;
      const leagueId = matchInfo?.league?.id;
      const fixtureApiId = matchInfo?.fixture?.id;
      if (homeId && awayId) {
        aiAPI.predictMatch(homeId, awayId, leagueId, fixtureApiId)
          .then(r => {
            // API wraps response as { success, data } — unwrap if present
            const payload = r.data?.data ?? r.data;
            setAiPrediction(payload);
          })
          .catch(() => {});
      }

      // Auto-refresh events every 60s during live matches
      const statusShort = matchInfo?.fixture?.status?.short;
      const isLiveStatus = ['1H', '2H', 'HT', 'ET', 'P'].includes(statusShort);
      if (isLiveStatus) {
        eventsRefreshRef.current = setInterval(async () => {
          const evRes = await matchesAPI.getEvents(id).catch(() => null);
          if (evRes?.data?.events) setEvents(evRes.data.events);
          const stRes = await matchesAPI.getStatistics(id).catch(() => null);
          if (stRes?.data?.statistics) setStatistics(stRes.data.statistics);
        }, 60000);
      }
    } catch (err) {
      console.error('Failed to load match:', err);
      setError('Match not found or API limit reached. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="loading">Loading match details...</div>;
  if (error) return <div className="error">{error}</div>;
  if (!matchData) return <div className="error">Match not found.</div>;

  const { fixture, teams, goals, league } = matchData;
  const isLive = ['1H', '2H', 'HT', 'ET', 'P'].includes(fixture?.status?.short);

  return (
    <div className="match-detail">
      <Link to={-1} className="back-link">← Back</Link>
      {/* Match Header */}
      <div className={`match-header ${isLive ? 'live' : ''}`}>
        <div className="match-league-info">
          {league?.logo && <img src={league.logo} alt="" />}
          <span>{league?.name}{league?.round ? ` - ${league.round}` : ''}</span>
        </div>

        <div className="match-scoreboard">
          <div className="team-info">
            {teams?.home?.logo && <img src={teams.home.logo} alt="" className="team-logo-lg" />}
            <h2>{teams?.home?.name}</h2>
          </div>

          <div className="score-center">
            <div className={`score-display${liveFlash ? ' score-flash' : ''}`}>
              {goals?.home ?? '-'} - {goals?.away ?? '-'}
            </div>
            <div className="match-status">
              {isLive
                ? <><span className="live-dot" /> {fixture.status.elapsed}'</>
                : fixture?.status?.long || fixture?.status?.short}
            </div>
          </div>

          <div className="team-info">
            {teams?.away?.logo && <img src={teams.away.logo} alt="" className="team-logo-lg" />}
            <h2>{teams?.away?.name}</h2>
          </div>
        </div>

        <div className="match-info">
          {fixture?.date && <span>{new Date(fixture.date).toLocaleDateString()}</span>}
          {fixture?.venue?.name && <span>{fixture.venue.name}</span>}
          {fixture?.referee && <span>Referee: {fixture.referee}</span>}
        </div>

        {/* H2H quick link */}
        {teams?.home?.id && teams?.away?.id && (
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <Link
              to={`/h2h/${teams.home.id}/${teams.away.id}`}
              className="h2h-header-link"
            >
              H2H History
            </Link>
          </div>
        )}
      </div>

      {/* Beat the AI Prediction Panel */}

      {/* Live Win Probability Panel (only during live matches) */}
      <LivePredPanel matchData={matchData} statistics={statistics} />

      {/* Pre-match AI Prediction Panel */}
      {aiPrediction && (() => {
        const hn = teams?.home?.name || 'Home';
        const an = teams?.away?.name || 'Away';
        const fmtOutcome = (o) => o === 'Home Win' ? `${hn} Win` : o === 'Away Win' ? `${an} Win` : 'Draw';
        const fmtLabel   = (l) => l === 'Home Win' ? hn : l === 'Away Win' ? an : 'Draw';
        return (
          <div className="ai-prediction-panel">
            <h3>AI Match Prediction</h3>
            <div className="ai-prediction-content">
              <div className="predicted-outcome">
                <span className="outcome-label">Predicted Result:</span>
                <span className={`outcome-value outcome-${aiPrediction.predicted_class}`}>
                  {fmtOutcome(aiPrediction.predicted_outcome)}
                </span>
                <span className="confidence">
                  Confidence: {(aiPrediction.confidence * 100).toFixed(1)}%
                </span>
              </div>
              <div className="probability-bars">
                {Object.entries(aiPrediction.probabilities || {}).map(([label, prob]) => (
                  <div key={label} className="prob-row">
                    <span className="prob-label">{fmtLabel(label)}</span>
                    <div className="prob-bar-track">
                      <div
                        className="prob-bar-fill"
                        style={{ width: `${(prob * 100).toFixed(1)}%` }}
                      />
                    </div>
                    <span className="prob-value">{(prob * 100).toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="match-tabs">
        <button className={activeTab === 'events' ? 'active' : ''} onClick={() => setActiveTab('events')}>
          Events {events.length > 0 && `(${events.length})`}
        </button>
        <button className={activeTab === 'statistics' ? 'active' : ''} onClick={() => setActiveTab('statistics')}>
          Statistics
        </button>
        <button className={activeTab === 'lineups' ? 'active' : ''} onClick={() => setActiveTab('lineups')}>
          Lineups
        </button>
        <button className={activeTab === 'report' ? 'active' : ''} onClick={() => setActiveTab('report')}>
          Report
        </button>
      </div>

      {/* Tab Content */}
      <div className="tab-content">
        {activeTab === 'events' && (
          <div className="events-list">
            {events.length === 0 ? (
              <p className="no-data">No events recorded yet. Events appear during live matches.</p>
            ) : (
              events.map((event, index) => (
                <div key={index} className={`event-item ${event.type?.toLowerCase()}`}>
                  <span className="event-time">{event.time?.elapsed}'</span>
                  <span className="event-type">{event.type} - {event.detail}</span>
                  <span className="event-player">{event.player?.name}</span>
                  {event.assist?.name && <span className="event-assist">({event.assist.name})</span>}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'statistics' && (
          <div className="stats-visual">
            {statistics.length >= 2 ? (
              <>
                {/* Team name headers */}
                <div className="stats-team-headers">
                  <span className="sth-home">
                    <img src={teams?.home?.logo} alt="" className="sth-logo" />
                    {teams?.home?.name}
                  </span>
                  <span className="sth-label">Match Stats</span>
                  <span className="sth-away">
                    {teams?.away?.name}
                    <img src={teams?.away?.logo} alt="" className="sth-logo" />
                  </span>
                </div>

                {statistics[0]?.statistics?.map((stat, index) => {
                  const homeRaw = stat.value ?? 0;
                  const awayRaw = statistics[1]?.statistics?.[index]?.value ?? 0;
                  const homeNum = parseFloat(String(homeRaw).replace('%', '')) || 0;
                  const awayNum = parseFloat(String(awayRaw).replace('%', '')) || 0;
                  const total   = homeNum + awayNum;
                  const homePct = total > 0 ? (homeNum / total) * 100 : 50;

                  return (
                    <div key={index} className="stat-visual-row">
                      <span className="stat-v-home">{homeRaw}</span>
                      <div className="stat-v-center">
                        <div className="stat-v-label">{stat.type}</div>
                        <div className="stat-v-bar">
                          <div className="stat-v-bar-home" style={{ width: `${homePct}%` }} />
                          <div className="stat-v-bar-away" style={{ width: `${100 - homePct}%` }} />
                        </div>
                      </div>
                      <span className="stat-v-away">{awayRaw}</span>
                    </div>
                  );
                })}

                {/* H2H link */}
                {teams?.home?.id && teams?.away?.id && (
                  <Link
                    to={`/h2h/${teams.home.id}/${teams.away.id}`}
                    className="h2h-link-btn"
                  >
                    View Full Head-to-Head History
                  </Link>
                )}
              </>
            ) : (
              <p className="no-data">Statistics not available. They appear after the match starts.</p>
            )}
          </div>
        )}

        {activeTab === 'lineups' && (
          <div className="lineups-container">
            {lineups.length >= 2 ? (
              <>
                {/* Formation Pitch Visualizer */}
                <div className="formation-pitch-wrapper">
                  {lineups.map((lineup, idx) => (
                    <FormationPitch key={idx} lineup={lineup} side={idx === 0 ? 'home' : 'away'} />
                  ))}
                </div>
                {/* Substitutes list */}
                <div className="lineups-grid" style={{ marginTop: 24 }}>
                  {lineups.map((lineup, idx) => (
                    <div key={idx} className="lineup-team">
                      <h4>Substitutes — {lineup.team?.name}</h4>
                      {lineup.substitutes?.map((player, i) => (
                        <div key={i} className="lineup-player sub">
                          <span className="player-number">{player.player?.number}</span>
                          <span className="player-name">{player.player?.name}</span>
                          <span className="player-pos">{player.player?.pos}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="no-data">Lineups not available. They appear shortly before kickoff.</p>
            )}
          </div>
        )}

        {activeTab === 'report' && (() => {
          const reportLines = generateMatchReport(matchData, events, statistics, aiPrediction);
          return (
            <div className="report-tab">
              {/* Natural Language Match Report */}
              <div className="match-report-card">
                <h3 className="report-card-title">Match Report</h3>
                {reportLines ? (
                  <div className="report-body">
                    {reportLines.map((line, i) => (
                      <p key={i} className="report-line">{line}</p>
                    ))}
                  </div>
                ) : (
                  <p className="no-data">The match report will be available once the game is completed.</p>
                )}
              </div>

              {/* Player Improvement Suggestions */}
              <PlayerImprovements lineups={lineups} />
            </div>
          );
        })()}
      </div>
    </div>
  );
}

export default MatchDetail;
