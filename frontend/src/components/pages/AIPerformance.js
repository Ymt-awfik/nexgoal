import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts';
import { aiAPI } from '../../services/api';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/AIPerformance.css';

const pct = (x) => `${Math.round((x || 0) * 100)}%`;
const signedPct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;

function StatCard({ value, label, sub, accent }) {
  return (
    <div className="aip-stat" style={{ borderColor: `${accent}40` }}>
      <span className="aip-stat-val" style={{ color: accent }}>{value}</span>
      <span className="aip-stat-lbl">{label}</span>
      {sub && <span className="aip-stat-sub">{sub}</span>}
    </div>
  );
}

export default function AIPerformance() {
  usePageTitle('AI Performance');
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    aiAPI.modelPerformance()
      .then(r => setData(r.data?.data ?? r.data))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="aip-wrap"><div className="aip-loading">Loading model performance…</div></div>;
  if (error || !data?.headline) {
    return (
      <div className="aip-wrap">
        <div className="aip-loading">
          AI performance data is unavailable right now.
          <div style={{ marginTop: 16 }}>
            <button className="aip-retry" onClick={load}>Retry</button>
          </div>
        </div>
      </div>
    );
  }

  const h = data.headline;
  const confData = (data.accuracy_by_confidence || []).map(d => ({
    name: `≥${Math.round(d.threshold * 100)}%`,
    accuracy: Math.round(d.accuracy * 100),
    matches: d.matches,
  }));
  const matchupData = (data.accuracy_by_matchup || []).map(d => ({
    name: d.label,
    accuracy: Math.round(d.accuracy * 100),
    matches: d.matches,
  }));

  return (
    <div className="aip-wrap">
      <header className="aip-header">
        <h1>AI Performance</h1>
        <p>How our prediction model actually performs — back-tested on {data.test_matches?.toLocaleString()} real,
           unseen matches against bookmaker closing odds. No cherry-picking.</p>
      </header>

      {/* Headline banner */}
      {h.beats_bookmaker && (
        <div className="aip-banner">
          🔥 On its <strong>high-confidence picks</strong>, the model is right <strong>{pct(h.high_confidence_accuracy)}</strong> of
          the time and turns a <strong>profit ({signedPct(h.high_confidence_roi)} ROI)</strong> against real bookmaker odds —
          beating the house margin.
        </div>
      )}

      {/* Headline stats */}
      <div className="aip-stats">
        <StatCard value={pct(h.high_confidence_accuracy)} label="High-confidence accuracy" sub="when the model is sure" accent="#22c55e" />
        <StatCard value={pct(h.overall_accuracy)} label="Overall accuracy" sub="bookmaker level (~53%)" accent="#3b82f6" />
        <StatCard value={signedPct(h.high_confidence_roi)} label="ROI on confident picks" sub="vs real closing odds" accent={h.high_confidence_roi >= 0 ? '#22c55e' : '#ef4444'} />
        <StatCard value={data.test_matches?.toLocaleString()} label="Matches back-tested" sub="held-out, never trained on" accent="#a78bfa" />
      </div>

      {/* Accuracy by confidence */}
      <section className="aip-section">
        <h2>Accuracy rises with confidence</h2>
        <p className="aip-section-sub">The more confident the model is, the more often it's right. This is what makes the
           "High confidence" badge meaningful.</p>
        <div className="aip-chart">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={confData} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
              <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
              <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={12} unit="%" />
              <Tooltip
                contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)', borderRadius: 8 }}
                formatter={(v, n) => n === 'accuracy' ? [`${v}%`, 'Accuracy'] : [v, n]}
              />
              <ReferenceLine y={53} stroke="#3b82f6" strokeDasharray="4 4" label={{ value: 'Bookmaker ~53%', fill: '#3b82f6', fontSize: 11, position: 'insideTopRight' }} />
              <Bar dataKey="accuracy" radius={[6, 6, 0, 0]}>
                {confData.map((d, i) => (
                  <Cell key={i} fill={d.accuracy >= 70 ? '#22c55e' : d.accuracy >= 60 ? '#84cc16' : '#f59e0b'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="aip-conf-legend">
          {confData.map((d, i) => (
            <span key={i}>≥{d.name.replace('≥', '')} confidence → <strong>{d.accuracy}%</strong> ({d.matches.toLocaleString()} matches)</span>
          ))}
        </div>
      </section>

      {/* ROI simulation */}
      <section className="aip-section">
        <h2>Profit simulation vs the bookmaker</h2>
        <p className="aip-section-sub">Flat 1-unit stakes against real closing odds. Positive ROI means the model beat the
           bookmaker's built-in margin — most models lose money here.</p>
        <div className="aip-roi-table">
          <div className="aip-roi-head">
            <span>Strategy</span><span>Bets</span><span>Hit rate</span><span>ROI</span>
          </div>
          {(data.roi_simulation || []).map((r, i) => (
            <div className={`aip-roi-row ${r.roi >= 0 ? 'aip-roi-pos' : ''}`} key={i}>
              <span>{r.strategy}</span>
              <span>{r.bets.toLocaleString()}</span>
              <span>{pct(r.hit_rate)}</span>
              <span className="aip-roi-val" style={{ color: r.roi >= 0 ? '#22c55e' : '#ef4444' }}>{signedPct(r.roi)}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Accuracy by matchup */}
      <section className="aip-section">
        <h2>Where the model is strongest</h2>
        <p className="aip-section-sub">It nails clear mismatches and is honest about coin-flips — exactly how a calibrated
           model should behave.</p>
        <div className="aip-chart">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={matchupData} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
              <XAxis type="number" domain={[0, 100]} stroke="#94a3b8" fontSize={12} unit="%" />
              <YAxis type="category" dataKey="name" stroke="#94a3b8" fontSize={11} width={150} />
              <Tooltip
                contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)', borderRadius: 8 }}
                formatter={(v) => [`${v}%`, 'Accuracy']}
              />
              <Bar dataKey="accuracy" radius={[0, 6, 6, 0]}>
                {matchupData.map((d, i) => (
                  <Cell key={i} fill={d.accuracy >= 60 ? '#22c55e' : d.accuracy >= 45 ? '#f59e0b' : '#64748b'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <footer className="aip-footer">
        <p>{data.notes}</p>
        <p className="aip-disclaimer">Predictions are for informational and entertainment purposes only.</p>
      </footer>
    </div>
  );
}
