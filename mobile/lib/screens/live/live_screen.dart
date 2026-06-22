import 'dart:async';
import 'package:flutter/material.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/match_card.dart';
import '../../widgets/visual_components.dart';

class LiveScreen extends StatefulWidget {
  const LiveScreen({super.key});
  @override
  State<LiveScreen> createState() => _LiveScreenState();
}

class _LiveScreenState extends State<LiveScreen>
    with SingleTickerProviderStateMixin {
  List<dynamic> _matches = [];
  Map<String, dynamic>? _nextKickoff; // next NS fixture for the empty-state countdown
  bool _loading = true;
  String? _error;
  Timer? _timer;
  late AnimationController _pulseCtrl;

  @override
  void initState() {
    super.initState();
    _pulseCtrl = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 1200))
      ..repeat(reverse: true);
    _load();
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _pulseCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    if (_matches.isEmpty) setState(() => _loading = true);
    try {
      final res = await ApiService().getLiveMatches();
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        list = (raw['matches'] ?? raw['response'] ?? []) as List? ?? [];
      }
      if (mounted) setState(() { _matches = list; _loading = false; _error = null; });

      // Nothing live → find the next kickoff (today/+2 days) for the countdown
      if (list.isEmpty && _nextKickoff == null) {
        try {
          final now = DateTime.now();
          for (var d = 0; d < 3 && _nextKickoff == null; d++) {
            final day = now.add(Duration(days: d));
            final ds = '${day.year}-${day.month.toString().padLeft(2, '0')}-${day.day.toString().padLeft(2, '0')}';
            final r = await ApiService().getMatchesByDate(ds);
            final ms = (r.data is Map ? (r.data['matches'] ?? []) : []) as List;
            final upcoming = ms.where((m) {
              final ts = (m['fixture']?['timestamp'] ?? 0) as num;
              return m['fixture']?['status']?['short'] == 'NS' &&
                  ts * 1000 > now.millisecondsSinceEpoch;
            }).toList()
              ..sort((a, b) => ((a['fixture']?['timestamp'] ?? 0) as num)
                  .compareTo((b['fixture']?['timestamp'] ?? 0) as num));
            if (upcoming.isNotEmpty && mounted) {
              setState(() => _nextKickoff = Map<String, dynamic>.from(upcoming.first as Map));
            }
          }
        } catch (_) {/* countdown is optional */}
      }
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'Failed to load live matches'; });
    }
  }

  /// "Brazil vs Morocco starts in 2h 14m"
  String? get _countdownText {
    final fx = _nextKickoff;
    if (fx == null) return null;
    final ts = (fx['fixture']?['timestamp'] ?? 0) as num;
    final diff = DateTime.fromMillisecondsSinceEpoch(ts.toInt() * 1000)
        .difference(DateTime.now());
    if (diff.isNegative) return null;
    final h = diff.inHours, m = diff.inMinutes % 60;
    final home = fx['teams']?['home']?['name'] ?? '';
    final away = fx['teams']?['away']?['name'] ?? '';
    final when = h > 0 ? '${h}h ${m}m' : '${m}m';
    return '$home vs $away starts in $when';
  }

  Map<String, List<dynamic>> get _grouped {
    final map = <String, List<dynamic>>{};
    for (final m in _matches) {
      final league = m['league']?['name'] as String? ?? 'Unknown';
      map.putIfAbsent(league, () => []).add(m);
    }
    return map;
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBackground(
      child: SafeArea(
        bottom: false,
        child: Column(children: [
          // Header
          FadeInWidget(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
              child: Row(children: [
                // Pulsing red dot
                AnimatedBuilder(
                  animation: _pulseCtrl,
                  builder: (_, __) => Container(
                    width: 10, height: 10,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: AppTheme.live,
                      boxShadow: [BoxShadow(
                        color: AppTheme.live.withOpacity(0.6 * _pulseCtrl.value),
                        blurRadius: 10 * _pulseCtrl.value,
                        spreadRadius: 2 * _pulseCtrl.value,
                      )],
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Text('Live Matches',
                  style: TextStyle(
                    color: context.col.textPri, fontSize: 22, fontWeight: FontWeight.w900,
                    letterSpacing: -0.5)),
                const Spacer(),
                if (_matches.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                    decoration: BoxDecoration(
                      color: AppTheme.live.withOpacity(0.12),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppTheme.live.withOpacity(0.35)),
                    ),
                    child: Text('${_matches.length} live',
                      style: const TextStyle(
                        color: AppTheme.live, fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
              ]),
            ),
          ),

          // Body
          Expanded(
            child: RefreshIndicator(
              color: AppTheme.live,
              backgroundColor: context.col.surface,
              onRefresh: _load,
              child: _buildBody(),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _buildBody() {
    if (_loading) {
      return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
        AnimatedBuilder(
          animation: _pulseCtrl,
          builder: (_, __) => Container(
            width: 72, height: 72,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: AppTheme.live.withOpacity(0.08 * _pulseCtrl.value),
              border: Border.all(
                color: AppTheme.live.withOpacity(0.4 * _pulseCtrl.value),
                width: 2),
            ),
            child: const Icon(Icons.sports_soccer, color: AppTheme.live, size: 32),
          ),
        ),
        const SizedBox(height: 16),
        Text('Loading live matches...',
          style: TextStyle(color: context.col.textSec, fontSize: 14)),
      ]));
    }

    if (_error != null) {
      return _EmptyLive(message: _error!, onRetry: _load);
    }

    if (_matches.isEmpty) {
      return _EmptyLive(
        message: _countdownText != null
            ? 'No live matches right now\n⏱ ${_countdownText!}'
            : 'No live matches right now',
        onRetry: _load,
      );
    }

    final grouped = _grouped;
    final leagues = grouped.keys.toList();

    return ListView.builder(
      padding: const EdgeInsets.only(bottom: 100),
      itemCount: leagues.length,
      itemBuilder: (_, i) {
        final league = leagues[i];
        final matches = grouped[league]!;
        final first = matches.first;
        final logo = first['league']?['logo'] as String?;

        return FadeInWidget(
          delay: Duration(milliseconds: 60 * i),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
              child: Row(children: [
                Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(
                    color: AppTheme.live.withOpacity(0.08),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: logo != null
                    ? Image.network(logo, width: 16, height: 16,
                        errorBuilder: (_, __, ___) =>
                          const Icon(Icons.emoji_events, color: AppTheme.amber, size: 16))
                    : const Icon(Icons.emoji_events, color: AppTheme.amber, size: 16),
                ),
                const SizedBox(width: 10),
                Text(league,
                  style: TextStyle(
                    color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w700)),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(
                    color: AppTheme.live.withOpacity(0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text('${matches.length}',
                    style: const TextStyle(
                      color: AppTheme.live, fontSize: 11, fontWeight: FontWeight.w800)),
                ),
              ]),
            ),
            ...matches.map((m) => MatchCard(match: Map<String, dynamic>.from(m as Map))),
          ]),
        );
      },
    );
  }
}

class _EmptyLive extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _EmptyLive({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(40),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: 80, height: 80,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: AppTheme.live.withOpacity(0.08),
            border: Border.all(color: AppTheme.live.withOpacity(0.2)),
          ),
          child: const Icon(Icons.sports_soccer, color: AppTheme.live, size: 36),
        ),
        const SizedBox(height: 20),
        Text(message,
          textAlign: TextAlign.center,
          style: TextStyle(color: context.col.textSec, fontSize: 15)),
        const SizedBox(height: 20),
        GestureDetector(
          onTap: onRetry,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 10),
            decoration: BoxDecoration(
              color: AppTheme.live.withOpacity(0.1),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppTheme.live.withOpacity(0.3)),
            ),
            child: const Text('Refresh',
              style: TextStyle(color: AppTheme.live, fontWeight: FontWeight.w700)),
          ),
        ),
      ]),
    ),
  );
}
