/**
 * Prediction Logger
 * Logs AI match predictions and resolves them against actual results.
 * This powers the "AI Accuracy Tracker" visible in the admin dashboard.
 */

const { query } = require('../config/database');
const logger = require('../utils/logger');
const footballApi = require('./footballApi');
const { SUPPORTED_LEAGUE_IDS } = require('../config/leagues');

/**
 * Log a new AI prediction for an upcoming match.
 * Called from aiController when a match prediction is served.
 *
 * @param {object} opts
 * @param {number} opts.matchApiId  - API-Football fixture id
 * @param {object} opts.prediction  - AI service response
 */
/**
 * Ensure a match exists in the DB. If not, fetch from Football API and insert
 * minimal records for teams + match so predictions can be tracked for any league.
 */
async function ensureMatchInDB(matchApiId) {
  const existing = await query(
    'SELECT id, home_team_id, away_team_id, match_date FROM matches WHERE api_id = $1',
    [matchApiId]
  );
  if (existing.rows.length) return existing.rows[0];

  // Fetch fixture from Football API
  const fixtureRes = await footballApi.getMatchById(matchApiId).catch(() => null);
  const fixture = fixtureRes?.response?.[0];
  if (!fixture) return null;

  const { fixture: fix, teams, league, goals } = fixture;

  // Upsert home team
  await query(
    `INSERT INTO teams (api_id, name, logo_url)
     VALUES ($1, $2, $3) ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
    [teams.home.id, teams.home.name, teams.home.logo]
  ).catch(() => {});

  // Upsert away team
  await query(
    `INSERT INTO teams (api_id, name, logo_url)
     VALUES ($1, $2, $3) ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
    [teams.away.id, teams.away.name, teams.away.logo]
  ).catch(() => {});

  const homeTeam = await query('SELECT id FROM teams WHERE api_id=$1', [teams.home.id]);
  const awayTeam = await query('SELECT id FROM teams WHERE api_id=$1', [teams.away.id]);
  if (!homeTeam.rows.length || !awayTeam.rows.length) return null;

  // Upsert league if needed
  await query(
    `INSERT INTO leagues (api_id, name, country, logo_url)
     VALUES ($1, $2, $3, $4) ON CONFLICT (api_id) DO NOTHING`,
    [league.id, league.name, league.country, league.logo]
  ).catch(() => {});
  const leagueRow = await query('SELECT id FROM leagues WHERE api_id=$1', [league.id]);

  // Insert match record
  const inserted = await query(
    `INSERT INTO matches
       (api_id, league_id, season, home_team_id, away_team_id,
        home_score, away_score, status, status_short, match_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (api_id) DO UPDATE
       SET home_score=$6, away_score=$7, status=$8, status_short=$9
     RETURNING id, home_team_id, away_team_id, match_date`,
    [
      fix.id,
      leagueRow.rows[0]?.id ?? null,
      league.season,
      homeTeam.rows[0].id,
      awayTeam.rows[0].id,
      goals?.home ?? null,
      goals?.away ?? null,
      fix.status.long,
      fix.status.short,
      fix.date,
    ]
  ).catch(() => null);

  return inserted?.rows?.[0] ?? null;
}

