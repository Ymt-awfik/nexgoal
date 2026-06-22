import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { standingsAPI } from '../../services/api';
import '../../styles/Standings.css';
import usePageTitle from '../../hooks/usePageTitle';

// ── Form chip (W / D / L) ─────────────────────────────────────────────────────
function FormChips({ form }) {
  if (!form) return null;
  return (
    <div className="form-chips">
      {form.slice(-5).split('').map((c, i) => (
        <span
          key={i}
          className={`form-chip form-${c}`}
          title={c === 'W' ? 'Win' : c === 'D' ? 'Draw' : 'Loss'}
        >
          {c}
        </span>
      ))}
    </div>
  );
}

function Standings() {
  const { leagueId } = useParams();
  const [standings, setStandings] = useState(null);
  const [leagueInfo, setLeagueInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  usePageTitle(leagueInfo?.name ? `${leagueInfo.name} Standings` : 'Standings');
  useEffect(() => { loadStandings(); }, [leagueId]);

  const loadStandings = async () => {
    try {
      const res = await standingsAPI.get(leagueId);
      setStandings(res.data.standings);
      setLeagueInfo(res.data.standings?.league);
    } catch (error) {
      console.error('Failed to load standings:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="loading">Loading standings...</div>;

  const table = standings?.league?.standings?.[0] || standings || [];

  return (
    <div className="standings-page">

      {/* League header */}
      {leagueInfo && (
        <div className="standings-league-header">
          {leagueInfo.logo && <img src={leagueInfo.logo} alt="" className="standings-league-logo" />}
          <div>
            <h1>{leagueInfo.name}</h1>
            {leagueInfo.country && <span className="standings-country">{leagueInfo.country} · {leagueInfo.season}</span>}
          </div>
        </div>
      )}
      {!leagueInfo && <h1>Standings</h1>}

      <div className="standings-table-wrap">
        <table className="standings-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th title="Played">P</th>
              <th title="Wins">W</th>
              <th title="Draws">D</th>
              <th title="Losses">L</th>
              <th title="Goals For">GF</th>
              <th title="Goals Against">GA</th>
              <th title="Goal Difference">GD</th>
              <th title="Points">Pts</th>
              <th title="Last 5 games">Form</th>
            </tr>
          </thead>
          <tbody>
            {table.map((team, index) => (
              <tr key={index} className={`standings-row rank-${team.rank}`}>
                <td className="td-rank">{team.rank}</td>
                <td className="td-team">
                  <Link to={`/team/${team.team?.id}`}>
                    <img src={team.team?.logo} alt="" className="standings-team-logo" />
                    <span>{team.team?.name}</span>
                  </Link>
                </td>
                <td>{team.all?.played}</td>
                <td className="td-w">{team.all?.win}</td>
                <td>{team.all?.draw}</td>
                <td className="td-l">{team.all?.lose}</td>
                <td>{team.all?.goals?.for}</td>
                <td>{team.all?.goals?.against}</td>
                <td className={team.goalsDiff > 0 ? 'td-pos' : team.goalsDiff < 0 ? 'td-neg' : ''}>
                  {team.goalsDiff > 0 ? `+${team.goalsDiff}` : team.goalsDiff}
                </td>
                <td className="td-pts"><strong>{team.points}</strong></td>
                <td><FormChips form={team.form} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Standings;
