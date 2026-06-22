import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';
import '../../widgets/match_visuals.dart';
import '../../widgets/live_ball_sim.dart';

class MatchDetailScreen extends StatefulWidget {
  final int matchId;
  final Map<String, dynamic>? initialData;
  const MatchDetailScreen({super.key, required this.matchId, this.initialData});
  @override
  State<MatchDetailScreen> createState() => _MatchDetailScreenState();
}

class _MatchDetailScreenState extends State<MatchDetailScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabs;
  Map<String, dynamic>? _match;
  List<dynamic> _stats   = [];
  List<dynamic> _events  = [];
  List<dynamic> _lineups = [];
  bool _lineupsPredicted = false; // true when showing a derived probable XI
  List<dynamic> _h2h     = [];
  Map<String, dynamic>? _prediction;
  Map<String, dynamic>? _livePrediction; // in-play prediction (live matches only)
  bool _loading    = true;
  bool _loadError  = false;
  bool _aiLoading  = false;
  bool _liveLoading = false;
  Timer? _liveTimer;          // 30s auto-refresh while the match is live
  List<dynamic>? _prevStats;  // previous stats snapshot → momentum deltas
  double? _momentum;          // 0..1 — who is pressing right now (1 = home)
  int _seenEvents = 0;        // events already shown (so we only toast NEW ones)

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 4, vsync: this);
    _match = widget.initialData;
    _prediction = _predictionFromInitialData(widget.initialData);
    _load();
  }

  @override
  void dispose() { _liveTimer?.cancel(); _tabs.dispose(); super.dispose(); }

  bool get _isLiveNow {
    final s = _match?['fixture']?['status']?['short']?.toString() ?? '';
    return ['1H', 'HT', '2H', 'ET', 'P'].contains(s);
  }

  /// While the match is live: refresh score, stats, events, momentum and the
  /// in-play prediction every 30 seconds — the "real-time" loop.
  void _startLiveLoop() {
    if (!_isLiveNow || _liveTimer != null) return;
    _liveTimer = Timer.periodic(const Duration(seconds: 30), (_) async {
      if (!mounted || !_isLiveNow) { _liveTimer?.cancel(); _liveTimer = null; return; }
      try {
        final results = await Future.wait([
          ApiService().getMatchById(widget.matchId).then((r) => r.data),
          ApiService().getMatchStatistics(widget.matchId).then((r) => r.data),
          ApiService().getMatchEvents(widget.matchId).then((r) => r.data),
        ]);
        if (!mounted) return;
        final ed = results[2] as Map;
        final freshEvents = (ed['events'] as List?) ?? _events;
        // Fire a toast for each NEW event since the last poll (goal/card/pen).
        if (freshEvents.length > _seenEvents) {
          for (var k = _seenEvents; k < freshEvents.length; k++) {
            _notifyEvent(freshEvents[k]);
          }
        }
        _seenEvents = freshEvents.length;
        setState(() {
          final md = results[0] as Map;
          _match = md['match'] ?? md['response']?[0] ?? _match;
          _prevStats = _stats.isNotEmpty ? List.from(_stats) : _prevStats;
          final sd = results[1] as Map;
          _stats = sd['statistics'] ?? sd['response'] ?? _stats;
          _events = freshEvents;
          _momentum = _computeMomentum();
        });
        _fetchLivePrediction();
      } catch (_) {/* next tick retries */}
    });
  }

  /// Pop an in-match notification for a live event (goal / card / penalty).
  void _notifyEvent(dynamic e) {
    final type   = (e['type'] ?? '').toString();
    final detail = (e['detail'] ?? '').toString();
    final player = (e['player']?['name'] ?? '').toString();
    final team   = (e['team']?['name'] ?? '').toString();
    final elapsed = e['time']?['elapsed'];

    String icon; String title; Color color;
    final d = detail.toLowerCase();
    if (type == 'Goal') {
      icon = d.contains('penalty') ? '⚽🎯' : d.contains('own') ? '⚽😬' : '⚽';
      title = 'GOAL — $team'; color = AppTheme.homeWin;
    } else if (d.contains('red')) {
      icon = '🟥'; title = 'RED CARD — $team'; color = AppTheme.error;
    } else if (d.contains('yellow')) {
      icon = '🟨'; title = 'Yellow card — $team'; color = AppTheme.amber;
    } else if (d.contains('penalty')) {
      icon = '🎯'; title = 'PENALTY — $team'; color = AppTheme.accent;
    } else if (type == 'subst') {
      return; // substitutions are not worth interrupting for
    } else {
      return;
    }

    final messenger = ScaffoldMessenger.maybeOf(context);
    if (messenger == null) return;
    messenger.clearSnackBars();
    messenger.showSnackBar(SnackBar(
      duration: const Duration(seconds: 4),
      behavior: SnackBarBehavior.floating,
      backgroundColor: context.col.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: color.withOpacity(0.6)),
      ),
      content: Row(children: [
        Text(icon, style: const TextStyle(fontSize: 20)),
        const SizedBox(width: 10),
        Expanded(child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(elapsed != null ? "$title  ·  $elapsed'" : title,
                style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w800)),
            if (player.isNotEmpty)
              Text(player, style: TextStyle(color: context.col.textSec, fontSize: 11.5)),
          ],
        )),
      ]),
    ));
  }

  /// Live pressure 0..1 (1 = home dominating): possession split + the change
  /// in shots / shots-on-target / corners since the previous 30s snapshot.
  double? _computeMomentum() {
    if (_stats.length < 2) return null;
    final hs = _stats[0]['statistics'] as List?;
    final as_ = _stats[1]['statistics'] as List?;
    final hPoss = _statBy(hs, ['Ball Possession']).toDouble();
    final aPoss = _statBy(as_, ['Ball Possession']).toDouble();
    double m = 0.5;
    if (hPoss + aPoss > 0) m += (hPoss - aPoss) / 100 * 0.35;
    if (_prevStats != null && _prevStats!.length >= 2) {
      final ph = _prevStats![0]['statistics'] as List?;
      final pa = _prevStats![1]['statistics'] as List?;
      num d(List? now, List? prev, String t, num w) =>
          (_statBy(now, [t]) - _statBy(prev, [t])) * w;
      final dH = d(hs, ph, 'Total Shots', 1) + d(hs, ph, 'Shots on Goal', 2) +
          d(hs, ph, 'Corner Kicks', 1);
      final dA = d(as_, pa, 'Total Shots', 1) + d(as_, pa, 'Shots on Goal', 2) +
          d(as_, pa, 'Corner Kicks', 1);
      m += (dH - dA) * 0.05;
    }
    return m.clamp(0.06, 0.94);
  }

  Map<String, dynamic>? _predictionFromInitialData(Map<String, dynamic>? data) {
    if (data == null) return null;
    final probs  = data['probabilities'] as Map?;
    final outcome = data['predicted_outcome'] as String?;
    if (probs != null && outcome != null) {
      final pHome = ((probs['Home Win'] ?? probs['home_win'] ?? probs['home'] ?? 0) as num).toDouble();
      final pDraw = ((probs['Draw']     ?? probs['draw']     ?? 0) as num).toDouble();
      final pAway = ((probs['Away Win'] ?? probs['away_win'] ?? probs['away'] ?? 0) as num).toDouble();
      final cls   = data['predicted_class'];
      final winner = cls == 0 ? 'home' : cls == 2 ? 'away'
          : outcome.toLowerCase().contains('away') ? 'away'
          : outcome.toLowerCase().contains('draw') ? 'draw' : 'home';
      return {
        'winner': winner, 'home_prob': pHome, 'draw_prob': pDraw,
        'away_prob': pAway, 'confidence': ((data['confidence'] ?? 0) as num).toDouble(),
      };
    }
    final pred = data['prediction'] as Map?;
    if (pred != null) return Map<String, dynamic>.from(pred);
    return null;
  }

  Future<void> _load() async {
    setState(() { _loading = true; _loadError = false; });
    try {
      final results = await Future.wait([
        ApiService().getMatchById(widget.matchId)        .then((r) => r.data).catchError((_) => <String,dynamic>{}),
        ApiService().getMatchStatistics(widget.matchId)  .then((r) => r.data).catchError((_) => <String,dynamic>{}),
        ApiService().getMatchEvents(widget.matchId)      .then((r) => r.data).catchError((_) => <String,dynamic>{}),
        ApiService().getAIPredictionForMatch(widget.matchId).then((r) => r.data).catchError((_) => <String,dynamic>{}),
        ApiService().getMatchLineups(widget.matchId)     .then((r) => r.data).catchError((_) => <String,dynamic>{}),
      ]);

      if (!mounted) return;

      final matchData = results[0] as Map;
      final resolvedMatch = matchData['match'] ?? matchData['response']?[0] ?? _match;

      // Fetch H2H once we know the team IDs
      List<dynamic> h2hList = [];
      try {
        final homeTeamId = resolvedMatch?['teams']?['home']?['id'] as int?;
        final awayTeamId = resolvedMatch?['teams']?['away']?['id'] as int?;
        if (homeTeamId != null && awayTeamId != null) {
          final h2hRes  = await ApiService().getH2H(homeTeamId, awayTeamId);
          final h2hData = h2hRes.data as Map?;
          h2hList = h2hData?['h2h'] ?? h2hData?['response'] ?? [];
        }
      } catch (_) {}

      if (!mounted) return;
      setState(() {
        _match = resolvedMatch;

        final statsData = results[1] as Map;
        _stats = statsData['statistics'] ?? statsData['response'] ?? [];

        final eventsData = results[2] as Map;
        _events = eventsData['events'] ?? [];
        _seenEvents = _events.length; // baseline — only toast events that arrive later

        final aiData    = results[3] as Map;
        final dbPred    = aiData['prediction'] as Map<String, dynamic>?;
        _prediction     = dbPred ?? _prediction;

        final lineupsData = results[4] as Map;
        _lineups = lineupsData['lineups'] ?? lineupsData['response'] ?? [];
        _lineupsPredicted = false;

        _h2h    = h2hList;
        _loading = false;
      });

      // No official lineups yet → show a predicted XI (each team's last lineup).
      if (!_hasRealLineups) _fetchPredictedLineups();

      // If still no AI prediction and match is live, fetch on-demand
      if (_prediction == null) _fetchAIPrediction();
      // Live in-play prediction (updates with the current score + stats)
      _fetchLivePrediction();
      // Real-time loop: momentum + 30s refresh while live
      if (_isLiveNow) {
        setState(() => _momentum = _computeMomentum());
        _startLiveLoop();
      }
    } catch (_) {
      if (mounted) setState(() { _loading = false; _loadError = true; });
    }
  }

  // Pull a numeric statistic (e.g. "Total Shots") out of an API-Football stats list.
  num _statBy(List? list, List<String> types) {
    if (list == null) return 0;
    for (final s in list) {
      final t = s['type']?.toString().toLowerCase() ?? '';
      if (types.any((x) => t == x.toLowerCase())) {
        final v = s['value'];
        if (v == null) return 0;
        if (v is num) return v;
        return num.tryParse(v.toString().replaceAll('%', '').trim()) ?? 0;
      }
    }
    return 0;
  }

  // True when the API returned a real lineup with starters (not just empty
  // team shells) for at least one side.
  bool get _hasRealLineups => _lineups.any((l) =>
      l is Map && ((l['startXI'] as List?)?.isNotEmpty ?? false));

  // Fetch a probable XI (each team's most recent lineup) for matches whose
  // official lineups aren't published yet.
  Future<void> _fetchPredictedLineups() async {
    try {
      final res  = await ApiService().getPredictedLineups(widget.matchId);
      final data = res.data is Map ? res.data as Map : {};
      final lus  = (data['lineups'] as List?) ?? [];
      final hasXI = lus.any((l) => l is Map && ((l['startXI'] as List?)?.isNotEmpty ?? false));
      if (mounted && hasXI && !_hasRealLineups) {
        setState(() { _lineups = lus; _lineupsPredicted = true; });
      }
    } catch (_) { /* keep the "not available yet" empty state */ }
  }

  Future<void> _fetchLivePrediction() async {
    final fixture = _match?['fixture'] ?? {};
    final status  = fixture['status']?['short']?.toString() ?? '';
    final isLive  = ['1H', 'HT', '2H', 'ET', 'P'].contains(status);
    if (!isLive || _stats.length < 2) return;

    final goals    = _match?['goals'] ?? {};
    final elapsed  = fixture['status']?['elapsed'] ?? 45;
    final hs = _stats[0]['statistics'] as List?;
    final as_ = _stats[1]['statistics'] as List?;

    final payload = {
      'fixtureId':   widget.matchId,
      'home_goals':  (goals['home'] ?? 0),
      'away_goals':  (goals['away'] ?? 0),
      'elapsed':     elapsed,
      'home_shots':  _statBy(hs, ['Total Shots']),
      'away_shots':  _statBy(as_, ['Total Shots']),
      'home_sot':    _statBy(hs, ['Shots on Goal', 'Shots on Target']),
      'away_sot':    _statBy(as_, ['Shots on Goal', 'Shots on Target']),
      'home_corners':_statBy(hs, ['Corner Kicks']),
      'away_corners':_statBy(as_, ['Corner Kicks']),
      'home_yellow': _statBy(hs, ['Yellow Cards']),
      'away_yellow': _statBy(as_, ['Yellow Cards']),
      'home_red':    _statBy(hs, ['Red Cards']),
      'away_red':    _statBy(as_, ['Red Cards']),
    };

    setState(() => _liveLoading = true);
    try {
      final res = await ApiService().getLivePrediction(payload);
      final data = res.data is Map ? (res.data['data'] ?? res.data) as Map : null;
      final probs = data?['probabilities'] as Map?;
      final outcome = data?['predicted_outcome'] as String?;
      if (!mounted) return;
      if (probs != null && outcome != null) {
        final winner = outcome.toLowerCase().contains('away') ? 'away'
            : outcome.toLowerCase().contains('draw') ? 'draw' : 'home';
        setState(() {
          _livePrediction = {
            'winner': winner,
            'home_prob': ((probs['Home Win'] ?? 0) as num).toDouble(),
            'draw_prob': ((probs['Draw'] ?? 0) as num).toDouble(),
            'away_prob': ((probs['Away Win'] ?? 0) as num).toDouble(),
            'confidence': ((data?['confidence'] ?? 0) as num).toDouble(),
            'elapsed': elapsed,
          };
          _liveLoading = false;
        });
      } else {
        setState(() => _liveLoading = false);
      }
    } catch (_) {
      if (mounted) setState(() => _liveLoading = false);
    }
  }

  Future<void> _fetchAIPrediction() async {
    final home = _match?['teams']?['home'];
    final away = _match?['teams']?['away'];
    final homeId   = home?['id'] as int?;
    final awayId   = away?['id'] as int?;
    final leagueId = _match?['league']?['id'] as int?;
    if (homeId == null || awayId == null) return;

    setState(() => _aiLoading = true);
    try {
      final res = await ApiService().getAIMatchPrediction(
        homeId, awayId, leagueId: leagueId, matchApiId: widget.matchId);
      final data = res.data as Map?;
      if (!mounted) return;
      // backend returns { predicted_outcome, probabilities, confidence, ... }
      final probs = (data?['probabilities'] ?? data?['data']?['probabilities']) as Map?;
      final outcome = (data?['predicted_outcome'] ?? data?['data']?['predicted_outcome']) as String?;
      if (probs != null && outcome != null) {
        final pHome = ((probs['Home Win'] ?? 0) as num).toDouble();
        final pDraw = ((probs['Draw'] ?? 0) as num).toDouble();
        final pAway = ((probs['Away Win'] ?? 0) as num).toDouble();
        final conf  = ((data?['confidence'] ?? data?['data']?['confidence'] ?? 0) as num).toDouble();
        final winner = outcome.toLowerCase().contains('away') ? 'away'
            : outcome.toLowerCase().contains('draw') ? 'draw' : 'home';
        setState(() {
          _prediction = {'winner': winner, 'home_prob': pHome, 'draw_prob': pDraw,
              'away_prob': pAway, 'confidence': conf};
          _aiLoading = false;
        });
      } else {
        if (mounted) setState(() => _aiLoading = false);
      }
    } catch (_) {
      if (mounted) setState(() => _aiLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final home    = _match?['teams']?['home'] ?? {};
    final away    = _match?['teams']?['away'] ?? {};
    final goals   = _match?['goals'] ?? {};
    final fixture = _match?['fixture'] ?? {};
    final league  = _match?['league'] ?? {};
    final status  = fixture['status']?['short'] ?? '';
    final elapsed = fixture['status']?['elapsed'];
    final isLive  = ['1H','HT','2H','ET','P'].contains(status);
    final isDone  = ['FT','AET','PEN'].contains(status);

    return Scaffold(
      backgroundColor: context.col.bg,
      body: Column(children: [
        _ScoreHeader(
          home: home, away: away, goals: goals,
          league: league, isLive: isLive, isDone: isDone,
          status: status, elapsed: elapsed,
          onBack: () { if (context.canPop()) context.pop(); else context.go('/home'); },
        ),
        Container(
          color: context.col.surface,
          child: TabBar(
            controller: _tabs,
            labelColor: AppTheme.primary,
            unselectedLabelColor: context.col.textMut,
            indicatorColor: AppTheme.primary,
            indicatorWeight: 2,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
            unselectedLabelStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
            tabs: const [
              Tab(text: 'Overview'),
              Tab(text: 'Lineups'),
              Tab(text: 'Stats'),
              Tab(text: 'AI Pick'),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator(color: AppTheme.primary))
              : _loadError
                  ? Center(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        Icon(Icons.wifi_off_rounded,
                            color: context.col.textMut.withOpacity(0.5), size: 52),
                        const SizedBox(height: 12),
                        Text('Failed to load match data',
                            style: TextStyle(color: context.col.textSec, fontSize: 15,
                                fontWeight: FontWeight.w600)),
                        const SizedBox(height: 6),
                        Text('Check your connection and try again',
                            style: TextStyle(color: context.col.textMut, fontSize: 12)),
                        const SizedBox(height: 20),
                        GestureDetector(
                          onTap: _load,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
                            decoration: BoxDecoration(
                              color: AppTheme.primary.withOpacity(0.12),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: AppTheme.primary.withOpacity(0.4)),
                            ),
                            child: Row(mainAxisSize: MainAxisSize.min, children: const [
                              Icon(Icons.refresh_rounded, color: AppTheme.primary, size: 16),
                              SizedBox(width: 8),
                              Text('Retry', style: TextStyle(color: AppTheme.primary,
                                  fontWeight: FontWeight.w700, fontSize: 14)),
                            ]),
                          ),
                        ),
                      ]),
                    )
                  : TabBarView(
                  controller: _tabs,
                  children: [
                    _OverviewTab(match: _match ?? {}, events: _events, h2h: _h2h,
                        momentum: isLive ? _momentum : null,
                        lineups: isLive ? _lineups : const []),
                    _LineupsTab(lineups: _lineups, home: home, away: away,
                        predicted: _lineupsPredicted),
                    _StatsTab(stats: _stats, home: home, away: away),
                    _AIPredictionTab(
                      prediction: _prediction,
                      livePrediction: _livePrediction,
                      liveLoading: _liveLoading,
                      aiLoading: _aiLoading,
                      home: home, away: away,
                      onRetry: _fetchAIPrediction,
                    ),
                  ],
                ),
        ),
      ]),
    );
  }
}

