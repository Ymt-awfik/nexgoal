import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

class FavoritesScreen extends StatefulWidget {
  const FavoritesScreen({super.key});
  @override
  State<FavoritesScreen> createState() => _FavoritesScreenState();
}

class _FavoritesScreenState extends State<FavoritesScreen> {
  List<dynamic> _favorites = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final res = await ApiService().getFavorites();
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final favs = raw['favorites'] ?? raw['data']?['favorites'];
        if (favs is List) {
          list = favs;
        } else if (favs is Map) {
          // API returns favorites grouped by type: { teams: [...], leagues: [...], players: [...] }
          for (final val in favs.values) {
            if (val is List) list.addAll(val);
          }
        }
      }
      if (mounted) setState(() { _favorites = list; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'Failed to load favorites'; });
    }
  }

  Future<void> _remove(String type, int itemId) async {
    try {
      await ApiService().removeFavorite(type, itemId);
      await _load();
    } catch (_) {}
  }

  Future<void> _addFavorite(int teamId) async {
    try {
      await ApiService().addFavorite('team', teamId);
      await _load();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not add to favorites. Please try again.'),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    }
  }

  void _showSearchSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.col.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => _TeamSearchSheet(
        onAdd: (teamId) async {
          await _addFavorite(teamId);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_ios_new, color: context.col.textPri, size: 18),
          onPressed: () => context.canPop() ? context.pop() : context.go('/explore'),
        ),
        title: Text('Favorite Teams',
          style: TextStyle(color: context.col.textPri, fontWeight: FontWeight.w800)),
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: _showSearchSheet,
        backgroundColor: AppTheme.primary,
        foregroundColor: Colors.black,
        tooltip: 'Search and add teams',
        child: const Icon(Icons.add),
      ),
      body: _loading
        ? const Center(child: CircularProgressIndicator(color: AppTheme.primary, strokeWidth: 2.5))
        : _error != null
          ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.error_outline, color: AppTheme.textMut, size: 36),
              const SizedBox(height: 12),
              Text(_error!, style: TextStyle(color: context.col.textSec)),
              const SizedBox(height: 12),
              TextButton(onPressed: _load, child: const Text('Retry')),
            ]))
          : _favorites.isEmpty
            ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                Container(
                  width: 72, height: 72,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: AppTheme.error.withOpacity(0.1),
                    border: Border.all(color: AppTheme.error.withOpacity(0.2)),
                  ),
                  child: const Icon(Icons.favorite_border, color: AppTheme.error, size: 32),
                ),
                const SizedBox(height: 16),
                Text('No favorite teams yet',
                  style: TextStyle(color: context.col.textSec, fontSize: 15)),
                const SizedBox(height: 8),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 40),
                  child: Text(
                    'Add teams from the team profile or search below.',
                    style: TextStyle(color: context.col.textMut, fontSize: 13),
                    textAlign: TextAlign.center,
                  ),
                ),
                const SizedBox(height: 20),
                ElevatedButton.icon(
                  onPressed: _showSearchSheet,
                  icon: const Icon(Icons.search, size: 18),
                  label: const Text('Search Teams'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppTheme.primary,
                    foregroundColor: Colors.black,
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12)),
                    padding: const EdgeInsets.symmetric(
                        horizontal: 20, vertical: 12),
                  ),
                ),
              ]))
            : RefreshIndicator(
                color: AppTheme.primary,
                backgroundColor: context.col.surface,
                onRefresh: _load,
                child: ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                  itemCount: _favorites.length,
                  itemBuilder: (_, i) {
                    final fav = _favorites[i];
                    final name = fav['team_name'] ?? fav['team']?['name'] ?? fav['name'] ?? 'Team';
                    final logo = fav['team_logo'] ?? fav['team']?['logo'] ?? fav['logo'];
                    final favoriteRowId = fav['id'] as int?;
                    final teamApiId = fav['team_api_id'] ?? fav['api_id'] ?? fav['team']?['id'];
                    final type = fav['favorite_type'] as String? ?? fav['type'] as String? ?? 'team';

                    return Dismissible(
                      key: ValueKey('fav_${favoriteRowId ?? i}'),
                      direction: DismissDirection.endToStart,
                      background: Container(
                        alignment: Alignment.centerRight,
                        padding: const EdgeInsets.only(right: 20),
                        margin: const EdgeInsets.only(bottom: 10),
                        decoration: BoxDecoration(
                          color: AppTheme.error.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Icon(Icons.delete_outline,
                            color: AppTheme.error, size: 24),
                      ),
                      confirmDismiss: (_) async {
                        if (favoriteRowId == null) return false;
                        try {
                          await ApiService().removeFavorite(type, favoriteRowId);
                          return true;
                        } catch (_) {
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Could not remove favorite.'),
                                behavior: SnackBarBehavior.floating,
                              ),
                            );
                          }
                          return false;
                        }
                      },
                      onDismissed: (_) => _load(),
                      child: GestureDetector(
                        onTap: () {
                          if (teamApiId != null) {
                            context.push(
                              '/team/$teamApiId',
                              extra: {
                                'name': name.toString(),
                                if (logo != null) 'logo': logo.toString(),
                              },
                            );
                          }
                        },
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 14),
                          decoration: BoxDecoration(
                            color: context.col.surface,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                                color: context.col.border, width: 0.8),
                          ),
                          child: Row(children: [
                            if (logo != null)
                              Image.network(logo.toString(),
                                  width: 36, height: 36,
                                  errorBuilder: (_, __, ___) =>
                                    Container(
                                      width: 36, height: 36,
                                      decoration: BoxDecoration(
                                        shape: BoxShape.circle,
                                        color: context.col.surface2)))
                            else
                              Container(
                                width: 36, height: 36,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: AppTheme.primary.withOpacity(0.12)),
                                child: const Icon(Icons.sports_soccer,
                                    color: AppTheme.primary, size: 18)),
                            const SizedBox(width: 12),
                            Expanded(child: Text(name.toString(),
                              style: TextStyle(
                                color: context.col.textPri,
                                fontSize: 15,
                                fontWeight: FontWeight.w700))),
                            Icon(Icons.chevron_right,
                                color: context.col.textMut, size: 18),
                            const SizedBox(width: 4),
                            GestureDetector(
                              onTap: () {
                                if (favoriteRowId != null) {
                                  _remove(type, favoriteRowId);
                                }
                              },
                              child: const Icon(Icons.favorite,
                                  color: AppTheme.error, size: 20),
                            ),
                          ]),
                        ),
                      ),
                    );
                  },
                ),
              ),
    );
  }
}

