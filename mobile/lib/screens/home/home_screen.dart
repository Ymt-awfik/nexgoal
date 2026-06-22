import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../widgets/match_card.dart';
import '../../widgets/visual_components.dart';

enum _Filter { all, live, aiPicks }

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen>
    with SingleTickerProviderStateMixin {
  late DateTime _selectedDate;
  late List<DateTime> _dates;
  _Filter _filter = _Filter.all;
  List<dynamic> _matches  = [];
  List<dynamic> _aiPicks  = [];
  List<dynamic> _titleRace = []; // World Cup winner sim teaser (top 3)
  Map<String, dynamic>? _aiForm; // last-10 resolved predictions {total, correct, items}
  List<Map<String, dynamic>> _myTeams = []; // favorite teams + their next fixture
  bool _loading = true;
  String? _error;
  bool _autoJumped = false; // guard: only auto-skip to a matchday once per manual selection
  late AnimationController _fadeCtrl;

  @override
  void initState() {
    super.initState();
    _fadeCtrl = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 600));
    final now = DateTime.now();
    _selectedDate = now;
    _dates = List.generate(7, (i) => now.subtract(Duration(days: 3 - i)));
    _load();
  }

  @override
  void dispose() { _fadeCtrl.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    final dateStr = DateFormat('yyyy-MM-dd').format(_selectedDate);

    dynamic matchesRaw;
    try {
      final r = await ApiService().getMatchesByDate(dateStr);
      matchesRaw = r.data;
    } catch (e) { debugPrint('getMatchesByDate error: $e'); }

    dynamic picksRaw;
    try {
      final r = await ApiService().getAIPicks();
      picksRaw = r.data;
    } catch (e) { debugPrint('getAIPicks error: $e'); }

    if (!mounted) return;

    List<dynamic> matches = [];
    if (matchesRaw is Map) {
      matches = (matchesRaw['matches'] ?? matchesRaw['response'] ?? []) as List? ?? [];
    }

    List<dynamic> picks = [];
    if (picksRaw is Map) {
      final inner = picksRaw['data'] is Map ? picksRaw['data'] : picksRaw;
      if (inner is Map) picks = (inner['picks'] as List?) ?? [];
    }

    // If the chosen day is empty (off-season / World Cup rest day), gracefully
    // skip to the nearest day that actually has matches — once, automatically.
    if (matches.isEmpty && !_autoJumped) {
      _autoJumped = true;
      try {
        final r = await ApiService().getNextAvailableDate(dateStr);
        final nearest = r.data is Map ? r.data['date'] as String? : null;
        if (nearest != null && nearest != dateStr) {
          final d = DateTime.tryParse(nearest);
          if (d != null && mounted) {
            setState(() {
              _selectedDate = d;
              _dates = List.generate(7, (i) => d.subtract(Duration(days: 3 - i)));
            });
            return _load(); // reload around the matchday we found
          }
        }
      } catch (_) {/* fall through to the empty state */}
    }

    setState(() {
      _matches = matches;
      _aiPicks = picks;
      _error   = matches.isEmpty ? 'No matches found for this date' : null;
      _loading = false;
    });
    _fadeCtrl.forward(from: 0);

    // World Cup winner sim — home teaser (non-blocking, cached server-side)
    if (_titleRace.isEmpty) {
      try {
        final tr = await ApiService().getTitleRace(1);
        final d = tr.data is Map ? (tr.data['data'] ?? tr.data) as Map : {};
        final teams = (d['teams'] as List?) ?? [];
        if (mounted) setState(() => _titleRace = teams.take(3).toList());
      } catch (_) {/* teaser is optional */}
    }

    // AI form strip — the model's last 10 resolved calls (honest track record)
    if (_aiForm == null) {
      try {
        final f = await ApiService().getRecentForm();
        final d = f.data is Map ? (f.data['data'] ?? f.data) as Map : {};
        if (mounted && (d['total'] ?? 0) > 0) {
          setState(() => _aiForm = Map<String, dynamic>.from(d));
        }
      } catch (_) {/* optional */}
    }

    // My Teams — favorite teams with their next upcoming fixture
    if (_myTeams.isEmpty) {
      try {
        final fav = await ApiService().getFavorites();
        final fd = fav.data is Map ? (fav.data['favorites'] ?? fav.data['data']?['favorites']) : null;
        final teams = (fd is Map ? fd['teams'] as List? : null) ?? [];
        final out = <Map<String, dynamic>>[];
        for (final t in teams.take(3)) {
          final apiId = (t as Map)['team_api_id'] ?? t['api_id'];
          if (apiId == null) continue;
          Map<String, dynamic>? next;
          try {
            final fx = await ApiService().getTeamFixtures(apiId as int);
            final raw = fx.data is Map ? (fx.data['fixtures'] ?? fx.data['response'] ?? []) : [];
            final upcoming = (raw as List).where((m) =>
                ['NS', 'TBD'].contains(m['fixture']?['status']?['short'])).toList()
              ..sort((a, b) => ((a['fixture']?['timestamp'] ?? 0) as num)
                  .compareTo((b['fixture']?['timestamp'] ?? 0) as num));
            if (upcoming.isNotEmpty) next = Map<String, dynamic>.from(upcoming.first as Map);
          } catch (_) {}
          if (next != null) {
            out.add({
              'team_name': t['team_name'] ?? t['name'] ?? '',
              'team_logo': t['team_logo'] ?? t['logo_url'] ?? '',
              'fixture': next,
            });
          }
        }
        if (mounted && out.isNotEmpty) setState(() => _myTeams = out);
      } catch (_) {/* optional */}
    }
  }

  List<dynamic> get _filtered {
    switch (_filter) {
      case _Filter.live:
        return _matches.where((m) {
          final s = m['fixture']?['status']?['short'] as String? ?? '';
          return ['1H','HT','2H','ET','P'].contains(s);
        }).toList();
      case _Filter.aiPicks:
        final ids = _aiPicks.map((p) => p['fixture']?['id']).toSet();
        return _matches.where((m) => ids.contains(m['fixture']?['id'])).toList();
      case _Filter.all: return _matches;
    }
  }

  int get _liveCount => _matches.where((m) {
    final s = m['fixture']?['status']?['short'] as String? ?? '';
    return ['1H','HT','2H','ET','P'].contains(s);
  }).length;

  List<dynamic> get _liveMatches => _matches.where((m) {
    final s = m['fixture']?['status']?['short'] as String? ?? '';
    return ['1H','HT','2H','ET','P','FT','AET','PEN'].contains(s);
  }).toList();

  @override
  Widget build(BuildContext context) {
    if (AppTheme.isAurora) return _buildAurora(context);

    final auth = context.watch<AuthProvider>();
    final hour = DateTime.now().hour;
    final greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
    final firstName = auth.user?['full_name']?.toString().split(' ').first ?? '';

    return AnimatedBackground(
      child: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: AppTheme.primary,
          backgroundColor: context.col.surface,
          onRefresh: _load,
          child: CustomScrollView(slivers: [

            // ── App bar ──────────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 50),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: Row(children: [
                    // Brand logo
                    Container(
                      width: 38, height: 38,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(11),
                        boxShadow: [BoxShadow(
                          color: AppTheme.primary.withOpacity(0.30),
                          blurRadius: 14, spreadRadius: 0,
                        )],
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Image.asset('assets/images/logo.png', fit: BoxFit.cover),
                    ),
                    const SizedBox(width: 12),
                    Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(greeting,
                        style: TextStyle(
                          color: context.col.textMut, fontSize: 10, letterSpacing: 0.3)),
                      Text(
                        firstName.isNotEmpty ? 'Hi, $firstName!' : 'NexGoal',
                        style: TextStyle(
                          color: context.col.textPri, fontSize: 17,
                          fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                    ]),
                    const Spacer(),
                    // AI Picks pill
                    GestureDetector(
                      onTap: () => context.go('/picks'),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: AppTheme.purple.withOpacity(0.12),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppTheme.purple.withOpacity(0.3)),
                        ),
                        child: const Row(mainAxisSize: MainAxisSize.min, children: [
                          Icon(Icons.psychology, color: AppTheme.purple, size: 12),
                          SizedBox(width: 4),
                          Text('AI Picks', style: TextStyle(
                            color: AppTheme.purple, fontSize: 11, fontWeight: FontWeight.w700)),
                        ]),
                      ),
                    ),
                    const SizedBox(width: 8),
                    // Notifications
                    GestureDetector(
                      onTap: () => context.push('/notifications'),
                      child: Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: context.col.surface.withOpacity(0.6),
                          shape: BoxShape.circle,
                          border: Border.all(color: context.col.border),
                        ),
                        child: Icon(Icons.notifications_outlined,
                          color: context.col.textSec, size: 18),
                      ),
                    ),
                  ]),
                ),
              ),
            ),

            // ── Score ticker ─────────────────────────────────────────────────
            if (_liveMatches.isNotEmpty)
              SliverToBoxAdapter(
                child: FadeInWidget(
                  delay: const Duration(milliseconds: 100),
                  child: Padding(
                    padding: const EdgeInsets.only(top: 14),
                    child: ScoreTicker(
                      matches: _liveMatches
                          .map((m) => Map<String, dynamic>.from(m as Map))
                          .toList(),
                    ),
                  ),
                ),
              ),

            // ── Stats bar ────────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 150),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: Row(children: [
                    _StatCard(
                      value: '${_matches.length}',
                      label: 'Matches',
                      icon: Icons.sports_soccer_outlined,
                      color: AppTheme.blue,
                    ),
                    const SizedBox(width: 10),
                    _StatCard(
                      value: '$_liveCount',
                      label: 'Live Now',
                      icon: Icons.radio_button_checked,
                      color: AppTheme.live,
                      onTap: () => context.go('/live'),
                    ),
                    const SizedBox(width: 10),
                    _StatCard(
                      value: '${_aiPicks.length}',
                      label: 'AI Picks',
                      icon: Icons.psychology_outlined,
                      color: AppTheme.purple,
                      onTap: () => context.go('/picks'),
                    ),
                  ]),
                ),
              ),
            ),

            // ── Date strip ───────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 200),
                child: _DateStrip(
                  dates: _dates,
                  selected: _selectedDate,
                  onSelect: (d) { setState(() { _selectedDate = d; _autoJumped = false; }); _load(); },
                ),
              ),
            ),

            // ── Quick actions ────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 250),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
                  child: Row(children: [
                    _QuickAction(
                      icon: Icons.bar_chart_rounded,
                      label: 'Rankings',
                      color: AppTheme.primary,
                      onTap: () => context.push('/rankings'),
                    ),
                    const SizedBox(width: 8),
                    _QuickAction(
                      icon: Icons.compare_arrows,
                      label: 'Compare',
                      color: AppTheme.amber,
                      onTap: () => context.push('/compare'),
                    ),
                    const SizedBox(width: 8),
                    _QuickAction(
                      icon: Icons.person_rounded,
                      label: 'Scorers',
                      color: AppTheme.blue,
                      onTap: () => context.push('/scorers'),
                    ),
                    const SizedBox(width: 8),
                    _QuickAction(
                      icon: Icons.newspaper,
                      label: 'News',
                      color: AppTheme.purple,
                      onTap: () => context.go('/news'),
                    ),
                  ]),
                ),
              ),
            ),

            // ── Filter tabs ──────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 280),
                child: _FilterRow(
                  filter: _filter,
                  liveCount: _liveCount,
                  aiCount: _aiPicks.length,
                  onChanged: (f) => setState(() => _filter = f),
                ),
              ),
            ),

            // ── Match list ───────────────────────────────────────────────────
            if (_loading)
              SliverToBoxAdapter(child: _SkeletonList())
            else if (_error != null && _matches.isEmpty)
              SliverFillRemaining(
                child: _ErrorState(message: _error!, onRetry: _load))
            else if (_filtered.isEmpty)
              const SliverFillRemaining(child: _EmptyState())
            else
              SliverList(
                delegate: SliverChildBuilderDelegate(
                  (ctx, i) {
                    if (i == _filtered.length) {
                      return const SizedBox(height: 100);
                    }
                    final m = _filtered[i];
                    final pick = _aiPicks.firstWhere(
                      (p) => p['fixture']?['id'] == m['fixture']?['id'],
                      orElse: () => null,
                    );
                    final enriched = pick != null
                      ? {...(m as Map<String, dynamic>), 'prediction': pick['prediction']}
                      : m;
                    return FadeInWidget(
                      delay: Duration(milliseconds: 50 * i.clamp(0, 8)),
                      child: MatchCard(match: Map<String, dynamic>.from(enriched)),
                    );
                  },
                  childCount: _filtered.length + 1,
                ),
              ),
          ]),
        ),
      ),
    );
  }

  // ════════════════════════════ AURORA SKIN ═══════════════════════════════════
  dynamic _pickFor(dynamic m) => _aiPicks.firstWhere(
    (p) => p['fixture']?['id'] == m['fixture']?['id'], orElse: () => null);

  Widget _buildAurora(BuildContext context) {
    final c = context.col;
    return Container(
      color: c.bg,
      child: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: AppTheme.accent,
          backgroundColor: c.surface,
          onRefresh: _load,
          child: CustomScrollView(slivers: [
            // ── Header ───────────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 16, 4),
                child: Row(children: [
                  Text('MATCHES', style: TextStyle(
                    color: c.textPri, fontSize: 27, fontWeight: FontWeight.w900,
                    letterSpacing: -0.6)),
                  const Spacer(),
                  _AuroraIconBtn(icon: Icons.search_rounded,
                    onTap: () => context.go('/explore')),
                  const SizedBox(width: 10),
                  _AuroraIconBtn(icon: Icons.notifications_none_rounded, dot: true,
                    onTap: () => context.push('/notifications')),
                ]),
              ),
            ),

            // ── Date strip ───────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: _AuroraDateStrip(
                dates: _dates, selected: _selectedDate,
                onSelect: (d) { setState(() { _selectedDate = d; _autoJumped = false; }); _load(); },
              ),
            ),

            // ── Featured match ───────────────────────────────────────────────
            if (!_loading && _matches.isNotEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 2),
                  child: _AuroraFeatured(
                    match: Map<String, dynamic>.from(_matches.first as Map),
                    pick: _pickFor(_matches.first),
                  ),
                ),
              ),

            // ── Stat tiles ───────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 2),
                child: Row(children: [
                  _AuroraStat(value: '${_matches.length}', label: 'MATCHES\nTODAY',
                    accent: AppTheme.accent),
                  const SizedBox(width: 10),
                  _AuroraStat(value: '$_liveCount', label: 'LIVE\nNOW',
                    accent: AppTheme.live, onTap: () => context.go('/live')),
                  const SizedBox(width: 10),
                  _AuroraStat(value: '${_aiPicks.length}', label: 'AI\nPICKS',
                    accent: AppTheme.homeWin, onTap: () => context.go('/picks')),
                ]),
              ),
            ),

            // ── My Teams (favorites → next match) ────────────────────────────
            if (_myTeams.isNotEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                  child: _MyTeamsStrip(teams: _myTeams),
                ),
              ),

            // ── World Cup winner sim teaser ──────────────────────────────────
            if (_titleRace.isNotEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                  child: _TitleRaceTeaser(
                    teams: _titleRace,
                    onTap: () => context.push('/standings/1'),
                  ),
                ),
              ),

            // ── AI form strip (last 10 resolved calls) ───────────────────────
            if (_aiForm != null)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                  child: _AIFormStrip(form: _aiForm!),
                ),
              ),

            // ── Filter chips ─────────────────────────────────────────────────
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                child: Row(children: [
                  _AuroraChip(label: 'All', active: _filter == _Filter.all,
                    onTap: () => setState(() => _filter = _Filter.all)),
                  const SizedBox(width: 8),
                  _AuroraChip(label: 'Live', active: _filter == _Filter.live,
                    onTap: () => setState(() => _filter = _Filter.live)),
                  const SizedBox(width: 8),
                  _AuroraChip(label: 'AI Picks', active: _filter == _Filter.aiPicks,
                    onTap: () => setState(() => _filter = _Filter.aiPicks)),
                ]),
              ),
            ),

            // ── Match list ───────────────────────────────────────────────────
            if (_loading)
              SliverToBoxAdapter(child: _SkeletonList())
            else if (_error != null && _matches.isEmpty)
              SliverFillRemaining(child: _ErrorState(message: _error!, onRetry: _load))
            else if (_filtered.isEmpty)
              const SliverFillRemaining(child: _EmptyState())
            else
              SliverList(
                delegate: SliverChildBuilderDelegate(
                  (ctx, i) {
                    if (i == _filtered.length) return const SizedBox(height: 100);
                    final m = _filtered[i];
                    final pick = _pickFor(m);
                    final enriched = pick != null
                      ? {...(m as Map<String, dynamic>), 'prediction': pick['prediction']}
                      : m;
                    return MatchCard(match: Map<String, dynamic>.from(enriched));
                  },
                  childCount: _filtered.length + 1,
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

// ════════════════════════════ AURORA WIDGETS ══════════════════════════════════

/// "My Teams" — each favorite team's next fixture; tap → match detail.
class _MyTeamsStrip extends StatelessWidget {
  final List<Map<String, dynamic>> teams;
  const _MyTeamsStrip({required this.teams});

  String _when(Map fixture) {
    final dt = fixture['fixture']?['date'] as String?;
    if (dt == null) return '';
    try {
      final p = DateTime.parse(dt).toLocal();
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      return '${days[p.weekday - 1]} ${p.hour.toString().padLeft(2, '0')}:${p.minute.toString().padLeft(2, '0')}';
    } catch (_) { return ''; }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Icon(Icons.star_rounded, color: AppTheme.amber, size: 15),
        const SizedBox(width: 5),
        Text('MY TEAMS', style: TextStyle(color: c.textSec, fontSize: 11,
            fontWeight: FontWeight.w800, letterSpacing: 0.6)),
      ]),
      const SizedBox(height: 8),
      SizedBox(
        height: 76,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          itemCount: teams.length,
          separatorBuilder: (_, __) => const SizedBox(width: 10),
          itemBuilder: (_, i) {
            final t = teams[i];
            final fx = t['fixture'] as Map;
            final home = fx['teams']?['home'] as Map? ?? {};
            final away = fx['teams']?['away'] as Map? ?? {};
            final isHome = home['name'] == t['team_name'];
            final opp = isHome ? away : home;
            return GestureDetector(
              onTap: () {
                final id = fx['fixture']?['id'];
                if (id != null) context.push('/match/$id', extra: fx);
              },
              child: Container(
                width: 230,
                padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: c.border),
                ),
                child: Row(children: [
                  if ((t['team_logo'] ?? '').toString().isNotEmpty)
                    Image.network(t['team_logo'].toString(), width: 30, height: 30,
                        errorBuilder: (_, __, ___) => const SizedBox(width: 30)),
                  const SizedBox(width: 10),
                  Expanded(child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(t['team_name']?.toString() ?? '',
                            maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: c.textPri, fontSize: 12.5,
                                fontWeight: FontWeight.w800)),
                        const SizedBox(height: 3),
                        Text('${isHome ? 'vs' : '@'} ${opp['name'] ?? ''} · ${_when(fx)}',
                            maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: c.textMut, fontSize: 10.5)),
                      ])),
                  Icon(Icons.chevron_right_rounded, color: c.textMut, size: 18),
                ]),
              ),
            );
          },
        ),
      ),
    ]);
  }
}

