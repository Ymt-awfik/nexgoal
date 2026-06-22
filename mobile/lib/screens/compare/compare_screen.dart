import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:fl_chart/fl_chart.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

class CompareScreen extends StatefulWidget {
  const CompareScreen({super.key});

  @override
  State<CompareScreen> createState() => _CompareScreenState();
}

class _CompareScreenState extends State<CompareScreen> {
  Map<String, dynamic>? _a; // {name, photo, team, stats}
  Map<String, dynamic>? _b;
  bool _loadingA = false, _loadingB = false;

  num _n(dynamic v) => v is num ? v : (num.tryParse('$v') ?? 0);

  /// Pick the statistics entry with the most appearances.
  Map<String, dynamic> _bestStats(List stats) {
    Map<String, dynamic> best = {};
    int bestApps = -1;
    for (final s in stats) {
      if (s is! Map) continue;
      final apps = _n(s['games']?['appearences']).toInt();
      if (apps > bestApps) { bestApps = apps; best = Map<String, dynamic>.from(s); }
    }
    if (best.isEmpty && stats.isNotEmpty && stats.first is Map) {
      best = Map<String, dynamic>.from(stats.first as Map);
    }
    return best;
  }

  Future<void> _selectPlayer(bool isA) async {
    final picked = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.col.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => const _PlayerSearchSheet(),
    );
    if (picked == null) return;

