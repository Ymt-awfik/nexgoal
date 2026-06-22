import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { playersAPI, aiAPI } from '../../services/api';
import '../../styles/TopScorers.css';

const LEAGUES = [
  { id: 39,  name: 'Premier League',   flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { id: 140, name: 'La Liga',          flag: '🇪🇸' },
  { id: 135, name: 'Serie A',          flag: '🇮🇹' },
  { id: 78,  name: 'Bundesliga',       flag: '🇩🇪' },
  { id: 61,  name: 'Ligue 1',          flag: '🇫🇷' },
  { id: 2,   name: 'Champions League', flag: '⭐' },
  { id: 3,   name: 'Europa League',    flag: '🟠' },
];

const SEASON = new Date().getMonth() < 7 ? new Date().getFullYear() - 1 : new Date().getFullYear();

function ratingColor(r) {
  if (r >= 8)  return '#22c55e';
  if (r >= 7)  return '#60a5fa';
  if (r >= 6)  return '#f59e0b';
  return '#94a3b8';
}

function AIRatingBadge({ stats, position }) {
  const [rating, setRating] = useState(null);

  useEffect(() => {
    if (!stats) return;
    const apps = Math.max(stats.games?.appearences || 1, 1);
    const payload = {
      position:         position || stats.games?.position || 'M',
      goals:            stats.goals?.total || 0,
      assists:          stats.goals?.assists || 0,
      appearances:      apps,
      minutes:          stats.games?.minutes || apps * 75,
      shots_on:         stats.shots?.on || 0,
      key_passes:       stats.passes?.key || 0,
      pass_accuracy:    parseFloat(stats.passes?.accuracy) || 75,
      tackles:          stats.tackles?.total || 0,
      dribbles_success: stats.dribbles?.success || 0,
      yellow_cards:     stats.cards?.yellow || 0,
      red_cards:        stats.cards?.red || 0,
    };
    aiAPI.predictPlayer(payload)
      .then(r => { const d = r.data?.data ?? r.data; setRating(d?.predicted_rating); })
      .catch(() => {});
  }, [stats, position]);

  if (rating === null) return <span className="ts-rating-badge ts-rating-loading">…</span>;
  return (
    <span className="ts-rating-badge" style={{ color: ratingColor(rating), borderColor: ratingColor(rating) }}>
      {rating.toFixed(1)}
    </span>
  );
}

function PlayerRow({ rank, item, type }) {
  const player = item.player;
  const stats  = item.statistics?.[0];
  const goals   = stats?.goals?.total   ?? 0;
  const assists = stats?.goals?.assists ?? 0;
  const team    = stats?.team?.name     ?? '—';
  const teamLogo = stats?.team?.logo    ?? '';
  const apps    = stats?.games?.appearences ?? 0;
  const mins    = stats?.games?.minutes ?? 0;
  const main    = type === 'scorers' ? goals : assists;
  const sub     = type === 'scorers' ? assists : goals;

  return (
    <tr className={`ts-row ${rank <= 3 ? 'ts-row-top' : ''}`}>
      <td className="ts-td-rank">
        {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : <span className="ts-rank-num">{rank}</span>}
      </td>
      <td className="ts-td-player">
        <Link to={`/player/${player.id}`} className="ts-player-link">
          <img
            src={player.photo}
            alt=""
            className="ts-player-photo"
            onError={e => { e.target.style.display = 'none'; }}
          />
          <div>
            <div className="ts-player-name">{player.name}</div>
            <div className="ts-player-meta">
              {player.nationality} · {player.age} yrs
            </div>
          </div>
        </Link>
      </td>
      <td className="ts-td-team">
        <div className="ts-team-cell">
          {teamLogo && <img src={teamLogo} alt="" className="ts-team-logo" onError={e => { e.target.style.display='none'; }} />}
          <span>{team}</span>
        </div>
      </td>
      <td className="ts-td-main">{main}</td>
      <td className="ts-td-sub">{sub}</td>
      <td className="ts-td-apps">{apps}</td>
      <td className="ts-td-mins">{mins}</td>
      <td className="ts-td-rating">
        <AIRatingBadge stats={stats} position={player.position} />
      </td>
    </tr>
  );
}

export default function TopScorers() {
  const [leagueId, setLeagueId]   = useState(39);
  const [tab, setTab]             = useState('scorers'); // 'scorers' | 'assists'
  const [scorers, setScorers]     = useState([]);
  const [assists, setAssists]     = useState([]);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState(null);

  const fetchData = useCallback(async (lid) => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, aRes] = await Promise.all([
        playersAPI.getTopScorers(lid, SEASON),
        playersAPI.getTopAssists(lid, SEASON),
      ]);
      setScorers(sRes.data.players || []);
      setAssists(aRes.data.players || []);
    } catch {
      setError('Failed to load player data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(leagueId); }, [leagueId, fetchData]);

  const activeLeague = LEAGUES.find(l => l.id === leagueId) || LEAGUES[0];
  const list = tab === 'scorers' ? scorers : assists;

  return (
    <div className="ts-page">
      {/* Header */}
      <div className="ts-header">
        <h1>Top Scorers &amp; Assists</h1>
        <p className="ts-header-sub">
          Season {SEASON}/{SEASON + 1} · AI-rated players from top European leagues
        </p>
      </div>

      {/* League Tabs */}
      <div className="ts-league-tabs">
        {LEAGUES.map(l => (
          <button
            key={l.id}
            className={`ts-league-tab ${leagueId === l.id ? 'ts-tab-active' : ''}`}
            onClick={() => setLeagueId(l.id)}
          >
            <span>{l.flag}</span>
            <span className="ts-tab-name">{l.name}</span>
          </button>
        ))}
      </div>

      {/* Type Toggle */}
      <div className="ts-type-toggle">
        <button
          className={`ts-type-btn ${tab === 'scorers' ? 'ts-type-active' : ''}`}
          onClick={() => setTab('scorers')}
        >
          ⚽ Top Scorers
        </button>
        <button
          className={`ts-type-btn ${tab === 'assists' ? 'ts-type-active' : ''}`}
          onClick={() => setTab('assists')}
        >
          🎯 Top Assists
        </button>
      </div>

      {/* Loading / Error */}
      {loading && (
        <div className="ts-loading">
          <div className="ts-spinner" />
          Loading {activeLeague.name} {tab === 'scorers' ? 'top scorers' : 'top assists'}…
        </div>
      )}
      {error && <div className="ts-error">{error}</div>}

      {/* Table */}
      {!loading && !error && list.length > 0 && (
        <div className="ts-table-wrap">
          <table className="ts-table">
            <thead>
              <tr>
                <th className="ts-th-rank">#</th>
                <th className="ts-th-player">Player</th>
                <th className="ts-th-team">Team</th>
                <th className="ts-th-main">{tab === 'scorers' ? 'Goals' : 'Assists'}</th>
                <th className="ts-th-sub">{tab === 'scorers' ? 'Assists' : 'Goals'}</th>
                <th className="ts-th-apps">Apps</th>
                <th className="ts-th-mins">Mins</th>
                <th className="ts-th-rating">AI Rating</th>
              </tr>
            </thead>
            <tbody>
              {list.map((item, i) => (
                <PlayerRow
                  key={item.player.id}
                  rank={i + 1}
                  item={item}
                  type={tab}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && list.length === 0 && (
        <div className="ts-empty">No data available for this league and season.</div>
      )}
    </div>
  );
}
