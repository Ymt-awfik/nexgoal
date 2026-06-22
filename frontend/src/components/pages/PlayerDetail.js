import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { analyticsAPI, aiAPI } from '../../services/api';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
} from 'recharts';
import '../../styles/PlayerDetail.css';
import '../../styles/AIPrediction.css';

// ── Colour maps ────────────────────────────────────────────────────────────────
const FATIGUE_COLOR = {
  Exhausted: '#dc2626', Tired: '#ea580c', Moderate: '#d97706',
  Fresh: '#16a34a', Rested: '#0891b2', 'No Data': '#94a3b8',
};
const INJURY_COLOR = {
  'Very High': '#dc2626', High: '#ea580c', Moderate: '#d97706',
  Low: '#16a34a', 'No Data': '#94a3b8',
};

// ── Circular gauge SVG helper ─────────────────────────────────────────────────
function CircleGauge({ value, max, color, label, unit }) {
  const pct      = Math.min(1, value / max);
  const circumf  = 2 * Math.PI * 34; // r=34
  const filled   = pct * circumf;
  return (
    <div className="fitness-gauge-card">
      <div className="gauge-ring-wrap">
        <svg viewBox="0 0 80 80" className="gauge-ring">
          <circle cx="40" cy="40" r="34" fill="none" stroke="#1e293b" strokeWidth="8" />
          <circle cx="40" cy="40" r="34" fill="none" stroke={color} strokeWidth="8"
            strokeDasharray={`${filled} ${circumf}`}
            strokeLinecap="round" transform="rotate(-90 40 40)" />
        </svg>
        <div className="gauge-center">
          <span className="gauge-num" style={{ color }}>{value}</span>
          <span className="gauge-denom">{unit}</span>
        </div>
      </div>
      <div className="gauge-label">{label}</div>
    </div>
  );
}