/// The AI's last-10 resolved calls as ✓/✗ chips — an honest live track record.
class _AIFormStrip extends StatelessWidget {
  final Map<String, dynamic> form;
  const _AIFormStrip({required this.form});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final items = (form['items'] as List?) ?? [];
    final correct = form['correct'] ?? 0;
    final total = form['total'] ?? items.length;
    // Newest first; show only the last 8 so they always fit (no overflow).
    final shown = items.take(8).toList();
    return GestureDetector(
      onTap: () => context.push('/ai-performance'),
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 11, 14, 11),
        decoration: BoxDecoration(
          color: c.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: c.border),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.track_changes_rounded, color: AppTheme.accent, size: 15),
            const SizedBox(width: 7),
            Text('AI FORM', style: TextStyle(color: c.textSec, fontSize: 11,
                fontWeight: FontWeight.w800, letterSpacing: 0.6)),
            const Spacer(),
            Text('$correct/$total correct', style: TextStyle(
                color: AppTheme.accent, fontSize: 12, fontWeight: FontWeight.w900)),
            const SizedBox(width: 4),
            Icon(Icons.chevron_right_rounded, color: c.textMut, size: 16),
          ]),
          const SizedBox(height: 9),
          Row(children: [
            for (final it in shown) ...[
              Container(
                width: 22, height: 22,
                decoration: BoxDecoration(
                  color: ((it as Map)['correct'] == true ? AppTheme.homeWin : AppTheme.error)
                      .withOpacity(0.16),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(
                      color: (it['correct'] == true ? AppTheme.homeWin : AppTheme.error)
                          .withOpacity(0.5)),
                ),
                child: Icon(it['correct'] == true ? Icons.check_rounded : Icons.close_rounded,
                    color: it['correct'] == true ? AppTheme.homeWin : AppTheme.error, size: 13),
              ),
              const SizedBox(width: 5),
            ],
            const Spacer(),
            Text('tap to see picks',
                style: TextStyle(color: c.textMut, fontSize: 10, fontStyle: FontStyle.italic)),
          ]),
        ]),
      ),
    );
  }
}

