import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { favoritesAPI } from '../../services/api';
import { SUPPORTED_LEAGUES } from '../../utils/supportedLeagues';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/Onboarding.css';

const STEPS = ['Welcome', 'Pick Leagues', 'Explore'];

export default function Onboarding() {
  usePageTitle('Welcome — Get Started');
  const [step, setStep]             = useState(0);
  const [pickedLeagues, setPicked]  = useState([]);
  const [saving, setSaving]         = useState(false);
  const navigate = useNavigate();

  const toggle = (id) =>
    setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const finish = async () => {
    setSaving(true);
    try {
      await Promise.all(
        pickedLeagues.map(id =>
          favoritesAPI.add({ favorite_type: 'league', api_id: id }).catch(() => {})
        )
      );
    } catch (_) {}
    finally {
      navigate('/');
    }
  };

  return (
    <div className="ob-page">
      <div className="ob-card">
        {/* Progress */}
        <div className="ob-progress">
          {STEPS.map((s, i) => (
            <React.Fragment key={s}>
              <div className={`ob-step ${i <= step ? 'ob-step-done' : ''}`}>
                <div className="ob-step-dot">{i < step ? '✓' : i + 1}</div>
                <span className="ob-step-label">{s}</span>
              </div>
              {i < STEPS.length - 1 && <div className={`ob-step-line ${i < step ? 'ob-line-done' : ''}`} />}
            </React.Fragment>
          ))}
        </div>

        {/* Step 0 — Welcome */}
        {step === 0 && (
          <div className="ob-content">
            <div className="ob-big-icon"><img src="/logo.png" alt="NexGoal" style={{ height: 72, width: 72, borderRadius: 16 }} /></div>
            <h1 className="ob-title">Welcome to NexGoal!</h1>
            <p className="ob-desc">
              You're all set. Let's take 30 seconds to personalise your experience —
              pick your favourite leagues, then start exploring.
            </p>
            <div className="ob-features">
              {[
                { icon: '🤖', text: 'AI match predictions with confidence scores' },
                { icon: '📊', text: 'Power rankings updated every matchday' },
                { icon: '⚡', text: 'Live scores and real-time win probability' },
                { icon: '📰', text: 'Latest football news from top sources' },
              ].map((f, i) => (
                <div key={i} className="ob-feature">
                  <span className="ob-feature-icon">{f.icon}</span>
                  <span>{f.text}</span>
                </div>
              ))}
            </div>
            <button className="ob-btn-primary" onClick={() => setStep(1)}>
              Let's Go →
            </button>
          </div>
        )}

        {/* Step 1 — Pick Leagues */}
        {step === 1 && (
          <div className="ob-content">
            <h1 className="ob-title">Which leagues do you follow?</h1>
            <p className="ob-desc">We'll highlight fixtures and predictions from your chosen leagues.</p>
            <div className="ob-league-grid">
              {SUPPORTED_LEAGUES.map(sl => {
                const picked = pickedLeagues.includes(sl.id);
                return (
                  <button
                    key={sl.id}
                    className={`ob-league-btn ${picked ? 'ob-league-picked' : ''}`}
                    style={{ '--acc': sl.accentColor }}
                    onClick={() => toggle(sl.id)}
                  >
                    <span className="ob-league-flag">{sl.flag}</span>
                    <span className="ob-league-name">{sl.name}</span>
                    {picked && <span className="ob-tick">✓</span>}
                  </button>
                );
              })}
            </div>
            <div className="ob-nav">
              <button className="ob-btn-ghost" onClick={() => setStep(0)}>← Back</button>
              <button className="ob-btn-primary" onClick={() => setStep(2)}>
                {pickedLeagues.length > 0 ? `Continue (${pickedLeagues.length} selected)` : 'Skip →'}
              </button>
            </div>
          </div>
        )}

        {/* Step 2 — Explore */}
        {step === 2 && (
          <div className="ob-content">
            <div className="ob-big-icon">🎉</div>
            <h1 className="ob-title">You're all set!</h1>
            <p className="ob-desc">Here's what to explore first:</p>
            <div className="ob-explore-grid">
              {[
                { icon: '🤖', title: 'AI Predictions', link: '/predictions-board', desc: 'See today\'s match predictions' },
                { icon: '📊', title: 'Power Rankings', link: '/power-rankings/39', desc: 'See who the strongest teams are' },
                { icon: '⚽', title: 'Live Matches',   link: '/live',              desc: 'Follow games in real time' },
                { icon: '📰', title: 'Football News',  link: '/news',              desc: 'Latest & viral stories' },
              ].map((item, i) => (
                <button key={i} className="ob-explore-card" onClick={() => { finish(); }}>
                  <span className="ob-explore-icon">{item.icon}</span>
                  <span className="ob-explore-title">{item.title}</span>
                  <span className="ob-explore-desc">{item.desc}</span>
                </button>
              ))}
            </div>
            <div className="ob-nav">
              <button className="ob-btn-ghost" onClick={() => setStep(1)}>← Back</button>
              <button className="ob-btn-primary" onClick={finish} disabled={saving}>
                {saving ? 'Saving…' : 'Go to Home →'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
