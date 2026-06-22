import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { teamsAPI, playersAPI, aiAPI, matchesAPI } from '../../services/api';
import '../../styles/TeamDetail.css';
import '../../styles/AIPrediction.css';

const SQUAD_BAND_COLOR = {
  High: '#ea580c', Moderate: '#d97706', Low: '#16a34a', Rested: '#0891b2',
};

// Position impact on team strength (points deducted per injured player)
const POS_IMPACT = { Goalkeeper: 13, Defender: 7, Midfielder: 8, Attacker: 10 };

function classifyDNA(sub) {
  if (!sub) return null;
  const { attacking = 50, defensive = 50, form = 50, consistency = 50 } = sub;
  if (attacking >= 70 && form >= 65)
    return { label: 'High-Intensity Press', desc: 'Relentless pressing, high tempo, dominates through energy.', color: '#ef4444', icon: '🔥' };
  if (attacking >= 65 && defensive < 52)
    return { label: 'Attack-Minded', desc: 'Built to score — an expansive style that prioritises going forward.', color: '#f97316', icon: '⚡' };
  if (defensive >= 70 && attacking < 52)
    return { label: 'Defensive Fortress', desc: 'Low block, hard to break down, wins through organisation.', color: '#3b82f6', icon: '🛡️' };
  if (defensive >= 60 && attacking >= 60)
    return { label: 'Balanced & Clinical', desc: 'Disciplined in both phases — solid defensively and precise in attack.', color: '#22c55e', icon: '⚖️' };
  if (form >= 70 && consistency >= 65)
    return { label: 'In-Form Contenders', desc: 'Currently peaking — riding momentum with consistent performances.', color: '#a855f7', icon: '📈' };
  return { label: 'Transition Focused', desc: 'Dangerous on the break — soaks pressure and strikes on the counter.', color: '#64748b', icon: '🔄' };
}

