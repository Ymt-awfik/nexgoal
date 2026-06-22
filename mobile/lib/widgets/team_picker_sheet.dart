// Team picker — search by name OR browse by league. Returns the chosen team's
// API-Football id + name + logo via [onPick]. Replaces the old "enter team ID".
import 'dart:async';
import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../services/api_service.dart';

void showTeamPickerSheet(
  BuildContext context, {
  required void Function(int apiId, String name, String? logo) onPick,
  String title = 'Choose a team',
}) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _TeamPickerSheet(title: title, onPick: onPick),
  );
}

class _TeamItem {
  final int apiId;
  final String name;
  final String? logo;
  const _TeamItem(this.apiId, this.name, this.logo);
}

class _TeamPickerSheet extends StatefulWidget {
  final String title;
  final void Function(int apiId, String name, String? logo) onPick;
  const _TeamPickerSheet({required this.title, required this.onPick});

  @override
  State<_TeamPickerSheet> createState() => _TeamPickerSheetState();
}

class _TeamPickerSheetState extends State<_TeamPickerSheet> {
  final _search = TextEditingController();
  Timer? _debounce;
  int _leagueIdx = 0;          // browse mode: index into kSupportedLeagues
  List<_TeamItem> _items = [];
  bool _loading = true;
  bool _searching = false;     // true while showing search results

  @override
  void initState() {
    super.initState();
    _loadLeague();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  int _seasonFor(int leagueId) {
    if (leagueId == 1 || leagueId == 9) return 2026; // WC / Copa América
    final now = DateTime.now();
    return now.month >= 8 ? now.year : now.year - 1;
  }

  Future<void> _loadLeague() async {
    setState(() { _loading = true; _searching = false; });
    final league = kSupportedLeagues[_leagueIdx];
    try {
      final res = await ApiService().getTeamsByLeague(league.id, season: _seasonFor(league.id));
      final d = res.data is Map ? (res.data['data'] ?? res.data) : res.data;
      final raw = (d is Map ? (d['teams'] ?? d['response']) : d) as List? ?? [];
      final items = raw.map<_TeamItem?>((e) {
        final t = (e is Map && e['team'] is Map) ? e['team'] as Map : e as Map;
        final id = t['id'] ?? t['api_id'];
        if (id == null) return null;
        return _TeamItem(id as int, (t['name'] ?? '').toString(),
            (t['logo'] ?? t['logo_url'])?.toString());
      }).whereType<_TeamItem>().toList()
        ..sort((a, b) => a.name.compareTo(b.name));
      if (mounted) setState(() { _items = items; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _items = []; _loading = false; });
    }
  }

  void _onSearchChanged(String q) {
    _debounce?.cancel();
    if (q.trim().length < 2) {
      if (_searching) _loadLeague();
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), () => _runSearch(q.trim()));
  }

