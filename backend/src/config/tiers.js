/**
 * Subscription tiers + feature matrix — the single source of truth for both
 * backend enforcement (requireFeature middleware) and the /api/plans endpoint
 * that the web and mobile pricing/upgrade screens render.
 *
 * Four user-facing plans: Fan (free) → Scout → Analyst → Club.
 * `club_pro` is kept only for backwards-compatibility with any existing rows;
 * it is NOT advertised in publicPlans().
 */
const TIERS = {
  free:     { level: 0, name: 'Fan',      price: 0,     accent: '#64748b', tagline: 'Get started for free' },
  scout:    { level: 1, name: 'Scout',    price: 9.99,  accent: '#3b82f6', tagline: 'For the serious fan' },
  analyst:  { level: 2, name: 'Analyst',  price: 29.99, accent: '#8b5cf6', tagline: 'Deep insights & analytics', popular: true },
  club:     { level: 3, name: 'Club',     price: 79.99, accent: '#22c55e', tagline: 'For coaches & clubs' },
  club_pro: { level: 4, name: 'Club Pro', price: 199,   accent: '#FFD700', tagline: 'Enterprise & API access' },
};

// The four plans surfaced to users, in display/upgrade order.
const TIER_ORDER = ['free', 'scout', 'analyst', 'club'];

// Feature key → minimum tier required to use it.
const FEATURE_TIERS = {
  // Free (Fan)
  ai_predictions:         'free',
  live_scores:            'free',
  ai_picks:               'free',
  confidence_tiers:       'free',
  // Scout
  ai_picks_unlimited:     'scout',
  player_ratings:         'scout',
  power_rankings:         'scout',
  high_confidence_filter: 'scout',
  // Analyst
  analytics:              'analyst',
  ai_performance:         'analyst',
  deep_dives:             'analyst',
  // Club
  coach_dashboard:        'club',
  formation_recommender:  'club',
  scouting:               'club',
  squad_fitness:          'club',
  // Internal / future
  api_access:             'club_pro',
};

// Cumulative feature bullet lists for the pricing UIs.
const PLAN_FEATURES = {
  free:    ['AI match predictions', 'Live scores & fixtures', '3 AI picks per day', 'Confidence tiers'],
  scout:   ['Everything in Fan', 'Unlimited AI picks', 'Player ratings', 'Power rankings', 'High-confidence filter'],
  analyst: ['Everything in Scout', 'Advanced analytics', 'Team & player deep-dives', 'AI performance dashboard'],
  club:    ['Everything in Analyst', 'Coach dashboard', 'Formation recommender', 'Opponent scouting', 'Squad fitness analysis'],
};

// Free / anonymous users see at most this many AI picks; Scout+ get all.
const FREE_PICKS_LIMIT = 3;

function tierLevel(tier) {
  return TIERS[tier]?.level ?? 0;
}

function hasAccess(userTier, feature) {
  const required = FEATURE_TIERS[feature];
  if (!required) return true;
  return tierLevel(userTier) >= tierLevel(required);
}

function requiredTierFor(feature) {
  return FEATURE_TIERS[feature] || 'free';
}

// The array rendered by the web + mobile pricing/upgrade screens.
function publicPlans() {
  return TIER_ORDER.map(tier => ({
    tier,
    name:     TIERS[tier].name,
    price:    TIERS[tier].price,
    accent:   TIERS[tier].accent,
    tagline:  TIERS[tier].tagline,
    popular:  !!TIERS[tier].popular,
    features: PLAN_FEATURES[tier],
  }));
}

module.exports = {
  TIERS, TIER_ORDER, FEATURE_TIERS, PLAN_FEATURES, FREE_PICKS_LIMIT,
  hasAccess, requiredTierFor, tierLevel, publicPlans,
};
