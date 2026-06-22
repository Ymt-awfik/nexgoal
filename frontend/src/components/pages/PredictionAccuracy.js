import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend,
} from 'recharts';
import { aiAPI } from '../../services/api';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/PredictionAccuracy.css';

// ── Circular ring gauge ────────────────────────────────────────────────────────
function RingGauge({ pct, label, total, correct }) {
  const r    = 52;
  const circ = 2 * Math.PI * r;
  const filled = ((pct || 0) / 100) * circ;
  const color =
    pct == null  ? '#64748b' :
    pct >= 55    ? '#10b981' :
    pct >= 45    ? '#f59e0b' : '#ef4444';

  return (
    <div className="acc-gauge-card">
      <svg viewBox="0 0 128 128" className="acc-gauge-svg">
        <circle cx="64" cy="64" r={r} fill="none" stroke="#1e293b" strokeWidth="10" />
        <circle
          cx="64" cy="64" r={r}
          fill="none" stroke={color} strokeWidth="10"
          strokeDasharray={`${filled} ${circ}`}
          strokeLinecap="round"
          transform="rotate(-90 64 64)"
        />
        <text x="64" y="56" textAnchor="middle" fill={color} fontSize="22" fontWeight="700">
          {pct != null ? `${pct}%` : '—'}
        </text>
        <text x="64" y="73" textAnchor="middle" fill="#94a3b8" fontSize="10">
          {label}
        </text>
      </svg>
      <div className="acc-gauge-meta">
        <span className="acc-correct">{correct ?? 0} correct</span>
        <span className="acc-total">of {total ?? 0} resolved</span>
      </div>
    </div>
  );
}

// ── Academic context banner ────────────────────────────────────────────────────
function ContextBanner({ pct }) {
  const benchmark = 52;
  const diff = pct != null ? (pct - benchmark).toFixed(1) : null;
  return (
    <div className="acc-context-banner">
      <div className="acc-context-item">
        <span className="acc-context-val" style={{ color: '#60a5fa' }}>{benchmark}%</span>
        <span className="acc-context-lbl">Academic Benchmark</span>
        <span className="acc-context-sub">Dixon & Coles (1997) — the founding paper of football analytics</span>
      </div>
      <div className="acc-context-div" />
      <div className="acc-context-item">
        <span className="acc-context-val" style={{ color: '#a78bfa' }}>3</span>
        <span className="acc-context-lbl">Outcome Classes</span>
        <span className="acc-context-sub">Home Win / Draw / Away Win — random guessing = 33%</span>
      </div>
      <div className="acc-context-div" />
      <div className="acc-context-item">
        <span className="acc-context-val" style={{ color: '#10b981' }}>40,677</span>
        <span className="acc-context-lbl">Training Matches</span>
        <span className="acc-context-sub">10+ seasons of historical data used to train the model</span>
      </div>
      {diff !== null && (
        <>
          <div className="acc-context-div" />
          <div className="acc-context-item">
            <span className="acc-context-val" style={{ color: parseFloat(diff) >= 0 ? '#10b981' : '#ef4444' }}>
              {parseFloat(diff) >= 0 ? '+' : ''}{diff}%
            </span>
            <span className="acc-context-lbl">vs Benchmark</span>
            <span className="acc-context-sub">{parseFloat(diff) >= 0 ? 'Above' : 'Below'} the academic baseline</span>
          </div>
        </>
      )}
    </div>
  );
}

