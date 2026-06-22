import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { analyticsAPI, aiAPI } from '../../services/api';
import '../../styles/LeagueDetail.css';

// ─── Zone color mapping ───────────────────────────────────────────────────────
const ZONE_COLORS = {
  'Champions League':                      { bg: '#dbeafe', border: '#2563eb', label: 'UCL' },
  'UEFA Champions League':                 { bg: '#dbeafe', border: '#2563eb', label: 'UCL' },
  'Promotion':                             { bg: '#dcfce7', border: '#16a34a', label: 'PRM' },
  'UEFA Europa League':                    { bg: '#ffedd5', border: '#ea580c', label: 'UEL' },
  'Conference League Qualification':       { bg: '#f0fdf4', border: '#22c55e', label: 'UECL' },
  'UEFA Europa Conference League':         { bg: '#f0fdf4', border: '#22c55e', label: 'UECL' },
  'Relegation':                            { bg: '#fee2e2', border: '#dc2626', label: 'REL' },
  'Relegation - Play-offs':                { bg: '#fef3c7', border: '#d97706', label: 'PO' },
  'Promotion - Play-offs':                 { bg: '#d1fae5', border: '#059669', label: 'PO' },
};

function getZone(description) {
  if (!description) return null;
  if (ZONE_COLORS[description]) return ZONE_COLORS[description];
  const lower = description.toLowerCase();
  if (lower.includes('champions'))  return ZONE_COLORS['Champions League'];
  if (lower.includes('europa league') || (lower.includes('europa') && !lower.includes('conference')))
    return ZONE_COLORS['UEFA Europa League'];
  if (lower.includes('conference') || lower.includes('uecl'))
    return ZONE_COLORS['Conference League Qualification'];
  if (lower.includes('relegation') && lower.includes('play'))
    return ZONE_COLORS['Relegation - Play-offs'];
  if (lower.includes('relegation')) return ZONE_COLORS['Relegation'];
  if (lower.includes('promotion') && lower.includes('play'))
    return ZONE_COLORS['Promotion - Play-offs'];
  if (lower.includes('promotion')) return ZONE_COLORS['Promotion'];
  return null;
}

// ─── Mini badge components ────────────────────────────────────────────────────
function FormBadge({ result }) {
  const c = { W: '#16a34a', D: '#64748b', L: '#dc2626' }[result] || '#94a3b8';
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 20, height: 20, borderRadius: 4, fontSize: 11, fontWeight: 700,
      color: 'white', backgroundColor: c, flexShrink: 0,
    }}>
      {result}
    </span>
  );
}

function BandBadge({ band }) {
  const map = {
    Elite:   '#7c3aed',
    Strong:  '#2563eb',
    Average: '#64748b',
    Weak:    '#94a3b8',
  };
  return (
    <span style={{
      background: map[band] || '#94a3b8', color: 'white',
      fontSize: 10, fontWeight: 700, padding: '2px 7px',
      borderRadius: 10, letterSpacing: '0.3px',
    }}>
      {band}
    </span>
  );
}

