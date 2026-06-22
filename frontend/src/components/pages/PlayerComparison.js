import React, { useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ResponsiveContainer, Legend, Tooltip,
} from 'recharts';
import { playersAPI, aiAPI } from '../../services/api';
import '../../styles/PlayerComparison.css';

// Football seasons start in August; API year = start year of the season.
// April 2026 → 2025/26 season → API year 2025
const now = new Date();
const CURRENT_SEASON = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;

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

// ─── Debounce hook ────────────────────────────────────────────────────────────
function useDebounce(fn, delay) {
  const timer = useRef(null);
  return useCallback((...args) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => fn(...args), delay);
  }, [fn, delay]);
}

// ─── Player Search Box ─────────────────────────────────────────────────────────
function PlayerSearchBox({ label, color, onSelect }) {
  const [inputVal, setInputVal] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(null);

  const doSearch = useCallback(async (q) => {
    if (q.length < 2) { setResults([]); return; }
    setSearching(true);
    try {
      const res = await playersAPI.search(q);
      setResults(res.data.players || []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, []);

  const debouncedSearch = useDebounce(doSearch, 350);

  const handleChange = (e) => {
    setInputVal(e.target.value);
    debouncedSearch(e.target.value);
  };

  const handleSelect = (player) => {
    setSelected(player);
    setInputVal(player.name);
    setResults([]);
    onSelect(player);
  };

  const handleClear = () => {
    setSelected(null);
    setInputVal('');
    setResults([]);
    onSelect(null);
  };

  return (
    <div className="cmp-search-box">
      <label className="cmp-search-label" style={{ color }}>{label}</label>
      {selected ? (
        <div className="cmp-selected-player" style={{ borderColor: color }}>
          {selected.photo_url && (
            <img src={selected.photo_url} alt="" className="cmp-player-photo" />
          )}
          <div className="cmp-player-info">
            <span className="cmp-player-name">{selected.name}</span>
            <span className="cmp-player-meta">{selected.position} · {selected.nationality}</span>
          </div>
          <button className="cmp-clear-btn" onClick={handleClear} title="Remove">×</button>
        </div>
      ) : (
        <div className="cmp-search-wrap">
          <input
            className="cmp-search-input"
            placeholder="Search player name…"
            value={inputVal}
            onChange={handleChange}
          />
          {searching && <div className="cmp-searching">Searching…</div>}
          {results.length > 0 && (
            <div className="cmp-results-dropdown">
              {results.slice(0, 8).map(p => (
                <div key={p.id} className="cmp-result-item" onClick={() => handleSelect(p)}>
                  {p.photo_url && <img src={p.photo_url} alt="" className="cmp-result-photo" />}
                  <div>
                    <div className="cmp-result-name">{p.name}</div>
                    <div className="cmp-result-meta">{p.position} · {p.nationality}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Stat Bar (visual ratio bar) ──────────────────────────────────────────────
function StatBar({ aVal, bVal, colorA, colorB }) {
  const a = parseFloat(aVal) || 0;
  const b = parseFloat(bVal) || 0;
  const total = a + b;
  if (total === 0) return <div className="cmp-stat-bar-empty" />;
  const pctA = (a / total) * 100;
  return (
    <div className="cmp-stat-bar">
      <div className="cmp-stat-bar-a" style={{ width: `${pctA}%`, background: colorA }} />
      <div className="cmp-stat-bar-b" style={{ width: `${100 - pctA}%`, background: colorB }} />
    </div>
  );
}

// ─── Main PlayerComparison Page ───────────────────────────────────────────────
function PlayerComparison() {
  const [playerA, setPlayerA] = useState(null);
  const [playerB, setPlayerB] = useState(null);
  const [statsA, setStatsA] = useState(null);
  const [statsB, setStatsB] = useState(null);
  const [ratingA, setRatingA] = useState(null);
  const [ratingB, setRatingB] = useState(null);
  const [loadingA, setLoadingA] = useState(false);
  const [loadingB, setLoadingB] = useState(false);
  const [errorA, setErrorA] = useState(null);
  const [errorB, setErrorB] = useState(null);
  const [seasonA, setSeasonA] = useState(null);
  const [seasonB, setSeasonB] = useState(null);

  const loadPlayerData = async (player, setStats, setRating, setLoading, setError, setSeason) => {
    if (!player) { setStats(null); setRating(null); return; }
    setLoading(true);
    setError(null);
    try {
      // Fetch current football season (CURRENT_SEASON already accounts for Aug start)
      const apiId = player.api_id || player.id;
      let usedSeason = CURRENT_SEASON;
      let statsRes = await playersAPI.getById(apiId, CURRENT_SEASON).catch(() => null);
      let playerData = statsRes?.data?.player;

      // Fallback to previous season if no data for current
      if (!playerData?.statistics?.length) {
        usedSeason = CURRENT_SEASON - 1;
        statsRes = await playersAPI.getById(apiId, CURRENT_SEASON - 1).catch(() => null);
        playerData = statsRes?.data?.player;
      }

      // Pick the most relevant stats entry (top-7 league with most appearances)
      const s = pickMainStats(playerData?.statistics) || null;

      if (!s) {
        setError('No season statistics available for this player.');
        setStats(null);
        setSeason(null);
      } else {
        setSeason(usedSeason);
        setStats({ ...s, _season: usedSeason });

        // Get AI rating
        const payload = {
          appearances:      s.games?.appearences || 0,
          minutes:          s.games?.minutes || 0,
          goals:            s.goals?.total || 0,
          assists:          s.goals?.assists || 0,
          yellow_cards:     s.cards?.yellow || 0,
          red_cards:        s.cards?.red || 0,
          shots_total:      s.shots?.total || 0,
          passes_total:     s.passes?.total || 0,
          passes_key:       s.passes?.key || 0,
          tackles_total:    s.tackles?.total || 0,
          dribbles_success: s.dribbles?.success || 0,
          position:         player.position || s.games?.position || 'M',
        };
        const ratingRes = await aiAPI.predictPlayer(payload).catch(() => null);
        setRating((ratingRes?.data?.data ?? ratingRes?.data) || null);
      }
    } catch (e) {
      setError('Failed to load player data.');
      setStats(null);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectA = (p) => {
    setPlayerA(p);
    if (!p) setSeasonA(null);
    loadPlayerData(p, setStatsA, setRatingA, setLoadingA, setErrorA, setSeasonA);
  };

  const handleSelectB = (p) => {
    setPlayerB(p);
    if (!p) setSeasonB(null);
    loadPlayerData(p, setStatsB, setRatingB, setLoadingB, setErrorB, setSeasonB);
  };

  // Safe per-90 computation — always returns a number (0 if < 90 mins)
  const per90 = (val, mins) => mins >= 1 ? ((val / mins) * 90).toFixed(2) : '0.00';

  const canCompare = playerA && playerB && statsA && statsB;

  // Build radar data
  const radarData = canCompare ? (() => {
    const norm = (val, max) => max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0;
    const minsA = statsA.games?.minutes || 1;
    const minsB = statsB.games?.minutes || 1;
    return [
      {
        stat: 'Goals/90',
        [playerA.name]: norm((statsA.goals?.total || 0) / minsA * 90, 1.2),
        [playerB.name]: norm((statsB.goals?.total || 0) / minsB * 90, 1.2),
      },
      {
        stat: 'Assists/90',
        [playerA.name]: norm((statsA.goals?.assists || 0) / minsA * 90, 0.8),
        [playerB.name]: norm((statsB.goals?.assists || 0) / minsB * 90, 0.8),
      },
      {
        stat: 'Pass Acc %',
        [playerA.name]: parseFloat(statsA.passes?.accuracy) || 0,
        [playerB.name]: parseFloat(statsB.passes?.accuracy) || 0,
      },
      {
        stat: 'Key Passes/90',
        [playerA.name]: norm((statsA.passes?.key || 0) / minsA * 90, 3),
        [playerB.name]: norm((statsB.passes?.key || 0) / minsB * 90, 3),
      },
      {
        stat: 'Tackles/90',
        [playerA.name]: norm((statsA.tackles?.total || 0) / minsA * 90, 4),
        [playerB.name]: norm((statsB.tackles?.total || 0) / minsB * 90, 4),
      },
      {
        stat: 'Dribbles/90',
        [playerA.name]: norm((statsA.dribbles?.success || 0) / minsA * 90, 3),
        [playerB.name]: norm((statsB.dribbles?.success || 0) / minsB * 90, 3),
      },
      {
        stat: 'AI Rating',
        [playerA.name]: ratingA ? Math.round(((ratingA.predicted_rating - 5) / 4) * 100) : 0,
        [playerB.name]: ratingB ? Math.round(((ratingB.predicted_rating - 5) / 4) * 100) : 0,
      },
    ];
  })() : [];

  const minsA = statsA?.games?.minutes || 1;
  const minsB = statsB?.games?.minutes || 1;

  const statRows = canCompare ? [
    { label: 'Position', a: statsA.games?.position || playerA?.position || '-', b: statsB.games?.position || playerB?.position || '-' },
    { label: 'Team', a: statsA.team?.name || '-', b: statsB.team?.name || '-' },
    { label: 'Appearances', a: statsA.games?.appearences ?? '-', b: statsB.games?.appearences ?? '-', numeric: true },
    { label: 'Minutes', a: statsA.games?.minutes ?? '-', b: statsB.games?.minutes ?? '-', numeric: true },
    { label: 'Goals', a: statsA.goals?.total ?? '-', b: statsB.goals?.total ?? '-', numeric: true },
    { label: 'Goals / 90', a: per90(statsA.goals?.total || 0, minsA), b: per90(statsB.goals?.total || 0, minsB), numeric: true },
    { label: 'Assists', a: statsA.goals?.assists ?? '-', b: statsB.goals?.assists ?? '-', numeric: true },
    { label: 'Assists / 90', a: per90(statsA.goals?.assists || 0, minsA), b: per90(statsB.goals?.assists || 0, minsB), numeric: true },
    { label: 'Shots Total', a: statsA.shots?.total ?? '-', b: statsB.shots?.total ?? '-', numeric: true },
    { label: 'Shots on Target', a: statsA.shots?.on ?? '-', b: statsB.shots?.on ?? '-', numeric: true },
    { label: 'Key Passes', a: statsA.passes?.key ?? '-', b: statsB.passes?.key ?? '-', numeric: true },
    { label: 'Pass Accuracy', a: statsA.passes?.accuracy ? `${statsA.passes.accuracy}%` : '-', b: statsB.passes?.accuracy ? `${statsB.passes.accuracy}%` : '-', numeric: true },
    { label: 'Tackles', a: statsA.tackles?.total ?? '-', b: statsB.tackles?.total ?? '-', numeric: true },
    { label: 'Interceptions', a: statsA.tackles?.interceptions ?? '-', b: statsB.tackles?.interceptions ?? '-', numeric: true },
    { label: 'Dribbles Won', a: statsA.dribbles?.success ?? '-', b: statsB.dribbles?.success ?? '-', numeric: true },
    { label: 'Fouls Committed', a: statsA.fouls?.committed ?? '-', b: statsB.fouls?.committed ?? '-', numeric: true, lowerBetter: true },
    { label: 'Yellow Cards', a: statsA.cards?.yellow ?? '-', b: statsB.cards?.yellow ?? '-', numeric: true, lowerBetter: true },
    { label: 'Red Cards', a: statsA.cards?.red ?? '-', b: statsB.cards?.red ?? '-', numeric: true, lowerBetter: true },
    { label: 'Match Rating', a: statsA.games?.rating ? parseFloat(statsA.games.rating).toFixed(2) : '-', b: statsB.games?.rating ? parseFloat(statsB.games.rating).toFixed(2) : '-', numeric: true },
    { label: 'AI Rating', a: ratingA ? ratingA.predicted_rating?.toFixed(2) : '-', b: ratingB ? ratingB.predicted_rating?.toFixed(2) : '-', numeric: true, highlight: true },
    { label: 'AI Band', a: ratingA?.rating_band || '-', b: ratingB?.rating_band || '-' },
    { label: 'AI Percentile', a: ratingA ? `${ratingA.percentile}th` : '-', b: ratingB ? `${ratingB.percentile}th` : '-' },
  ] : [];

  const colorA = '#2563eb';
  const colorB = '#dc2626';

  return (
    <div className="cmp-page">
      <h1 className="cmp-title">Player Comparison</h1>
      <p className="cmp-subtitle">Search two players to compare stats and AI ratings side by side.</p>

      {/* Search Boxes */}
      <div className="cmp-search-row">
        <PlayerSearchBox label="Player A" color={colorA} onSelect={handleSelectA} />
        <div className="cmp-vs-divider">VS</div>
        <PlayerSearchBox label="Player B" color={colorB} onSelect={handleSelectB} />
      </div>

      {(loadingA || loadingB) && (
        <div className="cmp-loading">Loading player data…</div>
      )}

      {/* Errors */}
      {(errorA || errorB) && (
        <div className="cmp-errors">
          {errorA && <div className="cmp-error">Player A: {errorA}</div>}
          {errorB && <div className="cmp-error">Player B: {errorB}</div>}
        </div>
      )}

      {canCompare && (
        <>
          {/* Player Header Cards */}
          <div className="cmp-header-row">
            {[{ player: playerA, stats: statsA, rating: ratingA, color: colorA, label: 'A', season: seasonA },
              { player: playerB, stats: statsB, rating: ratingB, color: colorB, label: 'B', season: seasonB }
            ].map(({ player, stats, rating, color, label, season }) => (
              <div key={label} className="cmp-player-header-card" style={{ borderColor: color }}>
                <Link to={`/player/${player.id}`} className="cmp-player-header-link">
                  {player.photo_url && <img src={player.photo_url} alt="" className="cmp-player-header-photo" />}
                  <div>
                    <div className="cmp-player-header-name" style={{ color }}>{player.name}</div>
                    <div className="cmp-player-header-meta">
                      {stats.games?.position || player.position}
                      {stats.team?.name && ` · ${stats.team.name}`}
                    </div>
                    {season && (
                      <div className="cmp-player-header-season">
                        {season}/{String(season + 1).slice(2)} season
                      </div>
                    )}
                    {rating && (
                      <div className="cmp-player-header-rating">
                        AI: <strong style={{ color }}>{rating.predicted_rating?.toFixed(2)}</strong>
                        <span className="cmp-rating-band">{rating.rating_band}</span>
                      </div>
                    )}
                  </div>
                </Link>
              </div>
            ))}
          </div>

          {/* Radar Chart */}
          <div className="cmp-radar-card">
            <h3 className="cmp-section-title">Performance Radar (per 90 mins, normalised)</h3>
            <ResponsiveContainer width="100%" height={340}>
              <RadarChart data={radarData}>
                <PolarGrid stroke="#334155" />
                <PolarAngleAxis dataKey="stat" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                <Radar name={playerA.name} dataKey={playerA.name} stroke={colorA} fill={colorA} fillOpacity={0.35} />
                <Radar name={playerB.name} dataKey={playerB.name} stroke={colorB} fill={colorB} fillOpacity={0.25} />
                <Legend wrapperStyle={{ color: '#94a3b8', fontSize: 13 }} />
                <Tooltip formatter={(v) => `${v}/100`} contentStyle={{ background: '#1e293b', border: '1px solid #334155' }} />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          {/* Stats Table */}
          <div className="cmp-stats-card">
            <h3 className="cmp-section-title">Detailed Stats</h3>
            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th className="cmp-th-a" style={{ color: colorA }}>
                      <Link to={`/player/${playerA.id}`} style={{ color: colorA }}>{playerA.name}</Link>
                    </th>
                    <th className="cmp-th-label">Stat</th>
                    <th className="cmp-th-b" style={{ color: colorB }}>
                      <Link to={`/player/${playerB.id}`} style={{ color: colorB }}>{playerB.name}</Link>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {statRows.map(({ label, a, b, numeric, highlight, lowerBetter }) => {
                    const aNum = parseFloat(a);
                    const bNum = parseFloat(b);
                    const hasNums = numeric && !isNaN(aNum) && !isNaN(bNum);
                    const aWins = hasNums && (lowerBetter ? aNum < bNum : aNum > bNum);
                    const bWins = hasNums && (lowerBetter ? bNum < aNum : bNum > aNum);
                    return (
                      <tr key={label} className={highlight ? 'cmp-row-highlight' : ''}>
                        <td className="cmp-td-a" style={{ color: aWins ? colorA : '#e2e8f0', fontWeight: aWins ? 700 : 400 }}>
                          {a}
                          {aWins && <span className="cmp-winner-dot" style={{ background: colorA }} />}
                        </td>
                        <td className="cmp-td-label">
                          <span className="cmp-stat-name">{label}</span>
                          {hasNums && <StatBar aVal={a} bVal={b} colorA={colorA} colorB={colorB} />}
                        </td>
                        <td className="cmp-td-b" style={{ color: bWins ? colorB : '#e2e8f0', fontWeight: bWins ? 700 : 400 }}>
                          {bWins && <span className="cmp-winner-dot" style={{ background: colorB }} />}
                          {b}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Summary verdict */}
          {(() => {
            let winsA = 0, winsB = 0;
            statRows.forEach(({ a, b, numeric, lowerBetter }) => {
              const aNum = parseFloat(a), bNum = parseFloat(b);
              if (!numeric || isNaN(aNum) || isNaN(bNum)) return;
              if (lowerBetter ? aNum < bNum : aNum > bNum) winsA++;
              else if (lowerBetter ? bNum < aNum : bNum > aNum) winsB++;
            });
            const leader = winsA > winsB ? playerA.name : winsB > winsA ? playerB.name : null;
            const leaderColor = winsA > winsB ? colorA : winsB > winsA ? colorB : '#94a3b8';
            return (
              <div className="cmp-verdict-card">
                <div className="cmp-verdict-counts">
                  <span style={{ color: colorA }}>{winsA} stats won</span>
                  <span className="cmp-verdict-vs">vs</span>
                  <span style={{ color: colorB }}>{winsB} stats won</span>
                </div>
                {leader ? (
                  <div className="cmp-verdict-winner" style={{ color: leaderColor }}>
                    {leader} edges the comparison
                  </div>
                ) : (
                  <div className="cmp-verdict-winner" style={{ color: '#94a3b8' }}>
                    Too close to call
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {!playerA && !playerB && (
        <div className="cmp-empty">
          Search for two players above to start comparing their stats and AI ratings.
        </div>
      )}
    </div>
  );
}

export default PlayerComparison;
