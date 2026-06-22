/**
 * Match AI-Prediction Lookup
 * Returns the stored AI prediction (from prediction_history) for a fixture,
 * used by the match-detail screens. The former "prediction game" (user picks,
 * leaderboard, streaks, stats) has been removed.
 */
const { query } = require('../config/database');

/**
 * GET /api/predictions/ai/:matchApiId
 * Returns the AI prediction from prediction_history for a given fixture API ID.
 */
const getAIPredictionForMatch = async (req, res) => {
  try {
    const { matchApiId } = req.params;
    const result = await query(
      `SELECT
         ph.predicted_outcome, ph.predicted_class, ph.home_win_prob,
         ph.draw_prob, ph.away_win_prob, ph.confidence,
         ph.actual_outcome, ph.is_correct, ph.match_date
       FROM prediction_history ph
       JOIN matches m ON ph.match_id = m.id
       WHERE m.api_id = $1
       LIMIT 1`,
      [matchApiId]
    );

    if (result.rows.length === 0) {
      return res.json({ prediction: null });
    }

    const row = result.rows[0];
    res.json({
      prediction: {
        predicted_outcome: row.predicted_outcome,
        predicted_class:   row.predicted_class,
        winner: row.predicted_class === 'home_win' ? 'home'
               : row.predicted_class === 'away_win' ? 'away'
               : row.predicted_class === 'draw'     ? 'draw'
               : null,
        home_prob:      parseFloat(row.home_win_prob) || 0,
        draw_prob:      parseFloat(row.draw_prob) || 0,
        away_prob:      parseFloat(row.away_win_prob) || 0,
        confidence:     parseFloat(row.confidence) || 0,
        actual_outcome: row.actual_outcome,
        is_correct:     row.is_correct,
        match_date:     row.match_date,
      },
    });
  } catch (error) {
    console.error('getAIPredictionForMatch error:', error.message);
    res.status(500).json({ error: 'Failed to fetch AI prediction.' });
  }
};

module.exports = { getAIPredictionForMatch };

/**
 * GET /api/predictions/recent-form
 * The AI's last 10 RESOLVED predictions (✓/✗) with team names — the honest
 * "form strip" shown on the home screen. Public.
 */
const { query: q2 } = require('../config/database');
const OUTCOME_LABEL = { home_win: 'Home Win', draw: 'Draw', away_win: 'Away Win' };

const getRecentForm = async (req, res) => {
  const r = await q2(
    `SELECT ph.predicted_outcome, ph.predicted_class, ph.is_correct, ph.confidence,
            ph.resolved_at, ph.match_date,
            ht.name AS home_name, at.name AS away_name,
            m.home_score, m.away_score, m.api_id AS match_api_id
     FROM prediction_history ph
     JOIN matches m ON ph.match_id = m.id
     LEFT JOIN teams ht ON m.home_team_id = ht.id
     LEFT JOIN teams at ON m.away_team_id = at.id
     WHERE ph.is_correct IS NOT NULL
     ORDER BY ph.resolved_at DESC
     LIMIT 20`
  );
  const items = r.rows;
  const correct = items.filter(i => i.is_correct).length;
  const actualOf = (i) => {
    if (i.home_score == null || i.away_score == null) return '';
    if (i.home_score > i.away_score) return 'Home Win';
    if (i.home_score < i.away_score) return 'Away Win';
    return 'Draw';
  };
  res.json({
    success: true,
    data: {
      total: items.length,
      correct,
      items: items.map(i => ({
        match_api_id: i.match_api_id,
        date: i.match_date,
        home: i.home_name ?? '?',
        away: i.away_name ?? '?',
        score: `${i.home_score ?? '-'}-${i.away_score ?? '-'}`,
        label: `${i.home_name ?? '?'} ${i.home_score ?? '-'}-${i.away_score ?? '-'} ${i.away_name ?? '?'}`,
        predicted: i.predicted_outcome || OUTCOME_LABEL[i.predicted_class] || '',
        actual: actualOf(i),
        confidence: i.confidence != null ? Number(i.confidence) : null,
        correct: i.is_correct,
      })),
    },
  });
};

module.exports.getRecentForm = getRecentForm;
