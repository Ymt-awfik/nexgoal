import React, { useState, useEffect, useCallback } from 'react';
import { newsAPI } from '../../services/api';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/News.css';

const SOURCE_COLORS = {
  'Top Stories':      '#3b82f6',
  'Premier League':   '#8b5cf6',
  'Champions League': '#1a3a6b',
  'Transfers':        '#22c55e',
  'Internationals':   '#f59e0b',
  'European':         '#06b6d4',
  'BBC Sport':        '#bb1919',
  'Sky Sports':       '#ed1c24',
  'ESPN':             '#cc0000',
  'The Guardian':     '#052962',
};

function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function ArticleCard({ a, featured }) {
  const color = SOURCE_COLORS[a.source] || '#3b82f6';
  return (
    <a className={`news-card ${featured ? 'news-featured' : ''}`} href={a.link} target="_blank" rel="noopener noreferrer">
      {a.image ? (
        <div className="news-thumb" style={{ backgroundImage: `url(${a.image})` }} />
      ) : (
        <div
          className="news-thumb news-thumb-fallback"
          style={{ background: `linear-gradient(135deg, ${color}33 0%, ${color}0d 60%, transparent 100%)` }}
        >
          <span className="news-fallback-ball">⚽</span>
          <span className="news-fallback-src" style={{ color }}>{a.source}</span>
        </div>
      )}
      <div className="news-body">
        <div className="news-meta">
          <span className="news-source" style={{ background: `${color}22`, color }}>{a.source}</span>
          <span className="news-time">{timeAgo(a.published_at)}</span>
        </div>
        <h3 className="news-title">{a.title}</h3>
        {a.summary && <p className="news-summary">{a.summary}</p>}
      </div>
    </a>
  );
}

export default function News() {
  usePageTitle('Football News');
  const [articles, setArticles] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    newsAPI.getNews()
      .then(r => {
        const payload = r.data?.data ?? r.data;
        setArticles(payload?.articles || []);
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="news-wrap">
      <header className="news-header">
        <h1>⚡ Football News</h1>
        <p>The latest headlines and viral stories from across world football — pulled live from BBC, Sky Sports, ESPN & The Guardian.</p>
      </header>

      {loading && (
        <div className="news-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div className="news-card news-skel" key={i}>
              <div className="news-thumb news-skel-thumb" />
              <div className="news-body">
                <div className="news-skel-line" style={{ width: '40%' }} />
                <div className="news-skel-line" style={{ width: '90%' }} />
                <div className="news-skel-line" style={{ width: '70%' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="news-empty">
          Couldn't load news right now.
          <button className="news-retry" onClick={load}>Retry</button>
        </div>
      )}

      {!loading && !error && articles.length > 0 && (
        <div className="news-grid">
          {articles.map((a, i) => (
            <ArticleCard key={a.link || i} a={a} featured={i === 0} />
          ))}
        </div>
      )}

      {!loading && !error && articles.length === 0 && (
        <div className="news-empty">No news available right now.</div>
      )}
    </div>
  );
}