/// Compact "Who wins the World Cup?" teaser — top-3 from the Monte-Carlo sim.
/// Tapping opens the full AI Title Race on the standings screen.
class _TitleRaceTeaser extends StatelessWidget {
  final List<dynamic> teams;
  final VoidCallback onTap;
  const _TitleRaceTeaser({required this.teams, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        decoration: BoxDecoration(
          color: c.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppTheme.accent.withOpacity(0.35)),
          boxShadow: [BoxShadow(color: AppTheme.accent.withOpacity(0.10), blurRadius: 14)],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.emoji_events_rounded, color: AppTheme.accent, size: 16),
            const SizedBox(width: 6),
            Text('WHO WINS THE WORLD CUP?',
                style: TextStyle(color: c.textSec, fontSize: 11,
                    fontWeight: FontWeight.w800, letterSpacing: 0.5)),
            const Spacer(),
            Text('AI sim →', style: TextStyle(
                color: AppTheme.accent, fontSize: 11, fontWeight: FontWeight.w700)),
          ]),
          const SizedBox(height: 10),
          Row(
            children: teams.map((t) {
              final m = t as Map;
              final pct = ((m['title_pct'] ?? 0) as num).toDouble();
              return Expanded(
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  if ((m['team_logo'] ?? '').toString().isNotEmpty)
                    Image.network(m['team_logo'].toString(), width: 18, height: 18,
                        errorBuilder: (_, __, ___) => const SizedBox(width: 18)),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min, children: [
                      Text(m['team_name']?.toString() ?? '',
                          maxLines: 1, overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: c.textPri, fontSize: 10.5,
                              fontWeight: FontWeight.w700)),
                      Text('${pct.toStringAsFixed(1)}%',
                          style: TextStyle(color: AppTheme.accent, fontSize: 12,
                              fontWeight: FontWeight.w900)),
                    ]),
                  ),
                ]),
              );
            }).toList(),
          ),
        ]),
      ),
    );
  }
}

