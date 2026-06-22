import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

const _leagues = [
  {'id': 1,   'name': 'World\nCup',      'short': 'WC',   'flag': '🌐', 'color': 0xFFC9A84C},
  {'id': 9,   'name': 'Copa\nAmérica',   'short': 'CA',   'flag': '🏅', 'color': 0xFF003DA5},
  {'id': 39,  'name': 'Premier\nLeague', 'short': 'PL',   'flag': '🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'color': 0xFF3D195B},
  {'id': 140, 'name': 'La\nLiga',        'short': 'LL',   'flag': '🇪🇸', 'color': 0xFFFF6900},
  {'id': 78,  'name': 'Bundes\nliga',    'short': 'BL',   'flag': '🇩🇪', 'color': 0xFFD3010C},
  {'id': 135, 'name': 'Serie\nA',        'short': 'SA',   'flag': '🇮🇹', 'color': 0xFF024494},
  {'id': 61,  'name': 'Ligue\n1',        'short': 'L1',   'flag': '🇫🇷', 'color': 0xFF062E63},
  {'id': 2,   'name': 'UCL',             'short': 'UCL',  'flag': '⭐',  'color': 0xFF1A478A},
  {'id': 40,  'name': 'Champion\nship',  'short': 'CH',   'flag': '🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'color': 0xFF1E40AF},
  {'id': 88,  'name': 'Eredi\nvisie',    'short': 'ER',   'flag': '🇳🇱', 'color': 0xFFFF6900},
  {'id': 94,  'name': 'Primeira\nLiga',  'short': 'PR',   'flag': '🇵🇹', 'color': 0xFF1B5E20},
  {'id': 144, 'name': 'Belgian\nPro',    'short': 'BPL',  'flag': '🇧🇪', 'color': 0xFFB71C1C},
  {'id': 179, 'name': 'Scottish\nPrem',  'short': 'SPL',  'flag': '🏴󠁧󠁢󠁳󠁣󠁴󠁿', 'color': 0xFF003876},
  {'id': 203, 'name': 'Süper\nLig',      'short': 'SL',   'flag': '🇹🇷', 'color': 0xFFC8102E},
  {'id': 197, 'name': 'Super\nLeague',   'short': 'GSL',  'flag': '🇬🇷', 'color': 0xFF1565C0},
];

class StandingsScreen extends StatefulWidget {
  final int? initialLeagueId;
  const StandingsScreen({super.key, this.initialLeagueId});
  @override
  State<StandingsScreen> createState() => _StandingsScreenState();
}

class _StandingsScreenState extends State<StandingsScreen> {
  int _leagueIdx = 0;

  // Each entry: { label: 'Group A' (or ''), rows: [...] }. Multiple entries for
  // tournaments (World Cup groups); a single entry for normal leagues.
  List<Map<String, dynamic>> _groups = [];
  List<dynamic> _titleRace = []; // AI title-race simulation (top contenders)
  // Knockout bracket: ordered [{round, fixtures:[...]}] — World Cup / Copa only.
  List<Map<String, dynamic>> _knockout = [];
  bool _knockoutView = false;
  late int _season;
  bool _loading = true;
  bool _error   = false;

  bool get _isTournament => _leagues[_leagueIdx]['id'] == 1 || _leagues[_leagueIdx]['id'] == 9;

  static const _koOrder = ['Round of 32', 'Round of 16', 'Quarter-finals', 'Semi-finals', 'Final'];
  String? _canonRound(String r) {
    final s = r.toLowerCase();
    if (s.contains('round of 32') || s.contains('1/16')) return 'Round of 32';
    if (s.contains('round of 16') || s.contains('1/8'))  return 'Round of 16';
    if (s.contains('quarter') || s.contains('1/4'))      return 'Quarter-finals';
    if (s.contains('semi') || s.contains('1/2'))         return 'Semi-finals';
    if (s.contains('final') && !s.contains('semi') && !s.contains('quarter')) return 'Final';
    return null;
  }

  // Selectable seasons per competition (newest first).
  List<int> _seasonsFor(int id) {
    if (id == 1) return [2026, 2022, 2018, 2014];            // World Cup
    if (id == 9) return [2024, 2021, 2019, 2016];            // Copa América
    final cur = DateTime.now().month >= 8 ? DateTime.now().year : DateTime.now().year - 1;
    return List.generate(8, (i) => cur - i);                 // club leagues
  }

  @override
  void initState() {
    super.initState();
    if (widget.initialLeagueId != null) {
      final idx = _leagues.indexWhere((l) => l['id'] == widget.initialLeagueId);
      if (idx >= 0) _leagueIdx = idx;
    }
    _season = _seasonsFor(_leagues[_leagueIdx]['id'] as int).first;
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _groups = []; _titleRace = []; _knockout = []; _error = false; });
    try {
      final id = _leagues[_leagueIdx]['id'] as int;
      if (_isTournament) _loadKnockout(id); // non-blocking
      final res = await ApiService().getStandings(id, season: _season);
      final data = res.data;
      final groups = <Map<String, dynamic>>[];
      // Shape: { standings: { league: { standings: [ [group A...], [group B...] ] } } }
      final wrapper = data['standings'];
      if (wrapper is Map) {
        final leagueObj = wrapper['league'];
        final s = leagueObj is Map ? leagueObj['standings'] : null;
        if (s is List) {
          for (final grp in s) {
            if (grp is List && grp.isNotEmpty) {
              final label = (grp[0] is Map ? grp[0]['group'] : null)?.toString() ?? '';
              groups.add({'label': label, 'rows': grp});
            }
          }
        }
      } else if (wrapper is List && wrapper.isNotEmpty) {
        groups.add({'label': '', 'rows': wrapper});
      }
      if (mounted) setState(() { _groups = groups; _loading = false; });

      // AI title race — Monte-Carlo season/tournament simulation (non-blocking)
      try {
        final tr = await ApiService().getTitleRace(id);
        final trData = tr.data is Map ? (tr.data['data'] ?? tr.data) as Map : {};
        final teams = (trData['teams'] as List?) ?? [];
        if (mounted) setState(() => _titleRace = teams.take(5).toList());
      } catch (_) {
        if (mounted) setState(() => _titleRace = []);
      }
    } catch (_) {
      if (mounted) setState(() { _loading = false; _error = true; });
    }
  }

  // Knockout fixtures grouped by round (R32 → Final). Empty until the bracket
  // is published (after the group stage).
  Future<void> _loadKnockout(int id) async {
    try {
      final res = await ApiService().getMatchesByLeague(id, season: _season);
      final d = res.data is Map ? (res.data['data'] ?? res.data) : res.data;
      final ms = (d is Map ? (d['matches'] ?? d['response']) : d) as List? ?? [];
      final byRound = <String, List<dynamic>>{};
      for (final m in ms) {
        final r = _canonRound((m['league']?['round'] ?? '').toString());
        if (r != null) byRound.putIfAbsent(r, () => []).add(m);
      }
      final out = <Map<String, dynamic>>[];
      for (final r in _koOrder) {
        if (byRound[r] != null) out.add({'round': r, 'fixtures': byRound[r]});
      }
      if (mounted) setState(() => _knockout = out);
    } catch (_) {/* bracket optional */}
  }

  Color get _activeColor =>
      Color(_leagues[_leagueIdx]['color'] as int);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ── Header ──────────────────────────────────────────────────────
          _StandingsHeader(activeColor: _activeColor,
              leagueName: (_leagues[_leagueIdx]['name'] as String).replaceAll('\n', ' '),
              season: _season,
              seasons: _seasonsFor(_leagues[_leagueIdx]['id'] as int),
              onSeason: (s) { setState(() => _season = s); _load(); }),

          // ── League selector ──────────────────────────────────────────────
          SizedBox(
            height: 56,
            child: ListView.builder(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              itemCount: _leagues.length,
              itemBuilder: (context, i) {
                final league  = _leagues[i];
                final active  = i == _leagueIdx;
                final lColor  = Color(league['color'] as int);
                return GestureDetector(
                  onTap: () {
                    setState(() {
                      _leagueIdx = i;
                      _season = _seasonsFor(_leagues[i]['id'] as int).first;
                    });
                    _load();
                  },
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    margin: const EdgeInsets.only(right: 8, top: 4, bottom: 4),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 0),
                    decoration: BoxDecoration(
                      color: active ? lColor.withOpacity(0.2) : context.col.surface,
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: active ? lColor.withOpacity(0.6) : context.col.border,
                        width: active ? 1.2 : 0.6,
                      ),
                      boxShadow: active
                          ? [BoxShadow(color: lColor.withOpacity(0.2), blurRadius: 10)]
                          : [],
                    ),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(league['flag'] as String, style: const TextStyle(fontSize: 14)),
                      const SizedBox(width: 6),
                      Text(
                        league['short'] as String,
                        style: TextStyle(
                          color: active ? lColor : context.col.textSec,
                          fontSize: 12,
                          fontWeight: active ? FontWeight.w800 : FontWeight.w500,
                          letterSpacing: 0.2,
                        ),
                      ),
                    ]),
                  ),
                );
              },
            ),
          ),

          const SizedBox(height: 6),

          // ── AI Title Race (Monte-Carlo simulation) ───────────────────────
          if (_titleRace.isNotEmpty) ...[
            _TitleRaceCard(
              teams: _titleRace,
              isTournament: _leagues[_leagueIdx]['id'] == 1 ||
                  _leagues[_leagueIdx]['id'] == 9,
            ),
            const SizedBox(height: 8),
          ],

          // ── Groups / Knockout toggle (tournaments only) ──────────────────
          if (_isTournament)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
              child: Row(children: [
                _ViewTab(label: 'Groups', active: !_knockoutView,
                    onTap: () => setState(() => _knockoutView = false)),
                const SizedBox(width: 8),
                _ViewTab(label: 'Knockout', active: _knockoutView,
                    onTap: () => setState(() => _knockoutView = true)),
              ]),
            ),

          // ── Tables (one per group for tournaments, one for leagues) ──────
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: AppTheme.primary))
                : _error
                    ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                        Icon(Icons.wifi_off_rounded,
                            color: context.col.textMut.withOpacity(0.4), size: 44),
                        const SizedBox(height: 12),
                        Text('Failed to load standings',
                            style: TextStyle(color: context.col.textSec, fontSize: 14)),
                        const SizedBox(height: 16),
                        GestureDetector(
                          onTap: _load,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppTheme.primary.withOpacity(0.12),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppTheme.primary.withOpacity(0.4)),
                            ),
                            child: Row(mainAxisSize: MainAxisSize.min, children: const [
                              Icon(Icons.refresh_rounded, color: AppTheme.primary, size: 14),
                              SizedBox(width: 6),
                              Text('Try Again', style: TextStyle(color: AppTheme.primary,
                                  fontWeight: FontWeight.w700, fontSize: 13)),
                            ]),
                          ),
                        ),
                      ]))
                    : _knockoutView
                        ? _knockoutList(context)
                        : _groups.isEmpty
                            ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                                Icon(Icons.emoji_events_outlined,
                                    color: context.col.textMut.withOpacity(0.4), size: 44),
                                const SizedBox(height: 12),
                                Text('No standings available',
                                    style: TextStyle(color: context.col.textSec, fontSize: 14)),
                              ]))
                            : ListView.builder(
                                padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                                itemCount: _groups.length,
                                itemBuilder: (_, gi) => _groupTable(context, _groups[gi]),
                              ),
          ),
        ],
      ),
    );
  }

  // A single group/league table: optional group label + column header + rows.
  Widget _groupTable(BuildContext context, Map<String, dynamic> group) {
    final rows = (group['rows'] as List?) ?? [];
    final label = (group['label'] as String?) ?? '';
    final showLabel = _groups.length > 1 && label.isNotEmpty;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.col.border, width: 0.6),
      ),
      clipBehavior: Clip.hardEdge,
      child: Column(children: [
        if (showLabel)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            color: AppTheme.accent.withOpacity(0.10),
            child: Text(label, style: TextStyle(color: AppTheme.accent,
                fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 0.3)),
          ),
        // Column header
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(children: [
            const SizedBox(width: 22),
            const SizedBox(width: 8),
            const SizedBox(width: 22),
            const SizedBox(width: 8),
            Expanded(child: Text('Team',
                style: TextStyle(color: context.col.textMut, fontSize: 11, fontWeight: FontWeight.w600))),
            ..._headers(context),
          ]),
        ),
        ...List.generate(rows.length, (i) => Column(children: [
          Divider(height: 1, thickness: 0.4,
              color: context.col.border.withOpacity(0.5), indent: 12, endIndent: 12),
          _StandingRow(row: rows[i], rank: i + 1, totalTeams: rows.length,
              isTournament: _groups.length > 1),
        ])),
      ]),
    );
  }

  // Knockout bracket view: R32 → Final. Each round shows its real ties when the
  // bracket has been drawn; before that (group stage) it shows the round ladder
  // with an "awaiting group stage" note so the structure is still visible.
  Widget _knockoutList(BuildContext context) {
    final c = context.col;
    if (_knockout.isEmpty) {
      // Bracket not published yet — show the round ladder as upcoming.
      return ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: AppTheme.accent.withOpacity(0.07),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppTheme.accent.withOpacity(0.3)),
            ),
            child: Row(children: [
              Icon(Icons.account_tree_rounded, color: AppTheme.accent, size: 18),
              const SizedBox(width: 10),
              Expanded(child: Text(
                'The knockout bracket is drawn after the group stage. '
                'Rounds will fill in here as teams qualify.',
                style: TextStyle(color: c.textSec, fontSize: 12, height: 1.4))),
            ]),
          ),
          for (final r in _koOrder)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              decoration: BoxDecoration(
                color: c.surface,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: c.border),
              ),
              child: Row(children: [
                Icon(Icons.lock_clock_rounded, color: c.textMut, size: 16),
                const SizedBox(width: 10),
                Text(r, style: TextStyle(color: c.textPri, fontSize: 13.5,
                    fontWeight: FontWeight.w700)),
                const Spacer(),
                Text('TBD', style: TextStyle(color: c.textMut, fontSize: 12)),
              ]),
            ),
        ],
      );
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      children: [
        for (final rnd in _knockout) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 6),
            child: Text((rnd['round'] as String).toUpperCase(),
                style: TextStyle(color: AppTheme.accent, fontSize: 12,
                    fontWeight: FontWeight.w800, letterSpacing: 0.5)),
          ),
          ...(rnd['fixtures'] as List).map((m) => _koMatchRow(context, m as Map)),
          const SizedBox(height: 8),
        ],
      ],
    );
  }

  Widget _koMatchRow(BuildContext context, Map m) {
    final c = context.col;
    final home = m['teams']?['home'] ?? {};
    final away = m['teams']?['away'] ?? {};
    final gh = m['goals']?['home'], ga = m['goals']?['away'];
    final status = m['fixture']?['status']?['short'] ?? '';
    final done = ['FT', 'AET', 'PEN'].contains(status);
    final mid = done ? '${gh ?? 0} - ${ga ?? 0}' : 'vs';

    Widget team(Map t, bool right) => Expanded(
      child: Row(
        mainAxisAlignment: right ? MainAxisAlignment.end : MainAxisAlignment.start,
        children: [
          if (!right) _logo(t), if (!right) const SizedBox(width: 7),
          Flexible(child: Text(t['name']?.toString() ?? 'TBD',
              textAlign: right ? TextAlign.right : TextAlign.left,
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: TextStyle(color: c.textPri, fontSize: 12.5, fontWeight: FontWeight.w600))),
          if (right) const SizedBox(width: 7), if (right) _logo(t),
        ],
      ),
    );

    return Container(
      margin: const EdgeInsets.only(bottom: 7),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: c.border),
      ),
      child: Row(children: [
        team(home is Map ? home : {}, false),
        Container(
          margin: const EdgeInsets.symmetric(horizontal: 8),
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
          decoration: BoxDecoration(
            color: c.surface2, borderRadius: BorderRadius.circular(8)),
          child: Text(mid, style: TextStyle(
              color: done ? c.textPri : c.textMut, fontSize: 12, fontWeight: FontWeight.w800)),
        ),
        team(away is Map ? away : {}, true),
      ]),
    );
  }

  Widget _logo(Map t) {
    final url = (t['logo'] ?? '').toString();
    if (url.isEmpty) return Icon(Icons.shield_outlined, color: context.col.textMut, size: 18);
    return Image.network(url, width: 18, height: 18,
        errorBuilder: (_, __, ___) => Icon(Icons.shield_outlined, color: context.col.textMut, size: 18));
  }

  List<Widget> _headers(BuildContext context) => ['MP', 'W', 'D', 'L', 'GD', 'Pts'].map((h) =>
    SizedBox(width: 28,
      child: Text(h, textAlign: TextAlign.center,
        style: TextStyle(color: context.col.textMut, fontSize: 10,
            fontWeight: FontWeight.w600)))).toList();
}

