import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

// Subscription tier ranking — keep in sync with backend config/tiers.js.
int _tierRank(String t) =>
    const {'free': 0, 'scout': 1, 'analyst': 2, 'club': 3, 'club_pro': 4}[t] ?? 0;

// Brand accent for AI screens: classic = purple, Aurora = electric cyan.
Color get _brand => AppTheme.isAurora ? AppTheme.accent : _brand;

class PredictionsScreen extends StatefulWidget {
  const PredictionsScreen({super.key});
  @override
  State<PredictionsScreen> createState() => _PredictionsScreenState();
}

class _PredictionsScreenState extends State<PredictionsScreen>
    with SingleTickerProviderStateMixin {
  int _selectedLeagueIdx = 0;
  List<dynamic> _predictions = [];
  bool _loading = true;
  bool _highOnly = false; // 🔥 show only high-confidence picks
  String? _error;
  late TabController _tabCtrl;

  List<dynamic> get _visible => _highOnly
      ? _predictions.where((p) {
          final tier = p['confidence_tier']?.toString();
          final conf = ((p['confidence'] ?? 0) as num).toDouble();
          return tier == 'High' || conf >= 0.60;
        }).toList()
      : _predictions;

  @override
  void initState() {
    super.initState();
    // Open on a league that has live fixtures. During the World Cup the club
    // leagues are off-season (empty), so default to the World Cup tab.
    final wcIdx = kSupportedLeagues.indexWhere((l) => l.id == 1);
    _selectedLeagueIdx = wcIdx >= 0 ? wcIdx : 0;
    _tabCtrl = TabController(
      length: kSupportedLeagues.length, vsync: this, initialIndex: _selectedLeagueIdx);
    _tabCtrl.addListener(() {
      if (!_tabCtrl.indexIsChanging) {
        setState(() => _selectedLeagueIdx = _tabCtrl.index);
        _load();
      }
    });
    _load();
  }

  @override
  void dispose() { _tabCtrl.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    final league = kSupportedLeagues[_selectedLeagueIdx];
    try {
      final res = await ApiService().getLeagueUpcoming(league.id);
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final outer = raw['data'] is Map ? raw['data'] : raw;
        if (outer is Map) {
          final inner = outer['data'] is Map ? outer['data'] : outer;
          list = (inner['predictions'] as List?) ?? (outer['predictions'] as List?) ?? [];
        }
      }
      if (mounted) setState(() { _predictions = list; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'No predictions available yet'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final league = kSupportedLeagues[_selectedLeagueIdx];
    final tier = context.watch<AuthProvider>().user?['subscription_tier']?.toString() ?? 'free';
    final perfLocked  = _tierRank(tier) < _tierRank('analyst'); // AI performance = Analyst
    final ranksLocked = _tierRank(tier) < _tierRank('scout');   // Power rankings = Scout

    return AnimatedBackground(
      child: SafeArea(
        bottom: false,
        child: Column(children: [
          // ── Header ─────────────────────────────────────────────────────────
          FadeInWidget(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
              child: Row(children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: _brand.withOpacity(0.15),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: _brand.withOpacity(0.3)),
                  ),
                  child: Icon(Icons.psychology, color: _brand, size: 20),
                ),
                const SizedBox(width: 10),
                // Flexible so the title can never push the action pills off-screen.
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('AI Predictions',
                      maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: context.col.textPri, fontSize: 20, fontWeight: FontWeight.w900,
                        letterSpacing: -0.5)),
                    Text('ML-powered forecasts',
                      maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: context.col.textMut, fontSize: 11)),
                  ]),
                ),
                const SizedBox(width: 8),
                _HeaderPill(
                  label: 'AI Performance',
                  icon: Icons.query_stats,
                  color: AppTheme.blue,
                  locked: perfLocked,
                  onTap: () => context.push(perfLocked ? '/subscription' : '/ai-performance'),
                ),
                const SizedBox(width: 8),
                _HeaderPill(
                  label: 'Power Rankings',
                  icon: Icons.leaderboard,
                  color: AppTheme.primary,
                  locked: ranksLocked,
                  onTap: () => context.push(ranksLocked ? '/subscription' : '/rankings'),
                ),
              ]),
            ),
          ),

          // ── League tabs ─────────────────────────────────────────────────────
          FadeInWidget(
            delay: const Duration(milliseconds: 80),
            child: _LeagueTabs(
              selected: _selectedLeagueIdx,
              onSelect: (i) {
                setState(() => _selectedLeagueIdx = i);
                _tabCtrl.animateTo(i);
                _load();
              },
            ),
          ),

          // ── Legend ──────────────────────────────────────────────────────────
          FadeInWidget(
            delay: const Duration(milliseconds: 120),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
              child: Row(children: [
                _LegendDot('Home Win', AppTheme.homeWin),
                const SizedBox(width: 12),
                _LegendDot('Draw', AppTheme.drawClr),
                const SizedBox(width: 12),
                _LegendDot('Away Win', AppTheme.awayWin),
                const Spacer(),
                // 🔥 High-confidence filter — the model's 75-81% hit-rate band
                GestureDetector(
                  onTap: () => setState(() => _highOnly = !_highOnly),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: _highOnly ? _brand.withOpacity(0.18) : context.col.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: _highOnly ? _brand : context.col.border,
                        width: _highOnly ? 1.2 : 0.8),
                    ),
                    child: Text('🔥 High',
                      style: TextStyle(
                        color: _highOnly ? _brand : context.col.textSec,
                        fontSize: 11, fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(width: 8),
                Text('${_visible.length} picks',
                  style: TextStyle(
                    color: context.col.textMut, fontSize: 11, fontWeight: FontWeight.w500)),
              ]),
            ),
          ),

          // ── Content ─────────────────────────────────────────────────────────
          Expanded(
            child: _loading
              ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                  CircularProgressIndicator(color: _brand, strokeWidth: 2.5),
                  const SizedBox(height: 16),
                  Text('Loading ${league.name} predictions...',
                    style: TextStyle(color: context.col.textMut, fontSize: 13)),
                ]))
              : _error != null || _visible.isEmpty
                ? _EmptyPredictions(
                    message: _error ??
                        (_highOnly && _predictions.isNotEmpty
                            ? 'No high-confidence picks for ${league.name} right now'
                            : 'No upcoming predictions for ${league.name}'),
                    onRetry: _load)
                : RefreshIndicator(
                    color: _brand,
                    backgroundColor: context.col.surface,
                    onRefresh: _load,
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 100),
                      itemCount: _visible.length,
                      itemBuilder: (_, i) => FadeInWidget(
                        delay: Duration(milliseconds: 40 * i.clamp(0, 10)),
                        child: _PredictionCard(
                          prediction: _visible[i],
                          onTap: () {
                            final id = _visible[i]['match_id'];
                            if (id != null) context.push('/match/$id', extra: _visible[i]);
                          },
                        ),
                      ),
                    ),
                  ),
          ),
        ]),
      ),
    );
  }
}

