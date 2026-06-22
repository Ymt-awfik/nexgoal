import React, { useState, useEffect, useCallback } from 'react';
import { managerAPI, standingsAPI } from '../../services/api';
import '../../styles/ManagerDashboard.css';

// ── Constants ────────────────────────────────────────────────────────────────

const LEAGUES = [
  { id: 39,  name: 'Premier League', country: 'England' },
  { id: 140, name: 'La Liga',        country: 'Spain'   },
  { id: 78,  name: 'Bundesliga',     country: 'Germany' },
  { id: 135, name: 'Serie A',        country: 'Italy'   },
  { id: 61,  name: 'Ligue 1',        country: 'France'  },
];

const FORMATIONS = {
  '4-3-3':   { GK: 1, DEF: 4, MID: 3, FWD: 3 },
  '4-4-2':   { GK: 1, DEF: 4, MID: 4, FWD: 2 },
  '4-2-3-1': { GK: 1, DEF: 4, DM: 2, AM: 3, FWD: 1 },
  '3-5-2':   { GK: 1, DEF: 3, MID: 5, FWD: 2 },
  '5-3-2':   { GK: 1, DEF: 5, MID: 3, FWD: 2 },
};

// Positions that render as MID on the pitch (used for bucket assignment)
const MID_POSITIONS = new Set(['MID', 'DM', 'AM']);

const POS_ORDER = { GK: 0, DEF: 1, DM: 2, MID: 3, AM: 4, FWD: 5 };

// ── Helpers ──────────────────────────────────────────────────────────────────

function readinessClass(score) {
  if (score >= 65) return 'readiness-high';
  if (score >= 40) return 'readiness-medium';
  return 'readiness-low';
}

function fatigueBadgeClass(score) {
  if (score > 70) return 'fatigue-high';
  if (score > 45) return 'fatigue-medium';
  return 'fatigue-low';
}

function buildXI(squad, formation) {
  const slots = FORMATIONS[formation] || FORMATIONS['4-3-3'];
  // Midfielders fill MID, DM, AM slots — bucket all into a single MID pool
  const buckets = { GK: [], DEF: [], MID: [], FWD: [] };
  squad.forEach(p => {
    if (p.position === 'GK') buckets.GK.push(p);
    else if (p.position === 'DEF') buckets.DEF.push(p);
    else if (p.position === 'FWD') buckets.FWD.push(p);
    else buckets.MID.push(p); // MID, DM, AM all go here
  });

  const xi = [];
  const usedIds = new Set();

  Object.entries(slots).forEach(([pos, count]) => {
    // DM and AM draw from the MID pool
    const bucketKey = MID_POSITIONS.has(pos) ? 'MID' : pos;
    for (let i = 0; i < count; i++) {
      const player = buckets[bucketKey]?.find(p => !usedIds.has(p.playerId));
      if (player) {
        usedIds.add(player.playerId);
        xi.push({ ...player, slot: pos });
      }
      // No cross-position fallback — skip empty slot rather than put wrong-position player
    }
  });

  const POS_BENCH_ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const bench = squad
    .filter(p => !usedIds.has(p.playerId))
    .sort((a, b) => {
      const pa = POS_BENCH_ORDER[a.position] ?? 2;
      const pb = POS_BENCH_ORDER[b.position] ?? 2;
      return pa !== pb ? pa - pb : b.readiness - a.readiness;
    })
    .slice(0, 7);
  return { xi, bench };
}

function groupByRow(xi, formation) {
  const slots = FORMATIONS[formation] || FORMATIONS['4-3-3'];
  // Row order determined by POS_ORDER — only include slots that exist in this formation
  const rowOrder = Object.keys(slots).sort((a, b) => POS_ORDER[a] - POS_ORDER[b]);
  const rows = {};
  rowOrder.forEach(pos => { rows[pos] = []; });
  xi.forEach(p => { if (rows[p.slot] !== undefined) rows[p.slot].push(p); });
  return rowOrder.map(pos => ({ pos, players: rows[pos] })).filter(r => r.players.length > 0);
}