  Future<void> _runSearch(String q) async {
    setState(() { _loading = true; _searching = true; });
    try {
      final res = await ApiService().searchTeams(q);
      final d = res.data is Map ? (res.data['data'] ?? res.data) : res.data;
      final raw = (d is Map ? (d['teams'] ?? d['response']) : d) as List? ?? [];
      final items = raw.map<_TeamItem?>((e) {
        final t = (e is Map && e['team'] is Map) ? e['team'] as Map : e as Map;
        final id = t['api_id'] ?? t['id'];
        if (id == null) return null;
        return _TeamItem(id as int, (t['name'] ?? '').toString(),
            (t['logo'] ?? t['logo_url'])?.toString());
      }).whereType<_TeamItem>().toList();
      if (mounted) setState(() { _items = items; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _items = []; _loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return DraggableScrollableSheet(
      initialChildSize: 0.78,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (_, scrollCtrl) => Container(
        decoration: BoxDecoration(
          color: c.surface,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        ),
        child: Column(children: [
          const SizedBox(height: 10),
          Center(child: Container(width: 42, height: 4,
              decoration: BoxDecoration(
                  color: c.border, borderRadius: BorderRadius.circular(2)))),
          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Row(children: [
              Text(widget.title, style: TextStyle(
                  color: c.textPri, fontSize: 17, fontWeight: FontWeight.w800)),
              const Spacer(),
              IconButton(
                onPressed: () => Navigator.pop(context),
                icon: Icon(Icons.close_rounded, color: c.textMut, size: 20),
              ),
            ]),
          ),
          // Search box
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 10),
            child: TextField(
              controller: _search,
              onChanged: _onSearchChanged,
              style: TextStyle(color: c.textPri, fontSize: 14),
              decoration: InputDecoration(
                hintText: 'Search team name…',
                hintStyle: TextStyle(color: c.textMut),
                prefixIcon: Icon(Icons.search_rounded, color: c.textMut, size: 20),
                suffixIcon: _search.text.isNotEmpty
                    ? IconButton(
                        icon: Icon(Icons.clear, color: c.textMut, size: 18),
                        onPressed: () { _search.clear(); _loadLeague(); })
                    : null,
                filled: true, fillColor: c.surface2,
                contentPadding: const EdgeInsets.symmetric(vertical: 4),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: c.border, width: 0.8)),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: AppTheme.accent, width: 1.4)),
              ),
            ),
          ),
          // League chips (hidden while searching)
          if (!_searching)
            SizedBox(
              height: 38,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                itemCount: kSupportedLeagues.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final l = kSupportedLeagues[i];
                  final sel = i == _leagueIdx;
                  return GestureDetector(
                    onTap: () { setState(() => _leagueIdx = i); _loadLeague(); },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: sel ? AppTheme.accent.withOpacity(0.16) : c.surface2,
                        borderRadius: BorderRadius.circular(19),
                        border: Border.all(
                            color: sel ? AppTheme.accent : c.border, width: sel ? 1.2 : 0.8),
                      ),
                      child: Text('${l.flag} ${l.name}',
                          style: TextStyle(
                              color: sel ? AppTheme.accent : c.textSec,
                              fontSize: 12,
                              fontWeight: sel ? FontWeight.w700 : FontWeight.w500)),
                    ),
                  );
                },
              ),
            ),
          const SizedBox(height: 8),
          Expanded(
            child: _loading
                ? Center(child: CircularProgressIndicator(color: AppTheme.accent))
                : _items.isEmpty
                    ? Center(child: Text(
                        _searching ? 'No teams found' : 'No teams for this league',
                        style: TextStyle(color: c.textMut, fontSize: 13)))
                    : ListView.builder(
                        controller: scrollCtrl,
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                        itemCount: _items.length,
                        itemBuilder: (_, i) {
                          final t = _items[i];
                          return GestureDetector(
                            onTap: () {
                              Navigator.pop(context);
                              widget.onPick(t.apiId, t.name, t.logo);
                            },
                            child: Container(
                              margin: const EdgeInsets.only(bottom: 6),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 12, vertical: 10),
                              decoration: BoxDecoration(
                                color: c.surface2.withOpacity(0.5),
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: c.border, width: 0.6),
                              ),
                              child: Row(children: [
                                if ((t.logo ?? '').isNotEmpty)
                                  Image.network(t.logo!, width: 28, height: 28,
                                      errorBuilder: (_, __, ___) =>
                                          Icon(Icons.shield_outlined,
                                              color: c.textMut, size: 22))
                                else
                                  Icon(Icons.shield_outlined, color: c.textMut, size: 22),
                                const SizedBox(width: 12),
                                Expanded(child: Text(t.name,
                                    style: TextStyle(color: c.textPri, fontSize: 14,
                                        fontWeight: FontWeight.w600))),
                                Icon(Icons.chevron_right_rounded,
                                    color: c.textMut, size: 18),
                              ]),
                            ),
                          );
                        },
                      ),
          ),
        ]),
      ),
    );
  }
}