// ── Score header ──────────────────────────────────────────────────────────────

class _ScoreHeader extends StatelessWidget {
  final Map home, away, goals, league;
  final bool isLive, isDone;
  final String status;
  final int? elapsed;
  final VoidCallback onBack;
  const _ScoreHeader({
    required this.home, required this.away, required this.goals,
    required this.league, required this.isLive, required this.isDone,
    required this.status, required this.elapsed, required this.onBack,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: context.col.surface,
        border: Border(bottom: BorderSide(color: context.col.border, width: 0.5)),
      ),
      child: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 8, 16, 0),
            child: Row(children: [
              IconButton(
                icon: Icon(Icons.arrow_back_ios_new_rounded,
                    color: context.col.textSec, size: 18),
                onPressed: onBack,
              ),
              Expanded(child: Column(children: [
                if (league['logo'] != null)
                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    SizedBox(
                      width: 14, height: 14,
                      child: Image.network(league['logo'].toString(),
                        fit: BoxFit.contain,
                        errorBuilder: (_, __, ___) => const SizedBox()),
                    ),
                    const SizedBox(width: 5),
                    Text(league['name'] ?? '',
                      style: TextStyle(color: context.col.textSec, fontSize: 11,
                          fontWeight: FontWeight.w600, letterSpacing: 0.3)),
                  ]),
                const SizedBox(height: 4),
                if (isLive)
                  LiveBadge(elapsed: elapsed?.toString())
                else
                  Text(isDone ? 'Full Time' : status.isEmpty ? 'Upcoming' : status,
                    style: TextStyle(color: context.col.textMut, fontSize: 10)),
              ])),
              const SizedBox(width: 48),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Row(children: [
              Expanded(child: GestureDetector(
                onTap: home['id'] != null
                    ? () => context.push('/team/${home['id']}',
                          extra: {'name': home['name'], 'logo': home['logo']})
                    : null,
                child: Column(children: [
                  _TeamLogo(url: home['logo']?.toString(), size: 52,
                    glow: (isLive || isDone) && (goals['home'] ?? 0) >= (goals['away'] ?? 0)),
                  const SizedBox(height: 6),
                  Text(home['name'] ?? '', textAlign: TextAlign.center,
                    style: TextStyle(color: context.col.textPri,
                        fontSize: 12, fontWeight: FontWeight.w700), maxLines: 2),
                ]),
              )),
              Container(
                margin: const EdgeInsets.symmetric(horizontal: 8),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                decoration: BoxDecoration(
                  color: context.col.bg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: isLive ? AppTheme.primary.withOpacity(0.5) : context.col.border,
                    width: isLive ? 1.2 : 0.8,
                  ),
                  boxShadow: isLive
                      ? [BoxShadow(color: AppTheme.primary.withOpacity(0.15),
                          blurRadius: 20, spreadRadius: 2)]
                      : [],
                ),
                child: (isDone || isLive)
                    ? Row(mainAxisSize: MainAxisSize.min, children: [
                        Text('${goals['home'] ?? 0}', style: TextStyle(
                          color: isLive ? AppTheme.primary : context.col.textPri,
                          fontSize: 34, fontWeight: FontWeight.w900)),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          child: Text('—', style: TextStyle(
                            color: context.col.textMut.withOpacity(0.4),
                            fontSize: 22, fontWeight: FontWeight.w300)),
                        ),
                        Text('${goals['away'] ?? 0}', style: TextStyle(
                          color: context.col.textSec,
                          fontSize: 34, fontWeight: FontWeight.w900)),
                      ])
                    : Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Text('VS', style: TextStyle(color: context.col.textMut,
                            fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 2)),
                      ),
              ),
              Expanded(child: GestureDetector(
                onTap: away['id'] != null
                    ? () => context.push('/team/${away['id']}',
                          extra: {'name': away['name'], 'logo': away['logo']})
                    : null,
                child: Column(children: [
                  _TeamLogo(url: away['logo']?.toString(), size: 52,
                    glow: (isLive || isDone) && (goals['away'] ?? 0) > (goals['home'] ?? 0)),
                  const SizedBox(height: 6),
                  Text(away['name'] ?? '', textAlign: TextAlign.center,
                    style: TextStyle(color: context.col.textPri,
                        fontSize: 12, fontWeight: FontWeight.w700), maxLines: 2),
                ]),
              )),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _TeamLogo extends StatelessWidget {
  final String? url;
  final double size;
  final bool glow;
  const _TeamLogo({this.url, required this.size, this.glow = false});

  @override
  Widget build(BuildContext context) => Container(
    width: size + 12, height: size + 12,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: context.col.surface2,
      border: Border.all(
        color: glow ? AppTheme.primary.withOpacity(0.5) : context.col.border,
        width: glow ? 1.5 : 0.8),
      boxShadow: glow ? [BoxShadow(color: AppTheme.primary.withOpacity(0.2),
          blurRadius: 16, spreadRadius: 1)] : [],
    ),
    child: Padding(
      padding: const EdgeInsets.all(8),
      child: url != null && url!.isNotEmpty
          ? Image.network(url!, fit: BoxFit.contain,
              errorBuilder: (_, __, ___) =>
                  Icon(Icons.sports_soccer, color: context.col.textMut, size: size * 0.5))
          : Icon(Icons.sports_soccer, color: context.col.textMut, size: size * 0.5),
    ),
  );
}