    setState(() { if (isA) _loadingA = true; else _loadingB = true; });
    try {
      final id = (picked['id'] ?? picked['api_id']);
      final res = await ApiService().getPlayerById(_n(id).toInt());
      final body = res.data is Map ? res.data as Map : {};
      final outer = body['data'] is Map ? body['data'] : body;
      final pWrap = (outer['player'] is Map ? outer['player'] : outer) as Map;
      final bio = (pWrap['player'] is Map ? pWrap['player'] : pWrap) as Map;
      final statsList = (pWrap['statistics'] as List?) ?? [];
      final stats = _bestStats(statsList);
      final data = {
        'name': bio['name'] ?? picked['name'] ?? 'Player',
        'photo': bio['photo'] ?? picked['photo_url'] ?? picked['photo'],
        'team': stats['team']?['name'] ?? picked['team_name'] ?? '',
        'position': stats['games']?['position'] ?? picked['position'] ?? '-',
        'stats': stats,
      };
      if (mounted) setState(() { if (isA) _a = data; else _b = data; });
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Could not load player stats.')));
      }
    } finally {
      if (mounted) setState(() { if (isA) _loadingA = false; else _loadingB = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final canCompare = _a != null && _b != null;
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg, elevation: 0, title: const Text('Compare Players'),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        children: [
          Text('Pick two players to compare their season stats side by side.',
            style: TextStyle(color: context.col.textMut, fontSize: 13, height: 1.4)),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: _slot(_a, _loadingA, AppTheme.blue, () => _selectPlayer(true))),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text('VS', style: TextStyle(color: context.col.textMut, fontWeight: FontWeight.w900)),
            ),
            Expanded(child: _slot(_b, _loadingB, AppTheme.error, () => _selectPlayer(false))),
          ]),
          const SizedBox(height: 22),
          if (canCompare) ...[
            _radarCard(),
            const SizedBox(height: 18),
          ],
          if (canCompare) ..._statRows(),
          if (!canCompare)
            Padding(
              padding: const EdgeInsets.only(top: 40),
              child: Center(child: Text('Select both players to see the comparison',
                style: TextStyle(color: context.col.textMut))),
            ),
        ],
      ),
    );
  }

  Widget _slot(Map<String, dynamic>? p, bool loading, Color color, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 10),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: (p != null ? color : context.col.border).withOpacity(0.6)),
        ),
        child: loading
          ? const SizedBox(height: 92, child: Center(child: CircularProgressIndicator(strokeWidth: 2)))
          : p == null
            ? Column(children: [
                Icon(Icons.add_circle_outline, color: color, size: 34),
                const SizedBox(height: 8),
                Text('Add player', style: TextStyle(color: context.col.textSec, fontSize: 13, fontWeight: FontWeight.w600)),
              ])
            : Column(children: [
                Container(
                  width: 56, height: 56,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: context.col.surface2),
                  clipBehavior: Clip.antiAlias,
                  child: p['photo'] != null
                    ? CachedNetworkImage(imageUrl: p['photo'], fit: BoxFit.cover,
                        errorWidget: (_, __, ___) => Icon(Icons.person, color: context.col.textMut))
                    : Icon(Icons.person, color: context.col.textMut),
                ),
                const SizedBox(height: 8),
                Text(p['name'], textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w700)),
                const SizedBox(height: 2),
                Text('${p['team']} · ${p['position']}', textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: context.col.textMut, fontSize: 10)),
              ]),
      ),
    );
  }

  /// Radar (spider) chart — each axis normalised to the better of the two
  /// players, so the shape shows relative strengths at a glance.
  Widget _radarCard() {
    final sa = _a!['stats'] as Map, sb = _b!['stats'] as Map;
    num gv(Map s, String g, String k) => _n((s[g] as Map?)?[k]);
    final metrics = <List<dynamic>>[
      ['Goals',    gv(sa, 'goals', 'total'),   gv(sb, 'goals', 'total')],
      ['Assists',  gv(sa, 'goals', 'assists'), gv(sb, 'goals', 'assists')],
      ['Shots',    gv(sa, 'shots', 'total'),   gv(sb, 'shots', 'total')],
      ['Key pass', gv(sa, 'passes', 'key'),    gv(sb, 'passes', 'key')],
      ['Pass %',   _n((sa['passes'] as Map?)?['accuracy']), _n((sb['passes'] as Map?)?['accuracy'])],
      ['Apps',     gv(sa, 'games', 'appearences'), gv(sb, 'games', 'appearences')],
    ];
    double norm(num v, num other) {
      final mx = v > other ? v : other;
      return mx == 0 ? 0.0 : (v / mx).toDouble();
    }
    final aEntries = metrics.map((m) => RadarEntry(value: norm(m[1] as num, m[2] as num))).toList();
    final bEntries = metrics.map((m) => RadarEntry(value: norm(m[2] as num, m[1] as num))).toList();

    return Container(
      padding: const EdgeInsets.fromLTRB(8, 14, 8, 8),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: context.col.border),
      ),
      child: Column(children: [
        SizedBox(
          height: 230,
          child: RadarChart(
            RadarChartData(
              radarShape: RadarShape.polygon,
              tickCount: 4,
              ticksTextStyle: const TextStyle(color: Colors.transparent, fontSize: 1),
              tickBorderData: BorderSide(color: context.col.border.withOpacity(0.4)),
              gridBorderData: BorderSide(color: context.col.border.withOpacity(0.6)),
              radarBorderData: BorderSide(color: context.col.border),
              titleTextStyle: TextStyle(color: context.col.textSec, fontSize: 10),
              getTitle: (index, angle) =>
                  RadarChartTitle(text: metrics[index][0] as String),
              dataSets: [
                RadarDataSet(
                  dataEntries: aEntries,
                  fillColor: AppTheme.blue.withOpacity(0.22),
                  borderColor: AppTheme.blue,
                  borderWidth: 2,
                  entryRadius: 2.5,
                ),
                RadarDataSet(
                  dataEntries: bEntries,
                  fillColor: AppTheme.error.withOpacity(0.20),
                  borderColor: AppTheme.error,
                  borderWidth: 2,
                  entryRadius: 2.5,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          _legendDot(AppTheme.blue, _a!['name']?.toString() ?? ''),
          const SizedBox(width: 18),
          _legendDot(AppTheme.error, _b!['name']?.toString() ?? ''),
        ]),
      ]),
    );
  }

  Widget _legendDot(Color c, String label) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 9, height: 9,
            decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
        const SizedBox(width: 5),
        Text(label, style: TextStyle(color: context.col.textSec, fontSize: 11),
            overflow: TextOverflow.ellipsis),
      ]);

  List<Widget> _statRows() {
    final sa = _a!['stats'] as Map, sb = _b!['stats'] as Map;
    num gv(Map s, String g, String k) => _n((s[g] as Map?)?[k]);
    final rows = <List<dynamic>>[
      ['Appearances', gv(sa, 'games', 'appearences'), gv(sb, 'games', 'appearences')],
      ['Goals', gv(sa, 'goals', 'total'), gv(sb, 'goals', 'total')],
      ['Assists', gv(sa, 'goals', 'assists'), gv(sb, 'goals', 'assists')],
      ['Shots', gv(sa, 'shots', 'total'), gv(sb, 'shots', 'total')],
      ['Key passes', gv(sa, 'passes', 'key'), gv(sb, 'passes', 'key')],
      ['Pass accuracy %', _n((sa['passes'] as Map?)?['accuracy']), _n((sb['passes'] as Map?)?['accuracy'])],
      ['Yellow cards', gv(sa, 'cards', 'yellow'), gv(sb, 'cards', 'yellow')],
    ];
    return rows.map((r) => _statRow(r[0] as String, r[1] as num, r[2] as num)).toList();
  }

  Widget _statRow(String label, num a, num b) {
    final total = (a + b) == 0 ? 1 : (a + b);
    final aWins = a > b, bWins = b > a;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(children: [
        Row(children: [
          Text('$a', style: TextStyle(color: aWins ? AppTheme.blue : context.col.textSec,
            fontSize: 14, fontWeight: aWins ? FontWeight.w800 : FontWeight.w600)),
          Expanded(child: Center(child: Text(label,
            style: TextStyle(color: context.col.textMut, fontSize: 12)))),
          Text('$b', style: TextStyle(color: bWins ? AppTheme.error : context.col.textSec,
            fontSize: 14, fontWeight: bWins ? FontWeight.w800 : FontWeight.w600)),
        ]),
        const SizedBox(height: 5),
        Row(children: [
          Expanded(flex: ((a / total) * 100).round().clamp(0, 100),
            child: Container(height: 6, decoration: BoxDecoration(
              color: AppTheme.blue.withOpacity(aWins ? 1 : 0.4),
              borderRadius: const BorderRadius.horizontal(left: Radius.circular(4))))),
          const SizedBox(width: 2),
          Expanded(flex: ((b / total) * 100).round().clamp(0, 100),
            child: Container(height: 6, decoration: BoxDecoration(
              color: AppTheme.error.withOpacity(bWins ? 1 : 0.4),
              borderRadius: const BorderRadius.horizontal(right: Radius.circular(4))))),
        ]),
      ]),
    );
  }
}