// ── Season Timeline ────────────────────────────────────────────────────────────
function SeasonTimeline({ recent }) {
  if (!recent || recent.length === 0) return null;
  const reversed = [...recent].reverse(); // oldest → newest
  return (
    <div className="season-timeline-section">
      <h2>Season Form Timeline</h2>
      <div className="season-timeline">
        {reversed.map((f, i) => (
          <div key={i} className={`tl-node tl-${f.result?.toLowerCase()}`}>
            <div className="tl-dot-wrap">
              {i > 0 && <div className="tl-line" />}
              <div className="tl-dot">{f.result}</div>
            </div>
            <div className="tl-info">
              {f.opponent?.logo && <img src={f.opponent.logo} alt="" className="tl-opp-logo" />}
              <span className="tl-score">{f.scored}–{f.conceded}</span>
              <span className="tl-venue">{f.isHome ? 'H' : 'A'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── What-If Injury Simulator ───────────────────────────────────────────────────
function InjurySimulator({ players, baseStrength, teamId }) {
  const storageKey = `injury_sim_${teamId}`;
  const [injured, setInjured] = useState(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch { return new Set(); }
  });

  const simulatedStrength = useMemo(() => {
    if (baseStrength == null) return null;
    let penalty = 0;
    injured.forEach(pid => {
      const item = players.find(p => (p.player || p).id === pid);
      const pos  = (item?.player || item)?.position || 'Midfielder';
      penalty += POS_IMPACT[pos] ?? 8;
    });
    return Math.max(20, baseStrength - penalty);
  }, [injured, players, baseStrength]);

  const toggle = (pid) => {
    setInjured(prev => {
      const next = new Set(prev);
      next.has(pid) ? next.delete(pid) : next.add(pid);
      try { sessionStorage.setItem(storageKey, JSON.stringify([...next])); } catch {}
      return next;
    });
  };

  const strengthColor = simulatedStrength >= 70 ? '#22c55e' : simulatedStrength >= 50 ? '#f59e0b' : '#ef4444';

  return (
    <div className="injury-sim-section">
      <h2>What-If Injury Simulator</h2>
      <p className="injury-sim-desc">Toggle players as unavailable to see the impact on team strength.</p>
      {baseStrength != null && (
        <div className="injury-strength-display">
          <div className="iscore-block">
            <span className="iscore-label">Base Strength</span>
            <span className="iscore-val" style={{ color: '#60a5fa' }}>{baseStrength}</span>
          </div>
          {injured.size > 0 && (
            <>
              <div className="iscore-arrow">→</div>
              <div className="iscore-block">
                <span className="iscore-label">Simulated</span>
                <span className="iscore-val" style={{ color: strengthColor }}>{simulatedStrength}</span>
              </div>
              <div className="iscore-diff" style={{ color: '#ef4444' }}>
                −{baseStrength - simulatedStrength} pts
              </div>
            </>
          )}
          {injured.size === 0 && (
            <span className="iscore-hint">Click a player below to mark as injured</span>
          )}
        </div>
      )}
      <div className="injury-sim-grid">
        {players.map((item, i) => {
          const player = item.player || item;
          const isInjured = injured.has(player.id);
          return (
            <button
              key={i}
              className={`injury-player-btn${isInjured ? ' injured' : ''}`}
              onClick={() => toggle(player.id)}
              title={player.position}
            >
              <img src={player.photo} alt="" className="injury-player-photo" />
              <span className="injury-player-name">{player.name}</span>
              <span className="injury-pos-tag">{(player.position || 'MF').slice(0, 3).toUpperCase()}</span>
              {isInjured && <span className="injury-icon">🚑</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Live Match Banner ──────────────────────────────────────────────────────────
const LIVE_STATUSES = ['1H', '2H', 'HT', 'ET', 'P', 'BT', 'INT', 'LIVE'];

function LiveMatchBanner({ teamId }) {
  const [liveMatch, setLiveMatch]   = useState(null);
  const [checked,   setChecked]     = useState(false);

  useEffect(() => {
    matchesAPI.getLive()
      .then(r => {
        const tid = parseInt(teamId);
        const found = (r.data?.matches || []).find(m =>
          m.teams?.home?.id === tid || m.teams?.away?.id === tid
        );
        setLiveMatch(found || null);
      })
      .catch(() => {})
      .finally(() => setChecked(true));
  }, [teamId]);

  if (!checked || !liveMatch) return null;

  const home     = liveMatch.teams?.home;
  const away     = liveMatch.teams?.away;
  const elapsed  = liveMatch.fixture?.status?.elapsed;
  const statusSh = liveMatch.fixture?.status?.short;
  const gH       = liveMatch.goals?.home ?? '–';
  const gA       = liveMatch.goals?.away ?? '–';
  const statusTxt = statusSh === 'HT' ? 'HT' : elapsed ? `${elapsed}'` : 'LIVE';

  return (
    <Link to={`/match/${liveMatch.fixture?.id}`} className="live-match-banner">
      <span className="lmb-live-pill">LIVE</span>
      <div className="lmb-team">
        {home?.logo && <img src={home.logo} alt="" className="lmb-logo" />}
        <span className="lmb-name">{home?.name}</span>
      </div>
      <div className="lmb-score-block">
        <span className="lmb-score">{gH} – {gA}</span>
        <span className="lmb-elapsed">{statusTxt}</span>
      </div>
      <div className="lmb-team">
        {away?.logo && <img src={away.logo} alt="" className="lmb-logo" />}
        <span className="lmb-name">{away?.name}</span>
      </div>
      <span className="lmb-arrow">→ Watch Live</span>
    </Link>
  );
}

// ── Next Match Banner ──────────────────────────────────────────────────────────
function NextMatchBanner({ teamId, upcoming }) {
  if (!upcoming?.length) return null;
  const next = upcoming[0];
  const date = new Date(next.date);
  const now  = Date.now();
  const diffMs   = date - now;
  const diffMins = Math.round(diffMs / 60000);
  const diffHrs  = Math.round(diffMs / 3600000);
  const diffDays = Math.ceil(diffMs / 86400000);

  // Only show if match is within 24 hours
  if (diffDays > 1 || diffMs < 0) return null;

  let timeLabel;
  if (diffMins <= 0)       timeLabel = 'Starting now';
  else if (diffMins < 60)  timeLabel = `Kicks off in ${diffMins} min`;
  else if (diffHrs < 24)   timeLabel = `Today at ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  else                     timeLabel = 'Tomorrow';

  return (
    <div className="next-match-banner">
      <span className="nmb-badge">Next Match</span>
      <div className="nmb-team">
        {next.opponent?.logo && <img src={next.opponent.logo} alt="" className="nmb-logo" />}
        <span className="nmb-name">{next.isHome ? 'vs' : '@'} {next.opponent?.name}</span>
      </div>
      <span className="nmb-time">{timeLabel}</span>
      {next.league?.round && <span className="nmb-round">{next.league.round}</span>}
    </div>
  );
}

function TeamDetail() {
  const { id } = useParams();
  const [team, setTeam] = useState(null);
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [teamStrength, setTeamStrength] = useState(null);
  const [squadFitness, setSquadFitness] = useState(null);
  const [fixtures,     setFixtures]     = useState(null);

  useEffect(() => { loadTeamData(); }, [id]);

  const loadTeamData = async () => {
    try {
      const [teamRes, playersRes] = await Promise.all([
        teamsAPI.getById(id),
        playersAPI.getByTeam(id).catch(() => ({ data: { players: [] } })),
      ]);
      setTeam(teamRes.data.team);
      setPlayers(playersRes.data.players || []);
      // AI panels + fixtures (non-blocking)
      aiAPI.teamStrength(id).then(r => setTeamStrength(r.data?.data ?? r.data)).catch(() => {});
      aiAPI.squadFitness(id).then(r => setSquadFitness(r.data?.data ?? r.data)).catch(() => {});
      teamsAPI.getFixtures(id).then(r => setFixtures(r.data)).catch(() => {});
    } catch (error) {
      console.error('Failed to load team:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="loading">Loading team details...</div>;
  if (!team) return <div className="error">Team not found.</div>;

  const teamInfo = team.team || team;
  const venue = team.venue;
  const dna = classifyDNA(teamStrength?.sub_scores);

  return (
    <div className="team-detail">
      <div className="team-header">
        <img src={teamInfo.logo} alt="" className="team-logo-xl" />
        <div>
          <h1>{teamInfo.name}</h1>
          {venue && <p>{venue.name} - {venue.city} (Capacity: {venue.capacity?.toLocaleString()})</p>}
          {teamInfo.founded && <p>Founded: {teamInfo.founded}</p>}
        </div>
      </div>

      {/* Live / Next Match Status */}
      <LiveMatchBanner teamId={id} />
      <NextMatchBanner teamId={id} upcoming={fixtures?.upcoming} />

      {/* Club DNA */}
      {dna && (
        <div className="club-dna-card" style={{ borderColor: dna.color }}>
          <div className="dna-icon">{dna.icon}</div>
          <div className="dna-content">
            <span className="dna-label" style={{ color: dna.color }}>Club DNA</span>
            <span className="dna-style">{dna.label}</span>
            <span className="dna-desc">{dna.desc}</span>
          </div>
        </div>
      )}

      {/* AI panels row */}
      <div className="team-ai-row">
        {/* Team Strength */}
        {teamStrength && (
          <div className="ai-strength-panel">
            <h3>AI Team Strength</h3>
            <div className="strength-overview">
              <div className="strength-score">
                <span className="score-number">{teamStrength.overall_strength}</span>
                <span className="score-label">/ 100</span>
                <span className={`strength-band band-${teamStrength.band?.toLowerCase()}`}>
                  {teamStrength.band}
                </span>
              </div>
              <div className="strength-breakdown">
                {Object.entries(teamStrength.sub_scores || {}).map(([key, val]) => (
                  <div key={key} className="sub-score-row">
                    <span className="sub-label">{key.charAt(0).toUpperCase() + key.slice(1)}</span>
                    <div className="sub-bar-track">
                      <div className="sub-bar-fill" style={{ width: `${val}%` }} />
                    </div>
                    <span className="sub-value">{val}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Squad Fitness */}
        {squadFitness && (
          <div className="ai-squad-fitness-panel">
            <h3>Squad Load</h3>
            {(() => {
              const sf = squadFitness.squad_fatigue;
              const color = SQUAD_BAND_COLOR[sf.band] || '#94a3b8';
              return (
                <>
                  <div className="sqf-overview">
                    <div className="sqf-score-block">
                      <span className="sqf-number" style={{ color }}>{sf.score}</span>
                      <span className="sqf-denom">/100</span>
                    </div>
                    <span className="sqf-band-badge" style={{ background: color }}>
                      {sf.band} Load
                    </span>
                  </div>
                  <div className="sqf-bar-track">
                    <div className="sqf-bar-fill" style={{ width: `${sf.score}%`, background: color }} />
                  </div>
                  <div className="sqf-stats-row">
                    <div className="sqf-stat">
                      <strong>{sf.recent_14d}</strong>
                      <span>Last 14 days</span>
                    </div>
                    <div className="sqf-stat">
                      <strong>{sf.recent_30d}</strong>
                      <span>Last 30 days</span>
                    </div>
                    <div className="sqf-stat">
                      <strong>{sf.total_played}</strong>
                      <span>This season</span>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Season Timeline */}
      {fixtures?.recent?.length > 0 && (
        <SeasonTimeline recent={fixtures.recent} />
      )}

      {/* Fixtures section */}
      {fixtures && (fixtures.upcoming?.length > 0 || fixtures.recent?.length > 0) && (
        <div className="fixtures-section">

          {/* Upcoming fixtures */}
          {fixtures.upcoming?.length > 0 && (
            <>
              <h2>Upcoming Fixtures</h2>
              <div className="fixtures-list">
                {fixtures.upcoming.map((f, i) => {
                  const diffClass = f.difficulty === 'hard' ? 'diff-hard'
                    : f.difficulty === 'medium' ? 'diff-medium'
                    : f.difficulty === 'easy'   ? 'diff-easy'
                    : 'diff-unknown';
                  const diffLabel = f.difficulty === 'hard' ? 'Hard'
                    : f.difficulty === 'medium' ? 'Medium'
                    : f.difficulty === 'easy'   ? 'Easy'
                    : 'TBD';
                  const date = new Date(f.date);
                  const daysAway = Math.ceil((date - Date.now()) / 86400000);
                  return (
                    <div key={i} className={`fixture-card ${diffClass}`}>
                      <div className="fixture-card-left">
                        <span className={`diff-badge ${diffClass}`}>{diffLabel}</span>
                        {f.opponentRank && (
                          <span className="opp-rank">#{f.opponentRank} / {f.leagueSize}</span>
                        )}
                      </div>
                      <div className="fixture-card-center">
                        <div className="fixture-opponent">
                          {f.opponent.logo && (
                            <img src={f.opponent.logo} alt="" className="fixture-opp-logo" />
                          )}
                          <span className="fixture-opp-name">{f.opponent.name}</span>
                        </div>
                        <div className="fixture-meta">
                          <span className={`fixture-venue ${f.isHome ? 'home' : 'away'}`}>
                            {f.isHome ? 'HOME' : 'AWAY'}
                          </span>
                          <span className="fixture-date">
                            {date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                          </span>
                          {f.league?.round && (
                            <span className="fixture-round">{f.league.round}</span>
                          )}
                        </div>
                      </div>
                      <div className="fixture-card-right">
                        <span className="fixture-days">
                          {daysAway <= 0 ? 'Today' : daysAway === 1 ? 'Tomorrow' : `${daysAway}d`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Recent results */}
          {fixtures.recent?.length > 0 && (
            <>
              <h2 style={{ marginTop: 28 }}>Recent Results</h2>
              <div className="fixtures-list">
                {fixtures.recent.map((f, i) => (
                  <div key={i} className={`fixture-card result-${f.result?.toLowerCase()}`}>
                    <div className="fixture-card-left">
                      <span className={`result-badge res-${f.result?.toLowerCase()}`}>{f.result}</span>
                    </div>
                    <div className="fixture-card-center">
                      <div className="fixture-opponent">
                        {f.opponent.logo && (
                          <img src={f.opponent.logo} alt="" className="fixture-opp-logo" />
                        )}
                        <span className="fixture-opp-name">{f.opponent.name}</span>
                      </div>
                      <div className="fixture-meta">
                        <span className={`fixture-venue ${f.isHome ? 'home' : 'away'}`}>
                          {f.isHome ? 'HOME' : 'AWAY'}
                        </span>
                        <span className="fixture-date">
                          {new Date(f.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                        </span>
                      </div>
                    </div>
                    <div className="fixture-card-right">
                      <span className="fixture-score">
                        {f.scored} – {f.conceded}
                      </span>
                      {f.opponent?.id && (
                        <Link
                          to={`/h2h/${id}/${f.opponent.id}`}
                          className="fixture-h2h-link"
                          onClick={e => e.stopPropagation()}
                          title="Head to Head history"
                        >
                          H2H
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* What-If Injury Simulator */}
      {players.length > 0 && (
        <InjurySimulator
          players={players}
          baseStrength={teamStrength?.overall_strength ?? null}
          teamId={id}
        />
      )}

      <h2>Squad</h2>
      <div className="players-grid">
        {players.map((item, index) => {
          const player = item.player || item;
          return (
            <Link to={`/player/${player.id}`} key={index} className="player-card">
              <img src={player.photo} alt="" className="player-photo" />
              <div className="player-details">
                <span className="player-name">{player.name}</span>
                <span className="player-position">{player.position || item.statistics?.[0]?.games?.position}</span>
                <span className="player-age">Age: {player.age}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default TeamDetail;