// ── Overview tab ──────────────────────────────────────────────────────────────

class _OverviewTab extends StatelessWidget {
  final Map<String, dynamic> match;
  final List<dynamic> events;
  final List<dynamic> h2h;
  final double? momentum; // live pressure 0..1 (null when not live)
  final List<dynamic> lineups; // for the live ball simulation
  const _OverviewTab({required this.match, required this.events, required this.h2h,
      this.momentum, this.lineups = const []});

  @override
  Widget build(BuildContext context) {
    final homeId = match['teams']?['home']?['id'];

    // Build event widgets
    final eventWidgets = events.map<Widget>((e) {
      final teamId = e['team']?['id'];
      final isHome = teamId == homeId;
      final type   = e['type'] ?? '';
      final detail = e['detail'] ?? '';
      final time   = e['time']?['elapsed'] ?? 0;
      final extra  = e['time']?['extra'];
      final player = e['player']?['name'] ?? '';
      final assist = e['assist']?['name'];

      IconData icon;
      Color color;
      if (type == 'Goal') {
        icon = detail.contains('Penalty') ? Icons.sports : Icons.sports_soccer;
        color = AppTheme.primary;
      } else if (detail.contains('Yellow')) {
        icon = Icons.square_rounded; color = AppTheme.amber;
      } else if (detail.contains('Red')) {
        icon = Icons.square_rounded; color = AppTheme.error;
      } else if (type == 'subst') {
        icon = Icons.swap_horiz_rounded; color = context.col.textSec;
      } else {
        icon = Icons.circle; color = context.col.textMut;
      }

      final timeStr = extra != null ? "$time+$extra'" : "$time'";

      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          if (isHome) ...[
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(player, textAlign: TextAlign.right,
                style: TextStyle(
                  color: type == 'Goal' ? context.col.textPri : context.col.textSec,
                  fontSize: 13, fontWeight: type == 'Goal' ? FontWeight.w700 : FontWeight.w500),
                maxLines: 1, overflow: TextOverflow.ellipsis),
              if (assist != null && type == 'Goal')
                Text('↳ $assist', textAlign: TextAlign.right,
                  style: TextStyle(color: context.col.textMut, fontSize: 10)),
            ])),
            const SizedBox(width: 10),
          ] else
            const Expanded(child: SizedBox()),
          Container(
            width: 58, height: 32,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: color.withOpacity(0.1),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: color.withOpacity(0.25), width: 0.8),
            ),
            child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(icon, color: color, size: 11),
              const SizedBox(width: 3),
              Text(timeStr, style: TextStyle(
                  color: color, fontSize: 10, fontWeight: FontWeight.w800)),
            ]),
          ),
          if (!isHome) ...[
            const SizedBox(width: 10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(player,
                style: TextStyle(
                  color: type == 'Goal' ? context.col.textPri : context.col.textSec,
                  fontSize: 13, fontWeight: type == 'Goal' ? FontWeight.w700 : FontWeight.w500),
                maxLines: 1, overflow: TextOverflow.ellipsis),
              if (assist != null && type == 'Goal')
                Text('↳ $assist',
                  style: TextStyle(color: context.col.textMut, fontSize: 10)),
            ])),
          ] else
            const Expanded(child: SizedBox()),
        ]),
      );
    }).toList();

    // H2H section (up to 10 recent matches)
    final h2hSlice = h2h.length > 10 ? h2h.sublist(0, 10) : h2h;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 100),
      children: [
        // ── Live ball simulation (when lineups exist) or momentum bar ────
        if (momentum != null) ...[
          if (lineups.length >= 2 &&
              (((lineups[0] as Map)['startXI'] as List?)?.isNotEmpty ?? false))
            LiveBallSim(
              homeLineup: lineups[0] as Map,
              awayLineup: lineups[1] as Map,
              momentum: momentum!,
              homeName: match['teams']?['home']?['name']?.toString() ?? 'Home',
              awayName: match['teams']?['away']?['name']?.toString() ?? 'Away',
            )
          else
            LiveMomentumBar(
              momentum: momentum!,
              homeName: match['teams']?['home']?['name']?.toString() ?? 'Home',
              awayName: match['teams']?['away']?['name']?.toString() ?? 'Away',
            ),
          const SizedBox(height: 16),
        ],

        // ── Match Events ──────────────────────────────────────────────────
        if (events.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.event_note_outlined,
                  color: context.col.textMut.withOpacity(0.4), size: 48),
              const SizedBox(height: 10),
              Text('No match events',
                  style: TextStyle(color: context.col.textSec, fontSize: 14)),
              const SizedBox(height: 4),
              Text('Events appear here once the match begins',
                  style: TextStyle(color: context.col.textMut, fontSize: 12)),
            ]),
          )
        else ...[
          ...eventWidgets,
        ],

        const SizedBox(height: 24),

        // ── Head-to-Head ──────────────────────────────────────────────────
        Row(children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: AppTheme.blue.withOpacity(0.15),
              shape: BoxShape.circle,
            ),
            child: const Icon(Icons.handshake_outlined, color: AppTheme.blue, size: 14),
          ),
          const SizedBox(width: 8),
          Text('HEAD TO HEAD',
              style: TextStyle(color: context.col.textMut, fontSize: 11,
                  fontWeight: FontWeight.w700, letterSpacing: 0.8)),
        ]),
        const SizedBox(height: 10),

        if (h2hSlice.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 24),
            decoration: BoxDecoration(
              color: context.col.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: context.col.border, width: 0.6),
            ),
            child: Column(children: [
              Icon(Icons.handshake_outlined,
                  color: context.col.textMut.withOpacity(0.35), size: 40),
              const SizedBox(height: 10),
              Text('No previous meetings found',
                  style: TextStyle(color: context.col.textSec, fontSize: 13)),
            ]),
          )
        else
          ...h2hSlice.map<Widget>((game) {
            final f  = game['fixture'] ?? {};
            final t  = game['teams']   ?? {};
            final g  = game['goals']   ?? {};
            final dateStr = (f['date'] as String? ?? '').isNotEmpty
                ? _formatH2HDate(f['date'] as String)
                : '';
            final venue  = f['venue']?['name'] as String? ?? '';
            final hName  = t['home']?['name'] as String? ?? 'Home';
            final aName  = t['away']?['name'] as String? ?? 'Away';
            final hGoals = g['home'] ?? 0;
            final aGoals = g['away'] ?? 0;

            // Determine result from perspective of the current home team
            Color dotColor;
            if (hGoals == aGoals) {
              dotColor = context.col.textMut;
            } else {
              final currentHomeId = match['teams']?['home']?['id'];
              final h2hHomeId     = t['home']?['id'];
              final currentHomeWon = (h2hHomeId == currentHomeId)
                  ? hGoals > aGoals
                  : aGoals > hGoals;
              dotColor = currentHomeWon ? AppTheme.primary : AppTheme.error;
            }

            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: context.col.surface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: context.col.border, width: 0.5),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  // Result dot
                  Container(
                    width: 8, height: 8,
                    decoration: BoxDecoration(
                      color: dotColor,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 8),
                  // Home team
                  Expanded(
                    child: Text(hName,
                      style: TextStyle(color: context.col.textPri, fontSize: 12,
                          fontWeight: FontWeight.w600),
                      maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                  // Score
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                    decoration: BoxDecoration(
                      color: context.col.bg,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: context.col.border, width: 0.5),
                    ),
                    child: Text('$hGoals - $aGoals',
                      style: TextStyle(color: context.col.textPri, fontSize: 12,
                          fontWeight: FontWeight.w800)),
                  ),
                  // Away team
                  Expanded(
                    child: Text(aName, textAlign: TextAlign.right,
                      style: TextStyle(color: context.col.textPri, fontSize: 12,
                          fontWeight: FontWeight.w600),
                      maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                ]),
                if (dateStr.isNotEmpty || venue.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Row(children: [
                    const SizedBox(width: 16),
                    if (dateStr.isNotEmpty)
                      Text(dateStr,
                        style: TextStyle(color: context.col.textMut, fontSize: 10)),
                    if (dateStr.isNotEmpty && venue.isNotEmpty)
                      Text(' · ',
                        style: TextStyle(color: context.col.textMut, fontSize: 10)),
                    if (venue.isNotEmpty)
                      Flexible(child: Text(venue,
                        style: TextStyle(color: context.col.textMut, fontSize: 10),
                        maxLines: 1, overflow: TextOverflow.ellipsis)),
                  ]),
                ],
              ]),
            );
          }).toList(),
      ],
    );
  }

  static String _formatH2HDate(String iso) {
    try {
      final dt = DateTime.parse(iso);
      final months = ['Jan','Feb','Mar','Apr','May','Jun',
                      'Jul','Aug','Sep','Oct','Nov','Dec'];
      return '${dt.day} ${months[dt.month - 1]} ${dt.year}';
    } catch (_) {
      return iso.length >= 10 ? iso.substring(0, 10) : iso;
    }
  }
}

