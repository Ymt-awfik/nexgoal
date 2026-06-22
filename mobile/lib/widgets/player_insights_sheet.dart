import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../config/theme.dart';
import '../services/api_service.dart';

/// AI player insights bottom sheet: ML rating (player_rater model) +
/// fatigue / injury-risk scoring. Opened by tapping a player row.
void showPlayerInsightsSheet(BuildContext context, {required Map entry}) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _PlayerInsightsSheet(entry: entry),
  );
}

class _PlayerInsightsSheet extends StatefulWidget {
  final Map entry; // API-Football top-scorers entry: { player, statistics[] }
  const _PlayerInsightsSheet({required this.entry});

  @override
  State<_PlayerInsightsSheet> createState() => _PlayerInsightsSheetState();
}

class _PlayerInsightsSheetState extends State<_PlayerInsightsSheet> {
  Map<String, dynamic>? _rating;   // {predicted_rating, rating_band, percentile}
  Map<String, dynamic>? _fitness;  // {fatigue:{...}, injury_risk:{...}}
  String? _ratingLock, _fitnessLock;
  bool _loading = true;

  Map get _player => widget.entry['player'] as Map? ?? {};
  Map get _stats =>
      ((widget.entry['statistics'] as List?)?.first as Map?) ?? {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final games = _stats['games'] as Map? ?? {};
    final goals = _stats['goals'] as Map? ?? {};
    final shots = _stats['shots'] as Map? ?? {};

    Future<void> rating() async {
      try {
        final res = await ApiService().predictPlayer({
          'goals': goals['total'] ?? 0,
          'assists': goals['assists'] ?? 0,
          'minutes': games['minutes'] ?? 0,
          'appearances': games['appearences'] ?? 0,
          'shots_on_target': shots['on'] ?? 0,
          'position': games['position'] ?? 'Attacker',
          'age': _player['age'] ?? 25,
        });
        final d = res.data is Map ? (res.data['data'] ?? res.data) as Map : {};
        _rating = Map<String, dynamic>.from(d);
      } on DioException catch (e) {
        if (e.response?.statusCode == 403) _ratingLock = 'Scout plan';
      } catch (_) {}
    }

    Future<void> fitness() async {
      final id = _player['id'];
      if (id == null) return;
      try {
        final res = await ApiService().getPlayerFitness(id as int);
        final d = res.data is Map ? (res.data['data'] ?? res.data) as Map : {};
        _fitness = Map<String, dynamic>.from(d);
      } on DioException catch (e) {
        if (e.response?.statusCode == 403) _fitnessLock = 'Club plan';
      } catch (_) {}
    }

    await Future.wait([rating(), fitness()]);
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final team = _stats['team'] as Map? ?? {};
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 28),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 42, height: 4,
            decoration: BoxDecoration(
                color: c.border, borderRadius: BorderRadius.circular(2))),
        const SizedBox(height: 16),

        // Header
        Row(children: [
          ClipOval(
            child: (_player['photo'] ?? '').toString().isNotEmpty
                ? Image.network(_player['photo'].toString(), width: 52, height: 52,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => _fallbackAvatar(c))
                : _fallbackAvatar(c),
          ),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_player['name']?.toString() ?? 'Player',
                style: TextStyle(color: c.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text('${team['name'] ?? ''} · ${(_stats['games'] as Map?)?['position'] ?? ''}',
                style: TextStyle(color: c.textMut, fontSize: 11.5)),
          ])),
          if (team['id'] != null)
            TextButton(
              onPressed: () {
                Navigator.pop(context);
                context.push('/team/${team['id']}');
              },
              child: Text('Team →',
                  style: TextStyle(color: AppTheme.accent, fontSize: 12,
                      fontWeight: FontWeight.w700)),
            ),
        ]),
        const SizedBox(height: 18),

        if (_loading)
          Padding(
            padding: const EdgeInsets.all(28),
            child: CircularProgressIndicator(color: AppTheme.accent, strokeWidth: 2.5),
          )
        else ...[
          // AI rating
          _panel(context, Icons.auto_awesome_rounded, 'AI PERFORMANCE RATING',
              locked: _ratingLock,
              child: _rating == null
                  ? null
                  : Row(children: [
                      Text('${((_rating!['predicted_rating'] ?? 0) as num).toStringAsFixed(1)}',
                          style: TextStyle(color: AppTheme.accent, fontSize: 34,
                              fontWeight: FontWeight.w900, height: 1)),
                      const SizedBox(width: 4),
                      Text('/10', style: TextStyle(color: c.textMut, fontSize: 13)),
                      const SizedBox(width: 14),
                      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(_rating!['rating_band']?.toString() ?? '',
                            style: TextStyle(color: c.textPri, fontSize: 14,
                                fontWeight: FontWeight.w800)),
                        Text('Top ${100 - ((_rating!['percentile'] ?? 50) as num).round()}% of players',
                            style: TextStyle(color: c.textMut, fontSize: 11)),
                      ]),
                    ])),
          const SizedBox(height: 10),

          // Fitness & injury risk
          _panel(context, Icons.monitor_heart_rounded, 'FATIGUE & INJURY RISK',
              locked: _fitnessLock,
              child: _fitness == null
                  ? null
                  : Column(children: [
                      _meter(context, 'Fatigue',
                          ((_fitness!['fatigue']?['score'] ?? 0) as num).toDouble(),
                          _fitness!['fatigue']?['band']?.toString() ?? ''),
                      const SizedBox(height: 10),
                      _meter(context, 'Injury risk',
                          ((_fitness!['injury_risk']?['percentage'] ?? 0) as num).toDouble(),
                          _fitness!['injury_risk']?['level']?.toString() ?? ''),
                    ])),
        ],
      ]),
    );
  }

  Widget _fallbackAvatar(AppColors c) => Container(
        width: 52, height: 52, color: c.surface2,
        child: Icon(Icons.person, color: c.textMut),
      );

  Widget _panel(BuildContext context, IconData icon, String title,
      {String? locked, Widget? child}) {
    final c = context.col;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: c.surface2.withOpacity(0.5),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: c.border),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(icon, color: AppTheme.accent, size: 14),
          const SizedBox(width: 6),
          Text(title, style: TextStyle(color: c.textMut, fontSize: 10.5,
              fontWeight: FontWeight.w800, letterSpacing: 0.5)),
        ]),
        const SizedBox(height: 10),
        if (locked != null)
          Row(children: [
            Icon(Icons.lock_rounded, color: c.textMut, size: 15),
            const SizedBox(width: 7),
            Expanded(child: Text('Upgrade to the $locked to unlock',
                style: TextStyle(color: c.textSec, fontSize: 12))),
            TextButton(
              onPressed: () { Navigator.pop(context); context.push('/subscription'); },
              child: Text('Upgrade', style: TextStyle(color: AppTheme.accent,
                  fontSize: 12, fontWeight: FontWeight.w700)),
            ),
          ])
        else if (child != null)
          child
        else
          Text('Not available for this player',
              style: TextStyle(color: c.textMut, fontSize: 12)),
      ]),
    );
  }

  Widget _meter(BuildContext context, String label, double value, String band) {
    final c = context.col;
    final color = value >= 60 ? AppTheme.error
        : value >= 40 ? AppTheme.amber : AppTheme.homeWin;
    return Row(children: [
      SizedBox(width: 76, child: Text(label,
          style: TextStyle(color: c.textSec, fontSize: 11.5))),
      Expanded(child: ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: Stack(children: [
          Container(height: 8, color: c.surface2),
          FractionallySizedBox(
            widthFactor: (value / 100).clamp(0.0, 1.0),
            child: Container(height: 8, color: color),
          ),
        ]),
      )),
      const SizedBox(width: 10),
      SizedBox(width: 86, child: Text('${value.toStringAsFixed(0)} · $band',
          textAlign: TextAlign.right,
          style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w700))),
    ]);
  }
}