function getInitials(name) {
  return (name || '??').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ── Sub-components ───────────────────────────────────────────────────────────

function PlayerToken({ player }) {
  const [imgErr, setImgErr] = useState(false);
  const hasStats = player.appearances > 0;
  const statLine = hasStats
    ? `${player.appearances} apps · ${player.goals}⚽ ${player.assists}🅰️`
    : player.rating ? `★ ${player.rating.toFixed(1)}` : null;

  return (
    <div className="player-token">
      <span className="player-token-slot">{player.slot || player.position}</span>
      <div className="player-token-circle">
        {!imgErr && player.photo ? (
          <img src={player.photo} alt="" onError={() => setImgErr(true)} />
        ) : (
          <span className="player-initials">{getInitials(player.name)}</span>
        )}
      </div>
      <span className="player-token-name">{player.name?.split(' ').slice(-1)[0]}</span>
      <span className={`readiness-badge ${readinessClass(player.readiness)}`}>
        {Math.round(player.readiness)}%
      </span>
      {statLine && (
        <span className="player-token-stats">{statLine}</span>
      )}
    </div>
  );
}

// ── Tab 1: Lineup Builder ────────────────────────────────────────────────────

function LineupBuilderTab({ squad, loading }) {
  const [formation, setFormation] = useState('4-3-3');

  if (loading) return <div className="manager-loading"><div className="manager-spinner" /> Loading squad data…</div>;
  if (!squad)  return (
    <div className="manager-empty">
      <strong>Select a team above</strong>
      <p>Your AI-suggested starting lineup will appear here.</p>
    </div>
  );

  const { xi, bench } = buildXI(squad, formation);
  // Pitch rows: GK at bottom → FWD at top (displayed top-to-bottom as FWD first)
  const pitchRows = groupByRow(xi, formation).reverse();

  return (
    <div>
      {/* Formation selector */}
      <div className="formation-selector">
        {Object.keys(FORMATIONS).map(f => (
          <button
            key={f}
            className={`formation-btn${formation === f ? ' active' : ''}`}
            onClick={() => setFormation(f)}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Soccer pitch */}
      <div className="pitch-wrapper">
        {pitchRows.map(({ pos, players }) => (
          <div key={pos} className="pitch-row">
            {players.map(p => <PlayerToken key={p.playerId} player={p} />)}
          </div>
        ))}
      </div>

      {/* Readiness legend */}
      <div className="readiness-legend">
        <span><span className="legend-dot dot-green" /> Ready (≥65%)</span>
        <span><span className="legend-dot dot-amber" /> Manage (40–64%)</span>
        <span><span className="legend-dot dot-red"   /> Rest (&lt;40%)</span>
      </div>

      {/* Bench */}
      {bench.length > 0 && (
        <div className="bench-section">
          <h3>Bench</h3>
          <div className="bench-row">
            {bench.map(p => (
              <div key={p.playerId} className="bench-player-chip">
                {!p.photo ? (
                  <div className="bench-chip-initials">{getInitials(p.name)}</div>
                ) : (
                  <img src={p.photo} alt="" className="bench-chip-photo"
                    onError={e => { e.target.style.display='none'; }} />
                )}
                <div className="bench-chip-info">
                  <span className="bench-chip-name">{p.name?.split(' ').slice(-1)[0]}</span>
                  <span className="bench-chip-readiness">
                    {p.position} · {Math.round(p.readiness)}% ready
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab 2: Rotation Planner ──────────────────────────────────────────────────

function RotationPlannerTab({ rotationData, loading }) {
  if (loading) return <div className="manager-loading"><div className="manager-spinner" /> Loading rotation plan…</div>;
  if (!rotationData) return (
    <div className="manager-empty">
      <strong>Select a team above</strong>
      <p>Your squad rotation plan across the next 5 fixtures will appear here.</p>
    </div>
  );

  const { fixtures, squad } = rotationData;

  if (!fixtures?.length) return (
    <div className="manager-empty">
      <strong>No upcoming fixtures found</strong>
      <p>Check back when the schedule is updated.</p>
    </div>
  );

  return (
    <div className="rotation-grid">
      {/* Legend */}
      <div className="rotation-legend">
        <span><span className="traffic-dot traffic-green" /> Play</span>
        <span><span className="traffic-dot traffic-yellow" /> Manage</span>
        <span><span className="traffic-dot traffic-red" /> Rest</span>
      </div>

      <table className="rotation-table">
        <thead>
          <tr>
            <th className="col-player">Player</th>
            <th>Fatigue</th>
            {fixtures.map(fx => (
              <th key={fx.fixtureId}>
                <div className="fixture-header-chip">
                  {fx.opponent?.logo && (
                    <img src={fx.opponent.logo} alt="" className="fixture-opponent-logo" />
                  )}
                  <span style={{ fontSize: 10, color: '#e2e8f0', fontWeight: 700 }}>
                    {fx.isHome ? 'vs' : '@'} {fx.opponent?.name?.split(' ').slice(-1)[0]}
                  </span>
                  <span className="fixture-days">{fx.daysUntil}d</span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {squad.map(player => (
            <tr key={player.playerId}>
              <td className="col-player">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="rotation-pos-tag">{player.position}</span>
                  {player.name?.split(' ').slice(-1)[0]}
                </div>
              </td>
              <td>
                <span className={`fatigue-badge ${fatigueBadgeClass(player.fatigue)}`}>
                  {player.fatigue}
                </span>
              </td>
              {(player.recommendations || []).map((status, i) => (
                <td key={i}>
                  <span className={`traffic-dot traffic-${status}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Tab 3: Match Prep Report ─────────────────────────────────────────────────

function MatchReportTab({ fixtures, teamId, leagueId, loading: rotLoading, myTeamName }) {
  const [selectedOpponent, setSelectedOpponent] = useState(null);
  const [report, setReport]                     = useState(null);
  const [loading, setLoading]                   = useState(false);

  const loadReport = useCallback(async (opponent) => {
    if (!opponent || !teamId || !leagueId) return;
    setSelectedOpponent(opponent);
    setLoading(true);
    try {
      const r = await managerAPI.getReport(teamId, opponent.id, leagueId);
      setReport(r.data);
    } catch {
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [teamId, leagueId]);

  if (rotLoading) return <div className="manager-loading">Loading fixtures…</div>;
  if (!fixtures?.length) return (
    <div className="manager-empty">
      <strong>Select a team above</strong>
      <p>Then choose an upcoming opponent to generate your pre-match tactical report.</p>
    </div>
  );

  return (
    <div>
      {/* Opponent selector */}
      <div className="manager-card">
        <h2>Choose Upcoming Opponent</h2>
        <div className="opponent-selector">
          {fixtures.map(fx => (
            <button
              key={fx.fixtureId}
              className={`opponent-btn${selectedOpponent?.id === fx.opponent?.id ? ' active' : ''}`}
              onClick={() => loadReport(fx.opponent)}
            >
              {fx.opponent?.logo && <img src={fx.opponent.logo} alt="" />}
              <span>{fx.isHome ? 'vs' : '@'} {fx.opponent?.name}</span>
              <span style={{ fontSize: 10, color: '#64748b' }}>in {fx.daysUntil}d</span>
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="manager-loading">Generating report…</div>}

      {report && !loading && (
        <>
          {/* AI Match Prediction */}
          {report.aiPrediction && (() => {
            const hn = myTeamName || 'My Team';
            const an = report.opponent?.name || 'Opponent';
            const fmtO = (o) => o === 'Home Win' ? `${hn} Win` : o === 'Away Win' ? `${an} Win` : 'Draw';
            const fmtL = (l) => l === 'Home Win' ? hn : l === 'Away Win' ? an : 'Draw';
            return (
            <div className="manager-card ai-prediction-card">
              <h2>AI Match Prediction</h2>
              <div className="ai-pred-banner">
                <div className="ai-pred-outcome">
                  {fmtO(report.aiPrediction.predicted_outcome)}
                </div>
                <div className="ai-pred-confidence">
                  Confidence: {(report.aiPrediction.confidence * 100).toFixed(0)}%
                </div>
              </div>
              {report.aiPrediction.probabilities && (
                <div className="ai-pred-probs">
                  {Object.entries(report.aiPrediction.probabilities).map(([label, prob]) => (
                    <div key={label} className="ai-pred-prob-row">
                      <span className="ai-pred-prob-label">{fmtL(label)}</span>
                      <div className="ai-pred-prob-bar-wrap">
                        <div
                          className="ai-pred-prob-bar-fill"
                          style={{ width: `${(prob * 100).toFixed(1)}%` }}
                        />
                      </div>
                      <span className="ai-pred-prob-pct">{(prob * 100).toFixed(0)}%</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="ai-pred-source">
                Data: live {report.aiPrediction.data_source === 'live_standings+form'
                  ? 'standings, last-5 form, H2H'
                  : 'recent form + H2H'} · AI model trained on 14,000+ real matches
              </div>
            </div>
            );
          })()}

          {/* Opponent profile */}
          <div className="manager-card">
            <h2>Opponent Profile — {report.opponent?.name}</h2>
            <div className="report-grid">
              <div className="report-stat-block">
                <div className="report-stat-label">League Rank</div>
                <div className="report-stat-value">#{report.opponent?.rank}</div>
                <div className="report-stat-sub">{report.opponent?.points} pts from {report.opponent?.played} games</div>
              </div>
              <div className="report-stat-block">
                <div className="report-stat-label">Goals For / Against</div>
                <div className="report-stat-value">
                  {report.opponent?.goalsForAvg}
                  <span style={{ fontSize: 14, color: '#64748b', fontWeight: 400 }}> / </span>
                  {report.opponent?.goalsConcededAvg}
                </div>
                <div className="report-stat-sub">per game avg</div>
              </div>
              <div className="report-stat-block">
                <div className="report-stat-label">Record (W-D-L)</div>
                <div className="report-stat-value" style={{ fontSize: 20 }}>
                  {report.opponent?.wins}-{report.opponent?.draws}-{report.opponent?.losses}
                </div>
              </div>
              <div className="report-stat-block">
                <div className="report-stat-label">Recent Form</div>
                <div className="form-chips" style={{ marginTop: 6 }}>
                  {(report.opponent?.form || '').split('').map((c, i) => (
                    <span key={i} className={`form-chip form-chip-${c}`}>{c}</span>
                  ))}
                </div>
                <div className="report-stat-sub" style={{ marginTop: 4 }}>
                  Form score: {report.opponent?.formScore}/100
                </div>
              </div>
            </div>
          </div>

          {/* Tactical plan */}
          <div className="manager-card">
            <h2>Tactical Recommendations</h2>
            <div className="tactics-row">
              <div className="tactic-block">
                <div className="tactic-label">Suggested Formation</div>
                <div className="tactic-value">{report.tactics?.suggestedFormation}</div>
              </div>
              <div className="tactic-block">
                <div className="tactic-label">Press Intensity</div>
                <div className={`tactic-value tactic-press-${report.tactics?.pressIntensity}`}>
                  {report.tactics?.pressIntensity === 'high' ? '⚡ High Press' : '🧱 Controlled'}
                </div>
              </div>
              <div className="tactic-block">
                <div className="tactic-label">Set Pieces</div>
                <div className="tactic-value">
                  {report.tactics?.setPieceOpportunity ? '🎯 High Value' : '⚖️ Neutral'}
                </div>
              </div>
              <div className="tactic-block">
                <div className="tactic-label">Attack Opportunity</div>
                <div className="tactic-value">
                  {report.tactics?.exploitOpportunity ? '💡 Exploit Defence' : '⚖️ Standard'}
                </div>
              </div>
            </div>

            <div className="tactical-notes">
              {(report.notes || []).map((note, i) => (
                <div key={i} className="tactical-note">{note}</div>
              ))}
            </div>
          </div>

          {/* Key threats */}
          {report.keyThreats?.length > 0 && (
            <div className="manager-card">
              <h2>Key Threats to Neutralise</h2>
              <div className="threats-row">
                {report.keyThreats.map(t => (
                  <div key={t.playerId} className="threat-card">
                    {t.photo ? (
                      <img src={t.photo} alt="" className="threat-photo"
                        onError={e => { e.target.style.display='none'; }} />
                    ) : (
                      <div className="threat-photo threat-initials">{getInitials(t.name)}</div>
                    )}
                    <div>
                      <div className="threat-name">{t.name}</div>
                      <div className="threat-goals">⚽ {t.goals} goals · {t.assists} assists</div>
                      <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{t.position}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────

function ManagerDashboard() {
  const [selectedLeague, setSelectedLeague] = useState(null);
  const [availableTeams, setAvailableTeams] = useState([]);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [activeTab, setActiveTab]           = useState('lineup');

  const [squad,        setSquad]        = useState(null);
  const [rotationData, setRotationData] = useState(null);
  const [lineupLoading,  setLineupLoading]  = useState(false);
  const [rotationLoading, setRotationLoading] = useState(false);

  // Load teams when league changes
  useEffect(() => {
    if (!selectedLeague) return;
    setAvailableTeams([]);
    setSelectedTeamId('');
    setSquad(null);
    setRotationData(null);

    const SEASON = new Date().getMonth() < 7 ? new Date().getFullYear() - 1 : new Date().getFullYear();
    standingsAPI.get(selectedLeague.id, SEASON)
      .then(r => {
        const table = r.data?.standings?.league?.standings?.[0] || [];
        const teams = table.map(row => ({
          id:   row.team?.id,
          name: row.team?.name,
          logo: row.team?.logo,
        })).filter(t => t.id);
        setAvailableTeams(teams);
      })
      .catch(() => setAvailableTeams([]));
  }, [selectedLeague]);

  // Load lineup + rotation when team changes
  useEffect(() => {
    if (!selectedTeamId) return;
    setSquad(null);
    setRotationData(null);
    setLineupLoading(true);
    setRotationLoading(true);

    managerAPI.getLineup(selectedTeamId)
      .then(r => setSquad(r.data?.squad || []))
      .catch(() => setSquad([]))
      .finally(() => setLineupLoading(false));

    managerAPI.getRotation(selectedTeamId)
      .then(r => setRotationData(r.data))
      .catch(() => setRotationData(null))
      .finally(() => setRotationLoading(false));
  }, [selectedTeamId]);

  const TABS = [
    { key: 'lineup',   label: '🧩 Lineup Builder'    },
    { key: 'rotation', label: '🔄 Rotation Planner'  },
    { key: 'report',   label: '📋 Match Prep Report'  },
  ];

  return (
    <div className="manager-dashboard">
      {/* Header */}
      <div className="manager-header">
        <h1>⚽ Manager Dashboard</h1>
        <p>AI-powered tactical tools to maximise your team's performance</p>
      </div>

      {/* League + Team selector */}
      <div className="manager-selectors">
        <div className="manager-select">
          <label>League</label>
          <select
            value={selectedLeague?.id || ''}
            onChange={e => {
              const league = LEAGUES.find(l => l.id === parseInt(e.target.value));
              setSelectedLeague(league || null);
            }}
          >
            <option value="">-- Select League --</option>
            {LEAGUES.map(l => (
              <option key={l.id} value={l.id}>{l.name} ({l.country})</option>
            ))}
          </select>
        </div>

        <div className="manager-select">
          <label>Your Team</label>
          <select
            value={selectedTeamId}
            onChange={e => setSelectedTeamId(e.target.value)}
            disabled={!availableTeams.length}
          >
            <option value="">-- Select Team --</option>
            {availableTeams.map(t => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabs */}
      <div className="manager-tabs">
        {TABS.map(t => (
          <button
            key={t.key}
            className={`manager-tab-btn${activeTab === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'lineup' && (
        <div className="manager-card">
          <h2>AI Optimal Lineup</h2>
          <LineupBuilderTab squad={squad} loading={lineupLoading} />
        </div>
      )}

      {activeTab === 'rotation' && (
        <div className="manager-card">
          <h2>Squad Rotation Plan — Next 5 Fixtures</h2>
          <RotationPlannerTab rotationData={rotationData} loading={rotationLoading} />
        </div>
      )}

      {activeTab === 'report' && (
        <MatchReportTab
          fixtures={rotationData?.fixtures}
          teamId={selectedTeamId}
          leagueId={selectedLeague?.id}
          loading={rotationLoading}
          myTeamName={availableTeams.find(t => String(t.id) === String(selectedTeamId))?.name || 'My Team'}
        />
      )}
    </div>
  );
}

export default ManagerDashboard;