class _StandingsHeader extends StatelessWidget {
  final Color activeColor;
  final String leagueName;
  final int season;
  final List<int> seasons;
  final ValueChanged<int> onSeason;
  const _StandingsHeader({required this.activeColor, required this.leagueName,
      required this.season, required this.seasons, required this.onSeason});

  String _label(int s) => '$s/${(s + 1) % 100}';

  @override
  Widget build(BuildContext context) => SafeArea(
    bottom: false,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(8, 14, 20, 12),
      child: Row(children: [
        IconButton(
          onPressed: () => Navigator.of(context).maybePop(),
          icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18),
          color: Colors.white70,
          padding: const EdgeInsets.all(8),
        ),
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: activeColor.withOpacity(0.15),
            shape: BoxShape.circle,
            boxShadow: [BoxShadow(
                color: activeColor.withOpacity(0.2), blurRadius: 10)],
          ),
          child: Icon(Icons.emoji_events_rounded, color: activeColor, size: 18),
        ),
        const SizedBox(width: 10),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          GradientText('Standings',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
          Text(leagueName,
            style: TextStyle(color: activeColor.withOpacity(0.8),
                fontSize: 11, fontWeight: FontWeight.w600)),
        ]),
        const Spacer(),
        // Season picker (top-right) — tap to choose a past season.
        PopupMenuButton<int>(
          onSelected: onSeason,
          color: context.col.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          itemBuilder: (_) => seasons.map((s) => PopupMenuItem<int>(
            value: s,
            child: Row(children: [
              if (s == season) Icon(Icons.check, color: AppTheme.accent, size: 16)
              else const SizedBox(width: 16),
              const SizedBox(width: 8),
              Text(_label(s), style: TextStyle(
                  color: context.col.textPri,
                  fontWeight: s == season ? FontWeight.w800 : FontWeight.w500)),
            ]),
          )).toList(),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: context.col.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: context.col.border),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Text(_label(season), style: TextStyle(
                  color: context.col.textPri, fontSize: 12.5, fontWeight: FontWeight.w800)),
              const SizedBox(width: 4),
              Icon(Icons.keyboard_arrow_down_rounded, color: context.col.textMut, size: 18),
            ]),
          ),
        ),
      ]),
    ),
  );
}

