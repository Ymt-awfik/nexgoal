import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/player_insights_sheet.dart';

enum _Tab { scorers, assists }

// Note: kSupportedLeagues is imported from visual_components implicitly via theme or directly
// Re-declaring import here for clarity
// ignore_for_file: unused_import

class TopScorersScreen extends StatefulWidget {
  const TopScorersScreen({super.key});
  @override
  State<TopScorersScreen> createState() => _TopScorersScreenState();
}

class _TopScorersScreenState extends State<TopScorersScreen> {
  int _selectedLeagueIdx = 0;
  _Tab _tab = _Tab.scorers;
  List<dynamic> _players = [];
  bool _loading = true;
  String? _error;

  // Season for the selected league. World Cup (1) / Copa América (9) run on the
  // 2026 tournament season; club leagues use the Aug-start current season.
  int get _currentSeason {
    final id = kSupportedLeagues[_selectedLeagueIdx].id;
    if (id == 1 || id == 9) return 2026;
    final now = DateTime.now();
    return now.month >= 8 ? now.year : now.year - 1;
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    final league = kSupportedLeagues[_selectedLeagueIdx];
    try {
      final res = _tab == _Tab.scorers
        ? await ApiService().getTopScorers(league.id, season: _currentSeason)
        : await ApiService().getTopAssists(league.id, season: _currentSeason);
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final d = raw['data'] is Map ? raw['data'] : raw;
        list = (d['players'] as List?) ?? (d['response'] as List?) ?? [];
      }
      if (mounted) setState(() { _players = list; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'Failed to load data'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final league = kSupportedLeagues[_selectedLeagueIdx];

    return Scaffold(
      backgroundColor: context.col.bg,
      body: NestedScrollView(
        headerSliverBuilder: (_, __) => [
          SliverAppBar(
            backgroundColor: context.col.bg,
            expandedHeight: 110,
            pinned: true,
            leading: IconButton(
              onPressed: () => Navigator.of(context).maybePop(),
              icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18, color: Colors.white70),
            ),
            flexibleSpace: FlexibleSpaceBar(
              background: Container(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter, end: Alignment.bottomCenter,
                    colors: [AppTheme.primary.withOpacity(0.25), context.col.bg],
                  ),
                ),
              ),
              titlePadding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              title: Row(children: [
                const Text('⚽', style: TextStyle(fontSize: 18)),
                const SizedBox(width: 10),
                Text('Top Players',
                  style: TextStyle(color: context.col.textPri, fontSize: 20, fontWeight: FontWeight.w800)),
                const Spacer(),
                Text('$_currentSeason/${_currentSeason + 1}',
                  style: TextStyle(color: context.col.textMut, fontSize: 12)),
              ]),
            ),
          ),
        ],
        body: Column(children: [
          // Scorers / Assists toggle
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: Row(children: [
              Expanded(child: _ToggleBtn(
                label: '⚽ Top Scorers',
                active: _tab == _Tab.scorers,
                onTap: () { if (_tab != _Tab.scorers) { setState(() => _tab = _Tab.scorers); _load(); }},
              )),
              const SizedBox(width: 8),
              Expanded(child: _ToggleBtn(
                label: '🅰️ Top Assists',
                active: _tab == _Tab.assists,
                onTap: () { if (_tab != _Tab.assists) { setState(() => _tab = _Tab.assists); _load(); }},
              )),
            ]),
          ),
          const SizedBox(height: 4),
          // League tabs
          _LeagueTabs(
            selected: _selectedLeagueIdx,
            onSelect: (i) { setState(() => _selectedLeagueIdx = i); _load(); },
          ),
          // Table header
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
            child: Row(children: [
              const SizedBox(width: 32),
              const SizedBox(width: 46),
              const SizedBox(width: 8),
              Expanded(child: Text('Player', style: TextStyle(color: context.col.textMut, fontSize: 11))),
              const SizedBox(width: 8),
              SizedBox(width: 36, child: Text(_tab == _Tab.scorers ? 'Goals' : 'Assists',
                textAlign: TextAlign.center,
                style: TextStyle(color: context.col.textMut, fontSize: 11))),
              const SizedBox(width: 8),
              SizedBox(width: 36, child: Text('Apps', textAlign: TextAlign.center,
                style: TextStyle(color: context.col.textMut, fontSize: 11))),
            ]),
          ),
          // List
          Expanded(child: _loading
            ? const Center(child: CircularProgressIndicator(color: AppTheme.primary, strokeWidth: 2.5))
            : _error != null
              ? _ErrorState(message: _error!, onRetry: _load)
              : _players.isEmpty
                ? _EmptyState(league: league.name)
                : RefreshIndicator(
                    color: AppTheme.primary,
                    backgroundColor: context.col.surface,
                    onRefresh: _load,
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                      itemCount: _players.length,
                      itemBuilder: (_, i) => _PlayerRow(
                        entry: _players[i],
                        position: i + 1,
                        tab: _tab,
                      ),
                    ),
                  ),
          ),
        ]),
      ),
    );
  }
}

class _ToggleBtn extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;
  const _ToggleBtn({required this.label, required this.active, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        color: active ? AppTheme.primary.withOpacity(0.15) : context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: active ? AppTheme.primary.withOpacity(0.5) : context.col.border,
          width: active ? 1.2 : 0.8,
        ),
      ),
      child: Center(
        child: Text(label, style: TextStyle(
          color: active ? AppTheme.primary : context.col.textSec,
          fontSize: 13,
          fontWeight: active ? FontWeight.w700 : FontWeight.w500,
        )),
      ),
    ),
  );
}

