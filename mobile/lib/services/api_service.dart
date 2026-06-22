import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import '../config/api_config.dart';
import 'storage_service.dart';

/// Global messenger so the API layer can surface "upgrade required" prompts,
/// and a hook the app sets to deep-link to the subscription screen.
final GlobalKey<ScaffoldMessengerState> rootMessengerKey =
    GlobalKey<ScaffoldMessengerState>();
void Function()? upgradeNavigator;

class ApiService {
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  late final Dio _dio;

  Future<void> init() async {
    _dio = Dio(BaseOptions(
      baseUrl: ApiConfig.baseUrl,
      connectTimeout: ApiConfig.connectTimeout,
      receiveTimeout: ApiConfig.receiveTimeout,
      headers: {'Content-Type': 'application/json'},
    ));

    _dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) async {
        final token = await StorageService.getToken();
        if (token != null) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        return handler.next(options);
      },
      onError: (DioException err, handler) {
        final res = err.response;
        if (res?.statusCode == 403 &&
            res?.data is Map &&
            (res!.data as Map)['upgrade'] == true) {
          final data = res.data as Map;
          final msg = data['upgrade_message']?.toString() ??
              'Upgrade your plan to use this feature.';
          rootMessengerKey.currentState
            ?..hideCurrentSnackBar()
            ..showSnackBar(SnackBar(
              content: Text(msg),
              behavior: SnackBarBehavior.floating,
              duration: const Duration(seconds: 5),
              action: SnackBarAction(
                label: 'Upgrade',
                onPressed: () => upgradeNavigator?.call(),
              ),
            ));
        }
        return handler.next(err);
      },
    ));
  }

  // Subscription plans + feature matrix (single source of truth from backend)
  Future<Response> getPlans() => _dio.get('/plans');

  // ── Auth ───────────────────────────────────────────────────────────────────
  Future<Response> login(String email, String password) =>
      _dio.post('/auth/login', data: {'email': email, 'password': password});

  Future<Response> register(String name, String email, String password, {
    String userType = 'fan',
    String subscriptionTier = 'free',
  }) =>
      _dio.post('/auth/register', data: {
        'full_name': name,
        'email': email,
        'password': password,
        'user_type': userType,
        'subscription_tier': subscriptionTier,
      });

  Future<Response> getProfile() => _dio.get('/auth/profile');

  Future<Response> updateProfile(Map<String, dynamic> data) =>
      _dio.put('/auth/profile', data: data);

  Future<Response> changePassword(String current, String newPass) =>
      _dio.put('/auth/password', data: {'current_password': current, 'new_password': newPass});

  Future<Response> forgotPassword(String email) =>
      _dio.post('/auth/forgot-password', data: {'email': email});

  // ── Matches ────────────────────────────────────────────────────────────────
  Future<Response> getLiveMatches() => _dio.get('/matches/live');

  Future<Response> getMatchesByDate(String date) =>
      _dio.get('/matches/date/$date');

  // Nearest date that actually has matches (skips off-season / WC rest days).
  Future<Response> getNextAvailableDate(String from) =>
      _dio.get('/matches/next-available', queryParameters: {'from': from});

  Future<Response> getMatchById(int id) => _dio.get('/matches/$id');

  Future<Response> getMatchStatistics(int id) =>
      _dio.get('/matches/$id/statistics');

  Future<Response> getMatchEvents(int id) =>
      _dio.get('/matches/$id/events');

  Future<Response> getMatchLineups(int id) =>
      _dio.get('/matches/$id/lineups');

  Future<Response> getPredictedLineups(int id) =>
      _dio.get('/matches/$id/predicted-lineups');

  Future<Response> getH2H(int team1, int team2) =>
      _dio.get('/matches/h2h/$team1/$team2');

  Future<Response> getMatchesByLeague(int leagueId, {int? season}) =>
      _dio.get('/matches/league/$leagueId', queryParameters: {
        if (season != null) 'season': season,
      });

  // ── AI Predictions ─────────────────────────────────────────────────────────
  Future<Response> getAIPicks() => _dio.get('/ai/picks');

  Future<Response> getPredictionAccuracy() =>
      _dio.get('/ai/predictions/accuracy');

  Future<Response> getModelPerformance() =>
      _dio.get('/ai/models/performance');

  Future<Response> updateSubscription(String tier) =>
      _dio.put('/auth/subscription', data: {'tier': tier});

  // ── Payments (demo gateway) ────────────────────────────────────────────────
  Future<Response> checkout(String tier, Map<String, dynamic> card) =>
      _dio.post('/payments/checkout', data: {'tier': tier, 'card': card});

  Future<Response> getPaymentHistory() => _dio.get('/payments/history');

  Future<Response> getNews() => _dio.get('/news');

  Future<Response> getLeagueUpcoming(int leagueId) =>
      _dio.get('/ai/predict/league/$leagueId/upcoming');

  Future<Response> getLeaguePowerRankings(int leagueId) =>
      _dio.get('/ai/predict/league/$leagueId/power-rankings');

  Future<Response> getTitleRace(int leagueId) =>
      _dio.get('/ai/predict/league/$leagueId/title-race');

  Future<Response> predictPlayer(Map<String, dynamic> payload) =>
      _dio.post('/ai/predict/player', data: payload);

  // Rule-based fatigue + injury-risk scoring for a player (Club tier).
  Future<Response> getPlayerFitness(int playerId) =>
      _dio.get('/ai/predict/player/$playerId/fitness');

  // In-play prediction: updated win probabilities from the live match state.
  Future<Response> getLivePrediction(Map<String, dynamic> payload) =>
      _dio.post('/ai/predict/live', data: payload);

  // ── Leagues ────────────────────────────────────────────────────────────────
  Future<Response> getLeagues() => _dio.get('/leagues');

  Future<Response> getLeagueById(int id) => _dio.get('/leagues/$id');

  Future<Response> getStandings(int leagueId, {int? season}) =>
      _dio.get('/standings/$leagueId', queryParameters: {
        if (season != null) 'season': season,
      });

  // ── Teams ──────────────────────────────────────────────────────────────────
  Future<Response> getTeamById(int id) => _dio.get('/teams/$id');

  Future<Response> getTeamsByLeague(int leagueId, {int? season}) =>
      _dio.get('/teams/league/$leagueId', queryParameters: {
        if (season != null) 'season': season,
      });

  Future<Response> getTeamFixtures(int id) =>
      _dio.get('/teams/$id/fixtures');

  Future<Response> getTeamStatistics(int teamId, int leagueId, {int? season}) =>
      _dio.get('/teams/$teamId/statistics', queryParameters: {
        'league': leagueId,
        if (season != null) 'season': season,
      });

  Future<Response> getSquadByTeam(int teamId) =>
      _dio.get('/teams/$teamId/squad');

  Future<Response> searchTeams(String query) =>
      _dio.get('/teams/search', queryParameters: {'q': query});

  // ── Players ────────────────────────────────────────────────────────────────
  Future<Response> getPlayerById(int id, {int? season}) =>
      _dio.get('/players/$id', queryParameters: {
        if (season != null) 'season': season,
      });

  Future<Response> getTopScorers(int leagueId, {int? season}) =>
      _dio.get('/players/top-scorers/$leagueId', queryParameters: {
        if (season != null) 'season': season,
      });

  Future<Response> getTopAssists(int leagueId, {int? season}) =>
      _dio.get('/players/top-assists/$leagueId', queryParameters: {
        if (season != null) 'season': season,
      });

  Future<Response> searchPlayers(String query) =>
      _dio.get('/players/search', queryParameters: {'q': query});

  // AI prediction lookup for a fixture (shown on match detail).
  Future<Response> getAIPredictionForMatch(int matchApiId) =>
      _dio.get('/predictions/ai/$matchApiId');

  // The AI's last-10 resolved predictions (home form strip).
  Future<Response> getRecentForm() => _dio.get('/predictions/recent-form');

  Future<Response> getAIMatchPrediction(int homeId, int awayId,
      {int? leagueId, int? matchApiId}) =>
      _dio.get('/ai/predict/match/$homeId/$awayId', queryParameters: {
        if (leagueId  != null) 'league_api_id': leagueId,
        if (matchApiId != null) 'match_api_id': matchApiId,
      });

  // ── User favorites ─────────────────────────────────────────────────────────
  Future<Response> getFavorites() => _dio.get('/favorites');

  Future<Response> addFavorite(String type, int itemId) =>
      _dio.post('/favorites', data: {'favorite_type': type, 'api_id': itemId});

  Future<Response> removeFavorite(String type, int itemId) =>
      _dio.delete('/favorites/$itemId');

  // ── Notifications ──────────────────────────────────────────────────────────
  Future<Response> getNotifications() => _dio.get('/notifications');

  Future<Response> markAllRead() => _dio.put('/notifications/read-all');

  // ── Analytics ──────────────────────────────────────────────────────────────
  Future<Response> getLeagueOverview(int leagueId, {int? season}) =>
      _dio.get('/analytics/league/$leagueId/overview', queryParameters: {
        if (season != null) 'season': season,
      });

  // ── Coach Dashboard ────────────────────────────────────────────────────────
  Future<Response> getCoachNextMatch(int teamId) =>
      _dio.get('/ai/coach/next-match/$teamId');

  Future<Response> getCoachSquadHealth(int teamId) =>
      _dio.get('/ai/coach/squad-health/$teamId');

  // Manager tools: AI lineup builder + rotation planner (Club tier).
  Future<Response> getManagerLineup(int teamId) =>
      _dio.get('/manager/lineup/$teamId');

  Future<Response> getManagerRotation(int teamId) =>
      _dio.get('/manager/rotation/$teamId');

  Future<Response> getCoachScouting(int teamId) =>
      _dio.get('/ai/coach/scouting/$teamId');
}