// ── Lineups tab ───────────────────────────────────────────────────────────────

class _LineupsTab extends StatelessWidget {
  final List<dynamic> lineups;
  final Map home, away;
  final bool predicted; // true → derived probable XI (official not out yet)
  const _LineupsTab({required this.lineups, required this.home, required this.away,
      this.predicted = false});

  @override
  Widget build(BuildContext context) {
    if (lineups.isEmpty) {
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.people_outline, color: context.col.textMut.withOpacity(0.4), size: 56),
          const SizedBox(height: 12),
          Text('Lineups not available yet',
            style: TextStyle(color: context.col.textSec, fontSize: 14)),
          const SizedBox(height: 4),
          Text('Usually announced 1 hour before kick-off',
            style: TextStyle(color: context.col.textMut, fontSize: 12)),
        ]),
      );
    }

    final homeLineup = lineups.isNotEmpty ? lineups[0] : {};
    final awayLineup = lineups.length > 1   ? lineups[1] : {};

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
      child: Column(children: [
        // Predicted-XI banner — shown until official lineups are released.
        if (predicted) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: AppTheme.purple.withOpacity(0.12),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppTheme.purple.withOpacity(0.35)),
            ),
            child: Row(children: [
              Icon(Icons.auto_awesome, color: AppTheme.purple, size: 16),
              const SizedBox(width: 8),
              Expanded(child: Text(
                'Predicted XI — based on each team\'s most recent lineup. '
                'Official lineups drop ~1h before kick-off.',
                style: TextStyle(color: context.col.textSec, fontSize: 11.5, height: 1.35))),
            ]),
          ),
          const SizedBox(height: 14),
        ],
        // Interactive 2.5D formation pitch (Aurora skin)
        if (AppTheme.isAurora &&
            ((homeLineup['startXI'] as List?)?.isNotEmpty ?? false)) ...[
          FormationPitch(homeLineup: homeLineup, awayLineup: awayLineup),
          const SizedBox(height: 18),
        ],
        // Formation header
        Row(children: [
          Expanded(child: _FormationChip(
            name: homeLineup['team']?['name'] ?? home['name'] ?? 'Home',
            logo: homeLineup['team']?['logo'] ?? home['logo'],
            formation: homeLineup['formation'] ?? '',
            color: AppTheme.primary,
          )),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 12),
            child: Text('VS', style: TextStyle(
              color: AppTheme.purple, fontSize: 11, fontWeight: FontWeight.w800)),
          ),
          Expanded(child: _FormationChip(
            name: awayLineup['team']?['name'] ?? away['name'] ?? 'Away',
            logo: awayLineup['team']?['logo'] ?? away['logo'],
            formation: awayLineup['formation'] ?? '',
            color: AppTheme.purple,
            rightAlign: true,
          )),
        ]),

        const SizedBox(height: 16),

        // Starting XI
        _LineupSection(
          homeLineup: homeLineup, awayLineup: awayLineup,
          homeColor: AppTheme.primary, awayColor: AppTheme.purple,
        ),
      ]),
    );
  }
}

