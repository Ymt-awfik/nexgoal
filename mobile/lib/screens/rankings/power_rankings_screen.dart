import 'package:flutter/material.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

class PowerRankingsScreen extends StatefulWidget {
  const PowerRankingsScreen({super.key});
  @override
  State<PowerRankingsScreen> createState() => _PowerRankingsScreenState();
}

class _PowerRankingsScreenState extends State<PowerRankingsScreen> {
  int _selectedLeagueIdx = 0;
  List<dynamic> _rankings = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    final league = kSupportedLeagues[_selectedLeagueIdx];
    try {
      final res = await ApiService().getLeaguePowerRankings(league.id);
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final d = raw['data'] is Map ? raw['data'] : raw;
        list = (d['rankings'] as List?) ?? [];
      }
      if (mounted) setState(() { _rankings = list; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'Failed to load rankings'; });
    }
  }

  Color _bandColor(String band) {
    switch (band.toLowerCase()) {
      case 'elite': return AppTheme.accent;
      case 'strong': return AppTheme.blue;
      case 'average': return AppTheme.amber;
      default: return AppTheme.error;
    }
  }

  @override
  Widget build(BuildContext context) {
    final league = kSupportedLeagues[_selectedLeagueIdx];

    return Scaffold(
      backgroundColor: context.col.bg,
      body: AnimatedBackground(
        child: SafeArea(
          bottom: false,
          child: Column(children: [
            // Header
            FadeInWidget(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
                child: Row(children: [
                  GestureDetector(
                    onTap: () => Navigator.pop(context),
                    child: Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: context.col.surface2,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: context.col.border),
                      ),
                      child: Icon(Icons.arrow_back_ios_new, color: context.col.textSec, size: 16),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: AppTheme.accent.withOpacity(0.12),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppTheme.accent.withOpacity(0.25)),
                    ),
                    child: Icon(Icons.bar_chart_rounded, color: AppTheme.accent, size: 18),
                  ),
                  const SizedBox(width: 10),
                  Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('Power Rankings',
                      style: TextStyle(
                        color: context.col.textPri, fontSize: 20, fontWeight: FontWeight.w900,
                        letterSpacing: -0.4)),
                    Text('AI team strength index',
                      style: TextStyle(color: context.col.textMut, fontSize: 11)),
                  ]),
                ]),
              ),
            ),
            FadeInWidget(
              delay: const Duration(milliseconds: 60),
              child: _LeagueTabs(
                selected: _selectedLeagueIdx,
                onSelect: (i) { setState(() => _selectedLeagueIdx = i); _load(); },
              ),
            ),
            FadeInWidget(
              delay: const Duration(milliseconds: 100),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                  _LegendDot('Elite', AppTheme.accent),
                  const SizedBox(width: 12),
                  _LegendDot('Strong', AppTheme.blue),
                  const SizedBox(width: 12),
                  _LegendDot('Average', AppTheme.amber),
                  const SizedBox(width: 12),
                  _LegendDot('Weak', AppTheme.error),
                ]),
              ),
            ),
            Expanded(child: _loading
              ? Center(child: CircularProgressIndicator(color: AppTheme.accent, strokeWidth: 2.5))
              : _error != null
                ? _ErrorState(message: _error!, onRetry: _load)
                : _rankings.isEmpty
                  ? _EmptyState(onRetry: _load)
                  : RefreshIndicator(
                      color: AppTheme.accent,
                      backgroundColor: context.col.surface,
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 100),
                        itemCount: _rankings.length,
                        itemBuilder: (_, i) => FadeInWidget(
                          delay: Duration(milliseconds: 30 * i.clamp(0, 10)),
                          child: _RankingCard(rank: _rankings[i], position: i + 1),
                        ),
                      ),
                    ),
            ),
          ]),
        ),
      ),
    );
  }
}

Widget _LegendDot(String label, Color color) => Row(mainAxisSize: MainAxisSize.min, children: [
  Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: color)),
  const SizedBox(width: 4),
  // Note: top-level function — no BuildContext for dynamic colors
  Text(label, style: const TextStyle(color: AppTheme.textMut, fontSize: 11)),
]);