// ── Outcome breakdown chart ────────────────────────────────────────────────────
function OutcomeBreakdown({ history }) {
  if (!history?.length) return null;

  const counts = { 'Home Win': { correct: 0, wrong: 0 }, 'Draw': { correct: 0, wrong: 0 }, 'Away Win': { correct: 0, wrong: 0 } };
  for (const row of history) {
    const key = row.predicted_outcome;
    if (!counts[key]) continue;
    if (row.is_correct) counts[key].correct++;
    else counts[key].wrong++;
  }

  const data = Object.entries(counts).map(([name, vals]) => ({
    name,
    correct: vals.correct,
    wrong: vals.wrong,
    total: vals.correct + vals.wrong,
    pct: vals.total > 0 ? Math.round((vals.correct / vals.total) * 100) : 0,
  })).filter(d => d.total > 0);

  if (!data.length) return null;

  const CustomLabel = ({ x, y, width, value }) =>
    value > 0 ? <text x={x + width / 2} y={y - 4} fill="#94a3b8" fontSize={10} textAnchor="middle">{value}</text> : null;

  return (
    <div className="acc-chart-card">
      <h3 className="acc-chart-title">Accuracy by Predicted Outcome</h3>
      <p className="acc-chart-sub">How often each type of prediction was correct (from last 20 predictions)</p>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: '#f1f5f9', fontWeight: 600 }}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: '#94a3b8' }} />
          <Bar dataKey="correct" name="Correct" fill="#10b981" radius={[4,4,0,0]} label={<CustomLabel />} />
          <Bar dataKey="wrong"   name="Wrong"   fill="#ef444470" radius={[4,4,0,0]} label={<CustomLabel />} />
        </BarChart>
      </ResponsiveContainer>
      <div className="acc-outcome-pcts">
        {data.map(d => (
          <div key={d.name} className="acc-outcome-pct-item">
            <span className="acc-outcome-name">{d.name}</span>
            <div className="acc-outcome-bar-wrap">
              <div className="acc-outcome-bar-fill" style={{ width: `${d.pct}%`, background: d.pct >= 50 ? '#10b981' : '#f59e0b' }} />
            </div>
            <span className="acc-outcome-pct-val">{d.pct}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Confidence calibration ─────────────────────────────────────────────────────
function ConfidenceCalibration({ history }) {
  if (!history?.length) return null;

  const buckets = { 'Low (<50%)': { correct:0, total:0 }, 'Medium (50–70%)': { correct:0, total:0 }, 'High (>70%)': { correct:0, total:0 } };
  for (const row of history) {
    const conf = row.confidence * 100;
    const key  = conf < 50 ? 'Low (<50%)' : conf <= 70 ? 'Medium (50–70%)' : 'High (>70%)';
    buckets[key].total++;
    if (row.is_correct) buckets[key].correct++;
  }

  const data = Object.entries(buckets)
    .filter(([, v]) => v.total > 0)
    .map(([name, v]) => ({ name, pct: Math.round((v.correct / v.total) * 100), total: v.total }));

  if (!data.length) return null;

  return (
    <div className="acc-chart-card">
      <h3 className="acc-chart-title">Confidence Calibration</h3>
      <p className="acc-chart-sub">When the model is more confident, is it actually more accurate?</p>
      {data.map(d => (
        <div key={d.name} className="acc-conf-row">
          <span className="acc-conf-label">{d.name}</span>
          <div className="acc-conf-bar-wrap">
            <div className="acc-conf-bar-fill" style={{
              width: `${d.pct}%`,
              background: d.pct >= 55 ? '#10b981' : d.pct >= 40 ? '#f59e0b' : '#ef4444'
            }} />
          </div>
          <span className="acc-conf-pct">{d.pct}%</span>
          <span className="acc-conf-n">({d.total} predictions)</span>
        </div>
      ))}
      <p className="acc-conf-note">
        A well-calibrated model should show higher accuracy when confidence is high.
      </p>
    </div>
  );
}

function outcomeLabel(outcome, homeTeam, awayTeam) {
  if (outcome === 'Home Win') return homeTeam || 'Home Win';
  if (outcome === 'Away Win') return awayTeam || 'Away Win';
  return 'Draw';
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function PredictionAccuracy() {
  usePageTitle('AI Prediction Accuracy');
  const [stats,   setStats]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    aiAPI.predictionAccuracy()
      .then(r  => setStats(r.data?.data ?? r.data))
      .catch(e => setError(e.response?.data?.error || 'Failed to load accuracy data.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="loading">Loading prediction tracker…</div>;
  if (error)   return <div className="error" style={{ padding: 32 }}>{error}</div>;

  const { overall, last7days, recentHistory, byLeague } = stats;
  const ovPct = parseFloat(overall?.accuracy_pct)   || null;
  const wkPct = parseFloat(last7days?.accuracy_pct) || null;
  const totalResolved = parseInt(overall?.total_resolved) || 0;
  const correct       = parseInt(overall?.correct)        || 0;
  const wrong         = totalResolved - correct;

  return (
    <div className="acc-page">

      {/* Header */}
      <div className="acc-header">
        <h1>AI Prediction Accuracy</h1>
        <p>Live tracking of how the Logistic Regression model performs on real match outcomes.</p>
      </div>

      {/* Gauges */}
      <div className="acc-gauges-row">
        <RingGauge pct={ovPct} label="All Time"    total={overall?.total_resolved}   correct={overall?.correct} />
        <RingGauge pct={wkPct} label="Last 7 Days" total={last7days?.total_resolved} correct={last7days?.correct} />

        {totalResolved > 0 && (
          <div className="acc-breakdown-card">
            <h3>Overall Breakdown</h3>
            <div className="acc-bar-row">
              <span className="acc-bar-label">Correct</span>
              <div className="acc-bar-track">
                <div className="acc-bar-fill fill-correct" style={{ width: `${(correct / totalResolved) * 100}%` }} />
              </div>
              <span className="acc-bar-val">{correct}</span>
            </div>
            <div className="acc-bar-row">
              <span className="acc-bar-label">Wrong</span>
              <div className="acc-bar-track">
                <div className="acc-bar-fill fill-wrong" style={{ width: `${(wrong / totalResolved) * 100}%` }} />
              </div>
              <span className="acc-bar-val">{wrong}</span>
            </div>
            <div className="acc-bar-row">
              <span className="acc-bar-label">Total</span>
              <div className="acc-bar-track">
                <div className="acc-bar-fill fill-total" style={{ width: '100%' }} />
              </div>
              <span className="acc-bar-val">{totalResolved}</span>
            </div>
          </div>
        )}
      </div>

      {/* Academic context — always visible */}
      <ContextBanner pct={ovPct} />

      {/* Charts */}
      {recentHistory?.length > 0 && (
        <div className="acc-charts-grid">
          <OutcomeBreakdown    history={recentHistory} />
          <ConfidenceCalibration history={recentHistory} />
        </div>
      )}

      {/* Info note */}
      <div className="acc-info-box">
        Predictions are logged automatically when you view a match prediction. They are resolved by a background job every 30 minutes after the match finishes (FT / AET / PEN). Accuracy counts only resolved predictions — pending matches are not included.
      </div>

      {/* Per-league accuracy */}
      {(byLeague || []).length > 0 && (
        <div className="acc-info-box" style={{ marginTop: 0 }}>
          <h3 style={{ marginBottom: 12, fontSize: 15, fontWeight: 700 }}>Accuracy by League</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byLeague.map(row => {
              const pct = parseFloat(row.accuracy_pct) || 0;
              const color = pct >= 55 ? '#10b981' : pct >= 45 ? '#f59e0b' : '#ef4444';
              return (
                <div key={row.league_api_id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 150, fontSize: 13, color: '#e2e8f0', flexShrink: 0 }}>{row.league_name}</span>
                  <div style={{ flex: 1, background: '#1e293b', borderRadius: 4, height: 12, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4 }} />
                  </div>
                  <span style={{ width: 48, fontSize: 13, fontWeight: 700, color, textAlign: 'right', flexShrink: 0 }}>{pct}%</span>
                  <span style={{ fontSize: 11, color: '#64748b', flexShrink: 0 }}>({row.correct}/{row.total_resolved})</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* History table */}
      <div className="acc-table-header">
        <h2 className="acc-section-title">Recent Predictions</h2>
        <Link to="/predictions-board" className="acc-cta-link">View All Upcoming Matches →</Link>
      </div>

      {recentHistory?.length ? (
        <div className="acc-table-wrap">
          <table className="acc-table">
            <thead>
              <tr>
                <th>Match</th>
                <th>AI Predicted</th>
                <th>Actual Result</th>
                <th>Confidence</th>
                <th>Date</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {recentHistory.map((row, i) => (
                <tr key={i} className={row.is_correct ? 'acc-row-correct' : 'acc-row-wrong'}>
                  <td className="acc-match-cell">
                    {row.home_team || '—'} <span className="acc-vs">vs</span> {row.away_team || '—'}
                  </td>
                  <td>{outcomeLabel(row.predicted_outcome, row.home_team, row.away_team)}</td>
                  <td>{row.actual_outcome ? outcomeLabel(row.actual_outcome, row.home_team, row.away_team) : '—'}</td>
                  <td>
                    {row.confidence != null ? (
                      <span className="acc-conf-chip" style={{
                        color: row.confidence > 0.7 ? '#10b981' : row.confidence > 0.5 ? '#f59e0b' : '#94a3b8'
                      }}>
                        {Math.round(row.confidence * 100)}%
                      </span>
                    ) : '—'}
                  </td>
                  <td>{row.match_date ? new Date(row.match_date).toLocaleDateString('en-GB', { day:'numeric', month:'short' }) : '—'}</td>
                  <td>
                    <span className={`acc-badge ${row.is_correct ? 'badge-ok' : 'badge-fail'}`}>
                      {row.is_correct ? '✓ Correct' : '✗ Wrong'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="acc-empty">
          <p>No resolved predictions yet.</p>
          <p>Browse the <Link to="/predictions-board">AI Picks</Link> page — predictions are logged automatically and resolved after each match finishes.</p>
        </div>
      )}
    </div>
  );
}
