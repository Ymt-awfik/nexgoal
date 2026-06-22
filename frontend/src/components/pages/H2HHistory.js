import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { matchesAPI, teamsAPI } from '../../services/api';
import '../../styles/H2HHistory.css';

// ── Helpers ────────────────────────────────────────────────────────────────────
function ResultChip({ result }) {
  const cls = result === 'W' ? 'chip-w' : result === 'D' ? 'chip-d' : 'chip-l';
  return <span className={`h2h-chip ${cls}`}>{result}</span>;
}

function RecordRing({ wins, draws, losses, color, label }) {
  const total = wins + draws + losses || 1;
  const pct   = (wins / total) * 100;
  const r     = 44, circ = 2 * Math.PI * r;
  const filled = (pct / 100) * circ;
  return (
    <div className="h2h-ring-card">
      <svg viewBox="0 0 104 104" className="h2h-ring-svg">
        <circle cx="52" cy="52" r={r} fill="none" stroke="#1e293b" strokeWidth="9" />
        <circle cx="52" cy="52" r={r} fill="none" stroke={color} strokeWidth="9"
          strokeDasharray={`${filled} ${circ}`}
          strokeLinecap="round" transform="rotate(-90 52 52)" />
        <text x="52" y="48" textAnchor="middle" fill={color} fontSize="18" fontWeight="700">{wins}</text>
        <text x="52" y="64" textAnchor="middle" fill="#64748b" fontSize="10">wins</text>
      </svg>
      <div className="h2h-ring-label">{label}</div>
    </div>
  );
}

function StatCard({ label, value, sub, color = '#60a5fa' }) {
  return (
    <div className="h2h-stat-card">
      <div className="h2h-stat-val" style={{ color }}>{value}</div>
      <div className="h2h-stat-label">{label}</div>
      {sub && <div className="h2h-stat-sub">{sub}</div>}
    </div>
  );
}

