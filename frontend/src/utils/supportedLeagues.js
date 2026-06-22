/**
 * The only leagues shown anywhere in the app.
 * Top 5 domestic + UCL/UEL + international tournaments.
 */
export const SUPPORTED_LEAGUES = [
  { id: 39,  name: 'Premier League',       country: 'England',       flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', shortName: 'PL',  accentColor: '#3d195b' },
  { id: 140, name: 'La Liga',              country: 'Spain',         flag: '🇪🇸', shortName: 'LL',  accentColor: '#ee8707' },
  { id: 78,  name: 'Bundesliga',           country: 'Germany',       flag: '🇩🇪', shortName: 'BL',  accentColor: '#d20515' },
  { id: 135, name: 'Serie A',              country: 'Italy',         flag: '🇮🇹', shortName: 'SA',  accentColor: '#024494' },
  { id: 61,  name: 'Ligue 1',             country: 'France',        flag: '🇫🇷', shortName: 'L1',  accentColor: '#091c3e' },
  { id: 2,   name: 'Champions League',     country: 'Europe',        flag: '⭐', shortName: 'UCL', accentColor: '#1a3a6b' },
  { id: 3,   name: 'Europa League',        country: 'Europe',        flag: '🟠', shortName: 'UEL', accentColor: '#c25e00' },
  { id: 40,  name: 'Championship',         country: 'England',       flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', shortName: 'CH',  accentColor: '#1e40af' },
  { id: 88,  name: 'Eredivisie',           country: 'Netherlands',   flag: '🇳🇱', shortName: 'ER',  accentColor: '#ff6900' },
  { id: 94,  name: 'Primeira Liga',        country: 'Portugal',      flag: '🇵🇹', shortName: 'PR',  accentColor: '#1b5e20' },
  { id: 144, name: 'Belgian Pro League',   country: 'Belgium',       flag: '🇧🇪', shortName: 'BPL', accentColor: '#b71c1c' },
  { id: 179, name: 'Scottish Premiership', country: 'Scotland',      flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', shortName: 'SPL', accentColor: '#003876' },
  { id: 203, name: 'Süper Lig',            country: 'Turkey',        flag: '🇹🇷', shortName: 'SL',  accentColor: '#c8102e' },
  { id: 197, name: 'Super League Greece',  country: 'Greece',        flag: '🇬🇷', shortName: 'GSL', accentColor: '#1565c0' },
  { id: 1,   name: 'World Cup',            country: 'International', flag: '🌍', shortName: 'WC',  accentColor: '#c9a84c' },
  { id: 9,   name: 'Copa America',         country: 'South America', flag: '🏆', shortName: 'CA',  accentColor: '#003da5' },
];

export const SUPPORTED_IDS   = new Set(SUPPORTED_LEAGUES.map(l => l.id));
export const SUPPORTED_NAMES = new Set(SUPPORTED_LEAGUES.map(l => l.name));

/**
 * Returns true if a match object belongs to one of the supported leagues.
 * Only matches by numeric ID — name matching is intentionally removed because
 * league names like "Ligue 1" and "Premier League" collide with non-European
 * leagues that share the same name (Algeria, Nigeria, Congo, etc.).
 */
export function isSupportedMatch(match) {
  const id = match.league?.id ?? match.league_api_id;
  return id != null && SUPPORTED_IDS.has(Number(id));
}