async function logPrediction({ matchApiId, prediction, leagueApiId }) {
  try {
    // Only track top-7 leagues — non-top-7 results pollute accuracy stats
    if (leagueApiId && !SUPPORTED_LEAGUE_IDS.has(Number(leagueApiId))) return;

    // Ensure match exists in DB for any league (inserts if missing)
    const m = await ensureMatchInDB(matchApiId);
    if (!m) return; // couldn't fetch fixture from API either

    // Double-check league via DB if leagueApiId wasn't passed
    if (!leagueApiId) {
      const leagueCheck = await query(
        `SELECT l.api_id FROM matches mt JOIN leagues l ON mt.league_id = l.id WHERE mt.id = $1`,
        [m.id]
      ).catch(() => ({ rows: [] }));
      const dbLeagueId = leagueCheck.rows[0]?.api_id;
      if (dbLeagueId && !SUPPORTED_LEAGUE_IDS.has(Number(dbLeagueId))) return;
    }

    const probs = prediction.probabilities || {};
    const cls = prediction.predicted_outcome === 'Home Win' ? 'home_win'
      : prediction.predicted_outcome === 'Away Win' ? 'away_win' : 'draw';

    // If a prediction exists already: refresh it while the match is unresolved
    // (model improvements should propagate), but never rewrite resolved history.
    const exists = await query(
      'SELECT id, actual_outcome FROM prediction_history WHERE match_id = $1',
      [m.id]
    );
    if (exists.rows.length) {
      if (exists.rows[0].actual_outcome == null) {
        await query(
          `UPDATE prediction_history SET
             predicted_outcome=$2, predicted_class=$3,
             home_win_prob=$4, draw_prob=$5, away_win_prob=$6, confidence=$7
           WHERE match_id=$1 AND actual_outcome IS NULL`,
          [m.id, prediction.predicted_outcome, cls,
           probs['Home Win'] ?? null, probs['Draw'] ?? null,
           probs['Away Win'] ?? null, prediction.confidence ?? null]
        );
      }
      return;
    }

    await query(
      `INSERT INTO prediction_history
         (match_id, home_team_id, away_team_id, predicted_outcome, predicted_class,
          home_win_prob, draw_prob, away_win_prob, confidence, match_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        m.id, m.home_team_id, m.away_team_id,
        prediction.predicted_outcome,
        // Normalise to string class: AI returns 0/1/2, resolution expects 'home_win'/'draw'/'away_win'
        prediction.predicted_outcome === 'Home Win' ? 'home_win'
          : prediction.predicted_outcome === 'Away Win' ? 'away_win' : 'draw',
        probs['Home Win'] ?? null,
        probs['Draw'] ?? null,
        probs['Away Win'] ?? null,
        prediction.confidence ?? null,
        m.match_date,
      ]
    );
  } catch (err) {
    logger.warn(`predictionLogger: failed to log prediction: ${err.message}`);
  }
}

/**
 * Resolve all unresolved predictions where the match has finished.
 * Determines actual outcome and marks is_correct.
 * Called by the cron job every 30 minutes.
 */
async function resolveFinishedPredictions() {
  try {
    // Step 1: resolve predictions where match is already FT in DB (any league)
    const unresolved = await query(
      `SELECT ph.id, ph.predicted_class,
              m.api_id AS match_api_id,
              m.home_score, m.away_score, m.status_short
       FROM prediction_history ph
       JOIN matches m ON ph.match_id = m.id
       WHERE ph.resolved_at IS NULL
         AND m.status_short IN ('FT', 'AET', 'PEN')`
    );

    // Step 2: for predictions whose match isn't FT in DB yet, fetch from API
    const pendingApiCheck = await query(
      `SELECT ph.id, ph.predicted_class, m.api_id AS match_api_id,
              m.home_score, m.away_score, m.status_short
       FROM prediction_history ph
       JOIN matches m ON ph.match_id = m.id
       WHERE ph.resolved_at IS NULL
         AND m.status_short NOT IN ('FT', 'AET', 'PEN')
         AND ph.match_date < NOW() - INTERVAL '2 hours'`
    );

    // Fetch live status from API for pending matches
    const apiRows = [];
    for (const row of pendingApiCheck.rows) {
      try {
        const res = await footballApi.getMatchById(row.match_api_id).catch(() => null);
        const fix = res?.response?.[0];
        if (!fix) continue;
        const statusShort = fix.fixture?.status?.short;
        if (!['FT', 'AET', 'PEN'].includes(statusShort)) continue;
        const hs = fix.goals?.home ?? fix.score?.fulltime?.home ?? 0;
        const as_ = fix.goals?.away ?? fix.score?.fulltime?.away ?? 0;
        // Update the match in DB too
        await query(
          `UPDATE matches SET home_score=$1, away_score=$2, status_short=$3, status=$4
           WHERE api_id=$5`,
          [hs, as_, statusShort, fix.fixture.status.long, row.match_api_id]
        ).catch(() => {});
        apiRows.push({ ...row, home_score: hs, away_score: as_ });
      } catch (_) {}
    }

    const allRows = [...(unresolved.rows || []), ...apiRows];
    if (!allRows.length) return;

    let resolved = 0;
    const numericMap = { 0: 'home_win', 1: 'draw', 2: 'away_win' };

    for (const row of allRows) {
      const home = row.home_score ?? 0;
      const away = row.away_score ?? 0;

      let actualClass;
      if (home > away) actualClass = 'home_win';
      else if (away > home) actualClass = 'away_win';
      else actualClass = 'draw';

      const actualOutcome = actualClass === 'home_win' ? 'Home Win'
        : actualClass === 'away_win' ? 'Away Win' : 'Draw';

      const normalizedPredicted = numericMap[row.predicted_class] ?? row.predicted_class;
      const isCorrect = normalizedPredicted === actualClass;

      await query(
        `UPDATE prediction_history
         SET actual_outcome=$1, is_correct=$2, resolved_at=CURRENT_TIMESTAMP
         WHERE id=$3`,
        [actualOutcome, isCorrect, row.id]
      );
      resolved++;
    }

    if (resolved > 0) {
      logger.info(`predictionLogger: resolved ${resolved} predictions`);
    }
  } catch (err) {
    logger.warn(`predictionLogger: failed to resolve predictions: ${err.message}`);
  }
}

/**
 * Get accuracy stats for the admin dashboard.
 * Returns overall accuracy and recent 7-day accuracy.
 */
// Only count predictions for top-7 leagues
const TOP7_FILTER = `
  JOIN matches m ON ph.match_id = m.id
  JOIN leagues l ON m.league_id = l.id
  WHERE l.api_id IN (39,140,78,135,61,2,3)
`;

async function getAccuracyStats() {
  const overall = await query(
    `SELECT
       COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL) AS total_resolved,
       COUNT(*) FILTER (WHERE ph.is_correct = true) AS correct,
       ROUND(
         100.0 * COUNT(*) FILTER (WHERE ph.is_correct = true)
               / NULLIF(COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL), 0),
         1
       ) AS accuracy_pct
     FROM prediction_history ph
     ${TOP7_FILTER}`
  );

  const recent = await query(
    `SELECT
       COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL) AS total_resolved,
       COUNT(*) FILTER (WHERE ph.is_correct = true) AS correct,
       ROUND(
         100.0 * COUNT(*) FILTER (WHERE ph.is_correct = true)
               / NULLIF(COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL), 0),
         1
       ) AS accuracy_pct
     FROM prediction_history ph
     ${TOP7_FILTER}
       AND ph.created_at >= NOW() - INTERVAL '7 days'`
  );

  const history = await query(
    `SELECT
       ph.predicted_outcome, ph.actual_outcome, ph.is_correct,
       ph.confidence, ph.match_date, ph.resolved_at,
       ht.name AS home_team, at.name AS away_team
     FROM prediction_history ph
     LEFT JOIN teams ht ON ph.home_team_id = ht.id
     LEFT JOIN teams at ON ph.away_team_id = at.id
     JOIN matches m ON ph.match_id = m.id
     JOIN leagues l ON m.league_id = l.id
     WHERE ph.resolved_at IS NOT NULL
       AND l.api_id IN (39,140,78,135,61,2,3)
     ORDER BY ph.resolved_at DESC
     LIMIT 20`
  );

  const overallRow = overall.rows[0];
  const totalResolved = parseInt(overallRow?.total_resolved ?? 0);

  // When fewer than 20 top-7 matches are resolved, supplement with model training
  // accuracy so the navbar pill shows a meaningful number instead of a tiny sample.
  let displayAccuracy = overallRow?.accuracy_pct ?? null;
  let dataSource = 'live';
  // Use model training accuracy until 30+ live top-7 predictions are resolved.
  // Below that threshold the live sample is too small and skewed by early predictions
  // made before the model was tuned (old draw-heavy predictions).
  if (totalResolved < 30) {
    try {
      const metaPath = require('path').join(__dirname, '../../..', 'ai/saved_models/match_predictor_meta.json');
      const meta = JSON.parse(require('fs').readFileSync(metaPath, 'utf8'));
      const modelAcc = meta.accuracy ? (meta.accuracy * 100).toFixed(1) : null;
      if (modelAcc) {
        displayAccuracy = modelAcc;
        dataSource = 'model';
      }
    } catch (_) {}
  }

  // Per-league accuracy breakdown
  const byLeague = await query(
    `SELECT
       l.name        AS league_name,
       l.api_id      AS league_api_id,
       COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL) AS total_resolved,
       COUNT(*) FILTER (WHERE ph.is_correct = true)       AS correct,
       ROUND(
         100.0 * COUNT(*) FILTER (WHERE ph.is_correct = true)
               / NULLIF(COUNT(*) FILTER (WHERE ph.resolved_at IS NOT NULL), 0),
         1
       ) AS accuracy_pct
     FROM prediction_history ph
     JOIN matches m  ON ph.match_id  = m.id
     JOIN leagues l  ON m.league_id  = l.id
     WHERE ph.resolved_at IS NOT NULL
       AND l.api_id IN (39,140,78,135,61,2,3)
     GROUP BY l.api_id, l.name
     ORDER BY accuracy_pct DESC NULLS LAST`
  );

  return {
    overall: { ...overallRow, accuracy_pct: displayAccuracy, data_source: dataSource },
    last7days: recent.rows[0],
    recentHistory: history.rows,
    byLeague: byLeague.rows,
  };
}

module.exports = { logPrediction, resolveFinishedPredictions, getAccuracyStats };