Widget _LegendDot(String label, Color color) => Row(mainAxisSize: MainAxisSize.min, children: [
  Container(width: 8, height: 8,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
  const SizedBox(width: 5),
  // Note: top-level function — no BuildContext for dynamic colors
  Text(label, style: const TextStyle(color: AppTheme.textMut, fontSize: 11)),
]);

/// Compact icon-only header action. Keeps the header from overflowing on
/// narrow screens. Shows a lock badge when the feature is above the user's
/// plan; tapping a locked action routes to the upgrade screen.
class _HeaderPill extends StatelessWidget {
  final String label;       // used for the tooltip
  final IconData icon;
  final Color color;
  final bool locked;
  final VoidCallback onTap;
  const _HeaderPill({
    required this.label, required this.icon, required this.color,
    required this.locked, required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final c = locked ? context.col.textMut : color;
    return Tooltip(
      message: locked ? '$label — upgrade to unlock' : label,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: c.withOpacity(0.1),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: c.withOpacity(0.25)),
          ),
          child: Stack(clipBehavior: Clip.none, children: [
            Icon(icon, color: c, size: 18),
            if (locked)
              Positioned(
                right: -5, top: -5,
                child: Container(
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(
                    color: context.col.surface, shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.lock, color: context.col.textMut, size: 9),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

class _LeagueTabs extends StatefulWidget {
  final int selected;
  final ValueChanged<int> onSelect;
  const _LeagueTabs({required this.selected, required this.onSelect});

  @override
  State<_LeagueTabs> createState() => _LeagueTabsState();
}

class _LeagueTabsState extends State<_LeagueTabs> {
  final _ctrl = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToSelected());
  }

  @override
  void didUpdateWidget(_LeagueTabs old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected) _scrollToSelected();
  }

  void _scrollToSelected() {
    if (!_ctrl.hasClients) return;
    final n = kSupportedLeagues.length;
    final frac = n > 1 ? widget.selected / (n - 1) : 0.0;
    _ctrl.animateTo(
      (_ctrl.position.maxScrollExtent * frac).clamp(0.0, _ctrl.position.maxScrollExtent),
      duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final selected = widget.selected;
    final onSelect = widget.onSelect;
    return SizedBox(
      height: 48,
      child: ListView.builder(
        controller: _ctrl,
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        itemCount: kSupportedLeagues.length,
        itemBuilder: (_, i) {
          final league = kSupportedLeagues[i];
          final sel = i == selected;
          return GestureDetector(
            onTap: () => onSelect(i),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: BoxDecoration(
                color: sel
                    ? _brand.withOpacity(0.18)
                    : context.col.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: sel
                      ? _brand.withOpacity(0.6)
                      : context.col.border,
                  width: sel ? 1.2 : 0.8,
                ),
                boxShadow: sel ? [BoxShadow(
                  color: _brand.withOpacity(0.2), blurRadius: 10)] : [],
              ),
              child: Center(
                child: Text('${league.flag} ${league.name}',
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

class _PredictionCard extends StatelessWidget {
  final dynamic prediction;
  final VoidCallback onTap;
  const _PredictionCard({required this.prediction, required this.onTap});

  Color _outcomeColor(String outcome) {
    final o = outcome.toLowerCase();
    if (o.contains('home')) return AppTheme.homeWin;
    if (o.contains('draw')) return AppTheme.drawClr;
    return AppTheme.awayWin;
  }

  String _formatDate(String d) {
    try {
      final dt = DateTime.parse(d).toLocal();
      const months = ['Jan','Feb','Mar','Apr','May','Jun',
                      'Jul','Aug','Sep','Oct','Nov','Dec'];
      return '${dt.day} ${months[dt.month - 1]}  '
             '${dt.hour.toString().padLeft(2,'0')}:'
             '${dt.minute.toString().padLeft(2,'0')}';
    } catch (_) { return d; }
  }

  @override
  Widget build(BuildContext context) {
    final home = prediction['home_team'] as Map? ?? {};
    final away = prediction['away_team'] as Map? ?? {};
    final homeName = home['name'] as String? ?? 'Home';
    final awayName = away['name'] as String? ?? 'Away';
    final homeLogo = home['logo'] as String?;
    final awayLogo = away['logo'] as String?;
    final outcome = prediction['predicted_outcome'] as String? ?? 'Home Win';
    final confidence = ((prediction['confidence'] ?? 0) as num).toDouble();
    final tier = (prediction['confidence_tier'] as String?) ??
        (confidence >= 0.60 ? 'High' : confidence >= 0.45 ? 'Lean' : 'Toss-up');
    final keyFactors = (prediction['key_factors'] as List?) ?? [];
    final probs = prediction['probabilities'] as Map? ?? {};
    final homeP = ((probs['Home Win'] ?? probs['home_win'] ?? probs['home'] ?? 0) as num).toDouble();
    final drawP = ((probs['Draw'] ?? probs['draw'] ?? 0) as num).toDouble();
    final awayP = ((probs['Away Win'] ?? probs['away_win'] ?? probs['away'] ?? 0) as num).toDouble();
    final date = prediction['match_date'] as String?;
    final round = prediction['round'] as String?;
    final oColor = _outcomeColor(outcome);
    final total = homeP + drawP + awayP;

    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: context.col.border.withOpacity(0.8), width: 0.8),
          boxShadow: [
            BoxShadow(color: Colors.black.withOpacity(0.2), blurRadius: 12, offset: const Offset(0,4)),
            BoxShadow(color: oColor.withOpacity(0.04), blurRadius: 20),
          ],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Top section: date + outcome badge
          Container(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: context.col.border.withOpacity(0.5))),
            ),
            child: Row(children: [
              if (date != null) ...[
                Icon(Icons.access_time, color: context.col.textMut, size: 12),
                const SizedBox(width: 4),
                Text(_formatDate(date),
                  style: TextStyle(color: context.col.textMut, fontSize: 11)),
                const SizedBox(width: 8),
              ],
              if (round != null)
                Expanded(child: Text(round,
                  style: TextStyle(color: context.col.textMut, fontSize: 11),
                  overflow: TextOverflow.ellipsis)),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: oColor.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: oColor.withOpacity(0.35)),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.psychology, color: oColor, size: 11),
                  const SizedBox(width: 4),
                  Text(outcome,
                    style: TextStyle(color: oColor, fontSize: 11, fontWeight: FontWeight.w700)),
                ]),
              ),
            ]),
          ),

          // Teams row
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 16, 14, 0),
            child: Row(children: [
              Expanded(child: _TeamCell(name: homeName, logo: homeLogo,
                align: CrossAxisAlignment.start)),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                decoration: BoxDecoration(
                  color: context.col.surface2,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: context.col.border.withOpacity(0.5)),
                ),
                child: Text('VS', style: TextStyle(
                  color: context.col.textMut, fontSize: 11, fontWeight: FontWeight.w800,
                  letterSpacing: 0.5)),
              ),
              Expanded(child: _TeamCell(name: awayName, logo: awayLogo,
                align: CrossAxisAlignment.end)),
            ]),
          ),

          // Probability bar + numbers
          if (total > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
              child: Column(children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: SizedBox(
                    height: 10,
                    child: Row(children: [
                      Flexible(flex: (homeP / total * 100).toInt(),
                        child: Container(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              colors: [AppTheme.homeWin, AppTheme.homeWin.withOpacity(0.7)]),
                          ),
                        )),
                      Flexible(flex: (drawP / total * 100).toInt(),
                        child: Container(color: AppTheme.drawClr)),
                      Flexible(
                        flex: ((1 - homeP/total - drawP/total) * 100).toInt().clamp(1, 100),
                        child: Container(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              colors: [AppTheme.awayWin.withOpacity(0.7), AppTheme.awayWin]),
                          ),
                        )),
                    ]),
                  ),
                ),
                const SizedBox(height: 8),
                Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  _ProbLabel('${(homeP * 100).toInt()}%', AppTheme.homeWin, 'H'),
                  _ProbLabel('${(drawP * 100).toInt()}%', AppTheme.drawClr, 'D'),
                  _ProbLabel('${(awayP * 100).toInt()}%', AppTheme.awayWin, 'A'),
                ]),
              ]),
            ),

          // Confidence bar
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 14),
            child: Row(children: [
              _TierBadge(tier: tier),
              const SizedBox(width: 8),
              Expanded(child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: confidence,
                  backgroundColor: context.col.surface2,
                  valueColor: AlwaysStoppedAnimation<Color>(oColor),
                  minHeight: 6,
                ),
              )),
              const SizedBox(width: 8),
              Text('${(confidence * 100).toInt()}%',
                style: TextStyle(color: oColor, fontSize: 11, fontWeight: FontWeight.w700)),
            ]),
          ),

          // Why — key factors behind the prediction
          if (keyFactors.isNotEmpty)
            Container(
              margin: const EdgeInsets.fromLTRB(14, 0, 14, 14),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: context.col.surface2.withOpacity(0.5),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start,
                children: keyFactors.take(3).map<Widget>((f) {
                  final m = f is Map ? f : {};
                  final favors = m['favors']?.toString() ?? 'neutral';
                  final c = favors == 'home'
                      ? AppTheme.homeWin
                      : favors == 'away'
                          ? AppTheme.awayWin
                          : context.col.textMut;
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 2),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(width: 6, height: 6,
                        margin: const EdgeInsets.only(top: 5, right: 8),
                        decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
                      Expanded(child: Text(m['text']?.toString() ?? '',
                        style: TextStyle(color: context.col.textSec, fontSize: 11.5, height: 1.3))),
                    ]),
                  );
                }).toList(),
              ),
            ),
        ]),
      ),
    );
  }
}

