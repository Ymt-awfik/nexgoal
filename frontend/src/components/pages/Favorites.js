import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { favoritesAPI } from '../../services/api';
import toast from 'react-hot-toast';
import '../../styles/Favorites.css';

function Favorites() {
  const [favorites, setFavorites] = useState({ teams: [], leagues: [], players: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => { loadFavorites(); }, []);

  const loadFavorites = async () => {
    try {
      const res = await favoritesAPI.getAll();
      setFavorites(res.data.favorites);
    } catch {
      toast.error('Failed to load favorites');
    } finally {
      setLoading(false);
    }
  };

  const removeFavorite = async (id) => {
    try {
      await favoritesAPI.remove(id);
      loadFavorites();
      toast.success('Removed from favorites');
    } catch {
      toast.error('Failed to remove');
    }
  };

  if (loading) return <div className="fav-loading">Loading favorites…</div>;

  return (
    <div className="fav-page">
      <h1>My Favorites</h1>

      {/* Teams */}
      <section className="fav-section">
        <div className="fav-section-title">
          Teams <span>{favorites.teams.length}</span>
        </div>
        {favorites.teams.length === 0 ? (
          <p className="fav-empty">No favourite teams yet. Browse teams to add some.</p>
        ) : (
          <div className="fav-list">
            {favorites.teams.map(fav => (
              <div key={fav.id} className="fav-item">
                {fav.team_logo && (
                  <img src={fav.team_logo} alt=""
                    onError={e => { e.target.style.display = 'none'; }} />
                )}
                <Link to={`/team/${fav.team_api_id}`} className="fav-item-name">
                  {fav.team_name}
                </Link>
                <button className="fav-remove-btn" onClick={() => removeFavorite(fav.id)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Leagues */}
      <section className="fav-section">
        <div className="fav-section-title">
          Leagues <span>{favorites.leagues.length}</span>
        </div>
        {favorites.leagues.length === 0 ? (
          <p className="fav-empty">No favourite leagues yet. Browse leagues to add some.</p>
        ) : (
          <div className="fav-list">
            {favorites.leagues.map(fav => (
              <div key={fav.id} className="fav-item">
                {fav.league_logo && (
                  <img src={fav.league_logo} alt=""
                    onError={e => { e.target.style.display = 'none'; }} />
                )}
                <Link to={`/league/${fav.league_api_id}`} className="fav-item-name">
                  {fav.league_name}
                </Link>
                <button className="fav-remove-btn" onClick={() => removeFavorite(fav.id)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Players */}
      <section className="fav-section">
        <div className="fav-section-title">
          Players <span>{favorites.players.length}</span>
        </div>
        {favorites.players.length === 0 ? (
          <p className="fav-empty">No favourite players yet. Browse players to add some.</p>
        ) : (
          <div className="fav-list">
            {favorites.players.map(fav => (
              <div key={fav.id} className="fav-item">
                {fav.player_photo && (
                  <img src={fav.player_photo} alt="" className="fav-item-avatar"
                    onError={e => { e.target.style.display = 'none'; }} />
                )}
                <Link to={`/player/${fav.player_api_id}`} className="fav-item-name">
                  {fav.player_name}
                </Link>
                <button className="fav-remove-btn" onClick={() => removeFavorite(fav.id)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default Favorites;