class _FormationChip extends StatelessWidget {
  final String name, formation;
  final String? logo;
  final Color color;
  final bool rightAlign;
  const _FormationChip({required this.name, this.logo, required this.formation,
      required this.color, this.rightAlign = false});

  @override
  Widget build(BuildContext context) {
    final content = Column(
      crossAxisAlignment: rightAlign ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: rightAlign ? MainAxisAlignment.end : MainAxisAlignment.start,
          children: rightAlign
            ? [
                Text(name, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700),
                  maxLines: 1, overflow: TextOverflow.ellipsis),
                const SizedBox(width: 6),
                if (logo != null) SizedBox(width: 18, height: 18,
                  child: Image.network(logo!, fit: BoxFit.contain,
                    errorBuilder: (_, __, ___) => Icon(Icons.sports_soccer, color: color, size: 12))),
              ]
            : [
                if (logo != null) SizedBox(width: 18, height: 18,
                  child: Image.network(logo!, fit: BoxFit.contain,
                    errorBuilder: (_, __, ___) => Icon(Icons.sports_soccer, color: color, size: 12))),
                const SizedBox(width: 6),
                Flexible(child: Text(name,
                  style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700),
                  maxLines: 1, overflow: TextOverflow.ellipsis)),
              ],
        ),
        if (formation.isNotEmpty) ...[
          const SizedBox(height: 2),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
            decoration: BoxDecoration(
              color: color.withOpacity(0.12),
              borderRadius: BorderRadius.circular(6),
              border: Border.all(color: color.withOpacity(0.3)),
            ),
            child: Text(formation, style: TextStyle(
              color: color, fontSize: 11, fontWeight: FontWeight.w800)),
          ),
        ],
      ],
    );
    return content;
  }
}

class _LineupSection extends StatelessWidget {
  final dynamic homeLineup, awayLineup;
  final Color homeColor, awayColor;
  const _LineupSection({required this.homeLineup, required this.awayLineup,
      required this.homeColor, required this.awayColor});

  List<dynamic> _starters(dynamic lineup) =>
      (lineup?['startXI'] as List? ?? []);
  List<dynamic> _subs(dynamic lineup) =>
      (lineup?['substitutes'] as List? ?? []);

