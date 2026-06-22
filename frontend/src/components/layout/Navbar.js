import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { notificationsAPI, teamsAPI, playersAPI, aiAPI } from '../../services/api';
import { subscribeNotifications } from '../../services/socket';
import { FaBars, FaTimes, FaBell, FaUser, FaStar, FaFutbol, FaChessKnight,
         FaBullseye, FaChartBar, FaRobot, FaCalendarAlt, FaSearch, FaCrown, FaNewspaper } from 'react-icons/fa';
import '../../styles/Navbar.css';

/* ── Global Search ────────────────────────────────────────────────────── */
function GlobalSearch() {
  const [query, setQuery]     = useState('');
  const [results, setResults] = useState({ teams: [], players: [] });
  const [open, setOpen]       = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef  = useRef(null);
  const wrapRef   = useRef(null);
  const timerRef  = useRef(null);
  const navigate  = useNavigate();

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const search = useCallback(async (q) => {
    if (q.trim().length < 2) { setResults({ teams: [], players: [] }); setOpen(false); return; }
    setLoading(true);
    try {
      const [teamRes, playerRes] = await Promise.all([
        teamsAPI.search(q).catch(() => ({ data: { teams: [] } })),
        playersAPI.search(q).catch(() => ({ data: { players: [] } })),
      ]);
      const teams   = (teamRes.data.teams   || []).slice(0, 5);
      const players = (playerRes.data.players || []).slice(0, 5);
      setResults({ teams, players });
      setOpen(teams.length > 0 || players.length > 0);
    } catch (_) {}
    finally { setLoading(false); }
  }, []);

  const handleChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => search(val), 320);
  };

  const go = (path) => {
    setQuery('');
    setOpen(false);
    navigate(path);
  };

  return (
    <div className="gs-wrap" ref={wrapRef}>
      <div className="gs-input-row">
        <FaSearch className="gs-icon" />
        <input
          ref={inputRef}
          className="gs-input"
          type="text"
          placeholder="Search teams or players…"
          value={query}
          onChange={handleChange}
          onFocus={() => query.trim().length >= 2 && setOpen(true)}
        />
        {loading && <div className="gs-spin" />}
        {query && <button className="gs-clear" onClick={() => { setQuery(''); setOpen(false); }}>✕</button>}
      </div>

      {open && (
        <div className="gs-dropdown">
          {results.teams.length > 0 && (
            <div className="gs-group">
              <div className="gs-group-label">Teams</div>
              {results.teams.map((t, i) => (
                <button key={i} className="gs-item" onClick={() => go(`/team/${t.api_id || t.id}`)}>
                  {t.logo_url && <img src={t.logo_url} alt="" className="gs-item-logo" />}
                  <span className="gs-item-name">{t.name}</span>
                </button>
              ))}
            </div>
          )}
          {results.players.length > 0 && (
            <div className="gs-group">
              <div className="gs-group-label">Players</div>
              {results.players.map((p, i) => {
                const pl = p.player || p;
                const playerId = pl.api_id || pl.id;
                return (
                  <button key={i} className="gs-item" onClick={() => go(`/player/${playerId}`)}>
                    {(pl.photo || pl.photo_url) && <img src={pl.photo || pl.photo_url} alt="" className="gs-item-logo gs-item-player" />}
                    <div className="gs-item-info">
                      <span className="gs-item-name">{pl.name}</span>
                      {(p.statistics?.[0]?.team?.name || pl.team_name) && (
                        <span className="gs-item-sub">{p.statistics?.[0]?.team?.name || pl.team_name}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {results.teams.length === 0 && results.players.length === 0 && !loading && (
            <div className="gs-empty">No results for "{query}"</div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── AI Accuracy Pill ─────────────────────────────────────────────────── */
function AccuracyPill() {
  const [pct, setPct] = useState(null);

  useEffect(() => {
    // Cache in localStorage with 1-hour TTL to avoid hitting the API on every page
    const CACHE_KEY = 'ai_accuracy_cache_v3';
    const cached = (() => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } })();
    if (cached && Date.now() - cached.ts < 300000) { // 5-min TTL — accuracy updates after each resolved match
      setPct(cached.pct);
      return;
    }
    aiAPI.predictionAccuracy()
      .then(r => {
        const val = parseFloat((r.data?.data ?? r.data)?.overall?.accuracy_pct) || null;
        setPct(val);
        if (val !== null) {
          localStorage.setItem('ai_accuracy_cache_v3', JSON.stringify({ pct: val, ts: Date.now() }));
        }
      })
      .catch(() => {});
  }, []);

  if (pct === null) return null;

  const color = pct >= 55 ? '#10b981' : pct >= 45 ? '#f59e0b' : '#ef4444';
  const label = pct >= 55 ? 'Strong' : pct >= 45 ? 'Good' : 'Learning';

  return (
    <Link to="/accuracy" className="acc-pill" title={`AI model accuracy: ${pct}% — click for full breakdown`}>
      <span className="acc-pill-dot" style={{ background: color }} />
      <span className="acc-pill-val" style={{ color }}>AI {pct}%</span>
      <span className="acc-pill-label">{label}</span>
    </Link>
  );
}

/* ── Navbar ───────────────────────────────────────────────────────────── */
function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { isDark, toggle } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const navigate  = useNavigate();
  const location  = useLocation();

  useEffect(() => {
    if (!isAuthenticated) { setUnreadCount(0); return; }
    notificationsAPI.getAll(1)
      .then(res => setUnreadCount(res.data.pagination?.unread || 0))
      .catch(() => {});
    const unsub = subscribeNotifications(() => setUnreadCount(prev => prev + 1));
    return unsub;
  }, [isAuthenticated]);

  useEffect(() => {
    if (location.pathname === '/notifications') setUnreadCount(0);
  }, [location.pathname]);

  const handleLogout = () => { logout(); navigate('/login'); };

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <Link to="/" className="navbar-logo">
          <img src="/logo.png" alt="NexGoal" className="navbar-logo-img" />
          <span>NexGoal</span>
        </Link>

        <GlobalSearch />
        <AccuracyPill />

        <button
          className="theme-toggle"
          onClick={toggle}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle theme"
        >
          {isDark ? '☀️' : '🌙'}
        </button>

        <button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <FaTimes /> : <FaBars />}
        </button>

        <ul className={`nav-menu ${menuOpen ? 'active' : ''}`}>
          <li><Link to="/live"     onClick={() => setMenuOpen(false)}>Live</Link></li>
          <li><Link to="/news"     onClick={() => setMenuOpen(false)}><FaNewspaper /> News</Link></li>
          <li><Link to="/calendar" onClick={() => setMenuOpen(false)}><FaCalendarAlt /> Calendar</Link></li>
          <li><Link to="/leagues"  onClick={() => setMenuOpen(false)}>Leagues</Link></li>
          <li><Link to="/compare"  onClick={() => setMenuOpen(false)}>Compare</Link></li>
          <li><Link to="/scorers"  onClick={() => setMenuOpen(false)}>⚽ Scorers</Link></li>
          <li><Link to="/predictions-board" onClick={() => setMenuOpen(false)}><FaRobot /> AI Picks</Link></li>
          <li><Link to="/accuracy" onClick={() => setMenuOpen(false)}><FaBullseye /> Accuracy</Link></li>
          <li><Link to="/ai-performance" onClick={() => setMenuOpen(false)}><FaChartBar /> AI Performance</Link></li>
          <li><Link to="/power-rankings/39" onClick={() => setMenuOpen(false)}><FaChartBar /> Rankings</Link></li>
          <li><Link to="/pricing" onClick={() => setMenuOpen(false)}><FaCrown /> Plans</Link></li>

          {isAuthenticated ? (
            <>
              <li><Link to="/manager"   onClick={() => setMenuOpen(false)}><FaChessKnight /> Manager</Link></li>
              <li><Link to="/favorites" onClick={() => setMenuOpen(false)}><FaStar /> Favorites</Link></li>
              <li>
                <Link to="/notifications" onClick={() => setMenuOpen(false)} className="notif-link">
                  <FaBell />
                  {unreadCount > 0 && <span className="notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
                </Link>
              </li>
              {isAdmin && (
                <>
                  <li><Link to="/admin" onClick={() => setMenuOpen(false)}>Admin</Link></li>
                  <li><Link to="/admin/ai-metrics" onClick={() => setMenuOpen(false)}><FaRobot /> AI Metrics</Link></li>
                </>
              )}
              <li className="nav-user">
                <Link to="/profile" onClick={() => setMenuOpen(false)}>
                  <FaUser /> {user?.full_name}
                </Link>
              </li>
              <li><button className="btn-logout" onClick={handleLogout}>Logout</button></li>
            </>
          ) : (
            <>
              <li><Link to="/login"    onClick={() => setMenuOpen(false)}>Login</Link></li>
              <li><Link to="/register" className="btn-register" onClick={() => setMenuOpen(false)}>Register</Link></li>
            </>
          )}
        </ul>
      </div>
    </nav>
  );
}

export default Navbar;