class _StandingRow extends StatelessWidget {
  final dynamic row;
  final int rank;
  final int totalTeams;
  final bool isTournament; // group stage: top 2 advance to the knockouts
  const _StandingRow({required this.row, required this.rank, required this.totalTeams,
      this.isTournament = false});

  Color get _rankColor {
    if (isTournament) return rank <= 2 ? AppTheme.homeWin : AppTheme.textMut;
    if (rank <= 4)              return AppTheme.primary;
    if (rank == 5 || rank == 6) return AppTheme.amber;
    final relegationStart = totalTeams >= 3 ? totalTeams - 2 : totalTeams;
    if (rank >= relegationStart) return AppTheme.error;
    return AppTheme.textMut;
  }

  String get _rankLabel {
    if (isTournament) return rank <= 2 ? 'R32' : '';
    if (rank <= 4)              return 'UCL';
    if (rank == 5 || rank == 6) return 'UEL';
    final relegationStart = totalTeams >= 3 ? totalTeams - 2 : totalTeams;
    if (rank >= relegationStart) return 'REL';
    return '';
  }

  // Left-border color for zone indicators
  Color get _zoneBorderColor {
    if (isTournament) return rank <= 2 ? AppTheme.homeWin : Colors.transparent;
    if (rank <= 4)              return AppTheme.primary;
    if (rank == 5 || rank == 6) return AppTheme.amber;
    final relegationStart = totalTeams >= 3 ? totalTeams - 2 : totalTeams;
    if (rank >= relegationStart) return AppTheme.error;
    return Colors.transparent;
  }