  @override
  Widget build(BuildContext context) {
    final homeStarters = _starters(homeLineup);
    final awayStarters = _starters(awayLineup);
    final homeSubs     = _subs(homeLineup);
    final awaySubs     = _subs(awayLineup);
    final maxStarters  = [homeStarters.length, awayStarters.length].reduce((a,b)=>a>b?a:b);
    final maxSubs      = [homeSubs.length, awaySubs.length].reduce((a,b)=>a>b?a:b);

    return Column(children: [
      // Header
      _sectionHeader('Starting XI', Icons.star_rounded, AppTheme.amber),
      const SizedBox(height: 8),
      // Rows
      ...List.generate(maxStarters, (i) => _PlayerRow(
        homePlayer: i < homeStarters.length ? homeStarters[i] : null,
        awayPlayer: i < awayStarters.length ? awayStarters[i] : null,
        homeColor: homeColor, awayColor: awayColor,
      )),
      const SizedBox(height: 16),
      _sectionHeader('Substitutes', Icons.swap_horiz_rounded, context.col.textMut),
      const SizedBox(height: 8),
      ...List.generate(maxSubs, (i) => _PlayerRow(
        homePlayer: i < homeSubs.length ? homeSubs[i] : null,
        awayPlayer: i < awaySubs.length ? awaySubs[i] : null,
        homeColor: homeColor.withOpacity(0.5), awayColor: awayColor.withOpacity(0.5),
      )),
    ]);
  }

  Widget _sectionHeader(String label, IconData icon, Color color) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
    decoration: BoxDecoration(
      color: color.withOpacity(0.08),
      borderRadius: BorderRadius.circular(8),
      border: Border.all(color: color.withOpacity(0.2)),
    ),
    child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, color: color, size: 12),
      const SizedBox(width: 5),
      Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700)),
    ]),
  );
}

class _PlayerRow extends StatelessWidget {
  final dynamic homePlayer, awayPlayer;
  final Color homeColor, awayColor;
  const _PlayerRow({this.homePlayer, this.awayPlayer,
      required this.homeColor, required this.awayColor});

  String _name(dynamic p)   => p?['player']?['name'] ?? p?['player']?['firstname'] ?? '';
  String _number(dynamic p) => '${p?['player']?['number'] ?? ''}';
  String _pos(dynamic p)    => p?['player']?['pos'] ?? '';

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(children: [
        // Home player
        Expanded(child: homePlayer != null
          ? _PlayerCell(name: _name(homePlayer), number: _number(homePlayer),
              pos: _pos(homePlayer), color: homeColor, rightAlign: false)
          : const SizedBox()),
        // Divider
        Container(width: 1, height: 28, color: context.col.border, margin: const EdgeInsets.symmetric(horizontal: 8)),
        // Away player
        Expanded(child: awayPlayer != null
          ? _PlayerCell(name: _name(awayPlayer), number: _number(awayPlayer),
              pos: _pos(awayPlayer), color: awayColor, rightAlign: true)
          : const SizedBox()),
      ]),
    );
  }
}

class _PlayerCell extends StatelessWidget {
  final String name, number, pos;
  final Color color;
  final bool rightAlign;
  const _PlayerCell({required this.name, required this.number,
      required this.pos, required this.color, required this.rightAlign});

  @override
  Widget build(BuildContext context) {
    final num = Container(
      width: 22, height: 22,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: color.withOpacity(0.15),
        border: Border.all(color: color.withOpacity(0.4)),
      ),
      child: Center(child: Text(number,
        style: TextStyle(color: color, fontSize: 9, fontWeight: FontWeight.w900))),
    );
    final nameWidget = Flexible(child: Column(
      crossAxisAlignment: rightAlign ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Text(name,
          textAlign: rightAlign ? TextAlign.right : TextAlign.left,
          style: TextStyle(color: context.col.textPri, fontSize: 11, fontWeight: FontWeight.w600),
          maxLines: 1, overflow: TextOverflow.ellipsis),
        if (pos.isNotEmpty)
          Text(pos, style: TextStyle(color: color.withOpacity(0.7), fontSize: 9)),
      ],
    ));

    return Row(
      mainAxisAlignment: rightAlign ? MainAxisAlignment.end : MainAxisAlignment.start,
      children: rightAlign ? [nameWidget, const SizedBox(width: 6), num]
                           : [num, const SizedBox(width: 6), nameWidget],
    );
  }
}

// ── Stats tab ─────────────────────────────────────────────────────────────────

class _StatsTab extends StatelessWidget {
  final List<dynamic> stats;
  final Map home, away;
  const _StatsTab({required this.stats, required this.home, required this.away});

  @override
  Widget build(BuildContext context) {
    List<Map<String, dynamic>> rows = [];
    if (stats.length >= 2) {
      final hs = stats[0]['statistics'] as List? ?? [];
      final as_ = stats[1]['statistics'] as List? ?? [];
      for (var i = 0; i < hs.length; i++) {
        rows.add({
          'label': hs[i]['type'],
          'home': hs[i]['value'] ?? '0',
          'away': i < as_.length ? (as_[i]['value'] ?? '0') : '0',
        });
      }
    }

    if (rows.isEmpty) {
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.bar_chart_outlined, color: context.col.textMut.withOpacity(0.4), size: 56),
          const SizedBox(height: 12),
          Text('No statistics available',
              style: TextStyle(color: context.col.textSec, fontSize: 14)),
        ]),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 100),
      itemCount: rows.length + 1,
      separatorBuilder: (_, __) => const SizedBox(height: 4),
      itemBuilder: (context, i) {
        if (i == 0) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(children: [
              Expanded(child: _TeamPill(url: home['logo']?.toString(),
                  name: home['name'] ?? '', color: AppTheme.primary)),
              const SizedBox(width: 8),
              Expanded(child: _TeamPill(url: away['logo']?.toString(),
                  name: away['name'] ?? '', color: AppTheme.purple, rightAlign: true)),
            ]),
          );
        }
        final row = rows[i - 1];
        return _StatRow(
          label: row['label'].toString(),
          homeVal: row['home'].toString(),
          awayVal: row['away'].toString(),
        );
      },
    );
  }
}

class _TeamPill extends StatelessWidget {
  final String? url;
  final String name;
  final Color color;
  final bool rightAlign;
  const _TeamPill({this.url, required this.name, required this.color, this.rightAlign = false});

  @override
  Widget build(BuildContext context) {
    final logo = SizedBox(width: 18, height: 18,
      child: url != null && url!.isNotEmpty
          ? Image.network(url!, fit: BoxFit.contain,
              errorBuilder: (_, __, ___) => Icon(Icons.sports_soccer, color: color, size: 12))
          : Icon(Icons.sports_soccer, color: color, size: 12));
    final text = Text(name,
      style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700),
      maxLines: 1, overflow: TextOverflow.ellipsis);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withOpacity(0.08),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withOpacity(0.2)),
      ),
      child: Row(
        mainAxisAlignment: rightAlign ? MainAxisAlignment.end : MainAxisAlignment.start,
        children: rightAlign ? [text, const SizedBox(width: 6), logo]
                             : [logo, const SizedBox(width: 6), text],
      ),
    );
  }
}

class _StatRow extends StatelessWidget {
  final String label, homeVal, awayVal;
  const _StatRow({required this.label, required this.homeVal, required this.awayVal});

  double _parse(String v) {
    final s = v.replaceAll('%', '');
    return (double.tryParse(s) ?? 0) / (v.contains('%') ? 100 : 1);
  }