// ── Team search bottom sheet ──────────────────────────────────────────────────

class _TeamSearchSheet extends StatefulWidget {
  final Future<void> Function(int teamId) onAdd;
  const _TeamSearchSheet({required this.onAdd});

  @override
  State<_TeamSearchSheet> createState() => _TeamSearchSheetState();
}

class _TeamSearchSheetState extends State<_TeamSearchSheet> {
  final _controller = TextEditingController();
  List<dynamic> _results = [];
  bool _searching = false;
  String? _searchError;
  final Set<int> _adding = {};

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _search(String query) async {
    if (query.trim().isEmpty) {
      setState(() { _results = []; _searchError = null; });
      return;
    }
    setState(() { _searching = true; _searchError = null; });
    try {
      final res = await ApiService().searchTeams(query.trim());
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final d = raw['data'] is Map ? raw['data'] : raw;
        list = (d['teams'] as List?) ??
               (d['results'] as List?) ??
               (d['response'] as List?) ??
               (raw['teams'] as List?) ??
               (raw['response'] as List?) ??
               [];
      } else if (raw is List) {
        list = raw;
      }
      if (mounted) setState(() { _results = list; _searching = false; });
    } catch (_) {
      if (mounted) setState(() {
        _searching = false;
        _searchError = 'Search failed. Please try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomPad = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottomPad),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.65,
        child: Column(children: [
          // Handle bar
          const SizedBox(height: 12),
          Container(
            width: 36, height: 4,
            decoration: BoxDecoration(
              color: context.col.border,
              borderRadius: BorderRadius.circular(2)),
          ),
          const SizedBox(height: 16),

          // Title
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text('Add a Team',
                style: TextStyle(color: context.col.textPri,
                    fontSize: 17, fontWeight: FontWeight.w800)),
            ),
          ),
          const SizedBox(height: 12),

          // Search field
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(
              controller: _controller,
              autofocus: true,
              style: TextStyle(color: context.col.textPri, fontSize: 14),
              decoration: InputDecoration(
                hintText: 'Search teams...',
                prefixIcon: Icon(Icons.search,
                    color: context.col.textMut, size: 20),
                suffixIcon: _controller.text.isNotEmpty
                    ? IconButton(
                        icon: Icon(Icons.clear,
                            color: context.col.textMut, size: 18),
                        onPressed: () {
                          _controller.clear();
                          _search('');
                        },
                      )
                    : null,
              ),
              onChanged: _search,
            ),
          ),
          const SizedBox(height: 8),

          // Results
          Expanded(
            child: _searching
              ? const Center(child: CircularProgressIndicator(
                  color: AppTheme.primary, strokeWidth: 2))
              : _searchError != null
                ? Center(child: Text(_searchError!,
                    style: TextStyle(color: context.col.textMut)))
                : _results.isEmpty
                  ? Center(
                      child: Text(
                        _controller.text.isEmpty
                            ? 'Type a team name to search'
                            : 'No teams found',
                        style: TextStyle(
                            color: context.col.textMut, fontSize: 13)),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: _results.length,
                      itemBuilder: (_, i) {
                        final t = _results[i] as Map;
                        final team = t['team'] is Map ? t['team'] as Map : t;
                        final id   = team['id'];
                        final name = team['name']?.toString() ?? '';
                        final logo = team['logo']?.toString();
                        final isAdding = id != null && _adding.contains(id as int);

                        return ListTile(
                          contentPadding: const EdgeInsets.symmetric(
                              horizontal: 4, vertical: 4),
                          leading: logo != null
                            ? Image.network(logo,
                                width: 32, height: 32,
                                errorBuilder: (_, __, ___) => Icon(
                                    Icons.sports_soccer,
                                    color: context.col.textMut, size: 20))
                            : Icon(Icons.sports_soccer,
                                color: context.col.textMut, size: 20),
                          title: Text(name,
                            style: TextStyle(color: context.col.textPri,
                                fontSize: 14, fontWeight: FontWeight.w600)),
                          trailing: isAdding
                            ? const SizedBox(
                                width: 20, height: 20,
                                child: CircularProgressIndicator(
                                    color: AppTheme.primary, strokeWidth: 2))
                            : IconButton(
                                icon: const Icon(Icons.add_circle_outline,
                                    color: AppTheme.primary, size: 22),
                                onPressed: id == null ? null : () async {
                                  setState(() => _adding.add(id as int));
                                  await widget.onAdd(id as int);
                                  if (mounted) {
                                    setState(() => _adding.remove(id));
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text('$name added to favorites'),
                                        behavior: SnackBarBehavior.floating,
                                        duration: const Duration(seconds: 2),
                                      ),
                                    );
                                    Navigator.of(context).pop();
                                  }
                                },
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