// ── Main ───────────────────────────────────────────────────────────────────────
export default function H2HHistory() {
  const { team1, team2 } = useParams();

  const [matches,  setMatches]  = useState([]);
  const [teamA,    setTeamA]    = useState(null);
  const [teamB,    setTeamB]    = useState(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);

  useEffect(() => {
    Promise.all([
      matchesAPI.getH2H(team1, team2),
      teamsAPI.getById(team1).catch(() => null),
      teamsAPI.getById(team2).catch(() => null),
    ])
      .then(([h2hRes, t1Res, t2Res]) => {
        const raw = h2hRes.data?.matches || h2hRes.data?.h2h || h2hRes.data || [];
        const list = Array.isArray(raw) ? raw : [];
        setMatches(list.sort((a, b) =>
          new Date(b.fixture?.date || b.date) - new Date(a.fixture?.date || a.date)
        ));
        setTeamA(t1Res?.data?.team?.team || t1Res?.data?.team || null);
        setTeamB(t2Res?.data?.team?.team || t2Res?.data?.team || null);
      })
      .catch(() => setError('Failed to load H2H data.'))
      .finally(() => setLoading(false));
  }, [team1, team2]);

  if (loading) return <div className="loading">Loading H2H history...</div>;
  if (error)   return <div className="error">{error}</div>;

  const t1id = parseInt(team1);

  // ── Aggregate stats ──────────────────────────────────────────────────────────
  let wins = 0, draws = 0, losses = 0, goalsFor = 0, goalsAgainst = 0;
  let homeWins = 0, homeDraws = 0, homeLosses = 0;
  let awayWins = 0, awayDraws = 0, awayLosses = 0;
  let biggestWin = null, biggestLoss = null;

  const finished = matches.filter(m => ['FT','AET','PEN'].includes(m.fixture?.status?.short));

  finished.forEach(m => {
    const isHome = m.teams?.home?.id === t1id;
    const gf = isHome ? (m.goals?.home ?? 0) : (m.goals?.away ?? 0);
    const ga = isHome ? (m.goals?.away ?? 0) : (m.goals?.home ?? 0);
    goalsFor += gf; goalsAgainst += ga;

    if (gf > ga) {
      wins++;
      if (isHome) homeWins++; else awayWins++;
      if (!biggestWin || (gf - ga) > (biggestWin.gf - biggestWin.ga))
        biggestWin = { m, gf, ga, isHome };
    } else if (gf < ga) {
      losses++;
      if (isHome) homeLosses++; else awayLosses++;
      if (!biggestLoss || (ga - gf) > (biggestLoss.ga - biggestLoss.gf))
        biggestLoss = { m, gf, ga, isHome };
    } else {
      draws++;
      if (isHome) homeDraws++; else awayDraws++;
    }
  });

  const totalFinished = finished.length;
  const avgGoals = totalFinished ? ((goalsFor + goalsAgainst) / totalFinished).toFixed(1) : '—';
  const avgGF    = totalFinished ? (goalsFor / totalFinished).toFixed(1) : '—';
  const avgGA    = totalFinished ? (goalsAgainst / totalFinished).toFixed(1) : '—';

  const nameA = teamA?.name || `Team ${team1}`;
  const nameB = teamB?.name || `Team ${team2}`;

  const homePlayedA = homeWins + homeDraws + homeLosses;
  const awayPlayedA = awayWins + awayDraws + awayLosses;

  return (
    <div className="h2h-page">
      <Link to={-1} className="back-link">← Back</Link>

      {/* Header */}
      <div className="h2h-header">
        <div className="h2h-team-block">
          {teamA?.logo && <img src={teamA.logo} alt="" className="h2h-team-logo" />}
          <Link to={`/team/${team1}`} className="h2h-team-name">{nameA}</Link>
        </div>
        <div className="h2h-vs-block">
          <span className="h2h-vs">H2H</span>
          <span className="h2h-record">{wins} — {draws} — {losses}</span>
          <span className="h2h-record-sub">W · D · L</span>
        </div>
        <div className="h2h-team-block right">
          <Link to={`/team/${team2}`} className="h2h-team-name">{nameB}</Link>
          {teamB?.logo && <img src={teamB.logo} alt="" className="h2h-team-logo" />}
        </div>
      </div>

      {/* Summary rings */}
      {matches.length > 0 && (
        <>
          <div className="h2h-summary-row">
            <RecordRing wins={wins}   draws={draws} losses={losses} color="#16a34a" label={nameA} />
            <div className="h2h-summary-center">
              <div className="h2h-goals-row">
                <span className="h2h-goals-num" style={{ color: '#60a5fa' }}>{goalsFor}</span>
                <span className="h2h-goals-sep">:</span>
                <span className="h2h-goals-num" style={{ color: '#f87171' }}>{goalsAgainst}</span>
              </div>
              <div className="h2h-goals-sub">Total goals scored</div>
              <div className="h2h-draws-chip">{draws} Draws</div>
              <div className="h2h-total-sub">{matches.length} matches total</div>
            </div>
            <RecordRing wins={losses} draws={draws} losses={wins} color="#dc2626" label={nameB} />
          </div>

          {/* Stat cards */}
          <div className="h2h-stats-grid">
            <StatCard label="Avg Goals/Match" value={avgGoals} sub="combined per game" color="#f59e0b" />
            <StatCard label={`${nameA} Avg GF`} value={avgGF} sub="per match" color="#60a5fa" />
            <StatCard label={`${nameA} Avg GA`} value={avgGA} sub="per match" color="#f87171" />
            <StatCard label="Matches Analysed" value={totalFinished} sub="finished matches" color="#a78bfa" />
          </div>

          {/* Venue breakdown */}
          {(homePlayedA > 0 || awayPlayedA > 0) && (
            <div className="h2h-venue-grid">
              <div className="h2h-venue-card">
                <h4 className="h2h-venue-title">{nameA} at Home</h4>
                <div className="h2h-venue-record">
                  <span className="h2h-vr-w">{homeWins}W</span>
                  <span className="h2h-vr-d">{homeDraws}D</span>
                  <span className="h2h-vr-l">{homeLosses}L</span>
                </div>
                {homePlayedA > 0 && (
                  <div className="h2h-venue-bar-wrap">
                    <div className="h2h-venue-bar-fill" style={{ width: `${(homeWins/homePlayedA)*100}%`, background: '#10b981' }} />
                    <div className="h2h-venue-bar-fill" style={{ width: `${(homeDraws/homePlayedA)*100}%`, background: '#f59e0b' }} />
                    <div className="h2h-venue-bar-fill" style={{ width: `${(homeLosses/homePlayedA)*100}%`, background: '#ef4444' }} />
                  </div>
                )}
              </div>
              <div className="h2h-venue-card">
                <h4 className="h2h-venue-title">{nameA} Away</h4>
                <div className="h2h-venue-record">
                  <span className="h2h-vr-w">{awayWins}W</span>
                  <span className="h2h-vr-d">{awayDraws}D</span>
                  <span className="h2h-vr-l">{awayLosses}L</span>
                </div>
                {awayPlayedA > 0 && (
                  <div className="h2h-venue-bar-wrap">
                    <div className="h2h-venue-bar-fill" style={{ width: `${(awayWins/awayPlayedA)*100}%`, background: '#10b981' }} />
                    <div className="h2h-venue-bar-fill" style={{ width: `${(awayDraws/awayPlayedA)*100}%`, background: '#f59e0b' }} />
                    <div className="h2h-venue-bar-fill" style={{ width: `${(awayLosses/awayPlayedA)*100}%`, background: '#ef4444' }} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Notable results */}
          {(biggestWin || biggestLoss) && (
            <div className="h2h-notable-row">
              {biggestWin && (
                <Link to={`/match/${biggestWin.m.fixture?.id}`} className="h2h-notable-card win">
                  <span className="h2h-notable-label">Biggest Win</span>
                  <span className="h2h-notable-score">{biggestWin.gf}–{biggestWin.ga}</span>
                  <span className="h2h-notable-teams">
                    {biggestWin.isHome ? nameA : nameB} vs {biggestWin.isHome ? nameB : nameA}
                  </span>
                  <span className="h2h-notable-date">
                    {biggestWin.m.fixture?.date ? new Date(biggestWin.m.fixture.date).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }) : ''}
                  </span>
                </Link>
              )}
              {biggestLoss && (
                <Link to={`/match/${biggestLoss.m.fixture?.id}`} className="h2h-notable-card loss">
                  <span className="h2h-notable-label">Biggest Loss</span>
                  <span className="h2h-notable-score">{biggestLoss.gf}–{biggestLoss.ga}</span>
                  <span className="h2h-notable-teams">
                    {biggestLoss.isHome ? nameA : nameB} vs {biggestLoss.isHome ? nameB : nameA}
                  </span>
                  <span className="h2h-notable-date">
                    {biggestLoss.m.fixture?.date ? new Date(biggestLoss.m.fixture.date).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }) : ''}
                  </span>
                </Link>
              )}
            </div>
          )}
        </>
      )}

      {/* Match history list */}
      <h2 className="h2h-section-title">Match History</h2>
      {matches.length === 0 ? (
        <div className="h2h-empty">
          <p>No H2H history found between these two teams.</p>
          <p style={{ fontSize: '0.85rem', color: '#475569', marginTop: 8 }}>
            H2H data may not be available for these specific teams.
          </p>
        </div>
      ) : (
        <div className="h2h-matches-list">
          {matches.map((m, i) => {
            const homeId   = m.teams?.home?.id;
            const isHomeA  = homeId === t1id;
            const gfA      = isHomeA ? (m.goals?.home ?? 0) : (m.goals?.away ?? 0);
            const gaA      = isHomeA ? (m.goals?.away ?? 0) : (m.goals?.home ?? 0);
            const isFinished = ['FT','AET','PEN'].includes(m.fixture?.status?.short);
            const result   = !isFinished ? null : gfA > gaA ? 'W' : gfA < gaA ? 'L' : 'D';
            const date     = m.fixture?.date ? new Date(m.fixture.date) : null;

            return (
              <Link
                key={i}
                to={`/match/${m.fixture?.id}`}
                className={`h2h-match-row ${isFinished && result === 'W' ? 'row-win' : isFinished && result === 'L' ? 'row-loss' : 'row-draw'}`}
              >
                <div className="h2h-match-meta">
                  <span className="h2h-match-date">
                    {date ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                  </span>
                  {m.league?.name && (
                    <span className="h2h-match-league">
                      {m.league.logo && <img src={m.league.logo} alt="" style={{ width: 14, height: 14 }} />}
                      {m.league.name}
                    </span>
                  )}
                </div>

                <div className="h2h-match-score">
                  <span className={`h2h-score-team ${isHomeA ? 'active' : ''}`}>
                    {m.teams?.home?.logo && <img src={m.teams.home.logo} alt="" className="h2h-score-logo" />}
                    {m.teams?.home?.name}
                  </span>
                  <span className="h2h-score-value">
                    {m.goals?.home ?? '—'} : {m.goals?.away ?? '—'}
                  </span>
                  <span className={`h2h-score-team right ${!isHomeA ? 'active' : ''}`}>
                    {m.teams?.away?.name}
                    {m.teams?.away?.logo && <img src={m.teams.away.logo} alt="" className="h2h-score-logo" />}
                  </span>
                </div>

                {result ? <ResultChip result={result} /> : <span className="h2h-status">{m.fixture?.status?.short}</span>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