  @override
  Widget build(BuildContext context) {
    final h = _parse(homeVal).clamp(0.0, 1.0);
    final a = _parse(awayVal).clamp(0.0, 1.0);
    final total = h + a;
    final hFrac = total > 0 ? h / total : 0.5;
    final aFrac = total > 0 ? a / total : 0.5;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: context.col.border, width: 0.5),
      ),
      child: Column(children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(homeVal, style: const TextStyle(
              color: AppTheme.primary, fontSize: 13, fontWeight: FontWeight.w800)),
          Text(label, style: TextStyle(
              color: context.col.textSec, fontSize: 11, fontWeight: FontWeight.w500)),
          Text(awayVal, style: const TextStyle(
              color: AppTheme.purple, fontSize: 13, fontWeight: FontWeight.w800)),
        ]),
        const SizedBox(height: 7),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: Row(children: [
            Expanded(flex: (hFrac * 100).round().clamp(1, 99),
              child: Container(height: 4, decoration: BoxDecoration(
                gradient: LinearGradient(colors: [AppTheme.primary.withOpacity(0.8), AppTheme.primary])))),
            Expanded(flex: (aFrac * 100).round().clamp(1, 99),
              child: Container(height: 4, decoration: BoxDecoration(
                gradient: LinearGradient(colors: [AppTheme.purple, AppTheme.purple.withOpacity(0.8)])))),
          ]),
        ),
      ]),
    );
  }
}

// ── AI Prediction tab ─────────────────────────────────────────────────────────

class _AIPredictionTab extends StatelessWidget {
  final Map<String, dynamic>? prediction;
  final Map<String, dynamic>? livePrediction;
  final bool liveLoading;
  final bool aiLoading;
  final Map home, away;
  final VoidCallback onRetry;
  const _AIPredictionTab({this.prediction, this.livePrediction,
      this.liveLoading = false, required this.aiLoading,
      required this.home, required this.away, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    if (aiLoading && livePrediction == null) {
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const CircularProgressIndicator(color: AppTheme.purple, strokeWidth: 2.5),
          const SizedBox(height: 14),
          Text('Fetching AI prediction…',
            style: TextStyle(color: context.col.textMut, fontSize: 13)),
        ]),
      );
    }

    if (prediction == null && livePrediction == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(40),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(
              width: 72, height: 72,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: AppTheme.purple.withOpacity(0.1),
                border: Border.all(color: AppTheme.purple.withOpacity(0.3)),
              ),
              child: const Icon(Icons.psychology_outlined, color: AppTheme.purple, size: 36),
            ),
            const SizedBox(height: 16),
            Text('No AI prediction available',
              style: TextStyle(color: context.col.textSec, fontSize: 14)),
            const SizedBox(height: 6),
            Text('The AI service may be offline or this match\nwas not in the prediction window.',
              textAlign: TextAlign.center,
              style: TextStyle(color: context.col.textMut, fontSize: 12, height: 1.5)),
            const SizedBox(height: 20),
            GestureDetector(
              onTap: onRetry,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                decoration: BoxDecoration(
                  color: AppTheme.purple.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppTheme.purple.withOpacity(0.3)),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: const [
                  Icon(Icons.refresh_rounded, color: AppTheme.purple, size: 14),
                  SizedBox(width: 6),
                  Text('Try AI Prediction', style: TextStyle(
                    color: AppTheme.purple, fontWeight: FontWeight.w700, fontSize: 13)),
                ]),
              ),
            ),
          ]),
        ),
      );
    }

    final hasPre = prediction != null;
    final pHome = ((prediction?['home_prob']) ?? 0.0) as num;
    final pDraw = ((prediction?['draw_prob']) ?? 0.0) as num;
    final pAway = ((prediction?['away_prob']) ?? 0.0) as num;
    final winner = prediction?['winner'] ?? '';
    final conf   = ((prediction?['confidence']) ?? 0.0) as num;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(children: [
        // Verdict banner — once the match is resolved, show whether the AI called it
        if (prediction?['is_correct'] != null) ...[
          _VerdictBanner(
            correct: prediction!['is_correct'] == true,
            predicted: prediction!['predicted_outcome']?.toString() ??
                (prediction!['winner'] == 'home' ? 'Home Win'
                 : prediction!['winner'] == 'away' ? 'Away Win' : 'Draw'),
            actual: prediction!['actual_outcome']?.toString() ?? '',
          ),
          const SizedBox(height: 16),
        ],
        if (livePrediction != null) ...[
          _LivePredictionCard(live: livePrediction!, home: home, away: away),
          const SizedBox(height: 16),
        ],
        if (hasPre) ...[
        Row(children: [
          Container(
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
              color: AppTheme.purple.withOpacity(0.15),
              shape: BoxShape.circle,
            ),
            child: const Icon(Icons.psychology, color: AppTheme.purple, size: 16),
          ),
          const SizedBox(width: 8),
          Text(livePrediction != null ? 'PRE-MATCH ANALYSIS' : 'AI ANALYSIS',
              style: TextStyle(color: context.col.textSec,
              fontSize: 13, fontWeight: FontWeight.w700, letterSpacing: 0.5)),
          const Spacer(),
          ConfidenceBadge(confidence: conf.toDouble()),
        ]),

        const SizedBox(height: 16),

        _GlassPanel(title: 'MATCH WINNER', icon: Icons.emoji_events_outlined, iconColor: AppTheme.amber,
          child: Row(children: [
            Expanded(child: _PredOption(label: '1', sub: home['name'] ?? 'Home',
                value: pHome.toDouble(), active: winner == 'home', color: AppTheme.primary)),
            const SizedBox(width: 8),
            Expanded(child: _PredOption(label: 'X', sub: 'Draw',
                value: pDraw.toDouble(), active: winner == 'draw', color: AppTheme.amber)),
            const SizedBox(width: 8),
            Expanded(child: _PredOption(label: '2', sub: away['name'] ?? 'Away',
                value: pAway.toDouble(), active: winner == 'away', color: AppTheme.purple)),
          ]),
        ),

        const SizedBox(height: 12),

        _GlassPanel(title: 'CONFIDENCE', icon: Icons.track_changes, iconColor: AppTheme.primary,
          child: AppTheme.isAurora
              ? Center(child: ConfidenceGauge(
                  confidence: conf.toDouble(),
                  tierLabel: conf >= 0.60 ? 'High' : conf >= 0.45 ? 'Lean' : 'Toss-up'))
              : _ConfBar(value: conf.toDouble())),

        const SizedBox(height: 12),

        _GlassPanel(title: 'WIN PROBABILITY', icon: Icons.bar_chart, iconColor: AppTheme.purple,
          child: Column(children: [
            _ProbBar(label: home['name'] ?? 'Home', value: pHome.toDouble(), color: AppTheme.primary),
            const SizedBox(height: 8),
            _ProbBar(label: 'Draw', value: pDraw.toDouble(), color: AppTheme.amber),
            const SizedBox(height: 8),
            _ProbBar(label: away['name'] ?? 'Away', value: pAway.toDouble(), color: AppTheme.purple),
          ]),
        ),

        const SizedBox(height: 12),

        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: context.col.surface.withOpacity(0.5),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: context.col.border.withOpacity(0.5)),
          ),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(Icons.info_outline, color: context.col.textMut, size: 13),
            const SizedBox(width: 7),
            Expanded(child: Text(
              'AI predictions are based on historical data and statistical models. For informational purposes only.',
              style: TextStyle(color: context.col.textMut, fontSize: 11, height: 1.5))),
          ]),
        ),
        const SizedBox(height: 16),
        ],
      ]),
    );
  }
}

/// Post-match verdict: did the AI's pre-match prediction match the result?
class _VerdictBanner extends StatelessWidget {
  final bool correct;
  final String predicted, actual;
  const _VerdictBanner({required this.correct, required this.predicted, required this.actual});