class _AuroraIconBtn extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;
  final bool dot;
  const _AuroraIconBtn({required this.icon, required this.onTap, this.dot = false});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Stack(clipBehavior: Clip.none, children: [
      Container(
        padding: const EdgeInsets.all(9),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: context.col.border),
        ),
        child: Icon(icon, color: context.col.textSec, size: 20),
      ),
      if (dot)
        Positioned(
          top: 6, right: 6,
          child: Container(width: 7, height: 7, decoration: BoxDecoration(
            color: AppTheme.accent, shape: BoxShape.circle,
            boxShadow: [BoxShadow(color: AppTheme.accent.withOpacity(0.6), blurRadius: 5)])),
        ),
    ]),
  );
}

class _AuroraChip extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;
  const _AuroraChip({required this.label, required this.active, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 9),
      decoration: BoxDecoration(
        color: active ? AppTheme.accent : context.col.surface,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: active ? AppTheme.accent : context.col.border, width: 1),
        boxShadow: active
          ? [BoxShadow(color: AppTheme.accent.withOpacity(0.35), blurRadius: 12)] : [],
      ),
      child: Text(label, style: TextStyle(
        color: active ? Colors.black : context.col.textSec,
        fontSize: 13, fontWeight: FontWeight.w700)),
    ),
  );
}

