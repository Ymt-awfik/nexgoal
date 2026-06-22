import React, { useState, useEffect } from 'react';
import { aiAPI, adminAPI } from '../../services/api';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import toast from 'react-hot-toast';
import '../../../src/styles/Admin.css';

function MetricCard({ label, value, unit = '', color = '#2563eb', description }) {
  return (
    <div className="stat-card admin-stat" style={{ borderTop: `4px solid ${color}` }}>
      <h3 style={{ color }}>{value}{unit}</h3>
      <p>{label}</p>
      {description && <small>{description}</small>}
    </div>
  );
}

function AdminAIMetrics() {
  const [metrics, setMetrics] = useState(null);
  const [status, setStatus] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retraining, setRetraining] = useState(false);

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const [metricsRes, statusRes, accuracyRes] = await Promise.all([
        aiAPI.modelMetrics().catch(() => ({ data: null })),
        aiAPI.status().catch(() => ({ data: null })),
        adminAPI.predictionAccuracy().catch(() => ({ data: null })),
      ]);
      setMetrics(metricsRes.data);
      setStatus(statusRes.data);
      setAccuracy(accuracyRes.data);
    } catch {
      // handled below
    } finally {
      setLoading(false);
    }
  };

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      toast.loading('Retraining models... this may take a minute.');
      await aiAPI.train();
      toast.dismiss();
      toast.success('Models retrained successfully!');
      await loadData();
    } catch {
      toast.dismiss();
      toast.error('Retraining failed. Check AI service.');
    } finally {
      setRetraining(false);
    }
  };

  if (loading) return <div className="loading">Loading AI metrics...</div>;

  const serviceAvailable = status?.service_available;
  const match = metrics?.match_predictor || {};
  const player = metrics?.player_rater || {};

  // Radar data for match model performance
  const radarData = [
    { stat: 'Accuracy', value: Math.round((match.accuracy || 0) * 100) },
    { stat: 'F1 Score', value: Math.round((match.f1_score || 0) * 100) },
    { stat: 'CV Score', value: Math.round((match.cv_mean || 0) * 100) },
    { stat: 'Precision', value: Math.round((match.precision || match.accuracy || 0) * 100) },
    { stat: 'Recall', value: Math.round((match.recall || match.accuracy || 0) * 100) },
  ];

  // Bar chart for player rater
  const playerBarData = [
    { name: 'R² Score', value: parseFloat(((player.r2_score || 0) * 100).toFixed(1)) },
    { name: 'Accuracy (RMSE inv)', value: parseFloat((Math.max(0, 1 - (player.rmse || 0)) * 100).toFixed(1)) },
  ];

  return (
    <div className="admin-dashboard">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1>AI Model Performance</h1>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{
            padding: '4px 12px', borderRadius: 20, fontSize: 13, fontWeight: 600,
            background: serviceAvailable ? '#dcfce7' : '#fee2e2',
            color: serviceAvailable ? '#16a34a' : '#dc2626',
          }}>
            {serviceAvailable ? 'AI Service Online' : 'AI Service Offline'}
          </span>
          <button
            className="btn btn-primary"
            onClick={handleRetrain}
            disabled={retraining || !serviceAvailable}
          >
            {retraining ? 'Retraining...' : 'Retrain Models'}
          </button>
        </div>
      </div>

      {!serviceAvailable && (
        <div className="api-notice">AI service is unavailable. Start the Python service on port 8000.</div>
      )}

      {/* API Quota indicator */}
      {status?.api_calls_remaining !== undefined && (
        <div style={{
          padding: '10px 16px', borderRadius: 8, marginBottom: 20, fontSize: 13,
          background: status.api_quota_warning ? '#fef2f2' : '#f0fdf4',
          border: `1px solid ${status.api_quota_warning ? '#fca5a5' : '#86efac'}`,
          color: status.api_quota_warning ? '#dc2626' : '#16a34a',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ fontWeight: 700 }}>
            {status.api_quota_warning ? '⚠ API Quota Low' : '✓ API Quota OK'}
          </span>
          <span>— {status.api_calls_remaining.toLocaleString()} calls remaining today (resets midnight UTC)</span>
        </div>
      )}

      {/* Training vs Live accuracy at-a-glance */}
      <div style={{
        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 32,
        padding: '16px 20px', background: '#0f172a', borderRadius: 10, border: '1px solid #334155',
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>Training Accuracy (CV)</div>
          <div style={{ fontSize: 36, fontWeight: 800, color: '#60a5fa' }}>
            {((match.cv_mean || match.accuracy || 0) * 100).toFixed(1)}%
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>On held-out training data</div>
        </div>
        <div style={{ textAlign: 'center', borderLeft: '1px solid #334155', paddingLeft: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>Live Prediction Accuracy</div>
          <div style={{ fontSize: 36, fontWeight: 800, color: '#10b981' }}>
            {accuracy?.overall?.accuracy_pct != null ? `${accuracy.overall.accuracy_pct}%` : '—'}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>On real resolved matches</div>
        </div>
      </div>

      {/* Match Predictor Section */}
      <h2 style={{ marginBottom: 16, borderBottom: '2px solid #2563eb', paddingBottom: 8 }}>
        Match Outcome Predictor (XGBoost)
      </h2>
      <div className="stats-grid">
        <MetricCard
          label="Accuracy"
          value={((match.accuracy || 0) * 100).toFixed(1)}
          unit="%"
          color="#2563eb"
          description="Correctly predicted match outcomes"
        />
        <MetricCard
          label="F1 Score"
          value={((match.f1_score || 0) * 100).toFixed(1)}
          unit="%"
          color="#7c3aed"
          description="Weighted F1 across Home/Draw/Away"
        />
        <MetricCard
          label="5-Fold CV"
          value={((match.cv_mean || 0) * 100).toFixed(1)}
          unit="%"
          color="#0891b2"
          description="Cross-validation mean accuracy"
        />
        <MetricCard
          label="Training Samples"
          value={match.training_samples || 0}
          color="#16a34a"
          description="Match records used for training"
        />
      </div>

      <div className="charts-grid" style={{ marginTop: 24 }}>
        <div className="chart-card">
          <h3>Match Model — Performance Radar</h3>
          <ResponsiveContainer width="100%" height={280}>
            <RadarChart data={radarData}>
              <PolarGrid />
              <PolarAngleAxis dataKey="stat" />
              <Radar name="Score %" dataKey="value" stroke="#2563eb" fill="#2563eb" fillOpacity={0.3} />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        {match.class_distribution && (
          <div className="chart-card">
            <h3>Match Model — Class Distribution</h3>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={Object.entries(match.class_distribution).map(([k, v]) => ({ name: k, count: v }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Player Rater Section */}
      <h2 style={{ marginTop: 40, marginBottom: 16, borderBottom: '2px solid #16a34a', paddingBottom: 8 }}>
        Player Performance Rater (Random Forest)
      </h2>
      <div className="stats-grid">
        <MetricCard
          label="R² Score"
          value={((player.r2_score || 0) * 100).toFixed(1)}
          unit="%"
          color="#16a34a"
          description="Variance explained by the model"
        />
        <MetricCard
          label="RMSE"
          value={(player.rmse || 0).toFixed(3)}
          color="#f59e0b"
          description="Root Mean Square Error (lower = better)"
        />
        <MetricCard
          label="Training Samples"
          value={player.training_samples || 0}
          color="#0891b2"
          description="Player records used for training"
        />
        <MetricCard
          label="MAE"
          value={(player.mae || 0).toFixed(3)}
          color="#7c3aed"
          description="Mean Absolute Error on 0-10 scale"
        />
      </div>

      <div className="charts-grid" style={{ marginTop: 24 }}>
        <div className="chart-card">
          <h3>Player Rater — Quality Metrics</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={playerBarData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis domain={[0, 100]} />
              <Tooltip formatter={(v) => `${v}%`} />
              <Bar dataKey="value" fill="#16a34a" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="chart-card">
          <h3>Model Training Info</h3>
          <div style={{ padding: '16px 0' }}>
            {[
              { label: 'Match Model Algorithm', value: 'XGBoost Classifier' },
              { label: 'Player Model Algorithm', value: 'Random Forest Regressor' },
              { label: 'Match Features', value: `${match.features_count || '30+'} features` },
              { label: 'Player Features', value: `${player.features_count || '10+'} features` },
              { label: 'Last Trained', value: match.trained_at ? new Date(match.trained_at).toLocaleString() : 'N/A' },
            ].map(({ label, value }) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ color: '#64748b', fontSize: 14 }}>{label}</span>
                <span style={{ fontWeight: 600, fontSize: 14 }}>{value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Prediction Accuracy Tracker */}
      <h2 style={{ marginTop: 40, marginBottom: 16, borderBottom: '2px solid #f59e0b', paddingBottom: 8 }}>
        Live Prediction Accuracy Tracker
      </h2>
      {accuracy ? (
        <>
          <div className="stats-grid">
            <MetricCard
              label="Overall Accuracy"
              value={accuracy.overall?.accuracy_pct ?? '—'}
              unit="%"
              color="#f59e0b"
              description={`${accuracy.overall?.correct ?? 0} correct of ${accuracy.overall?.total_resolved ?? 0} resolved`}
            />
            <MetricCard
              label="Last 7 Days"
              value={accuracy.last7days?.accuracy_pct ?? '—'}
              unit="%"
              color="#0891b2"
              description={`${accuracy.last7days?.correct ?? 0} correct of ${accuracy.last7days?.total_resolved ?? 0}`}
            />
            <MetricCard
              label="Total Predictions"
              value={accuracy.overall?.total_resolved ?? 0}
              color="#7c3aed"
              description="Resolved predictions logged"
            />
          </div>

          {(accuracy.recentHistory || []).length > 0 && (
            <div className="chart-card" style={{ marginTop: 24 }}>
              <h3>Recent Resolved Predictions</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#0f172a' }}>
                    {['Match', 'Predicted', 'Actual', 'Confidence', 'Correct'].map(h => (
                      <th key={h} style={{ padding: '10px 12px', textAlign: 'left', color: '#94a3b8' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {accuracy.recentHistory.map((row, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #334155' }}>
                      <td style={{ padding: '10px 12px', color: '#e2e8f0' }}>
                        {row.home_team} vs {row.away_team}
                      </td>
                      <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{row.predicted_outcome}</td>
                      <td style={{ padding: '10px 12px', color: '#e2e8f0' }}>{row.actual_outcome}</td>
                      <td style={{ padding: '10px 12px', color: '#94a3b8' }}>
                        {row.confidence ? `${(row.confidence * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{
                          padding: '2px 10px', borderRadius: 12, fontSize: 12, fontWeight: 700,
                          background: row.is_correct ? '#dcfce7' : '#fee2e2',
                          color: row.is_correct ? '#16a34a' : '#dc2626',
                        }}>
                          {row.is_correct ? 'Correct' : 'Wrong'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(accuracy.recentHistory || []).length === 0 && (
            <p style={{ color: '#64748b', fontStyle: 'italic' }}>
              No resolved predictions yet. Predictions are logged when match detail pages are viewed,
              and resolved automatically every 30 minutes after matches finish.
            </p>
          )}

          {/* Per-league accuracy breakdown */}
          {(accuracy.byLeague || []).length > 0 && (
            <div className="chart-card" style={{ marginTop: 24 }}>
              <h3>Accuracy by League</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
                {accuracy.byLeague.map((row) => {
                  const pct = parseFloat(row.accuracy_pct) || 0;
                  const color = pct >= 55 ? '#10b981' : pct >= 45 ? '#f59e0b' : '#ef4444';
                  return (
                    <div key={row.league_api_id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ width: 140, fontSize: 13, color: '#e2e8f0', flexShrink: 0 }}>{row.league_name}</span>
                      <div style={{ flex: 1, background: '#1e293b', borderRadius: 4, height: 14, overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4, transition: 'width 0.4s' }} />
                      </div>
                      <span style={{ width: 52, fontSize: 13, fontWeight: 700, color, textAlign: 'right', flexShrink: 0 }}>{pct}%</span>
                      <span style={{ fontSize: 11, color: '#64748b', flexShrink: 0 }}>({row.correct}/{row.total_resolved})</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        <p style={{ color: '#64748b' }}>Accuracy data unavailable.</p>
      )}
    </div>
  );
}

export default AdminAIMetrics;