// ─── Overview Tab ─────────────────────────────────────────────────────────────
function OverviewTab({ standings, topScorers, topAssists }) {
  const table = standings || [];

  // Stat cards from standings
  const mostWins   = [...table].sort((a, b) => (b.all?.win || 0) - (a.all?.win || 0))[0];
  const bestAttack = [...table].sort((a, b) => (b.all?.goals?.for || 0) - (a.all?.goals?.for || 0))[0];
  const bestDefence= [...table].sort((a, b) => (a.all?.goals?.against || 0) - (b.all?.goals?.against || 0))[0];
  const bestForm   = [...table].sort((a, b) => {
    const pts = t => (t.form || '').split('').slice(-5).reduce((s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
    return pts(b) - pts(a);
  })[0];

  const cards = [
    { label: 'Most Wins',    team: mostWins,    value: `${mostWins?.all?.win || 0} W`,    icon: '🏆' },
    { label: 'Top Attack',   team: bestAttack,  value: `${bestAttack?.all?.goals?.for || 0} GF`, icon: '⚽' },
    { label: 'Best Defence', team: bestDefence, value: `${bestDefence?.all?.goals?.against || 0} GA`, icon: '🛡' },
    { label: 'Best Form',    team: bestForm,    value: (bestForm?.form || '').slice(-5), isForm: true, icon: '📈' },
  ];

  return (
    <div className="overview-tab">
      {/* Stat Cards */}
      <div className="stat-cards">
        {cards.map((c, i) => (
          <div key={i} className="stat-card">
            <div className="stat-card-icon">{c.icon}</div>
            <div className="stat-card-label">{c.label}</div>
            <Link to={`/team/${c.team?.team?.id}`} className="stat-card-team">
              <img src={c.team?.team?.logo} alt="" className="stat-card-logo" onError={e => e.target.style.display='none'} />
              <span>{c.team?.team?.name || '—'}</span>
            </Link>
            <div className="stat-card-value">
              {c.isForm
                ? <div className="form-badges inline">{(c.value || '').split('').map((r, j) => <FormBadge key={j} result={r} />)}</div>
                : c.value}
            </div>
          </div>
        ))}
      </div>

      {/* League Form Guide */}
      <div className="section-title">League Form Guide <span className="section-sub">Last 5</span></div>
      <div className="form-guide-table-wrap">
        <table className="form-guide-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th>Last 5</th>
              <th>Pts</th>
            </tr>
          </thead>
          <tbody>
            {table.map((t, i) => {
              const zone = getZone(t.description);
              const form = (t.form || '').split('').slice(-5);
              return (
                <tr key={i} data-zone={zone ? 'true' : undefined}
                    style={zone ? { '--zone-color': zone.border } : {}}>
                  <td className="col-pos">
                    {zone && <span className="zone-dot" style={{ backgroundColor: zone.border }} />}
                    <span className="pos-num">{t.rank}</span>
                  </td>
                  <td>
                    <Link to={`/team/${t.team?.id}`} className="team-cell-link">
                      <img src={t.team?.logo} alt="" className="team-logo-sm"
                           onError={e => e.target.style.display='none'} />
                      <span className="team-name-text">{t.team?.name}</span>
                    </Link>
                  </td>
                  <td>
                    <div className="form-badges">
                      {form.map((r, j) => <FormBadge key={j} result={r} />)}
                    </div>
                  </td>
                  <td><strong>{t.points}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Top Scorer + Assists side by side */}
      <div className="overview-players">
        <div className="overview-player-col">
          <div className="section-title">Top Scorers</div>
          {(topScorers || []).slice(0, 5).map((item, i) => (
            <Link to={`/player/${item.player?.id}`} key={i} className="mini-player-item">
              <span className="rank gold-rank">{i + 1}</span>
              <img src={item.player?.photo} alt="" className="mini-player-photo" />
              <div className="mini-player-info">
                <span className="mini-player-name">{item.player?.name}</span>
                <span className="mini-player-team">{item.statistics?.[0]?.team?.name}</span>
              </div>
              <span className="stat-pill goals">{item.statistics?.[0]?.goals?.total ?? 0}G</span>
            </Link>
          ))}
        </div>
        <div className="overview-player-col">
          <div className="section-title">Top Assists</div>
          {(topAssists || []).slice(0, 5).map((item, i) => (
            <Link to={`/player/${item.player?.id}`} key={i} className="mini-player-item">
              <span className="rank gold-rank">{i + 1}</span>
              <img src={item.player?.photo} alt="" className="mini-player-photo" />
              <div className="mini-player-info">
                <span className="mini-player-name">{item.player?.name}</span>
                <span className="mini-player-team">{item.statistics?.[0]?.team?.name}</span>
              </div>
              <span className="stat-pill assists">{item.statistics?.[0]?.goals?.assists ?? 0}A</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Standings Table Tab ──────────────────────────────────────────────────────
function StandingsTab({ data, predictions, predsLoading, onLoadPredictions }) {
  const [viewMode, setViewMode] = useState('all');

  const handleView = (v) => {
    setViewMode(v);
    if (v === 'predicted') onLoadPredictions();
  };

  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('desc');

  const handleSort = (col) => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('desc'); }
  };

  const sorted = useMemo(() => {
    if (!sortCol || viewMode === 'predicted') return data;
    return [...data].sort((a, b) => {
      const src = viewMode === 'home' ? 'home' : viewMode === 'away' ? 'away' : 'all';
      const getVal = t => {
        if (sortCol === 'pts') return t.points;
        if (sortCol === 'gd')  return t.goalsDiff;
        if (sortCol === 'gf')  return t[src]?.goals?.for ?? 0;
        if (sortCol === 'ga')  return t[src]?.goals?.against ?? 0;
        if (sortCol === 'p')   return t[src]?.played ?? 0;
        if (sortCol === 'w')   return t[src]?.win ?? 0;
        if (sortCol === 'd')   return t[src]?.draw ?? 0;
        if (sortCol === 'l')   return t[src]?.lose ?? 0;
        return 0;
      };
      return sortDir === 'asc' ? getVal(a) - getVal(b) : getVal(b) - getVal(a);
    });
  }, [data, sortCol, sortDir, viewMode]);

  const projected = useMemo(() => {
    if (viewMode !== 'predicted') return [];
    const pts = {};
    data.forEach(t => { pts[t.team.id] = { ...t, projPts: t.points }; });
    (predictions || []).forEach(pred => {
      const hId = pred.home_team_api_id;
      const aId = pred.away_team_api_id;
      const oc   = pred.predicted_class;
      // find by api_id (standings uses team.id which is the api_id from football API)
      const hEntry = Object.values(pts).find(x => x.team.id === hId);
      const aEntry = Object.values(pts).find(x => x.team.id === aId);
      if (hEntry) hEntry.projPts += oc === 2 ? 3 : oc === 1 ? 1 : 0;
      if (aEntry) aEntry.projPts += oc === 0 ? 3 : oc === 1 ? 1 : 0;
    });
    return Object.values(pts)
      .sort((a, b) => b.projPts - a.projPts || b.goalsDiff - a.goalsDiff)
      .map((t, i) => ({ ...t, projRank: i + 1 }));
  }, [data, predictions, viewMode]);

  const Th = ({ col, label }) => (
    <th className={`sortable${sortCol === col ? ' sorted' : ''}`} onClick={() => handleSort(col)}>
      {label}{sortCol === col ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
    </th>
  );

  const zones = [...new Map(data.map(t => [t.description, getZone(t.description)]).filter(([, v]) => v)).entries()];

  const rows = viewMode === 'predicted' ? projected : sorted;

  return (
    <div>
      <div className="view-toggle-row">
        {[
          { key: 'all',       label: 'All' },
          { key: 'home',      label: 'Home' },
          { key: 'away',      label: 'Away' },
          { key: 'predicted', label: '✦ Predicted' },
        ].map(v => (
          <button key={v.key} className={`view-toggle-btn${viewMode === v.key ? ' active' : ''}`}
                  onClick={() => handleView(v.key)}>
            {v.label}
          </button>
        ))}
      </div>

      {viewMode === 'predicted' && predsLoading && <div className="loading small">Running AI projections…</div>}

      <div className="standings-wrapper">
        {viewMode === 'predicted' && !predsLoading && (
          <div className="predicted-note">
            <span className="ai-badge">AI</span>
            Projected standings based on current form + AI-predicted remaining fixtures.
          </div>
        )}

        <table className="standings-table-pro">
          <thead>
            <tr>
              {viewMode === 'predicted' && (
                <>
                  <th className="col-pos">PROJ</th>
                  <th style={{ width: 40, textAlign: 'center', fontSize: 11, color: '#94a3b8' }}>NOW</th>
                </>
              )}
              {viewMode !== 'predicted' && <th className="col-pos">POS</th>}
              <th className="col-team">TEAM</th>
              <Th col="p" label="P" />
              <Th col="w" label="W" />
              <Th col="d" label="D" />
              <Th col="l" label="L" />
              <Th col="gf" label="GF" />
              <Th col="ga" label="GA" />
              <Th col="gd" label="GD" />
              {viewMode === 'all' && <th className="col-form">FORM</th>}
              <Th col="pts" label={viewMode === 'predicted' ? 'CUR' : 'PTS'} />
              {viewMode === 'predicted' && <th className="col-pts">PROJ</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((team, idx) => {
              const src   = viewMode === 'home' ? team.home : viewMode === 'away' ? team.away : team.all;
              const zone  = getZone(team.description);
              const form  = (team.form || '').split('').slice(-5);
              const diff  = viewMode === 'predicted' ? team.projRank - team.rank : 0;
              return (
                <tr key={team.team?.id || idx} className="standings-row"
                    style={zone ? { '--zone-color': zone.border } : {}}
                    data-zone={zone ? 'true' : undefined}>
                  <td className="col-pos">
                    {zone && <span className="zone-dot" style={{ backgroundColor: zone.border }} />}
                    <span className="pos-num">{viewMode === 'predicted' ? team.projRank : team.rank}</span>
                  </td>
                  {viewMode === 'predicted' && (
                    <td style={{ textAlign: 'center', fontSize: 11 }}>
                      <span style={{ color: diff < 0 ? '#16a34a' : diff > 0 ? '#dc2626' : '#94a3b8', fontWeight: 700 }}>
                        {diff < 0 ? `▲${Math.abs(diff)}` : diff > 0 ? `▼${diff}` : '–'}
                      </span>
                    </td>
                  )}
                  <td className="col-team">
                    <Link to={`/team/${team.team?.id}`} className="team-cell-link">
                      <img src={team.team?.logo} alt="" className="team-logo-sm"
                           onError={e => e.target.style.display='none'} />
                      <span className="team-name-text">{team.team?.name}</span>
                    </Link>
                  </td>
                  <td>{src?.played ?? '-'}</td>
                  <td>{src?.win ?? '-'}</td>
                  <td>{src?.draw ?? '-'}</td>
                  <td>{src?.lose ?? '-'}</td>
                  <td>{src?.goals?.for ?? '-'}</td>
                  <td>{src?.goals?.against ?? '-'}</td>
                  <td className={team.goalsDiff > 0 ? 'gd-pos' : team.goalsDiff < 0 ? 'gd-neg' : ''}>
                    {team.goalsDiff > 0 ? '+' : ''}{team.goalsDiff}
                  </td>
                  {viewMode === 'all' && (
                    <td className="col-form">
                      <div className="form-badges">{form.map((r, i) => <FormBadge key={i} result={r} />)}</div>
                    </td>
                  )}
                  <td><strong>{team.points}</strong></td>
                  {viewMode === 'predicted' && (
                    <td className="col-pts"><strong>{Math.round(team.projPts)}</strong></td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>

        {zones.length > 0 && (
          <div className="standings-legend">
            {zones.map(([desc, zone]) => (
              <span key={desc} className="legend-item">
                <span className="legend-dot" style={{ backgroundColor: zone.border }} />
                {desc}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Fixtures Tab ─────────────────────────────────────────────────────────────
function FixturesTab({ leagueId }) {
  const [predictions, setPredictions] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    aiAPI.leagueUpcoming(leagueId)
      .then(r => { const d = r.data?.data ?? r.data; setPredictions(d?.predictions || []); })
      .catch(() => setPredictions([]))
      .finally(() => setLoading(false));
  }, [leagueId]);

  if (loading) return <div className="loading small">Loading fixtures with AI predictions…</div>;
  if (!predictions?.length) return <p className="no-data">No upcoming fixtures in this league right now.</p>;

  // Group by round
  const byRound = {};
  predictions.forEach(p => {
    const r = p.round || 'Upcoming';
    if (!byRound[r]) byRound[r] = [];
    byRound[r].push(p);
  });

  return (
    <div className="fixtures-tab">
      {Object.entries(byRound).map(([round, matches]) => (
        <div key={round} className="fixture-round">
          <div className="round-header">{round}</div>
          {matches.map((pred, i) => {
            const oc = pred.predicted_class;
            const probs = pred.probabilities || {};
            const homeProb = probs['Home Win'] || 0;
            const drawProb = probs['Draw'] || 0;
            const awayProb = probs['Away Win'] || 0;
            return (
              <div key={i} className="fixture-card">
                <div className="fixture-date">
                  {pred.match_date && pred.match_date !== 'None'
                    ? new Date(pred.match_date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
                    : 'TBD'}
                </div>
                <div className="fixture-teams">
                  <Link to={`/team/${pred.home_team?.id}`} className={`fixture-team home${oc === 2 ? ' predicted-winner' : ''}`}>
                    <img src={pred.home_team?.logo} alt="" className="fixture-logo"
                         onError={e => e.target.style.display='none'} />
                    <span>{pred.home_team?.name}</span>
                  </Link>
                  <div className="fixture-center">
                    <span className="fixture-vs">vs</span>
                    {pred.predicted_outcome !== 'N/A' && (
                      <div className={`fixture-pred-badge oc-${oc}`}>
                        {oc === 2 ? 'H' : oc === 0 ? 'A' : 'D'}
                      </div>
                    )}
                  </div>
                  <Link to={`/team/${pred.away_team?.id}`} className={`fixture-team away${oc === 0 ? ' predicted-winner' : ''}`}>
                    <span>{pred.away_team?.name}</span>
                    <img src={pred.away_team?.logo} alt="" className="fixture-logo"
                         onError={e => e.target.style.display='none'} />
                  </Link>
                </div>
                {homeProb > 0 && (
                  <div className="fixture-prob-bar">
                    <div className="prob-segment home-seg" style={{ width: `${(homeProb * 100).toFixed(1)}%` }}
                         title={`Home ${(homeProb * 100).toFixed(0)}%`} />
                    <div className="prob-segment draw-seg" style={{ width: `${(drawProb * 100).toFixed(1)}%` }}
                         title={`Draw ${(drawProb * 100).toFixed(0)}%`} />
                    <div className="prob-segment away-seg" style={{ width: `${(awayProb * 100).toFixed(1)}%` }}
                         title={`Away ${(awayProb * 100).toFixed(0)}%`} />
                  </div>
                )}
                {homeProb > 0 && (
                  <div className="fixture-prob-labels">
                    <span className="prob-label-home">{(homeProb * 100).toFixed(0)}%</span>
                    <span className="prob-label-draw">{(drawProb * 100).toFixed(0)}%</span>
                    <span className="prob-label-away">{(awayProb * 100).toFixed(0)}%</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ─── Stats Tab ────────────────────────────────────────────────────────────────
function StatsTab({ topScorers, topAssists, apiLimited }) {
  const [statsView, setStatsView] = useState('scorers');
  const list = statsView === 'scorers' ? (topScorers || []) : (topAssists || []);

  return (
    <div className="stats-tab">
      <div className="view-toggle-row">
        <button className={`view-toggle-btn${statsView === 'scorers' ? ' active' : ''}`}
                onClick={() => setStatsView('scorers')}>⚽ Top Scorers</button>
        <button className={`view-toggle-btn${statsView === 'assists' ? ' active' : ''}`}
                onClick={() => setStatsView('assists')}>🎯 Top Assists</button>
      </div>
      {list.length === 0 ? (
        <p className="no-data">{apiLimited ? 'Data unavailable — API limit reached.' : 'No data available.'}</p>
      ) : (
        <div className="player-list">
          {list.map((item, i) => (
            <Link to={`/player/${item.player?.id}`} key={i} className="player-item">
              <span className={`rank rank-${i < 3 ? i + 1 : 'other'}`}>{i + 1}</span>
              <img src={item.player?.photo} alt="" className="player-photo" />
              <div className="player-info">
                <span className="player-name">{item.player?.name}</span>
                <span className="player-team">{item.statistics?.[0]?.team?.name}</span>
              </div>
              <div className="player-stats-pills">
                <span className="stat-pill goals">{item.statistics?.[0]?.goals?.total ?? 0} G</span>
                <span className="stat-pill assists">{item.statistics?.[0]?.goals?.assists ?? 0} A</span>
                <span className="stat-pill apps">{item.statistics?.[0]?.games?.appearences ?? 0} Apps</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Title Race Tab ───────────────────────────────────────────────────────────
function PctBar({ value, color }) {
  return (
    <div className="pct-bar-wrap">
      <div className="pct-bar-bg">
        <div className="pct-bar-fill" style={{ width: `${Math.min(value, 100)}%`, background: color }} />
      </div>
      <span className="pct-label" style={{ color: value > 0 ? color : '#94a3b8' }}>
        {value > 0 ? `${value}%` : '—'}
      </span>
    </div>
  );
}

function TitleRaceTab({ leagueId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    aiAPI.leagueTitleRace(leagueId)
      .then(r => setData(r.data?.data ?? r.data))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [leagueId]);

  if (loading) return <div className="loading small">Running Monte Carlo simulations…</div>;
  if (!data?.teams?.length) return (
    <div className="tr-empty">
      <span className="ai-badge">AI</span>
      Title race simulation unavailable — no remaining fixtures found for this league.
    </div>
  );

  const maxTitlePct = Math.max(...data.teams.map(t => t.title_pct), 1);

  return (
    <div className="title-race-tab">
      <div className="tr-header-note">
        <span className="ai-badge">AI</span>
        Based on <strong>{data.simulations?.toLocaleString()}</strong> simulated season completions
        using current points, PPG, and recent form.
        <span className="tr-remaining-badge">{data.remaining_fixtures} fixtures remaining</span>
      </div>

      <div className="tr-table-wrap">
        <table className="tr-table">
          <thead>
            <tr>
              <th className="tr-col-pos">POS</th>
              <th className="tr-col-team">TEAM</th>
              <th className="tr-col-pts">PTS</th>
              <th className="tr-col-rem">REM</th>
              <th className="tr-col-pct">TITLE</th>
              <th className="tr-col-pct">TOP 4</th>
              <th className="tr-col-pct">TOP 6</th>
              <th className="tr-col-pct">RELEGATION</th>
            </tr>
          </thead>
          <tbody>
            {data.teams.map((team) => (
              <tr key={team.team_api_id} className="tr-row"
                  data-leader={team.title_pct === maxTitlePct && team.title_pct > 0 ? 'true' : undefined}>
                <td className="tr-col-pos">{team.rank}</td>
                <td className="tr-col-team">
                  <Link to={`/team/${team.team_api_id}`} className="team-cell-link">
                    <img src={team.team_logo} alt="" className="team-logo-sm"
                         onError={e => e.target.style.display='none'} />
                    <span className="team-name-text">{team.team_name}</span>
                  </Link>
                </td>
                <td className="tr-col-pts"><strong>{team.points}</strong></td>
                <td className="tr-col-rem tr-rem">{team.remaining}</td>
                <td className="tr-col-pct">
                  <PctBar value={team.title_pct} color="#f59e0b" />
                </td>
                <td className="tr-col-pct">
                  <PctBar value={team.top4_pct} color="#2563eb" />
                </td>
                <td className="tr-col-pct">
                  <PctBar value={team.top6_pct} color="#16a34a" />
                </td>
                <td className="tr-col-pct">
                  <PctBar value={team.relegation_pct} color="#dc2626" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="tr-legend">
        <span className="tr-legend-item"><span style={{ background: '#f59e0b' }} />Title Winner</span>
        <span className="tr-legend-item"><span style={{ background: '#2563eb' }} />Top 4 (UCL)</span>
        <span className="tr-legend-item"><span style={{ background: '#16a34a' }} />Top 6 (Europe)</span>
        <span className="tr-legend-item"><span style={{ background: '#dc2626' }} />Relegation</span>
      </div>
    </div>
  );
}

// ─── Power Rankings Tab ───────────────────────────────────────────────────────
function PowerRankingsTab({ leagueId }) {
  const [rankings, setRankings] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    aiAPI.leaguePowerRankings(leagueId)
      .then(r => { const d = r.data?.data ?? r.data; setRankings(d?.rankings || []); })
      .catch(() => setRankings([]))
      .finally(() => setLoading(false));
  }, [leagueId]);

  if (loading) return <div className="loading small">Computing AI power rankings…</div>;
  if (!rankings?.length) return <p className="no-data">No team data available for power rankings.</p>;

  const maxStr = Math.max(...rankings.map(r => r.overall_strength), 1);

  return (
    <div className="power-rankings-tab">
      <div className="pr-header-note">
        <span className="ai-badge">AI</span>
        Team strength score combining standings (35%), recent form (30%), attack (20%) and defence (15%).
        <Link to={`/power-rankings/${leagueId}`} style={{ marginLeft: 14, fontSize: '0.8rem', color: '#60a5fa' }}>
          View full dashboard →
        </Link>
      </div>
      <div className="pr-list">
        {rankings.map((r, i) => (
          <div key={r.team_api_id} className="pr-row">
            <div className="pr-rank">{r.power_rank}</div>
            <Link to={`/team/${r.team_api_id}`} className="pr-team">
              <img src={r.team_logo} alt="" className="team-logo-sm"
                   onError={e => e.target.style.display='none'} />
              <span className="team-name-text">{r.team_name}</span>
            </Link>
            <BandBadge band={r.band} />
            <div className="pr-bar-wrap">
              <div className="pr-bar-bg">
                <div className="pr-bar-fill" style={{
                  width: `${(r.overall_strength / maxStr * 100).toFixed(1)}%`,
                  background: r.band === 'Elite' ? '#7c3aed' : r.band === 'Strong' ? '#2563eb' : r.band === 'Average' ? '#64748b' : '#94a3b8',
                }} />
              </div>
            </div>
            <div className="pr-score">{r.overall_strength.toFixed(1)}</div>
            <div className="pr-sub-scores">
              <span title="Standing">S {r.sub_scores?.standing?.toFixed(0)}</span>
              <span title="Form">F {r.sub_scores?.form?.toFixed(0)}</span>
              <span title="Attack">A {r.sub_scores?.attack?.toFixed(0)}</span>
              <span title="Defence">D {r.sub_scores?.defence?.toFixed(0)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
function LeagueDetail() {
  const { id } = useParams();
  const [overview, setOverview] = useState(null);
  const [pageTab, setPageTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [apiLimited, setApiLimited] = useState(false);
  const [predictions, setPredictions] = useState(null);
  const [predsLoading, setPredsLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError(false);
    analyticsAPI.leagueOverview(id)
      .then(res => {
        setOverview(res.data);
        if (res.data.apiAvailable === false) setApiLimited(true);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [id]);

  const loadPredictions = useCallback(() => {
    if (predictions !== null || predsLoading) return;
    setPredsLoading(true);
    aiAPI.leagueUpcoming(id)
      .then(r => { const d = r.data?.data ?? r.data; setPredictions(d?.predictions || []); })
      .catch(() => setPredictions([]))
      .finally(() => setPredsLoading(false));
  }, [id, predictions, predsLoading]);

  if (loading) return <div className="loading">Loading league data…</div>;
  if (loadError) return <div className="error">League data unavailable. The API may be rate-limited — try again in a few minutes.</div>;

  const leagueInfo   = overview?.league;
  const standingsData = overview?.standings?.league?.standings?.[0] || [];
  const leagueName   = overview?.standings?.league?.name || leagueInfo?.name || `League ${id}`;
  const leagueLogo   = overview?.standings?.league?.logo || leagueInfo?.logo;
  const leagueCountry= overview?.standings?.league?.country || leagueInfo?.country;
  const countryFlag  = leagueInfo?.countryFlag;
  const season       = overview?.standings?.league?.season;

  const SUPPORTED_LEAGUE_IDS = new Set([39, 140, 78, 135, 61, 2, 3, 40, 88, 94, 144, 179, 203, 197, 1, 9]);
  const aiSupported = SUPPORTED_LEAGUE_IDS.has(parseInt(id));

  const TABS = [
    { key: 'overview',  label: 'Overview' },
    { key: 'table',     label: 'Table' },
    { key: 'fixtures',  label: 'Fixtures', aiOnly: true },
    { key: 'stats',     label: 'Stats' },
    { key: 'titlerace', label: '🎲 Title Race', aiOnly: true },
    { key: 'power',     label: '✦ Power Rankings', aiOnly: true },
  ].filter(t => !t.aiOnly || aiSupported);

  return (
    <div className="league-detail">
      {/* Header */}
      <div className="league-header-info">
        {leagueLogo && <img src={leagueLogo} alt="" className="league-header-logo" />}
        <div className="league-header-text">
          <h1>{leagueName}</h1>
          <div className="league-meta">
            {countryFlag && <img src={countryFlag} alt="" className="country-flag-sm" />}
            {leagueCountry && <span className="league-country">{leagueCountry}</span>}
            {season && <span className="league-season-badge">{season}/{(season + 1).toString().slice(2)}</span>}
          </div>
        </div>
      </div>

      {apiLimited && (
        <div className="api-notice">
          API daily limit reached. Showing cached data. Refreshes at midnight UTC.
        </div>
      )}

      {/* Page Tabs */}
      <div className="league-tabs">
        {TABS.map(t => (
          <button key={t.key} className={pageTab === t.key ? 'active' : ''} onClick={() => setPageTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="tab-content">
        {pageTab === 'overview' && (
          <OverviewTab
            standings={standingsData}
            topScorers={overview?.topScorers}
            topAssists={overview?.topAssists}
          />
        )}

        {pageTab === 'table' && (
          standingsData.length > 0
            ? <StandingsTab
                data={standingsData}
                predictions={predictions}
                predsLoading={predsLoading}
                onLoadPredictions={loadPredictions}
              />
            : <p className="no-data">
                {apiLimited ? 'Standings unavailable — API limit reached.' : 'No standings data available.'}
              </p>
        )}

        {pageTab === 'fixtures' && <FixturesTab leagueId={id} />}

        {pageTab === 'stats' && (
          <StatsTab
            topScorers={overview?.topScorers}
            topAssists={overview?.topAssists}
            apiLimited={apiLimited}
          />
        )}

        {pageTab === 'titlerace' && <TitleRaceTab leagueId={id} />}

        {pageTab === 'power' && <PowerRankingsTab leagueId={id} />}
      </div>
    </div>
  );
}

export default LeagueDetail;