class _LeagueTabs extends StatelessWidget {
  final int selected;
  final ValueChanged<int> onSelect;
  const _LeagueTabs({required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 50,
      child: ListView.builder(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        itemCount: kSupportedLeagues.length,
        itemBuilder: (_, i) {
          final league = kSupportedLeagues[i];
          final sel = i == selected;
          return GestureDetector(
            onTap: () => onSelect(i),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: BoxDecoration(
                color: sel ? league.color.withOpacity(0.25) : context.col.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: sel ? league.color.withOpacity(0.7) : context.col.border,
                  width: sel ? 1.2 : 0.8,
                ),
              ),
              child: Center(
                child: Text(
                  '${league.flag} ${league.name}',
                  style: TextStyle(
                    color: sel ? context.col.textPri : context.col.textSec,
                    fontSize: 12,
                    fontWeight: sel ? FontWeight.w700 : FontWeight.w500,
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _RankingCard extends StatelessWidget {
  final dynamic rank;
  final int position;
  const _RankingCard({required this.rank, required this.position});

  Color _bandColor(String band) {
    switch (band.toLowerCase()) {
      case 'elite': return AppTheme.accent;
      case 'strong': return AppTheme.blue;
      case 'average': return AppTheme.amber;
      default: return AppTheme.error;
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = rank['team_name'] as String? ?? rank['name'] as String? ?? 'Team';
    final logo = rank['team_logo'] as String? ?? rank['logo'] as String?;
    final strength = ((rank['overall_strength'] ?? rank['strength'] ?? 0) as num).toDouble();
    final band = rank['band'] as String? ?? 'Average';
    final sub = rank['sub_scores'] as Map? ?? {};
    final standing = (sub['standing'] as num?)?.toDouble() ?? 0;
    final form = (sub['form'] as num?)?.toDouble() ?? 0;
    final attack = (sub['attack'] as num?)?.toDouble() ?? 0;
    final defence = (sub['defence'] as num?)?.toDouble() ?? 0;

    final medal = position == 1 ? '🥇' : position == 2 ? '🥈' : position == 3 ? '🥉' : null;
    final bColor = _bandColor(band);

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: context.col.border, width: 0.8),
        boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.15), blurRadius: 8, offset: const Offset(0,2))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          // Position
          SizedBox(
            width: 32,
            child: medal != null
              ? Text(medal, style: const TextStyle(fontSize: 18))
              : Text('$position',
                  style: TextStyle(
                    color: context.col.textMut, fontSize: 14, fontWeight: FontWeight.w700)),
          ),
          // Logo
          if (logo != null) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: Image.network(logo, width: 32, height: 32, errorBuilder: (_, __, ___) =>
                Container(width: 32, height: 32,
                  decoration: BoxDecoration(color: context.col.surface2, borderRadius: BorderRadius.circular(6)),
                  child: Icon(Icons.sports_soccer, color: context.col.textMut, size: 16))),
            ),
            const SizedBox(width: 10),
          ],
          // Name
          Expanded(
            child: Text(name,
              style: TextStyle(
                color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w700),
              overflow: TextOverflow.ellipsis),
          ),
          // Band chip
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(
              color: bColor.withOpacity(0.12),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: bColor.withOpacity(0.3)),
            ),
            child: Text(band,
              style: TextStyle(color: bColor, fontSize: 11, fontWeight: FontWeight.w700)),
          ),
          const SizedBox(width: 10),
          // Strength score
          Text('${strength.toInt()}',
            style: TextStyle(
              color: bColor, fontSize: 16, fontWeight: FontWeight.w900)),
        ]),
        const SizedBox(height: 10),
        // Overall strength bar
        _ScoreBar(label: 'Overall', value: strength / 100, color: bColor),
        const SizedBox(height: 6),
        // Sub-score bars
        Row(children: [
          Expanded(child: _ScoreBar(label: 'Standing', value: standing / 100, color: AppTheme.aiAccent)),
          const SizedBox(width: 8),
          Expanded(child: _ScoreBar(label: 'Form', value: form / 100, color: AppTheme.accent)),
        ]),
        const SizedBox(height: 4),
        Row(children: [
          Expanded(child: _ScoreBar(label: 'Attack', value: attack / 100, color: AppTheme.amber)),
          const SizedBox(width: 8),
          Expanded(child: _ScoreBar(label: 'Defence', value: defence / 100, color: AppTheme.blue)),
        ]),
      ]),
    );
  }
}

class _ScoreBar extends StatelessWidget {
  final String label;
  final double value;
  final Color color;
  const _ScoreBar({required this.label, required this.value, required this.color});

  @override
  Widget build(BuildContext context) {
    final v = value.clamp(0.0, 1.0);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Text(label, style: TextStyle(color: context.col.textMut, fontSize: 10)),
        Text('${(v * 100).toInt()}', style: TextStyle(color: color, fontSize: 10, fontWeight: FontWeight.w700)),
      ]),
      const SizedBox(height: 3),
      ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: LinearProgressIndicator(
          value: v,
          backgroundColor: context.col.surface2,
          valueColor: AlwaysStoppedAnimation<Color>(color),
          minHeight: 5,
        ),
      ),
    ]);
  }
}

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Icon(Icons.error_outline, color: context.col.textMut, size: 40),
      const SizedBox(height: 12),
      Text(message, style: TextStyle(color: context.col.textSec)),
      const SizedBox(height: 12),
      GestureDetector(
        onTap: onRetry,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
          decoration: BoxDecoration(
            color: AppTheme.accent.withOpacity(0.1),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppTheme.accent.withOpacity(0.3)),
          ),
          child: Text('Retry', style: TextStyle(color: AppTheme.accent)),
        ),
      ),
    ]),
  );
}

class _EmptyState extends StatelessWidget {
  final String message;
  final VoidCallback? onRetry;
  const _EmptyState({this.message = 'No rankings available', this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        width: 80, height: 80,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: AppTheme.accent.withOpacity(0.08),
          border: Border.all(color: AppTheme.accent.withOpacity(0.15)),
        ),
        child: Icon(Icons.bar_chart_outlined, size: 40, color: context.col.textMut),
      ),
      const SizedBox(height: 16),
      Text(message,
        style: TextStyle(color: context.col.textMut, fontSize: 15)),
      const SizedBox(height: 6),
      Text('Rankings will appear once data is available',
        style: TextStyle(color: context.col.textMut, fontSize: 12)),
      if (onRetry != null) ...[
        const SizedBox(height: 16),
        TextButton(
          onPressed: onRetry,
          child: Text('Try Again', style: TextStyle(color: AppTheme.accent)),
        ),
      ],
    ]),
  );
}
