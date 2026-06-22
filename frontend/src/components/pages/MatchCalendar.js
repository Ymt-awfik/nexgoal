import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { matchesAPI } from '../../services/api';
import { isSupportedMatch } from '../../utils/supportedLeagues';
import '../../styles/MatchCalendar.css';

// ── Date helpers ──────────────────────────────────────────────────────────────

function toYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function isSameDay(a, b) {
  return toYMD(a) === toYMD(b);
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function formatDayStrip(date, today) {
  if (isSameDay(date, today)) return 'Today';
  if (isSameDay(date, addDays(today, -1))) return 'Yesterday';
  if (isSameDay(date, addDays(today, 1))) return 'Tomorrow';
  return `${DAY_LABELS[date.getDay()]} ${date.getDate()} ${MONTH_LABELS[date.getMonth()]}`;
}

function formatMatchTime(dateStr) {
  if (!dateStr) return 'TBD';
  const d = new Date(dateStr);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

// ── Status helpers ────────────────────────────────────────────────────────────

const LIVE_STATUSES  = ['1H', '2H', 'HT', 'ET', 'P', 'BT', 'INT', 'LIVE'];
const DONE_STATUSES  = ['FT', 'AET', 'PEN'];

function statusLabel(match) {
  const s = match.fixture?.status?.short;
  if (!s) return null;
  if (LIVE_STATUSES.includes(s)) {
    const elapsed = match.fixture?.status?.elapsed;
    return { text: elapsed ? `${elapsed}'` : 'LIVE', type: 'live' };
  }
  if (s === 'HT') return { text: 'HT', type: 'live' };
  if (DONE_STATUSES.includes(s)) return { text: 'FT', type: 'ft' };
  if (s === 'NS') return { text: formatMatchTime(match.fixture?.date), type: 'ns' };
  if (s === 'TBD') return { text: 'TBD', type: 'ns' };
  if (s === 'PST') return { text: 'PST', type: 'ns' };
  if (s === 'CANC') return { text: 'CANC', type: 'canc' };
  return { text: s, type: 'ns' };
}

function hasScore(match) {
  const s = match.fixture?.status?.short;
  return LIVE_STATUSES.includes(s) || DONE_STATUSES.includes(s) || s === 'HT';
}

// ── Match Card ────────────────────────────────────────────────────────────────

function MatchCard({ match }) {
  const [homeLogo, setHomeLogo] = useState(true);
  const [awayLogo, setAwayLogo] = useState(true);
  const status = statusLabel(match);
  const showScore = hasScore(match);
  const fixtureId = match.fixture?.id;
  const homeName = match.teams?.home?.name || 'Home';
  const awayName = match.teams?.away?.name || 'Away';
  const homeGoals = match.goals?.home;
  const awayGoals = match.goals?.away;

  return (
    <Link to={`/match/${fixtureId}`} className="cal-match-card">
      <div className="cal-match-team cal-match-home">
        <span className="cal-team-name">{homeName}</span>
        {homeLogo && match.teams?.home?.logo ? (
          <img src={match.teams.home.logo} alt="" className="cal-team-logo"
               onError={() => setHomeLogo(false)} />
        ) : (
          <div className="cal-team-logo-placeholder" />
        )}
      </div>

      <div className="cal-match-center">
        {showScore ? (
          <div className={`cal-score ${status?.type === 'live' ? 'cal-score-live' : ''}`}>
            <span>{homeGoals ?? '–'}</span>
            <span className="cal-score-sep">:</span>
            <span>{awayGoals ?? '–'}</span>
          </div>
        ) : (
          <div className="cal-match-vs">vs</div>
        )}
        {status && (
          <div className={`cal-status-badge cal-status-${status.type}`}>
            {status.text}
          </div>
        )}
      </div>

      <div className="cal-match-team cal-match-away">
        {awayLogo && match.teams?.away?.logo ? (
          <img src={match.teams.away.logo} alt="" className="cal-team-logo"
               onError={() => setAwayLogo(false)} />
        ) : (
          <div className="cal-team-logo-placeholder" />
        )}
        <span className="cal-team-name">{awayName}</span>
      </div>
    </Link>
  );
}

// ── League Group ──────────────────────────────────────────────────────────────

function LeagueGroup({ leagueName, leagueLogo, leagueCountry, matches }) {
  const [logoErr, setLogoErr] = useState(false);

  return (
    <div className="cal-league-group">
      <div className="cal-league-header">
        {!logoErr && leagueLogo ? (
          <img src={leagueLogo} alt="" className="cal-league-logo"
               onError={() => setLogoErr(true)} />
        ) : (
          <div className="cal-league-logo-placeholder">⚽</div>
        )}
        <div className="cal-league-info">
          <span className="cal-league-name">{leagueName}</span>
          {leagueCountry && (
            <span className="cal-league-country">{leagueCountry}</span>
          )}
        </div>
        <span className="cal-league-count">{matches.length} match{matches.length !== 1 ? 'es' : ''}</span>
      </div>
      <div className="cal-league-matches">
        {matches.map(m => <MatchCard key={m.fixture?.id} match={m} />)}
      </div>
    </div>
  );
}

// ── Day Strip ─────────────────────────────────────────────────────────────────

function DayStrip({ selectedDate, today, onSelect, weekOffset, onWeekChange }) {
  const weekStart = addDays(today, weekOffset * 7 - 3);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <div className="cal-day-strip-wrap">
      <button className="cal-week-btn" onClick={() => onWeekChange(-1)}>‹</button>
      <div className="cal-day-strip">
        {days.map(day => {
          const active = isSameDay(day, selectedDate);
          const isToday = isSameDay(day, today);
          return (
            <button
              key={toYMD(day)}
              className={`cal-day-btn${active ? ' active' : ''}${isToday ? ' today' : ''}`}
              onClick={() => onSelect(day)}
            >
              <span className="cal-day-dow">{DAY_LABELS[day.getDay()]}</span>
              <span className="cal-day-num">{day.getDate()}</span>
              {isToday && <span className="cal-today-dot" />}
            </button>
          );
        })}
      </div>
      <button className="cal-week-btn" onClick={() => onWeekChange(1)}>›</button>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

function MatchCalendar() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [selectedDate, setSelectedDate]   = useState(today);
  const [weekOffset,   setWeekOffset]     = useState(0);
  const [matches,      setMatches]        = useState(null);
  const [loading,      setLoading]        = useState(false);
  const [error,        setError]          = useState(null);
  const [liveCount,    setLiveCount]      = useState(0);

  const loadMatches = useCallback(async (date) => {
    setLoading(true);
    setError(null);
    try {
      const r = await matchesAPI.getByDate(toYMD(date));
      const list = (r.data?.matches || []).filter(isSupportedMatch);
      setMatches(list);
      setLiveCount(list.filter(m => LIVE_STATUSES.includes(m.fixture?.status?.short)).length);
    } catch {
      setError('Could not load matches. Check your connection.');
      setMatches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatches(selectedDate);
  }, [selectedDate, loadMatches]);

  // Auto-refresh every 60s when live matches are visible
  useEffect(() => {
    if (!liveCount) return;
    const id = setInterval(() => loadMatches(selectedDate), 60000);
    return () => clearInterval(id);
  }, [liveCount, selectedDate, loadMatches]);

  function handleSelect(date) {
    setSelectedDate(date);
    setMatches(null);
  }

  // Group matches by league
  const leagueGroups = [];
  if (matches) {
    const map = {};
    for (const m of matches) {
      const key = m.league?.id || 'unknown';
      if (!map[key]) {
        map[key] = {
          leagueName:    m.league?.name    || 'Unknown League',
          leagueLogo:    m.league?.logo    || null,
          leagueCountry: m.league?.country || null,
          leagueRound:   m.league?.round   || null,
          matches: [],
        };
      }
      map[key].matches.push(m);
    }
    // Sort leagues: those with live matches first, then by name
    leagueGroups.push(
      ...Object.values(map).sort((a, b) => {
        const aLive = a.matches.some(m => LIVE_STATUSES.includes(m.fixture?.status?.short));
        const bLive = b.matches.some(m => LIVE_STATUSES.includes(m.fixture?.status?.short));
        if (aLive && !bLive) return -1;
        if (!aLive && bLive) return 1;
        return a.leagueName.localeCompare(b.leagueName);
      })
    );
  }

  const dateLabel = formatDayStrip(selectedDate, today);

  return (
    <div className="cal-page">
      {/* Header */}
      <div className="cal-header">
        <h1>Match Calendar</h1>
        <p>Browse fixtures by date — click any match for full details and AI predictions</p>
      </div>

      {/* Day Strip */}
      <div className="cal-strip-section">
        <DayStrip
          selectedDate={selectedDate}
          today={today}
          onSelect={handleSelect}
          weekOffset={weekOffset}
          onWeekChange={n => setWeekOffset(prev => prev + n)}
        />
      </div>

      {/* Selected date label */}
      <div className="cal-date-label">
        <span className="cal-date-text">{dateLabel}</span>
        {!loading && matches && (
          <span className="cal-match-count">
            {matches.length} match{matches.length !== 1 ? 'es' : ''}
            {liveCount > 0 && (
              <span className="cal-live-pill">{liveCount} LIVE</span>
            )}
          </span>
        )}
      </div>

      {/* Content */}
      {loading && (
        <div className="cal-loading">
          <div className="cal-spinner" />
          Loading matches…
        </div>
      )}

      {error && (
        <div className="cal-error">{error}</div>
      )}

      {!loading && !error && matches?.length === 0 && (
        <div className="cal-empty">
          <div className="cal-empty-icon">📅</div>
          <p>No matches scheduled for this date.</p>
          <p className="cal-empty-sub">Try a different day.</p>
        </div>
      )}

      {!loading && !error && leagueGroups.length > 0 && (
        <div className="cal-leagues">
          {leagueGroups.map((lg, i) => (
            <LeagueGroup
              key={i}
              leagueName={lg.leagueName}
              leagueLogo={lg.leagueLogo}
              leagueCountry={lg.leagueCountry}
              matches={lg.matches}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default MatchCalendar;