  @override
  Widget build(BuildContext context) {
    final c = correct ? AppTheme.homeWin : AppTheme.error;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: c.withOpacity(0.08),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: c.withOpacity(0.40)),
      ),
      child: Row(children: [
        Icon(correct ? Icons.verified_rounded : Icons.cancel_outlined, color: c, size: 26),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(correct ? 'AI called it ✓' : 'AI missed this one',
                style: TextStyle(color: c, fontSize: 14, fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text('Predicted $predicted — result was $actual',
                style: TextStyle(color: context.col.textSec, fontSize: 11.5)),
          ]),
        ),
      ]),
    );
  }
}

/// In-play prediction card — updated win probabilities computed from the LIVE
/// match state (score, shots, cards, momentum). Shown only while a match is live.
class _LivePredictionCard extends StatelessWidget {
  final Map<String, dynamic> live;
  final Map home, away;
  const _LivePredictionCard({required this.live, required this.home, required this.away});

  @override
  Widget build(BuildContext context) {
    final pHome = ((live['home_prob']) ?? 0.0) as num;
    final pDraw = ((live['draw_prob']) ?? 0.0) as num;
    final pAway = ((live['away_prob']) ?? 0.0) as num;
    final winner = live['winner'] ?? '';
    final elapsed = live['elapsed'];
    final winnerName = winner == 'home'
        ? (home['name'] ?? 'Home')
        : winner == 'away' ? (away['name'] ?? 'Away') : 'Draw';

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppTheme.live.withOpacity(0.06),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppTheme.live.withOpacity(0.35), width: 1),
        boxShadow: [BoxShadow(color: AppTheme.live.withOpacity(0.12), blurRadius: 14)],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(
              color: AppTheme.live.withOpacity(0.18),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 6, height: 6,
                decoration: const BoxDecoration(color: AppTheme.live, shape: BoxShape.circle)),
              const SizedBox(width: 5),
              const Text('LIVE PREDICTION', style: TextStyle(color: AppTheme.live,
                  fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
            ]),
          ),
          const Spacer(),
          if (elapsed != null)
            Text("$elapsed'  played", style: TextStyle(
                color: context.col.textMut, fontSize: 11, fontWeight: FontWeight.w600)),
        ]),
        const SizedBox(height: 12),
        Text.rich(TextSpan(
          style: TextStyle(color: context.col.textSec, fontSize: 12.5, height: 1.4),
          children: [
            const TextSpan(text: 'Based on the live score & stats, the AI now favours '),
            TextSpan(text: winnerName,
                style: const TextStyle(fontWeight: FontWeight.w800, color: AppTheme.live)),
            const TextSpan(text: '.'),
          ],
        )),
        const SizedBox(height: 14),
        _ProbBar(label: home['name'] ?? 'Home', value: pHome.toDouble(), color: AppTheme.primary),
        const SizedBox(height: 8),
        _ProbBar(label: 'Draw', value: pDraw.toDouble(), color: AppTheme.amber),
        const SizedBox(height: 8),
        _ProbBar(label: away['name'] ?? 'Away', value: pAway.toDouble(), color: AppTheme.purple),
        const SizedBox(height: 6),
        Text('Updates as the match progresses.',
            style: TextStyle(color: context.col.textMut, fontSize: 10.5, fontStyle: FontStyle.italic)),
      ]),
    );
  }
}

// ── Shared panel/widgets ──────────────────────────────────────────────────────

class _GlassPanel extends StatelessWidget {
  final String title;
  final IconData icon;
  final Color iconColor;
  final Widget child;
  const _GlassPanel({required this.title, required this.icon,
      required this.iconColor, required this.child});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: context.col.surface,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: context.col.border, width: 0.8),
      boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.1), blurRadius: 8, offset: const Offset(0, 2))],
    ),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Icon(icon, color: iconColor, size: 14),
        const SizedBox(width: 6),
        Text(title, style: TextStyle(color: context.col.textMut,
            fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.8)),
      ]),
      const SizedBox(height: 14),
      child,
    ]),
  );
}

class _PredOption extends StatelessWidget {
  final String label, sub;
  final double value;
  final bool active;
  final Color color;
  const _PredOption({required this.label, required this.sub, required this.value,
      required this.active, required this.color});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 14),
    decoration: BoxDecoration(
      color: active ? color.withOpacity(0.15) : context.col.surface2,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(
          color: active ? color.withOpacity(0.5) : context.col.border,
          width: active ? 1.5 : 0.8),
      boxShadow: active ? [BoxShadow(color: color.withOpacity(0.2), blurRadius: 12)] : [],
    ),
    child: Column(children: [
      Text(label, style: TextStyle(
          color: active ? color : context.col.textSec,
          fontSize: 20, fontWeight: FontWeight.w900)),
      const SizedBox(height: 5),
      Text('${(value * 100).round()}%', style: TextStyle(
          color: active ? color : context.col.textMut,
          fontSize: 13, fontWeight: FontWeight.w800)),
      const SizedBox(height: 3),
      Text(sub, textAlign: TextAlign.center,
        style: TextStyle(color: context.col.textMut, fontSize: 9),
        maxLines: 1, overflow: TextOverflow.ellipsis),
    ]),
  );
}

class _ConfBar extends StatelessWidget {
  final double value;
  const _ConfBar({required this.value});

  Color get _color {
    if (value >= 0.7) return AppTheme.primary;
    if (value >= 0.5) return AppTheme.amber;
    return AppTheme.error;
  }

  @override
  Widget build(BuildContext context) => Column(children: [
    Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      GradientText('${(value * 100).round()}%',
        style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900),
        colors: value >= 0.7
            ? [AppTheme.primary, const Color(0xFF69F0AE)]
            : value >= 0.5
                ? [AppTheme.amber, const Color(0xFFFDD835)]
                : [AppTheme.error, const Color(0xFFFF5252)]),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(
          color: _color.withOpacity(0.15),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: _color.withOpacity(0.4)),
        ),
        child: Text(value >= 0.7 ? 'HIGH' : value >= 0.5 ? 'MEDIUM' : 'LOW',
          style: TextStyle(color: _color, fontSize: 11,
              fontWeight: FontWeight.w800, letterSpacing: 0.5)),
      ),
    ]),
    const SizedBox(height: 12),
    Stack(children: [
      Container(height: 8, decoration: BoxDecoration(
          color: context.col.surface2, borderRadius: BorderRadius.circular(4))),
      FractionallySizedBox(
        widthFactor: value.clamp(0.0, 1.0),
        child: Container(height: 8, decoration: BoxDecoration(
          gradient: LinearGradient(colors: [_color.withOpacity(0.7), _color]),
          borderRadius: BorderRadius.circular(4),
          boxShadow: [BoxShadow(color: _color.withOpacity(0.4), blurRadius: 6)],
        )),
      ),
    ]),
  ]);
}

class _ProbBar extends StatelessWidget {
  final String label;
  final double value;
  final Color color;
  const _ProbBar({required this.label, required this.value, required this.color});

  @override
  Widget build(BuildContext context) => Row(children: [
    SizedBox(width: 80, child: Text(label,
      style: TextStyle(color: context.col.textSec, fontSize: 12),
      maxLines: 1, overflow: TextOverflow.ellipsis)),
    const SizedBox(width: 10),
    Expanded(child: Stack(children: [
      Container(height: 6, decoration: BoxDecoration(
          color: context.col.surface2, borderRadius: BorderRadius.circular(3))),
      FractionallySizedBox(
        widthFactor: value.clamp(0.0, 1.0),
        child: Container(height: 6, decoration: BoxDecoration(
          gradient: LinearGradient(colors: [color.withOpacity(0.6), color]),
          borderRadius: BorderRadius.circular(3),
          boxShadow: [BoxShadow(color: color.withOpacity(0.3), blurRadius: 4)],
        )),
      ),
    ])),
    const SizedBox(width: 10),
    SizedBox(width: 36, child: Text('${(value * 100).round()}%',
      textAlign: TextAlign.right,
      style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w800))),
  ]);
}
