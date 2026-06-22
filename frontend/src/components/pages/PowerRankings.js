import React, { useState, useEffect, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, Legend,
} from 'recharts';
import { aiAPI } from '../../services/api';
import '../../styles/PowerRankings.css';

// ─── Top leagues ──────────────────────────────────────────────────────────────
const LEAGUES = [
  { id: 39,  name: 'Premier League',   country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { id: 140, name: 'La Liga',          country: 'Spain',   flag: '🇪🇸' },
  { id: 135, name: 'Serie A',          country: 'Italy',   flag: '🇮🇹' },
  { id: 78,  name: 'Bundesliga',       country: 'Germany', flag: '🇩🇪' },
  { id: 61,  name: 'Ligue 1',          country: 'France',  flag: '🇫🇷' },
  { id: 2,   name: 'Champions League', country: 'Europe',  flag: '⭐' },
  { id: 3,   name: 'Europa League',    country: 'Europe',  flag: '🟠' },
];

const BAND_COLORS = {
  Elite:   { bg: 'rgba(37,99,235,0.15)',  text: '#60a5fa', border: '#2563eb' },
  Strong:  { bg: 'rgba(22,163,74,0.15)',  text: '#4ade80', border: '#16a34a' },
  Average: { bg: 'rgba(217,119,6,0.15)',  text: '#fbbf24', border: '#d97706' },
  Weak:    { bg: 'rgba(220,38,38,0.15)',  text: '#f87171', border: '#dc2626' },
};

const RANK_MEDALS = ['🥇', '🥈', '🥉'];

// ─── Strength colour (0-100 → red→amber→green) ────────────────────────────────
function strengthColor(v) {
  if (v >= 70) return '#22c55e';
  if (v >= 50) return '#f59e0b';
  if (v >= 30) return '#f97316';
  return '#ef4444';
}

// ─── Sub-score mini bar ───────────────────────────────────────────────────────
function MiniBar({ value, color }) {
  return (
    <div className="pr-mini-bar-wrap">
      <div
        className="pr-mini-bar-fill"
        style={{ width: `${Math.min(value, 100)}%`, background: color }}
      />
    </div>
  );
}

// ─── Band chip ────────────────────────────────────────────────────────────────
function BandChip({ band }) {
  const style = BAND_COLORS[band] || BAND_COLORS.Average;
  return (
    <span
      className="pr-band-chip"
      style={{ background: style.bg, color: style.text, borderColor: style.border }}
    >
      {band}
    </span>
  );
}

// ─── Form dots from form string ───────────────────────────────────────────────
function FormDots({ formStr = '' }) {
  const last5 = formStr.slice(-5).split('');
  return (
    <div className="pr-form-dots">
      {last5.map((c, i) => (
        <span key={i} className={`pr-form-dot pr-form-${c}`}>{c}</span>
      ))}
    </div>
  );
}

// ─── Custom tooltip for chart ─────────────────────────────────────────────────
function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div className="pr-chart-tooltip">
      <div className="pr-ctt-name">{d?.team_name}</div>
      <div className="pr-ctt-row"><span>Overall</span><strong style={{ color: strengthColor(d?.overall_strength) }}>{d?.overall_strength}</strong></div>
      <div className="pr-ctt-row"><span>Standing</span><strong>{d?.sub_scores?.standing}</strong></div>
      <div className="pr-ctt-row"><span>Form</span><strong>{d?.sub_scores?.form}</strong></div>
      <div className="pr-ctt-row"><span>Attack</span><strong>{d?.sub_scores?.attack}</strong></div>
      <div className="pr-ctt-row"><span>Defence</span><strong>{d?.sub_scores?.defence}</strong></div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function PowerRankings() {
  const { leagueId: paramLeagueId } = useParams();
  const navigate = useNavigate();

  const [activeLeagueId, setActiveLeagueId] = useState(
    paramLeagueId ? parseInt(paramLeagueId) : 39
  );
  const [rankings, setRankings] = useState([]);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [view, setView]         = useState('table'); // 'table' | 'chart'

  const activeLeague = LEAGUES.find(l => l.id === activeLeagueId) || LEAGUES[0];

  const fetchRankings = useCallback(async (leagueId) => {
    setLoading(true);
    setError(null);
    try {
      const res = await aiAPI.leaguePowerRankings(leagueId);
      const d = res.data?.data ?? res.data;
      setRankings(d?.rankings || []);
    } catch {
      setError('Failed to load power rankings. Make sure the AI service is running.');
      setRankings([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRankings(activeLeagueId);
  }, [activeLeagueId, fetchRankings]);

  const handleLeagueChange = (id) => {
    setActiveLeagueId(id);
    navigate(`/power-rankings/${id}`, { replace: true });
  };

  // Chart data — top 10 by power rank, reversed for horizontal bar
  const chartData = [...rankings]
    .slice(0, 12)
    .reverse()
    .map(r => ({
      team_name:       r.team_name,
      overall_strength: r.overall_strength,
      sub_scores:      r.sub_scores,
      band:            r.band,
    }));

  return (
    <div className="pr-page">
      {/* ── Header ── */}
      <div className="pr-header">
        <div className="pr-header-title">
          <h1>AI Power Rankings</h1>
          <p className="pr-header-sub">
            Teams ranked by AI-computed strength score — based on standings, recent form, attack and defence metrics.
          </p>
        </div>
      </div>

      {/* ── League Tabs ── */}
      <div className="pr-league-tabs">
        {LEAGUES.map(l => (
          <button
            key={l.id}
            className={`pr-league-tab ${activeLeagueId === l.id ? 'pr-tab-active' : ''}`}
            onClick={() => handleLeagueChange(l.id)}
          >
            <span className="pr-tab-flag">{l.flag}</span>
            <span className="pr-tab-name">{l.name}</span>
          </button>
        ))}
      </div>

      {/* ── View Toggle ── */}
      {!loading && rankings.length > 0 && (
        <div className="pr-view-toggle">
          <button
            className={`pr-vt-btn ${view === 'table' ? 'pr-vt-active' : ''}`}
            onClick={() => setView('table')}
          >
            ☰ Table
          </button>
          <button
            className={`pr-vt-btn ${view === 'chart' ? 'pr-vt-active' : ''}`}
            onClick={() => setView('chart')}
          >
            📊 Chart
          </button>
        </div>
      )}

      {/* ── Loading ── */}
      {loading && (
        <div className="pr-loading">
          <div className="pr-spinner" />
          Computing AI strength scores for {activeLeague.name}…
        </div>
      )}

      {/* ── Error ── */}
      {error && <div className="pr-error">{error}</div>}

      {/* ── TABLE VIEW ── */}
      {!loading && !error && view === 'table' && rankings.length > 0 && (
        <div className="pr-table-wrap">
          {/* Legend */}
          <div className="pr-legend">
            <div className="pr-legend-item"><span className="pr-legend-dot" style={{ background: '#22c55e' }} />Elite (70+)</div>
            <div className="pr-legend-item"><span className="pr-legend-dot" style={{ background: '#f59e0b' }} />Strong (50–70)</div>
            <div className="pr-legend-item"><span className="pr-legend-dot" style={{ background: '#f97316' }} />Average (30–50)</div>
            <div className="pr-legend-item"><span className="pr-legend-dot" style={{ background: '#ef4444' }} />Weak (&lt;30)</div>
          </div>

          <table className="pr-table">
            <thead>
              <tr>
                <th className="pr-th-rank">Rank</th>
                <th className="pr-th-team">Team</th>
                <th className="pr-th-pts">Pts</th>
                <th className="pr-th-gd">GD</th>
                <th className="pr-th-form">Form</th>
                <th className="pr-th-sub">Standing</th>
                <th className="pr-th-sub">Form</th>
                <th className="pr-th-sub">Attack</th>
                <th className="pr-th-sub">Defence</th>
                <th className="pr-th-strength">AI Strength</th>
                <th className="pr-th-band">Band</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map((team, i) => {
                const color = strengthColor(team.overall_strength);
                const medal = i < 3 ? RANK_MEDALS[i] : null;
                return (
                  <tr key={team.team_api_id} className={`pr-row ${i < 3 ? 'pr-row-top3' : ''}`}>
                    {/* Power rank */}
                    <td className="pr-td-rank">
                      {medal
                        ? <span className="pr-medal">{medal}</span>
                        : <span className="pr-rank-num">#{team.power_rank}</span>
                      }
                    </td>

                    {/* Team */}
                    <td className="pr-td-team">
                      <Link to={`/team/${team.team_api_id}`} className="pr-team-link">
                        {team.team_logo && (
                          <img src={team.team_logo} alt="" className="pr-team-logo" />
                        )}
                        <span className="pr-team-name">{team.team_name}</span>
                        <span className="pr-league-rank">#{team.rank}</span>
                      </Link>
                    </td>

                    {/* Points */}
                    <td className="pr-td-stat">{team.raw_features?.points ?? '—'}</td>

                    {/* Goal diff */}
                    <td className="pr-td-stat">
                      <span style={{ color: (team.raw_features?.goal_diff ?? 0) >= 0 ? '#22c55e' : '#ef4444' }}>
                        {(team.raw_features?.goal_diff ?? 0) >= 0 ? '+' : ''}{team.raw_features?.goal_diff ?? '—'}
                      </span>
                    </td>

                    {/* Form dots */}
                    <td className="pr-td-form">
                      <FormDots formStr={team.raw_features?.form_str || ''} />
                      <span className="pr-form-pts">{team.raw_features?.form_points ?? 0}pts</span>
                    </td>

                    {/* Sub-score bars */}
                    <td className="pr-td-sub">
                      <div className="pr-sub-val">{team.sub_scores?.standing?.toFixed(0)}</div>
                      <MiniBar value={team.sub_scores?.standing} color="#60a5fa" />
                    </td>
                    <td className="pr-td-sub">
                      <div className="pr-sub-val">{team.sub_scores?.form?.toFixed(0)}</div>
                      <MiniBar value={team.sub_scores?.form} color="#a78bfa" />
                    </td>
                    <td className="pr-td-sub">
                      <div className="pr-sub-val">{team.sub_scores?.attack?.toFixed(0)}</div>
                      <MiniBar value={team.sub_scores?.attack} color="#fb923c" />
                    </td>
                    <td className="pr-td-sub">
                      <div className="pr-sub-val">{team.sub_scores?.defence?.toFixed(0)}</div>
                      <MiniBar value={team.sub_scores?.defence} color="#34d399" />
                    </td>

                    {/* Overall strength */}
                    <td className="pr-td-strength">
                      <div className="pr-strength-row">
                        <span className="pr-strength-val" style={{ color }}>{team.overall_strength}</span>
                        <div className="pr-strength-bar-wrap">
                          <div
                            className="pr-strength-bar-fill"
                            style={{ width: `${team.overall_strength}%`, background: color }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Band */}
                    <td className="pr-td-band">
                      <BandChip band={team.band} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── CHART VIEW ── */}
      {!loading && !error && view === 'chart' && rankings.length > 0 && (
        <div className="pr-chart-section">
          {/* Overall strength horizontal bar */}
          <div className="pr-chart-card">
            <h3 className="pr-chart-title">Overall AI Strength — Top 12 Teams</h3>
            <ResponsiveContainer width="100%" height={Math.max(chartData.length * 46, 300)}>
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 60, left: 120, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="team_name"
                  width={115}
                  tick={{ fill: '#cbd5e1', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="overall_strength" radius={[0, 5, 5, 0]} maxBarSize={28}>
                  {chartData.map((entry, i) => (
                    <Cell key={i} fill={strengthColor(entry.overall_strength)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Sub-score grouped bar chart */}
          <div className="pr-chart-card">
            <h3 className="pr-chart-title">Sub-Score Breakdown — Top 10</h3>
            <ResponsiveContainer width="100%" height={320}>
              <BarChart
                data={[...rankings].slice(0, 10).map(r => ({
                  name:     r.team_name.split(' ').slice(-1)[0], // short name
                  Standing: r.sub_scores?.standing,
                  Form:     r.sub_scores?.form,
                  Attack:   r.sub_scores?.attack,
                  Defence:  r.sub_scores?.defence,
                }))}
                margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }} />
                <Legend wrapperStyle={{ color: '#94a3b8', fontSize: 12 }} />
                <Bar dataKey="Standing" fill="#60a5fa" radius={[3, 3, 0, 0]} maxBarSize={14} />
                <Bar dataKey="Form"     fill="#a78bfa" radius={[3, 3, 0, 0]} maxBarSize={14} />
                <Bar dataKey="Attack"   fill="#fb923c" radius={[3, 3, 0, 0]} maxBarSize={14} />
                <Bar dataKey="Defence"  fill="#34d399" radius={[3, 3, 0, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* ── Empty ── */}
      {!loading && !error && rankings.length === 0 && (
        <div className="pr-empty">
          No standings data available for this league yet.
          <br />Make sure the AI service is running and standings have been synced.
        </div>
      )}
    </div>
  );
}