class _AuroraStat extends StatelessWidget {
  final String value, label;
  final Color accent;
  final VoidCallback? onTap;
  const _AuroraStat({required this.value, required this.label,
    required this.accent, this.onTap});

  @override
  Widget build(BuildContext context) => Expanded(
    child: GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: context.col.border),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(value, style: TextStyle(
            color: accent, fontSize: 30, fontWeight: FontWeight.w900, height: 1)),
          const SizedBox(height: 6),
          Text(label, style: TextStyle(
            color: context.col.textMut, fontSize: 10,
            fontWeight: FontWeight.w700, letterSpacing: 0.5, height: 1.15)),
        ]),
      ),
    ),
  );
}

class _AuroraDateStrip extends StatelessWidget {
  final List<DateTime> dates;
  final DateTime selected;
  final ValueChanged<DateTime> onSelect;
  const _AuroraDateStrip({required this.dates, required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    return SizedBox(
      height: 72,
      child: ListView.builder(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
        itemCount: dates.length,
        itemBuilder: (_, i) {
          final d = dates[i];
          final isToday = d.day == today.day && d.month == today.month;
          final isSel = d.day == selected.day && d.month == selected.month;
          return GestureDetector(
            onTap: () => onSelect(d),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: 52,
              margin: const EdgeInsets.only(right: 8),
              decoration: BoxDecoration(
                color: isSel ? AppTheme.accent : context.col.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: isSel ? AppTheme.accent
                    : isToday ? AppTheme.accent.withOpacity(0.4) : context.col.border),
                boxShadow: isSel
                  ? [BoxShadow(color: AppTheme.accent.withOpacity(0.35), blurRadius: 12)] : [],
              ),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(DateFormat('EEE').format(d).toUpperCase(),
                  style: TextStyle(
                    color: isSel ? Colors.black.withOpacity(0.7) : context.col.textMut,
                    fontSize: 9, fontWeight: FontWeight.w700, letterSpacing: 0.3)),
                const SizedBox(height: 3),
                Text(DateFormat('d').format(d),
                  style: TextStyle(
                    color: isSel ? Colors.black : context.col.textPri,
                    fontSize: 18, fontWeight: FontWeight.w900)),
              ]),
            ),
          );
        },
      ),
    );
  }
}