class _LeagueTabs extends StatelessWidget {
  final int selected;
  final ValueChanged<int> onSelect;
  const _LeagueTabs({required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 46,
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
              margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: sel ? AppTheme.primary.withOpacity(0.15) : context.col.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: sel ? AppTheme.primary.withOpacity(0.5) : context.col.border),
              ),
              child: Center(
                child: Text('${league.flag} ${league.name}',
                  style: TextStyle(
                    color: sel ? context.col.textPri : context.col.textSec,
                    fontSize: 11,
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

class _PlayerRow extends StatelessWidget {
  final dynamic entry;
  final int position;
  final _Tab tab;
  const _PlayerRow({required this.entry, required this.position, required this.tab});

  @override
  Widget build(BuildContext context) {
    final player = entry['player'] as Map? ?? {};
    final stats = (entry['statistics'] as List?)?.first as Map? ?? {};
    final goals = stats['goals'] as Map? ?? {};
    final games = stats['games'] as Map? ?? {};
    final team  = stats['team'] as Map? ?? {};

    final name = player['name'] as String? ?? 'Player';
    final photo = player['photo'] as String?;
    final teamName = team['name'] as String? ?? '';
    final teamLogo = team['logo'] as String?;
    final mainStat = tab == _Tab.scorers
      ? (goals['total'] as int? ?? 0)
      : (goals['assists'] as int? ?? 0);
    final apps = games['appearences'] as int? ?? 0;

    final medal = position == 1 ? '🥇' : position == 2 ? '🥈' : position == 3 ? '🥉' : null;

    return GestureDetector(
      // Tap → AI player insights (rating + fatigue/injury risk);
      // the sheet links onward to the team page.
      onTap: () => showPlayerInsightsSheet(context, entry: entry),
      child: Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.col.border, width: 0.8),
      ),
      child: Row(children: [
        // Position
        SizedBox(
          width: 32,
          child: medal != null
            ? Text(medal, style: const TextStyle(fontSize: 16))
            : Text('$position',
                style: TextStyle(color: context.col.textMut, fontSize: 13, fontWeight: FontWeight.w700)),
        ),
        // Photo
        if (photo != null)
          ClipOval(
            child: Image.network(photo, width: 38, height: 38, fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => _AvatarFallback(name)),
          )
        else
          _AvatarFallback(name),
        const SizedBox(width: 10),
        // Player info
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(name,
            style: TextStyle(color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w700),
            overflow: TextOverflow.ellipsis),
          Row(children: [
            if (teamLogo != null) ...[
              Image.network(teamLogo, width: 14, height: 14,
                errorBuilder: (_, __, ___) => const SizedBox()),
              const SizedBox(width: 4),
            ],
            Expanded(child: Text(teamName,
              style: TextStyle(color: context.col.textMut, fontSize: 10),
              overflow: TextOverflow.ellipsis)),
          ]),
        ])),
        // Main stat (goals or assists)
        SizedBox(width: 36, child: Text('$mainStat',
          textAlign: TextAlign.center,
          style: TextStyle(
            color: tab == _Tab.scorers ? AppTheme.primary : AppTheme.blue,
            fontSize: 16, fontWeight: FontWeight.w900))),
        const SizedBox(width: 8),
        // Appearances
        SizedBox(width: 36, child: Text('$apps',
          textAlign: TextAlign.center,
          style: TextStyle(color: context.col.textSec, fontSize: 13))),
        const SizedBox(width: 6),
        // AI-insights affordance — signals the row is tappable
        Container(
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(
            color: AppTheme.accent.withOpacity(0.10),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Icon(Icons.auto_awesome_rounded, color: AppTheme.accent, size: 13),
        ),
      ]),
    ),
    );
  }
}

class _AvatarFallback extends StatelessWidget {
  final String name;
  const _AvatarFallback(this.name);

  @override
  Widget build(BuildContext context) => Container(
    width: 38, height: 38,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: AppTheme.blue.withOpacity(0.15),
    ),
    child: Center(
      child: Text(name.isNotEmpty ? name[0].toUpperCase() : '?',
        style: const TextStyle(color: AppTheme.blue, fontWeight: FontWeight.w700)),
    ),
  );
}

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Icon(Icons.error_outline, color: context.col.textMut, size: 36),
      const SizedBox(height: 12),
      Text(message, style: TextStyle(color: context.col.textSec, fontSize: 14)),
      const SizedBox(height: 12),
      GestureDetector(
        onTap: onRetry,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
          decoration: BoxDecoration(
            color: AppTheme.primary.withOpacity(0.1),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppTheme.primary.withOpacity(0.3)),
          ),
          child: const Text('Retry', style: TextStyle(color: AppTheme.primary)),
        ),
      ),
    ]),
  );
}

class _EmptyState extends StatelessWidget {
  final String league;
  const _EmptyState({required this.league});

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        width: 80, height: 80,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: AppTheme.primary.withOpacity(0.08),
          border: Border.all(color: AppTheme.primary.withOpacity(0.15)),
        ),
        child: Icon(Icons.sports_soccer_outlined, size: 40, color: context.col.textMut),
      ),
      const SizedBox(height: 16),
      Text('No data for $league',
        style: TextStyle(color: context.col.textMut, fontSize: 15),
        textAlign: TextAlign.center),
      const SizedBox(height: 6),
      Text('Player statistics will appear here once available',
        style: TextStyle(color: context.col.textMut, fontSize: 12),
        textAlign: TextAlign.center),
    ]),
  );
}
