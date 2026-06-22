import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  Cell, RadialBarChart, RadialBar, PieChart, Pie,
} from 'recharts';
import { matchesAPI, leaguesAPI, favoritesAPI, aiAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import usePageTitle from '../../hooks/usePageTitle';
import { subscribeLiveMatches } from '../../services/socket';
import MatchCard from '../common/MatchCard';
import { isSupportedMatch, SUPPORTED_LEAGUES } from '../../utils/supportedLeagues';
import '../../styles/Home.css';

/* ── Count-up hook ─────────────────────────────────────────────────────── */
function useCountUp(target, duration = 1400, active = false) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active || target === 0) return;
    let start = 0;
    const step = target / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= target) { setCount(target); clearInterval(timer); }
      else setCount(Math.floor(start));
    }, 16);
    return () => clearInterval(timer);
  }, [target, duration, active]);
  return count;
}

/* ── Floating football ─────────────────────────────────────────────────── */
function FloatingBall({ style }) {
  return <div className="hp-float-ball" style={style}>⚽</div>;
}

/* ── Ticker ────────────────────────────────────────────────────────────── */
function ScoreTicker({ matches }) {
  if (!matches.length) return null;
  const items = [...matches, ...matches];
  return (
    <div className="hp-ticker">
      <span className="hp-ticker-label">TODAY</span>
      <div className="hp-ticker-track">
        <div className="hp-ticker-inner" style={{ '--count': matches.length }}>
          {items.map((m, i) => {
            const home = m.teams?.home?.name || m.home_team_name;
            const away = m.teams?.away?.name || m.away_team_name;
            const hs   = m.goals?.home ?? m.home_score ?? '-';
            const as_  = m.goals?.away ?? m.away_score ?? '-';
            const st   = m.fixture?.status?.short || m.status_short || 'NS';
            return (
              <Link key={i} to={`/match/${m.fixture?.id || m.api_id}`} className="hp-ticker-item">
                <span className="hp-ticker-home">{home}</span>
                <span className={`hp-ticker-score ${['1H','2H','HT','LIVE'].includes(st) ? 'hp-ticker-live' : ''}`}>
                  {hs} – {as_}
                </span>
                <span className="hp-ticker-away">{away}</span>
                {['1H','2H','HT'].includes(st) && <span className="hp-ticker-dot" />}
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ── Countdown timer ───────────────────────────────────────────────────── */
function Countdown({ targetDate }) {
  const [diff, setDiff] = useState(0);
  useEffect(() => {
    const calc = () => setDiff(Math.max(0, new Date(targetDate) - Date.now()));
    calc();
    const t = setInterval(calc, 1000);
    return () => clearInterval(t);
  }, [targetDate]);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  if (diff <= 0) return <span className="hp-cd-live">LIVE</span>;
  if (h > 48) {
    const days = Math.ceil(diff / 86400000);
    return <span className="hp-cd">{days}d away</span>;
  }
  return (
    <span className="hp-cd">
      {h > 0 && <><span className="hp-cd-n">{h}</span><span className="hp-cd-u">h</span></>}
      <span className="hp-cd-n">{String(m).padStart(2,'0')}</span><span className="hp-cd-u">m</span>
      {h === 0 && <><span className="hp-cd-n">{String(s).padStart(2,'0')}</span><span className="hp-cd-u">s</span></>}
    </span>
  );
}

/* ── My Team Fast Lane ─────────────────────────────────────────────────── */
function MyTeamLane({ liveMatches }) {
  const [teamData,   setTeamData]   = useState(null);
  const [strength,   setStrength]   = useState(null);
  const [nextMatch,  setNextMatch]  = useState(null);
  const [loading,    setLoading]    = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const favRes = await favoritesAPI.getAll();
        const teams  = (favRes.data.favorites?.teams || []);
        if (!teams.length) { setLoading(false); return; }
        const teamId = teams[0].team_api_id;

        const [strengthRes] = await Promise.allSettled([
          aiAPI.teamStrength(teamId),
        ]);

        const fav = teams[0];
        setTeamData({ id: teamId, name: fav.team_name, logo: fav.team_logo, form: fav.form });

        if (strengthRes.status === 'fulfilled') {
          const raw = strengthRes.value?.data;
          setStrength(raw?.data ?? raw);
        }

        // Check if team is live right now
        const live = liveMatches.find(m =>
          m.teams?.home?.id === teamId || m.teams?.away?.id === teamId
        );
        if (live) {
          setNextMatch({ match: live, isLive: true });
        }
      } catch (e) {
        console.error('MyTeamLane:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [liveMatches]);

  if (loading || !teamData) return null;

  const s = strength?.strength;
  const strengthColor = s >= 75 ? '#10b981' : s >= 55 ? '#60a5fa' : s >= 35 ? '#f59e0b' : '#ef4444';
  const strengthLabel = s >= 75 ? 'Elite' : s >= 55 ? 'Strong' : s >= 35 ? 'Average' : 'Weak';

  return (
    <section className="hp-myteam-lane">
      <div className="hp-myteam-inner">
        <div className="hp-myteam-left">
          <span className="hp-myteam-badge">MY TEAM</span>
          {teamData.logo
            ? <img src={teamData.logo} alt={teamData.name} className="hp-myteam-logo" />
            : <div className="hp-myteam-logo-ph">⚽</div>
          }
          <div>
            <div className="hp-myteam-name">{teamData.name}</div>
            {s != null && (
              <div className="hp-myteam-strength" style={{ color: strengthColor }}>
                ● {strengthLabel} · {s}/100
              </div>
            )}
          </div>
        </div>

        {nextMatch?.isLive ? (
          <div className="hp-myteam-live">
            <span className="hp-live-pip" /> LIVE
            <span className="hp-myteam-score">
              {nextMatch.match.goals?.home ?? '-'} – {nextMatch.match.goals?.away ?? '-'}
            </span>
            <Link to={`/match/${nextMatch.match.fixture?.id}`} className="hp-myteam-btn">Watch Live →</Link>
          </div>
        ) : (
          <div className="hp-myteam-next">
            <span className="hp-myteam-next-label">Next Match</span>
            <span className="hp-myteam-next-info">Check fixtures for upcoming game</span>
          </div>
        )}

        <Link to={`/team/${teamData.id}`} className="hp-myteam-btn hp-myteam-btn-full">
          Team Hub →
        </Link>
      </div>
    </section>
  );
}

/* ── Streak Banner ─────────────────────────────────────────────────────── */
/* ── Today's AI Picks Chart ────────────────────────────────────────────── */
function TodayPicksChart({ matches }) {
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading]         = useState(true);
  const [aiError, setAiError]         = useState(false);

  useEffect(() => {
    const upcomingOrLive = matches.filter(m => {
      const st = m.fixture?.status?.short || m.status_short || 'NS';
      return ['NS','1H','2H','HT','LIVE'].includes(st);
    }).slice(0, 5);

    if (!upcomingOrLive.length) { setLoading(false); return; }

    const withTimeout = (promise, ms = 5000) =>
      Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

    Promise.allSettled(
      upcomingOrLive.map(m => {
        const homeId = m.teams?.home?.id || m.home_team_id;
        const awayId = m.teams?.away?.id || m.away_team_id;
        const leagueId = m.league?.id || m.league_id;
        const matchId  = m.fixture?.id || m.api_id;
        return withTimeout(
          aiAPI.predictMatch(homeId, awayId, leagueId, matchId)
            .then(r => ({ match: m, pred: r.data?.data ?? r.data })),
          6000
        );
      })
    ).then(results => {
      const data = results
        .filter(r => r.status === 'fulfilled' && r.value?.pred?.probabilities !== undefined)
        .map(r => {
          const { match, pred } = r.value;
          const home = match.teams?.home?.name || match.home_team_name || 'Home';
          const away = match.teams?.away?.name || match.away_team_name || 'Away';
          const probs = pred.probabilities || {};
          return {
            name: `${home.split(' ').pop()} vs ${away.split(' ').pop()}`,
            fullHome: home,
            fullAway: away,
            home: Math.round((probs['Home Win'] || 0) * 100),
            draw: Math.round((probs['Draw'] || 0) * 100),
            away: Math.round((probs['Away Win'] || 0) * 100),
            result: pred.predicted_outcome,
            matchId: match.fixture?.id || match.api_id,
          };
        });
      if (data.length === 0) setAiError(true);
      setPredictions(data);
      setLoading(false);
    });
  }, [matches]);

  if (loading) return (
    <div className="hp-chart-placeholder">
      <div className="hp-skel" style={{ height: 180 }} />
    </div>
  );
  if (aiError || !predictions.length) return (
    <div className="hp-chart-placeholder" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 80, color: '#64748b', fontSize: 14 }}>
      AI predictions unavailable — <Link to="/predictions-board" style={{ color: '#60a5fa', marginLeft: 4 }}>view full board</Link>
    </div>
  );

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    const d = predictions.find(p => p.name === label) || {};
    return (
      <div className="hp-chart-tip">
        <div className="hp-chart-tip-title">{d.fullHome} vs {d.fullAway}</div>
        <div style={{ color: '#60a5fa' }}>Home Win: {payload.find(p => p.dataKey === 'home')?.value}%</div>
        <div style={{ color: '#94a3b8' }}>Draw: {payload.find(p => p.dataKey === 'draw')?.value}%</div>
        <div style={{ color: '#f87171' }}>Away Win: {payload.find(p => p.dataKey === 'away')?.value}%</div>
      </div>
    );
  };

  return (
    <div className="hp-chart-wrap">
      <div className="hp-chart-legend">
        <span><span style={{ color:'#60a5fa' }}>■</span> Home Win</span>
        <span><span style={{ color:'#64748b' }}>■</span> Draw</span>
        <span><span style={{ color:'#f87171' }}>■</span> Away Win</span>
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={predictions} layout="vertical" margin={{ left: 10, right: 30, top: 4, bottom: 4 }}>
          <XAxis type="number" domain={[0, 100]} tickFormatter={v => `${v}%`} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 11 }} width={110} axisLine={false} tickLine={false} />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
          <Bar dataKey="home" stackId="a" fill="#2563eb" radius={[4,0,0,4]} />
          <Bar dataKey="draw" stackId="a" fill="#334155" />
          <Bar dataKey="away" stackId="a" fill="#dc2626" radius={[0,4,4,0]} />
        </BarChart>
      </ResponsiveContainer>
      <div className="hp-chart-matches">
        {predictions.map((p, i) => (
          <Link key={i} to={`/match/${p.matchId}`} className="hp-chart-match-pill">
            <span className={`hp-cm-outcome hp-cm-${p.result}`}>
              {p.result === 'home' ? '🏠' : p.result === 'draw' ? '🤝' : '✈️'}
            </span>
            {p.fullHome} vs {p.fullAway}
          </Link>
        ))}
      </div>
    </div>
  );
}

/* ── Goals per League Chart ────────────────────────────────────────────── */
function LeagueGoalsChart({ matches }) {
  if (!matches.length) return null;

  const LEAGUE_NAMES = { 39: 'Premier League', 140: 'La Liga', 78: 'Bundesliga', 135: 'Serie A', 61: 'Ligue 1', 2: 'UCL', 3: 'UEL' };
  const LEAGUE_COLORS = { 39: '#8b5cf6', 140: '#ef4444', 78: '#f59e0b', 135: '#3b82f6', 61: '#1d4ed8', 2: '#06b6d4', 3: '#f97316' };

  const byLeague = {};
  for (const m of matches) {
    const lid = m.league?.id || m.league_id;
    if (!lid) continue;
    if (!byLeague[lid]) byLeague[lid] = { name: LEAGUE_NAMES[lid] || 'Other', matches: 0, goals: 0, color: LEAGUE_COLORS[lid] || '#64748b' };
    byLeague[lid].matches++;
    const hg = m.goals?.home ?? m.home_score ?? 0;
    const ag = m.goals?.away ?? m.away_score ?? 0;
    if (hg !== null && ag !== null) byLeague[lid].goals += Number(hg) + Number(ag);
  }

  const data = Object.values(byLeague).filter(l => l.matches > 0).sort((a,b) => b.matches - a.matches);
  if (!data.length) return null;

  return (
    <ResponsiveContainer width="100%" height={160}>
      <BarChart data={data} margin={{ left: 0, right: 10, top: 4, bottom: 4 }}>
        <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
        <Tooltip
          contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
          labelStyle={{ color: '#f1f5f9', fontWeight: 600 }}
          formatter={(v, n) => [v, n === 'matches' ? 'Matches' : 'Goals']}
          cursor={{ fill: 'rgba(255,255,255,0.04)' }}
        />
        <Bar dataKey="matches" name="Matches" radius={[4,4,0,0]}>
          {data.map((entry, i) => <Cell key={i} fill={entry.color} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ── Main Component ─────────────────────────────────────────────────────── */
const FEATURES = [
  { icon: '🤖', title: 'AI Predictions',   desc: 'XGBoost match predictions with live in-game updates',       link: '/predictions-board',  color: '#2563eb' },
  { icon: '📊', title: 'Power Rankings',   desc: 'Dynamic team strength updated every matchday',              link: '/power-rankings/39',  color: '#7c3aed' },
  { icon: '⚡', title: 'Live Tracking',    desc: 'Real-time scores + win probability as the game unfolds',    link: '/live',               color: '#16a34a' },
  { icon: '⚔️', title: 'Player Compare',  desc: 'Side-by-side stats for any two players in the top leagues', link: '/compare',            color: '#d97706' },
  { icon: '🎯', title: 'Top Scorers',      desc: 'Goals, assists and key stats across all 7 leagues',         link: '/scorers',            color: '#dc2626' },
  { icon: '🗓️', title: 'Match Calendar',  desc: 'Every fixture from every supported league in one place',    link: '/calendar',           color: '#0891b2' },
  { icon: '♟️', title: 'Manager Mode',    desc: 'Lineup builder, rotation advisor and opponent scout',       link: '/manager',            color: '#059669' },
];

const BALLS = [
  { top: '12%',  left: '6%',  animDur: '18s', animDelay: '0s',   size: '1.8rem' },
  { top: '60%',  left: '3%',  animDur: '24s', animDelay: '-6s',  size: '1.2rem' },
  { top: '25%',  right: '5%', animDur: '20s', animDelay: '-3s',  size: '1.4rem' },
  { top: '72%',  right: '7%', animDur: '16s', animDelay: '-9s',  size: '1rem'   },
  { top: '45%',  left: '90%', animDur: '22s', animDelay: '-12s', size: '0.9rem' },
];

export default function Home() {
  const [liveMatches,  setLiveMatches]  = useState([]);
  const [todayMatches, setTodayMatches] = useState([]);
  const [leagues,      setLeagues]      = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [statsVisible, setStatsVisible] = useState(false);
  const [activeLeague, setActiveLeague] = useState(null);
  const [mousePos,     setMousePos]     = useState({ x: 0, y: 0 });
  const heroRef  = useRef(null);
  const statsRef = useRef(null);
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  usePageTitle('Live Scores, AI Predictions & Football Analytics');

  const liveCount   = useCountUp(liveMatches.length,    1000, statsVisible);
  const leagueCount = useCountUp(7,                     1200, statsVisible);
  const matchCount  = useCountUp(todayMatches.length,   1100, statsVisible);

  const onMouseMove = useCallback((e) => {
    if (!heroRef.current) return;
    const rect = heroRef.current.getBoundingClientRect();
    setMousePos({
      x: ((e.clientX - rect.left) / rect.width  - 0.5) * 30,
      y: ((e.clientY - rect.top)  / rect.height - 0.5) * 30,
    });
  }, []);

  useEffect(() => {
    if (!statsRef.current) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setStatsVisible(true); obs.disconnect(); }
    }, { threshold: 0.3 });
    obs.observe(statsRef.current);
    return () => obs.disconnect();
  }, [loading]);

  useEffect(() => {
    const unsub = subscribeLiveMatches((matches) => {
      setLiveMatches((matches || []).filter(isSupportedMatch));
    });
    return unsub;
  }, []);

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const [liveRes, todayRes, leagueRes] = await Promise.all([
        matchesAPI.getLive().catch(() => ({ data: { matches: [] } })),
        matchesAPI.getByDate(today).catch(() => ({ data: { matches: [] } })),
        leaguesAPI.getSupported().catch(() => ({ data: { leagues: [] } })),
      ]);
      const live  = (liveRes.data.matches  || []).filter(isSupportedMatch);
      const today_= (todayRes.data.matches || []).filter(isSupportedMatch);
      setLiveMatches(live);
      setTodayMatches(today_);
      const allLeagues = leagueRes.data.leagues || [];
      setLeagues(SUPPORTED_LEAGUES.map(sl => allLeagues.find(l => l.api_id === sl.id)).filter(Boolean));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const activeSl = SUPPORTED_LEAGUES.find(s => s.id === activeLeague);

  return (
    <div className="home-page">

      {/* ── Ticker ─────────────────────────────────────────────────────── */}
      <ScoreTicker matches={todayMatches} />

      {/* ── Hero ───────────────────────────────────────────────────────── */}
      <section className="hp-hero" ref={heroRef} onMouseMove={onMouseMove}>
        <div className="hp-orb hp-orb-1" style={{ transform: `translate(${mousePos.x * 0.6}px, ${mousePos.y * 0.6}px)` }} />
        <div className="hp-orb hp-orb-2" style={{ transform: `translate(${-mousePos.x * 0.4}px, ${-mousePos.y * 0.4}px)` }} />
        <div className="hp-orb hp-orb-3" style={{ transform: `translate(${mousePos.x * 0.3}px, ${mousePos.y * 0.3}px)` }} />
        {BALLS.map((b, i) => <FloatingBall key={i} style={b} />)}

        <div className="hp-hero-inner">
          {liveMatches.length > 0 ? (
            <div className="hp-badge hp-badge-live" onClick={() => navigate('/live')}>
              <span className="hp-live-dot" />
              {liveMatches.length} match{liveMatches.length > 1 ? 'es' : ''} live right now
            </div>
          ) : (
            <div className="hp-badge">⚡ Powered by XGBoost AI</div>
          )}

          <h1 className="hp-title">
            Football Predictions<br />
            <span className="hp-grad">Like Never Before</span>
          </h1>

          <p className="hp-sub">
            Live scores · AI predictions · Power rankings · Deep stats —
            everything a football analyst needs, all in one place.
          </p>

          <div className="hp-hero-ctas">
            <Link to="/predictions-board" className="hp-cta-main">🤖 AI Predictions</Link>
            <Link to="/live"              className="hp-cta-sec">⚡ Live Now</Link>
            <Link to="/power-rankings/39" className="hp-cta-ghost">📊 Rankings</Link>
          </div>
        </div>
      </section>

      {/* ── Animated Stats Bar ─────────────────────────────────────────── */}
      <div className="hp-stats-bar" ref={statsRef}>
        <div className="hp-stat">
          <span className="hp-stat-n" style={{ color: '#22c55e' }}>{liveCount > 0 ? liveCount : '–'}</span>
          <span className="hp-stat-l">Live Matches</span>
        </div>
        <div className="hp-stat-div" />
        <div className="hp-stat">
          <span className="hp-stat-n" style={{ color: '#60a5fa' }}>{leagueCount}</span>
          <span className="hp-stat-l">Top Leagues</span>
        </div>
        <div className="hp-stat-div" />
        <div className="hp-stat">
          <span className="hp-stat-n" style={{ color: '#a78bfa' }}>{matchCount}</span>
          <span className="hp-stat-l">Matches Today</span>
        </div>
        <div className="hp-stat-div" />
        <div className="hp-stat">
          <span className="hp-stat-n" style={{ color: '#fb923c' }}>AI</span>
          <span className="hp-stat-l">Predictions Engine</span>
        </div>
      </div>

      <div className="hp-body">

        {/* ── My Team Fast Lane (logged-in users) ──────────────────────── */}
        {isAuthenticated && <MyTeamLane liveMatches={liveMatches} />}

        {/* ── League Tabs ──────────────────────────────────────────────── */}
        <section className="hp-section">
          <div className="hp-sec-head">
            <h2 className="hp-sec-title">Top Leagues</h2>
            <Link to="/leagues" className="hp-sec-link">All Leagues →</Link>
          </div>
          <div className="hp-league-tabs">
            {SUPPORTED_LEAGUES.map(sl => {
              const db     = leagues.find(l => l.api_id === sl.id);
              const active = activeLeague === sl.id;
              return (
                <button
                  key={sl.id}
                  className={`hp-ltab ${active ? 'hp-ltab-active' : ''}`}
                  style={{ '--acc': sl.accentColor }}
                  onClick={() => setActiveLeague(active ? null : sl.id)}
                >
                  {db?.logo_url
                    ? <img src={db.logo_url} alt={sl.name} className="hp-ltab-logo" />
                    : <span>{sl.flag}</span>
                  }
                  <span className="hp-ltab-name">{sl.shortName}</span>
                </button>
              );
            })}
          </div>
          {activeSl && (
            <div className="hp-league-panel" style={{ '--acc': activeSl.accentColor }}>
              <div className="hp-lp-header">
                {leagues.find(l => l.api_id === activeSl.id)?.logo_url && (
                  <img src={leagues.find(l => l.api_id === activeSl.id).logo_url} alt={activeSl.name} className="hp-lp-logo" />
                )}
                <div>
                  <div className="hp-lp-name">{activeSl.name}</div>
                  <div className="hp-lp-country">{activeSl.flag} {activeSl.country}</div>
                </div>
              </div>
              <div className="hp-lp-actions">
                <Link to={`/standings/${activeSl.id}`}              className="hp-lp-btn">📋 Standings</Link>
                <Link to={`/predictions-board?league=${activeSl.id}`} className="hp-lp-btn">🤖 AI Picks</Link>
                <Link to={`/power-rankings/${activeSl.id}`}         className="hp-lp-btn">📊 Rankings</Link>
                <Link to={`/league/${activeSl.id}`}                 className="hp-lp-btn hp-lp-btn-accent">View League →</Link>
              </div>
            </div>
          )}
        </section>

        {/* ── Today's AI Picks + Quick Predict ─────────────────────────── */}
        {todayMatches.length > 0 && (
          <section className="hp-section">
            <div className="hp-twin-grid">

              {/* AI Predictions Chart */}
              <div className="hp-panel">
                <div className="hp-panel-head">
                  <span className="hp-panel-icon">🤖</span>
                  <h2 className="hp-panel-title">Today's AI Picks</h2>
                  <Link to="/predictions-board" className="hp-sec-link">All Picks →</Link>
                </div>
                <TodayPicksChart matches={todayMatches} />
              </div>

              {/* League distribution chart */}
              <div className="hp-panel">
                <div className="hp-panel-head">
                  <span className="hp-panel-icon">🏟️</span>
                  <h2 className="hp-panel-title">Today by League</h2>
                  <Link to="/calendar" className="hp-sec-link">Calendar →</Link>
                </div>
                <LeagueGoalsChart matches={todayMatches} />
              </div>

            </div>
          </section>
        )}

        {/* ── Live Now ─────────────────────────────────────────────────── */}
        {liveMatches.length > 0 && (
          <section className="hp-section">
            <div className="hp-sec-head">
              <h2 className="hp-sec-title"><span className="hp-live-pip" /> Live Now</h2>
              <Link to="/live" className="hp-sec-link">View All →</Link>
            </div>
            <div className="hp-mgrid">
              {liveMatches.slice(0, 6).map((m, i) => (
                <MatchCard key={m.fixture?.id || i} match={m} />
              ))}
            </div>
          </section>
        )}

        {/* ── Today's Matches ───────────────────────────────────────────── */}
        <section className="hp-section">
          <div className="hp-sec-head">
            <h2 className="hp-sec-title">Today's Matches</h2>
            <Link to="/calendar" className="hp-sec-link">Calendar →</Link>
          </div>
          {loading ? (
            <div className="hp-skel-grid">{[...Array(6)].map((_, i) => <div key={i} className="hp-skel" />)}</div>
          ) : todayMatches.length > 0 ? (
            <div className="hp-mgrid">
              {todayMatches.slice(0, 12).map((m, i) => (
                <MatchCard key={m.fixture?.id || i} match={m} />
              ))}
            </div>
          ) : (
            <div className="hp-empty">
              <span className="hp-empty-icon">📅</span>
              <p>No matches today — check the calendar for upcoming fixtures</p>
              <Link to="/calendar" className="hp-cta-ghost" style={{ marginTop: 14 }}>Open Calendar</Link>
            </div>
          )}
        </section>

        {/* ── Feature Cards ─────────────────────────────────────────────── */}
        <section className="hp-section">
          <h2 className="hp-sec-title" style={{ marginBottom: 20 }}>Explore the Platform</h2>
          <div className="hp-feat-grid">
            {FEATURES.map((f, i) => (
              <Link
                key={i}
                to={f.link}
                className="hp-feat-card"
                style={{ '--fc': f.color, animationDelay: `${i * 0.06}s` }}
              >
                <div className="hp-feat-glow" />
                <div className="hp-feat-icon">{f.icon}</div>
                <div className="hp-feat-title">{f.title}</div>
                <div className="hp-feat-desc">{f.desc}</div>
                <div className="hp-feat-arrow">→</div>
              </Link>
            ))}
          </div>
        </section>

        {/* ── CTA Banner ────────────────────────────────────────────────── */}
        {!isAuthenticated && (
          <section className="hp-cta-section">
            <div className="hp-cta-balls">
              {['⚽','🏆','⚡','🎯','📊'].map((e, i) => (
                <span key={i} className="hp-cta-ball" style={{ animationDelay: `${i * 0.4}s` }}>{e}</span>
              ))}
            </div>
            <h2 className="hp-cta-h">Start tracking your predictions today</h2>
            <p className="hp-cta-p">
              Save favourite teams · get goal alerts · follow AI match predictions · read the latest news
            </p>
            <div className="hp-cta-row">
              <Link to="/register" className="hp-cta-main">Create Free Account</Link>
              <Link to="/login"    className="hp-cta-ghost">Sign In</Link>
            </div>
          </section>
        )}

      </div>
    </div>
  );
}