class _AuroraFeatured extends StatelessWidget {
  final Map<String, dynamic> match;
  final dynamic pick;
  const _AuroraFeatured({required this.match, this.pick});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final home = match['teams']?['home'] as Map? ?? {};
    final away = match['teams']?['away'] as Map? ?? {};
    final goals = match['goals'] as Map? ?? {};
    final fixture = match['fixture'] as Map? ?? {};
    final league = match['league'] as Map? ?? {};
    final status = fixture['status']?['short'] as String? ?? '';
    final elapsed = fixture['status']?['elapsed'];
    final isLive = ['1H','HT','2H','ET','P'].contains(status);
    final isDone = ['FT','AET','PEN'].contains(status);

    String center, sub;
    if (isLive) { center = '${goals['home'] ?? 0} - ${goals['away'] ?? 0}'; sub = "$elapsed'"; }
    else if (isDone) { center = '${goals['home'] ?? 0} - ${goals['away'] ?? 0}'; sub = 'FT'; }
    else {
      final dt = fixture['date'] as String?;
      String t = '--:--';
      if (dt != null) { try { final p = DateTime.parse(dt).toLocal();
        t = '${p.hour.toString().padLeft(2,'0')}:${p.minute.toString().padLeft(2,'0')}'; } catch (_) {} }
      center = 'VS'; sub = t;
    }

    return GestureDetector(
      onTap: () { final id = fixture['id']; if (id != null) context.push('/match/$id', extra: match); },
      child: Container(
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
        decoration: BoxDecoration(
          color: c.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: c.border),
          boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.25), blurRadius: 16, offset: const Offset(0, 6))],
        ),
        child: Column(children: [
          Row(children: [
            if ((league['logo'] ?? '').toString().isNotEmpty)
              Image.network(league['logo'].toString(), width: 16, height: 16,
                errorBuilder: (_,__,___) => const SizedBox()),
            const SizedBox(width: 6),
            Expanded(child: Text('${league['name'] ?? ''}',
              style: TextStyle(color: c.textMut, fontSize: 11, fontWeight: FontWeight.w600),
              maxLines: 1, overflow: TextOverflow.ellipsis)),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
              decoration: BoxDecoration(
                color: isLive ? AppTheme.live.withOpacity(0.16) : c.surface2,
                borderRadius: BorderRadius.circular(8)),
              child: Text(isLive ? 'LIVE' : isDone ? 'FT' : 'UPCOMING',
                style: TextStyle(
                  color: isLive ? AppTheme.live : c.textSec,
                  fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: 0.4)),
            ),
          ]),
          const SizedBox(height: 18),
          Row(children: [
            Expanded(child: _AuroraFeaturedTeam(
              logo: home['logo']?.toString(), name: home['name']?.toString() ?? '')),
            Column(mainAxisSize: MainAxisSize.min, children: [
              Text(center, style: TextStyle(
                color: c.textPri, fontSize: center == 'VS' ? 22 : 30,
                fontWeight: FontWeight.w900, letterSpacing: -0.5)),
              const SizedBox(height: 2),
              Text(sub, style: TextStyle(
                color: isLive ? AppTheme.live : c.textMut,
                fontSize: 11, fontWeight: FontWeight.w700)),
            ]),
            Expanded(child: _AuroraFeaturedTeam(
              logo: away['logo']?.toString(), name: away['name']?.toString() ?? '', right: true)),
          ]),
          if (pick != null && pick['prediction'] != null) ...[
            const SizedBox(height: 16),
            _AuroraProbBar(pred: Map<String, dynamic>.from(pick['prediction'] as Map)),
          ],
        ]),
      ),
    );
  }
}

class _AuroraFeaturedTeam extends StatelessWidget {
  final String? logo;
  final String name;
  final bool right;
  const _AuroraFeaturedTeam({this.logo, required this.name, this.right = false});

  @override
  Widget build(BuildContext context) => Column(children: [
    Container(
      width: 52, height: 52,
      decoration: BoxDecoration(color: context.col.surface2, shape: BoxShape.circle,
        border: Border.all(color: context.col.border)),
      padding: const EdgeInsets.all(8),
      child: (logo != null && logo!.isNotEmpty)
        ? Image.network(logo!, fit: BoxFit.contain,
            errorBuilder: (_,__,___) => Icon(Icons.shield_outlined, color: context.col.textMut, size: 22))
        : Icon(Icons.shield_outlined, color: context.col.textMut, size: 22),
    ),
    const SizedBox(height: 8),
    Text(name, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis,
      style: TextStyle(color: context.col.textPri, fontSize: 12, fontWeight: FontWeight.w700)),
  ]);
}