Widget _ProbLabel(String pct, Color color, String label) => Row(mainAxisSize: MainAxisSize.min, children: [
  Container(width: 8, height: 8,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
  const SizedBox(width: 4),
  // Note: top-level function — no BuildContext for dynamic colors
  Text(label, style: TextStyle(color: AppTheme.textMut, fontSize: 10)),
  const SizedBox(width: 3),
  Text(pct, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700)),
]);

/// Confidence-tier pill. Thresholds match the AI model's back-tested accuracy
/// bands (High ≈ 76% correct, Lean ≈ 60% correct).
class _TierBadge extends StatelessWidget {
  final String tier;
  const _TierBadge({required this.tier});

  @override
  Widget build(BuildContext context) {
    final Color c = tier == 'High'
        ? AppTheme.primary
        : tier == 'Lean'
            ? AppTheme.blue
            : context.col.textMut;
    final String text = tier == 'High' ? '🔥 High' : tier;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: c.withOpacity(0.12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: c.withOpacity(0.4)),
      ),
      child: Text(text,
        style: TextStyle(color: c, fontSize: 10, fontWeight: FontWeight.w700)),
    );
  }
}

class _TeamCell extends StatelessWidget {
  final String name;
  final String? logo;
  final CrossAxisAlignment align;
  const _TeamCell({required this.name, required this.logo, required this.align});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: align,
    children: [
      Container(
        width: 44, height: 44,
        decoration: BoxDecoration(
          color: context.col.surface2,
          shape: BoxShape.circle,
          border: Border.all(color: context.col.border),
        ),
        child: ClipOval(
          child: logo != null && logo!.isNotEmpty
              ? Image.network(logo!, fit: BoxFit.contain,
                  errorBuilder: (_, __, ___) => Icon(
                    Icons.sports_soccer, color: context.col.textMut, size: 22))
              : Icon(Icons.sports_soccer, color: context.col.textMut, size: 22),
        ),
      ),
      const SizedBox(height: 6),
      Text(name,
        textAlign: align == CrossAxisAlignment.start ? TextAlign.left : TextAlign.right,
        style: TextStyle(
          color: context.col.textPri, fontSize: 12, fontWeight: FontWeight.w700),
        maxLines: 2, overflow: TextOverflow.ellipsis),
    ],
  );
}

class _EmptyPredictions extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _EmptyPredictions({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(40),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: 80, height: 80,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: _brand.withOpacity(0.1),
            border: Border.all(color: _brand.withOpacity(0.2)),
          ),
          child: Icon(Icons.psychology_outlined, color: _brand, size: 36),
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
              color: _brand.withOpacity(0.1),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: _brand.withOpacity(0.3)),
            ),
            child: Text('Retry',
              style: TextStyle(color: _brand, fontWeight: FontWeight.w700)),
          ),
        ),
      ]),
    ),
  );
}