  @override
  Widget build(BuildContext context) {
    final team    = row['team']   ?? {};
    final all     = row['all']    ?? {};
    final pts     = row['points'] ?? row['pts']   ?? 0;
    final played  = all['played'] ?? row['played'] ?? 0;
    final won     = all['win']    ?? row['won']    ?? 0;
    final drawn   = all['draw']   ?? row['drawn']  ?? 0;
    final lost    = all['lose']   ?? row['lost']   ?? 0;
    final gd      = row['goalsDiff'] ?? row['goal_diff'] ?? row['gd'] ?? 0;
    final gdStr   = gd > 0 ? '+$gd' : '$gd';
    final gdColor = gd > 0 ? AppTheme.primary
                  : gd < 0 ? AppTheme.error
                  : context.col.textMut;

    final teamId   = team['id'];
    final teamName = team['name'] as String? ?? '';
    final teamLogo = team['logo'] as String?;

    return GestureDetector(
      onTap: teamId != null
          ? () => context.push('/team/$teamId',
                extra: {'name': teamName, 'logo': teamLogo})
          : null,
      child: Container(
        decoration: BoxDecoration(
          color: rank == 1
              ? AppTheme.primary.withOpacity(0.04)
              : Colors.transparent,
          border: Border(
            left: BorderSide(color: _zoneBorderColor, width: 3),
          ),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Row(children: [
          // Rank
          SizedBox(width: 22, child: Text('$rank',
            textAlign: TextAlign.center,
            style: TextStyle(color: _rankColor, fontSize: 12, fontWeight: FontWeight.w800))),
          const SizedBox(width: 4),
          // Position indicator bar
          Container(width: 3, height: 20,
            decoration: BoxDecoration(
              color: _rankColor.withOpacity(0.6),
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(width: 8),
          // Logo
          SizedBox(width: 22, height: 22,
            child: teamLogo != null
                ? CachedNetworkImage(
                    imageUrl: teamLogo, width: 22, height: 22,
                    fit: BoxFit.contain,
                    errorWidget: (_, __, ___) =>
                        Icon(Icons.sports_soccer, color: context.col.textMut, size: 14))
                : Icon(Icons.sports_soccer, color: context.col.textMut, size: 14)),
          const SizedBox(width: 8),
          // Team name
          Expanded(child: Row(children: [
            Flexible(child: Text(teamName,
              style: TextStyle(
                color: rank <= 6 ? context.col.textPri : context.col.textSec,
                fontSize: 13,
                fontWeight: rank <= 4 ? FontWeight.w700 : FontWeight.w500,
              ),
              maxLines: 1, overflow: TextOverflow.ellipsis)),
            if (_rankLabel.isNotEmpty) ...[
              const SizedBox(width: 5),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                decoration: BoxDecoration(
                  color: _rankColor.withOpacity(0.1),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(_rankLabel,
                  style: TextStyle(color: _rankColor, fontSize: 8, fontWeight: FontWeight.w800)),
              ),
            ],
          ])),
          // MP / W / D / L stats
          ...[played, won, drawn, lost].map((v) =>
            SizedBox(width: 28, child: Text('$v',
              textAlign: TextAlign.center,
              style: TextStyle(color: context.col.textSec, fontSize: 12)))),
          // GD
          SizedBox(width: 28, child: Text(gdStr,
            textAlign: TextAlign.center,
            style: TextStyle(color: gdColor, fontSize: 12, fontWeight: FontWeight.w700))),
          // Points
          SizedBox(width: 28, child: Text('$pts',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: rank <= 4 ? AppTheme.primary : context.col.textPri,
              fontSize: 13, fontWeight: FontWeight.w900))),
        ]),
      ),
    );
  }
}

// ── AI Title Race card — Monte-Carlo simulation of the season/tournament ──────
class _TitleRaceCard extends StatelessWidget {
  final List<dynamic> teams;
  final bool isTournament;
  const _TitleRaceCard({required this.teams, required this.isTournament});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppTheme.accent.withOpacity(0.35)),
        boxShadow: [BoxShadow(color: AppTheme.accent.withOpacity(0.08), blurRadius: 12)],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(Icons.emoji_events_rounded, color: AppTheme.accent, size: 16),
          const SizedBox(width: 6),
          Text(isTournament ? 'AI TOURNAMENT WINNER SIM' : 'AI TITLE RACE',
              style: TextStyle(color: c.textSec, fontSize: 11,
                  fontWeight: FontWeight.w800, letterSpacing: 0.6)),
          const Spacer(),
          Text(isTournament ? 'all 48 teams · full bracket' : '5,000 simulations',
              style: TextStyle(color: c.textMut, fontSize: 9.5)),
        ]),
        const SizedBox(height: 10),
        ...teams.map((t) {
          final m = t as Map;
          final pct = ((m['title_pct'] ?? 0) as num).toDouble();
          return Padding(
            padding: const EdgeInsets.only(bottom: 7),
            child: Row(children: [
              if ((m['team_logo'] ?? '').toString().isNotEmpty)
                Image.network(m['team_logo'].toString(), width: 16, height: 16,
                    errorBuilder: (_, __, ___) => const SizedBox(width: 16))
              else
                const SizedBox(width: 16),
              const SizedBox(width: 8),
              SizedBox(
                width: 92,
                child: Text(m['team_name']?.toString() ?? '',
                    maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: c.textPri, fontSize: 11.5,
                        fontWeight: FontWeight.w600)),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: Stack(children: [
                    Container(height: 8, color: c.surface2),
                    FractionallySizedBox(
                      widthFactor: (pct / 100).clamp(0.0, 1.0),
                      child: Container(height: 8, color: AppTheme.accent),
                    ),
                  ]),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                width: 42,
                child: Text('${pct.toStringAsFixed(1)}%', textAlign: TextAlign.right,
                    style: TextStyle(color: AppTheme.accent, fontSize: 11.5,
                        fontWeight: FontWeight.w800)),
              ),
            ]),
          );
        }),
      ]),
    );
  }
}

// Groups / Knockout segmented tab.
class _ViewTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;
  const _ViewTab({required this.label, required this.active, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
          decoration: BoxDecoration(
            color: active ? AppTheme.accent.withOpacity(0.16) : context.col.surface,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
                color: active ? AppTheme.accent : context.col.border,
                width: active ? 1.2 : 0.8),
          ),
          child: Text(label, style: TextStyle(
              color: active ? AppTheme.accent : context.col.textSec,
              fontSize: 12.5, fontWeight: active ? FontWeight.w800 : FontWeight.w500)),
        ),
      );
}