/// Horizontal Home/Draw/Away probability bar with %s — the mockup's signature element.
class _AuroraProbBar extends StatelessWidget {
  final Map<String, dynamic> pred;
  const _AuroraProbBar({required this.pred});

  @override
  Widget build(BuildContext context) {
    final pHome = ((pred['home_prob'] ?? 0.0) as num).toDouble();
    final pDraw = ((pred['draw_prob'] ?? 0.0) as num).toDouble();
    final pAway = ((pred['away_prob'] ?? 0.0) as num).toDouble();
    final total = (pHome + pDraw + pAway).clamp(0.0001, double.infinity);
    int pct(double v) => (v / total * 100).round();

    return Column(children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(5),
        child: SizedBox(height: 9, child: Row(children: [
          Flexible(flex: pct(pHome).clamp(1, 100), child: Container(color: AppTheme.homeWin)),
          Flexible(flex: pct(pDraw).clamp(1, 100), child: Container(color: AppTheme.drawClr)),
          Flexible(flex: pct(pAway).clamp(1, 100), child: Container(color: AppTheme.awayWin)),
        ])),
      ),
      const SizedBox(height: 8),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        _AuroraProbLabel('Home', pct(pHome), AppTheme.homeWin),
        _AuroraProbLabel('Draw', pct(pDraw), AppTheme.drawClr),
        _AuroraProbLabel('Away', pct(pAway), AppTheme.awayWin, right: true),
      ]),
    ]);
  }
}

class _AuroraProbLabel extends StatelessWidget {
  final String label;
  final int pct;
  final Color color;
  final bool right;
  const _AuroraProbLabel(this.label, this.pct, this.color, {this.right = false});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: right ? CrossAxisAlignment.end : CrossAxisAlignment.start,
    children: [
      Text('$pct%', style: TextStyle(color: color, fontSize: 15, fontWeight: FontWeight.w900)),
      Text(label, style: TextStyle(color: context.col.textMut, fontSize: 10, fontWeight: FontWeight.w600)),
    ],
  );
}

// ── Stats card ────────────────────────────────────────────────────────────────

class _StatCard extends StatelessWidget {
  final String value, label;
  final IconData icon;
  final Color color;
  final VoidCallback? onTap;
  const _StatCard({required this.value, required this.label,
    required this.icon, required this.color, this.onTap});

  @override
  Widget build(BuildContext context) => Expanded(
    child: GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 16, 14, 16),
        decoration: BoxDecoration(
          color: color.withOpacity(0.06),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: color.withOpacity(0.18), width: 0.8),
          boxShadow: [BoxShadow(
            color: color.withOpacity(0.06), blurRadius: 12)],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
              color: color.withOpacity(0.15),
              borderRadius: BorderRadius.circular(9),
            ),
            child: Icon(icon, color: color, size: 16),
          ),
          const SizedBox(height: 10),
          Text(value, style: TextStyle(
            color: color, fontSize: 24, fontWeight: FontWeight.w900, height: 1)),
          const SizedBox(height: 2),
          Text(label, style: TextStyle(
            color: context.col.textMut, fontSize: 11, fontWeight: FontWeight.w500)),
        ]),
      ),
    ),
  );
}

// ── Quick action button ───────────────────────────────────────────────────────

class _QuickAction extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback onTap;
  const _QuickAction({required this.icon, required this.label,
    required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) => Expanded(
    child: GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 13),
        decoration: BoxDecoration(
          color: color.withOpacity(0.07),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: color.withOpacity(0.18), width: 0.8),
        ),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, color: color, size: 20),
          const SizedBox(height: 6),
          Text(label, style: TextStyle(
            color: color, fontSize: 10.5, fontWeight: FontWeight.w700),
            textAlign: TextAlign.center),
        ]),
      ),
    ),
  );
}

// ── Date strip ────────────────────────────────────────────────────────────────

class _DateStrip extends StatefulWidget {
  final List<DateTime> dates;
  final DateTime selected;
  final ValueChanged<DateTime> onSelect;
  const _DateStrip({required this.dates, required this.selected, required this.onSelect});

  @override
  State<_DateStrip> createState() => _DateStripState();
}

class _DateStripState extends State<_DateStrip> {
  late final ScrollController _sc;

  @override
  void initState() {
    super.initState();
    _sc = ScrollController(initialScrollOffset: 80);
  }