// ── Player search bottom sheet ────────────────────────────────────────────────
class _PlayerSearchSheet extends StatefulWidget {
  const _PlayerSearchSheet();
  @override
  State<_PlayerSearchSheet> createState() => _PlayerSearchSheetState();
}

class _PlayerSearchSheetState extends State<_PlayerSearchSheet> {
  final _ctrl = TextEditingController();
  List<dynamic> _results = [];
  bool _loading = false;
  String _q = '';

  Future<void> _search(String q) async {
    _q = q.trim();
    if (_q.length < 2) { setState(() => _results = []); return; }
    setState(() => _loading = true);
    try {
      final res = await ApiService().searchPlayers(q.trim());
      final body = res.data is Map ? res.data as Map : {};
      final outer = body['data'] is Map ? body['data'] : body;
      if (mounted) setState(() => _results = (outer['players'] as List?) ?? []);
    } catch (_) {
      if (mounted) setState(() => _results = []);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.7),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(width: 40, height: 4, decoration: BoxDecoration(
            color: context.col.border, borderRadius: BorderRadius.circular(2))),
          const SizedBox(height: 14),
          TextField(
            controller: _ctrl,
            autofocus: true,
            onChanged: _search,
            style: TextStyle(color: context.col.textPri),
            decoration: InputDecoration(
              hintText: 'Search players (e.g. Salah)…',
              hintStyle: TextStyle(color: context.col.textMut),
              prefixIcon: Icon(Icons.search, color: context.col.textMut),
              filled: true, fillColor: context.col.surface2,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: _loading
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : _results.isEmpty
                ? Center(child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Text(
                      _q.isEmpty
                        ? 'Type a player name to search'
                        : _q.length < 4
                          ? 'Keep typing — enter at least 4 letters\n(e.g. "saka", "salah")'
                          : 'No players found for "$_q"',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: context.col.textMut, fontSize: 13, height: 1.4))))
                : ListView.builder(
                    itemCount: _results.length,
                    itemBuilder: (_, i) {
                      final p = _results[i] as Map;
                      final photo = p['photo_url'] ?? p['photo'];
                      return ListTile(
                        leading: CircleAvatar(
                          backgroundColor: context.col.surface2,
                          backgroundImage: photo != null ? NetworkImage(photo) : null,
                          child: photo == null ? Icon(Icons.person, color: context.col.textMut, size: 18) : null,
                        ),
                        title: Text(p['name']?.toString() ?? '', style: TextStyle(color: context.col.textPri, fontSize: 14)),
                        subtitle: Text([p['team_name'], p['position']].where((x) => x != null).join(' · '),
                          style: TextStyle(color: context.col.textMut, fontSize: 11)),
                        onTap: () => Navigator.pop(context, Map<String, dynamic>.from(p)),
                      );
                    },
                  ),
          ),
        ]),
      ),
    );
  }
}