// ── Fitness Panel ─────────────────────────────────────────────────────────────
function FitnessPanel({ fitness }) {
  if (!fitness) return null;
  const { fatigue, injury_risk, season_stats, age, position } = fitness;
  const fColor = FATIGUE_COLOR[fatigue.band]      || '#94a3b8';
  const iColor = INJURY_COLOR[injury_risk.level]  || '#94a3b8';

  return (
    <div className="ai-fitness-panel">
      <h3>Fatigue &amp; Injury Analysis</h3>
      <p style={{ fontSize: 11, color: '#64748b', marginTop: -8, marginBottom: 12 }}>
        Computed from minutes played, age, and card load — statistical estimate, not an ML prediction.
      </p>

      {/* Circular gauges */}
      <div className="fitness-gauges">
        <div style={{ textAlign: 'center' }}>
          <CircleGauge value={fatigue.score} max={100} color={fColor} label="Fatigue Index" unit="/100" />
          <span className="fitness-band-badge" style={{ background: fColor }}>{fatigue.band}</span>
        </div>
        <div style={{ textAlign: 'center' }}>
          <CircleGauge value={injury_risk.percentage} max={100} color={iColor} label="Injury Risk" unit="%" />
          <span className="fitness-band-badge" style={{ background: iColor }}>{injury_risk.level}</span>
        </div>
      </div>

      {/* Fatigue breakdown */}
      <div className="fitness-section-label">Fatigue Drivers</div>
      {[
        { label: 'Minutes Intensity', value: fatigue.minutes_intensity, color: '#60a5fa' },
        { label: 'Starter Workload',  value: fatigue.starter_workload,  color: '#34d399' },
      ].map(b => (
        <div key={b.label} className="fitness-bar-row">
          <span className="fb-label">{b.label}</span>
          <div className="fb-track">
            <div className="fb-fill" style={{ width: `${b.value}%`, background: b.color }} />
          </div>
          <span className="fb-val">{b.value}%</span>
        </div>
      ))}

      {/* Injury risk factors */}
      <div className="fitness-section-label" style={{ marginTop: 12 }}>Injury Risk Factors</div>
      {[
        { label: 'Position Base',  value: injury_risk.factors?.position_base || 0 },
        { label: 'Fatigue Load',   value: injury_risk.factors?.fatigue        || 0 },
        { label: 'Age Factor',     value: injury_risk.factors?.age            || 0 },
        { label: 'Workload Bonus', value: injury_risk.factors?.workload       || 0 },
      ].map(f => (
        <div key={f.label} className="fitness-bar-row">
          <span className="fb-label">{f.label}</span>
          <div className="fb-track">
            <div className="fb-fill" style={{ width: `${Math.min(100, f.value * 5)}%`, background: iColor }} />
          </div>
          <span className="fb-val">+{f.value}%</span>
        </div>
      ))}

      {/* Context chips */}
      <div className="fitness-context-row">
        {[
          { val: season_stats.appearances, lbl: 'Apps' },
          { val: season_stats.minutes,     lbl: 'Mins' },
          { val: age,                      lbl: 'Age'  },
          { val: position?.slice(0,3)||'—',lbl: 'Pos'  },
          { val: season_stats.yellow_cards,lbl: 'YC', color: '#fbbf24' },
          { val: season_stats.red_cards,   lbl: 'RC', color: '#ef4444' },
        ].map(c => (
          <div key={c.lbl} className="fitness-ctx-chip">
            <span className="ctx-val" style={c.color ? { color: c.color } : {}}>{c.val}</span>
            <span className="ctx-lbl">{c.lbl}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Player Radar Chart ────────────────────────────────────────────────────────
function PlayerRadarChart({ stats }) {
  const apps      = Math.max(stats.games?.appearences || 1, 1);
  const goals     = stats.goals?.total    || 0;
  const assists   = stats.goals?.assists  || 0;
  const passAcc   = parseFloat(stats.passes?.accuracy) || 0;
  const tackles   = stats.tackles?.total  || 0;
  const dribbles  = stats.dribbles?.success || 0;
  const rating    = parseFloat(stats.games?.rating) || 0;

  const data = [
    { subject: 'Goals/Game',    value: Math.min(100, (goals   / apps) * 200) },   // 0.5 g/g → 100
    { subject: 'Assists/Game',  value: Math.min(100, (assists / apps) * 250) },   // 0.4 a/g → 100
    { subject: 'Pass Acc.',     value: Math.min(100, passAcc) },
    { subject: 'Tackles/Game',  value: Math.min(100, (tackles  / apps) * 20) },   // 5 t/g → 100
    { subject: 'Dribbles/Game', value: Math.min(100, (dribbles / apps) * 33) },   // 3 d/g → 100
    { subject: 'Rating',        value: rating ? Math.min(100, Math.max(0, (rating - 5.5) / 4 * 100)) : 0 },
  ];

  return (
    <div className="radar-panel">
      <h3>Performance Radar</h3>
      <ResponsiveContainer width="100%" height={260}>
        <RadarChart data={data} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
          <PolarGrid stroke="#334155" />
          <PolarAngleAxis dataKey="subject" tick={{ fill: '#94a3b8', fontSize: 11 }} />
          <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
          <Radar
            name="Stats"
            dataKey="value"
            stroke="#3b82f6"
            fill="#3b82f6"
            fillOpacity={0.3}
          />
          <Tooltip
            formatter={(v) => [`${v.toFixed(1)} / 100`, '']}
            contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }}
            labelStyle={{ color: '#94a3b8' }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Pick the most relevant stats entry — prefer top-7 league with most appearances
const SUPPORTED_LEAGUE_IDS = new Set([39, 140, 78, 135, 61, 2, 3]);
function pickMainStats(statistics) {
  if (!statistics?.length) return null;
  const supported = statistics.filter(s => SUPPORTED_LEAGUE_IDS.has(s.league?.id));
  const pool = supported.length ? supported : statistics;
  return pool.reduce((best, s) =>
    (s.games?.appearences || 0) > (best.games?.appearences || 0) ? s : best
  , pool[0]);
}

// ── Main Component ────────────────────────────────────────────────────────────
function PlayerDetail() {
  const { id } = useParams();
  const [playerData, setPlayerData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aiRating, setAiRating] = useState(null);
  const [fitness, setFitness] = useState(null);

  useEffect(() => { loadPlayerData(); }, [id]);

  const loadPlayerData = async () => {
    try {
      const res = await analyticsAPI.playerStats(id);
      setPlayerData(res.data);

      const stats = pickMainStats(res.data?.statistics);
      if (stats) {
        const apps = stats.games?.appearences || 1;
        aiAPI.predictPlayer({
          position:         stats.games?.position || 'M',
          goals:            stats.goals?.total || 0,
          assists:          stats.goals?.assists || 0,
          appearances:      apps,
          minutes:          stats.games?.minutes || apps * 70,
          shots_on:         stats.shots?.on || 0,
          key_passes:       stats.passes?.key || 0,
          pass_accuracy:    parseFloat(stats.passes?.accuracy) || 75,
          tackles:          stats.tackles?.total || 0,
          dribbles_success: stats.dribbles?.success || 0,
          yellow_cards:     stats.cards?.yellow || 0,
          red_cards:        stats.cards?.red || 0,
        }).then(r => setAiRating(r.data?.data ?? r.data)).catch(() => {});
      }

      // Fatigue + injury risk (non-blocking)
      aiAPI.playerFitness(id).then(r => setFitness(r.data?.data ?? r.data)).catch(() => {});
    } catch (error) {
      console.error('Failed to load player:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="loading">Loading player data...</div>;
  if (!playerData) return <div className="error">Player not found.</div>;

  const { player, statistics } = playerData;
  const mainStats = pickMainStats(statistics);

  const chartData = statistics?.map(stat => ({
    league:      stat.league?.name || 'Unknown',
    goals:       stat.goals?.total || 0,
    assists:     stat.goals?.assists || 0,
    appearances: stat.games?.appearences || 0,
  })) || [];

  return (
    <div className="player-detail">
      <Link to={-1} className="back-link">← Back</Link>
      {/* Header */}
      <div className="player-header">
        <img src={player?.photo} alt="" className="player-photo-lg" />
        <div className="player-bio">
          <h1>{player?.firstname} {player?.lastname}</h1>
          <div className="bio-grid">
            <div><strong>Age:</strong> {player?.age}</div>
            <div><strong>Nationality:</strong> {player?.nationality}</div>
            <div><strong>Height:</strong> {player?.height}</div>
            <div><strong>Weight:</strong> {player?.weight}</div>
            <div><strong>Position:</strong> {mainStats?.games?.position}</div>
            <div><strong>Team:</strong> {mainStats?.team?.name}</div>
          </div>
        </div>
      </div>

      {/* AI panels side by side */}
      <div className="ai-panels-row">
        {aiRating && (
          <div className="ai-rating-panel">
            <h3>AI Performance Rating</h3>
            <div className="ai-rating-content">
              <div className="ai-rating-score">
                <span className="rating-number">{aiRating.predicted_rating}</span>
                <span className="rating-label">/ 10</span>
              </div>
              <span className={`rating-band band-${aiRating.rating_band?.toLowerCase().replace(' ', '-')}`}>
                {aiRating.rating_band}
              </span>
              <div className="rating-percentile">Top {100 - aiRating.percentile}% of players</div>
            </div>
          </div>
        )}
        <FitnessPanel fitness={fitness} />
      </div>

      {/* Performance Radar */}
      {mainStats && <PlayerRadarChart stats={mainStats} />}

      {/* Season Stats */}
      {mainStats && (
        <>
          <h2>Season Statistics <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 400 }}>— {mainStats.league?.name}</span></h2>
          <div className="stats-cards">
            <div className="stat-card">
              <span className="stat-number">{mainStats.games?.appearences || 0}</span>
              <span className="stat-label">Appearances</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.games?.minutes || 0}</span>
              <span className="stat-label">Minutes</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.goals?.total || 0}</span>
              <span className="stat-label">Goals</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.goals?.assists || 0}</span>
              <span className="stat-label">Assists</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.shots?.total ?? 'N/A'}</span>
              <span className="stat-label">Shots</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.shots?.on ?? 'N/A'}</span>
              <span className="stat-label">Shots on Target</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.passes?.key ?? 'N/A'}</span>
              <span className="stat-label">Key Passes</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">
                {mainStats.passes?.accuracy != null ? `${mainStats.passes.accuracy}%` : 'N/A'}
              </span>
              <span className="stat-label">Pass Accuracy</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.dribbles?.success ?? 'N/A'}</span>
              <span className="stat-label">Dribbles</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">{mainStats.tackles?.total ?? 'N/A'}</span>
              <span className="stat-label">Tackles</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">
                {mainStats.games?.rating ? parseFloat(mainStats.games.rating).toFixed(1) : 'N/A'}
              </span>
              <span className="stat-label">Avg Rating</span>
            </div>
            <div className="stat-card">
              <span className="stat-number" style={{ color: '#fbbf24' }}>{mainStats.cards?.yellow || 0}</span>
              <span className="stat-label">Yellow Cards</span>
            </div>
            <div className="stat-card">
              <span className="stat-number" style={{ color: '#ef4444' }}>{mainStats.cards?.red || 0}</span>
              <span className="stat-label">Red Cards</span>
            </div>
          </div>

          {chartData.length > 0 && (
            <>
              <h2>Performance Chart</h2>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="league" />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="goals"   fill="#2563eb" name="Goals" />
                    <Bar dataKey="assists" fill="#16a34a" name="Assists" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

export default PlayerDetail;