  @override
  void dispose() { _sc.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    return SizedBox(
      height: 82,
      child: ListView.builder(
        controller: _sc,
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
        itemCount: widget.dates.length,
        itemBuilder: (_, i) {
          final d = widget.dates[i];
          final isToday = d.day == today.day && d.month == today.month;
          final isSel   = d.day == widget.selected.day && d.month == widget.selected.month;

          return GestureDetector(
            onTap: () => widget.onSelect(d),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              width: 62,
              margin: const EdgeInsets.only(right: 8),
              decoration: BoxDecoration(
                gradient: isSel ? const LinearGradient(
                  colors: [AppTheme.primary, AppTheme.blue],
                  begin: Alignment.topLeft, end: Alignment.bottomRight,
                ) : null,
                color: isSel ? null : context.col.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: isSel
                    ? AppTheme.primary
                    : isToday ? AppTheme.primary.withOpacity(0.35) : context.col.border,
                  width: isSel ? 0 : 0.8,
                ),
                boxShadow: isSel ? [BoxShadow(
                  color: AppTheme.primary.withOpacity(0.35), blurRadius: 14)] : [],
              ),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(isToday ? 'TODAY' : DateFormat('EEE').format(d).toUpperCase(),
                  style: TextStyle(
                    color: isSel ? Colors.white.withOpacity(0.85) : context.col.textMut,
                    fontSize: 8, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
                const SizedBox(height: 2),
                Text(DateFormat('d').format(d),
                  style: TextStyle(
                    color: isSel ? Colors.white : context.col.textPri,
                    fontSize: 18, fontWeight: FontWeight.w900)),
                Text(DateFormat('MMM').format(d),
                  style: TextStyle(
                    color: isSel ? Colors.white.withOpacity(0.7) : context.col.textMut,
                    fontSize: 9, fontWeight: FontWeight.w600)),
              ]),
            ),
          );
        },
      ),
    );
  }
}

// ── Filter row ────────────────────────────────────────────────────────────────

class _FilterRow extends StatelessWidget {
  final _Filter filter;
  final int liveCount, aiCount;
  final ValueChanged<_Filter> onChanged;
  const _FilterRow({required this.filter, required this.liveCount,
    required this.aiCount, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
      child: Row(children: [
        _FTab(label: 'All', active: filter == _Filter.all,
          onTap: () => onChanged(_Filter.all)),
        const SizedBox(width: 8),
        _FTab(label: 'Live', count: liveCount, active: filter == _Filter.live,
          accent: AppTheme.live, onTap: () => onChanged(_Filter.live)),
        const SizedBox(width: 8),
        _FTab(label: 'AI Picks', count: aiCount,
          active: filter == _Filter.aiPicks,
          accent: AppTheme.purple, onTap: () => onChanged(_Filter.aiPicks)),
      ]),
    );
  }
}

class _FTab extends StatelessWidget {
  final String label;
  final int? count;
  final bool active;
  final Color accent;
  final VoidCallback onTap;
  const _FTab({required this.label, this.count, required this.active,
    this.accent = AppTheme.primary, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: active ? accent.withOpacity(0.14) : context.col.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: active ? accent.withOpacity(0.5) : context.col.border, width: 0.8),
          boxShadow: active ? [BoxShadow(color: accent.withOpacity(0.12), blurRadius: 10)] : [],
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Text(label, style: TextStyle(
            color: active ? accent : context.col.textSec,
            fontSize: 13,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500)),
          if (count != null && count! > 0) ...[
            const SizedBox(width: 5),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: accent.withOpacity(0.22),
                borderRadius: BorderRadius.circular(10)),
              child: Text('$count', style: TextStyle(
                color: accent, fontSize: 10, fontWeight: FontWeight.w900)),
            ),
          ],
        ]),
      ),
    );
  }
}

// ── Skeleton loading ──────────────────────────────────────────────────────────

class _SkeletonList extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(
    children: List.generate(4, (i) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
      child: Container(
        height: 90,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: context.col.surface,
        ),
        child: Row(children: [
          Container(width: 3, color: context.col.border),
          const SizedBox(width: 12),
          Expanded(child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              ShimmerBox(width: 140, height: 10, borderRadius: BorderRadius.circular(5)),
              const SizedBox(height: 10),
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                ShimmerBox(width: 80, height: 14, borderRadius: BorderRadius.circular(5)),
                ShimmerBox(width: 40, height: 20, borderRadius: BorderRadius.circular(8)),
                ShimmerBox(width: 80, height: 14, borderRadius: BorderRadius.circular(5)),
              ]),
            ],
          )),
          const SizedBox(width: 12),
        ]),
      ),
    )),
  );
}

// ── Error & empty states ──────────────────────────────────────────────────────

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: context.col.surface,
          border: Border.all(color: context.col.border)),
        child: Icon(Icons.wifi_off, color: context.col.textMut, size: 36)),
      const SizedBox(height: 16),
      Text(message, style: TextStyle(color: context.col.textSec, fontSize: 14),
        textAlign: TextAlign.center),
      const SizedBox(height: 16),
      GestureDetector(
        onTap: onRetry,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 10),
          decoration: BoxDecoration(
            color: AppTheme.primary.withOpacity(0.12),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: AppTheme.primary.withOpacity(0.3))),
          child: const Text('Try Again',
            style: TextStyle(color: AppTheme.primary, fontWeight: FontWeight.w700)),
        ),
      ),
    ]),
  );
}

class _EmptyState extends StatelessWidget {
  const _EmptyState();

  @override
  Widget build(BuildContext context) => Center(
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: context.col.surface, shape: BoxShape.circle,
          border: Border.all(color: context.col.border)),
        child: Icon(Icons.sports_soccer_outlined, color: context.col.textMut, size: 40)),
      const SizedBox(height: 16),
      Text('No matches today',
        style: TextStyle(color: context.col.textPri, fontSize: 16, fontWeight: FontWeight.w700)),
      const SizedBox(height: 6),
      Text('Try a different date',
        style: TextStyle(color: context.col.textMut, fontSize: 13)),
    ]),
  );
}
