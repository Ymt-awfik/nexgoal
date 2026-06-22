import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

class TeamDetailScreen extends StatefulWidget {
  final int teamId;
  final String? teamName;
  final String? teamLogo;
  const TeamDetailScreen({
    super.key,
    required this.teamId,
    this.teamName,
    this.teamLogo,
  });

  @override
  State<TeamDetailScreen> createState() => _TeamDetailScreenState();
}

class _TeamDetailScreenState extends State<TeamDetailScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabs;
  Map<String, dynamic>? _team;
  List<dynamic> _fixtures = [];
  List<dynamic> _squad    = [];
  Map<String, dynamic>? _stats;
  bool _loading = true;
  String? _error;
  bool _isFavorite = false;

  int get _currentSeason {
    final now = DateTime.now();
    return now.month >= 8 ? now.year : now.year - 1;
  }

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 4, vsync: this);
    _load();
  }

  @override
  void dispose() { _tabs.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final results = await Future.wait([
        ApiService().getTeamById(widget.teamId)
            .then((r) => r.data).catchError((_) => <String, dynamic>{}),
        ApiService().getTeamFixtures(widget.teamId)
            .then((r) => r.data).catchError((_) => <String, dynamic>{}),
        ApiService().getSquadByTeam(widget.teamId)
            .then((r) => r.data).catchError((_) => <String, dynamic>{}),
        ApiService().getTeamStatistics(widget.teamId, 39, season: _currentSeason)
            .then((r) => r.data).catchError((_) => <String, dynamic>{}),
        ApiService().getFavorites()
            .then((r) => r.data).catchError((_) => <String, dynamic>{}),
      ]);

      if (!mounted) return;
      setState(() {
        // Team data — backend returns { team: { team: {...}, venue: {...} } }
        final td = results[0] as Map;
        final wrap = td['team'] ?? td['data']?['team'] ?? td;
        if (wrap is Map && wrap['team'] is Map) {
          _team = {
            ...Map<String, dynamic>.from(wrap['team'] as Map),
            if (wrap['venue'] != null) 'venue': wrap['venue'],
          };
        } else if (wrap is Map) {
          _team = Map<String, dynamic>.from(wrap);
        }

        // Fixtures — backend returns { upcoming: [...], recent: [...] }
        final fd = results[1] as Map;
        if (fd.containsKey('upcoming') || fd.containsKey('recent')) {
          _fixtures = [
            ...((fd['upcoming'] as List?) ?? []),
            ...((fd['recent'] as List?) ?? []),
          ];
        } else {
          _fixtures = (fd['fixtures'] ?? fd['response'] ?? []) as List;
        }

        // Squad — backend returns { players: [ { player: {...} } ] }
        final sd = results[2] as Map;
        final rawSquad = sd['players'] ?? sd['squad'] ?? sd['response'] ?? [];
        _squad = (rawSquad is List) ? rawSquad : [];

        // Stats
        final st = results[3] as Map;
        final statsData = st['statistics'] ?? st['response'] ?? st['data'];
        if (statsData is Map) {
          _stats = Map<String, dynamic>.from(statsData);
        } else if (st.isNotEmpty && st.containsKey('fixtures')) {
          _stats = Map<String, dynamic>.from(st);
        }

        // Favorites — backend returns { favorites: { teams: [...], leagues: [...], players: [...] } }
        final favRaw = results[4] as Map;
        final favObj = favRaw['data']?['favorites'] ?? favRaw['favorites'] ??
            favRaw['data'] ?? favRaw;
        List favTeams = [];
        if (favObj is Map) {
          favTeams = (favObj['teams'] as List?) ?? [];
        } else if (favObj is List) {
          favTeams = favObj;
        }
        _isFavorite = favTeams.any((f) {
          if (f is Map) {
            final fId = f['team_api_id'] ?? f['api_id'] ?? f['team']?['id'] ??
                f['item_id'] ?? f['id'];
            return fId?.toString() == widget.teamId.toString();
          }
          return f?.toString() == widget.teamId.toString();
        });

        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = e.toString(); });
    }
  }

  Future<void> _toggleFavorite() async {
    try {
      if (_isFavorite) {
        await ApiService().removeFavorite('team', widget.teamId);
        setState(() => _isFavorite = false);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Removed from favorites'),
              behavior: SnackBarBehavior.floating,
              duration: Duration(seconds: 2),
            ),
          );
        }
      } else {
        await ApiService().addFavorite('team', widget.teamId);
        setState(() => _isFavorite = true);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Added to favorites'),
              behavior: SnackBarBehavior.floating,
              duration: Duration(seconds: 2),
            ),
          );
        }
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not update favorites. Please try again.'),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = _team?['name']?.toString() ?? widget.teamName ?? 'Team';
    final logo = _team?['logo']?.toString() ?? widget.teamLogo;
    final founded = _team?['founded']?.toString();
    final country = _team?['country']?.toString();
    final venueName = _team?['venue']?['name']?.toString() ??
        _team?['venue_name']?.toString();
    final venueCity = _team?['venue']?['city']?.toString() ??
        _team?['venue_city']?.toString();
    final venueCapacity = _team?['venue']?['capacity'] ??
        _team?['venue_capacity'];

    return Scaffold(
      backgroundColor: context.col.bg,
      body: Column(children: [
        // ── Header ──────────────────────────────────────────────────────────
        Container(
          decoration: BoxDecoration(
            color: context.col.surface,
            border: Border(bottom: BorderSide(color: context.col.border, width: 0.5)),
          ),
          child: SafeArea(
            bottom: false,
            child: Column(children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 8, 16, 0),
                child: Row(children: [
                  IconButton(
                    icon: Icon(Icons.arrow_back_ios_new_rounded,
                        color: context.col.textSec, size: 18),
                    onPressed: () {
                      if (context.canPop()) context.pop();
                      else context.go('/home');
                    },
                  ),
                  const Spacer(),
                  // ── Favorites toggle ──────────────────────────────────────
                  IconButton(
                    icon: Icon(
                      _isFavorite ? Icons.favorite : Icons.favorite_border,
                      color: _isFavorite ? AppTheme.error : context.col.textSec,
                      size: 22,
                    ),
                    tooltip: _isFavorite ? 'Remove from favorites' : 'Add to favorites',
                    onPressed: _toggleFavorite,
                  ),
                ]),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                child: Column(children: [
                  _TeamLogoWidget(url: logo, size: 72),
                  const SizedBox(height: 12),
                  Text(name,
                    style: TextStyle(color: context.col.textPri,
                        fontSize: 22, fontWeight: FontWeight.w900),
                    textAlign: TextAlign.center),
                  const SizedBox(height: 6),
                  Row(mainAxisAlignment: MainAxisAlignment.center,
                      mainAxisSize: MainAxisSize.min, children: [
                    if (country != null) ...[
                      Text(country,
                        style: TextStyle(color: context.col.textMut, fontSize: 12)),
                      if (founded != null) Text('  ·  ',
                          style: TextStyle(color: context.col.textMut)),
                    ],
                    if (founded != null)
                      Text('Est. $founded',
                        style: TextStyle(color: context.col.textMut, fontSize: 12)),
                  ]),
                  if (venueName != null) ...[
                    const SizedBox(height: 4),
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(Icons.stadium_outlined,
                          color: context.col.textMut, size: 13),
                      const SizedBox(width: 4),
                      Text(
                        [venueName, venueCity].where((v) => v != null).join(', '),
                        style: TextStyle(color: context.col.textMut, fontSize: 11)),
                      if (venueCapacity != null) ...[
                        Text('  ·  ',
                            style: TextStyle(color: context.col.textMut, fontSize: 11)),
                        Text('${_fmt(venueCapacity)} cap.',
                            style: TextStyle(
                                color: context.col.textMut, fontSize: 11)),
                      ],
                    ]),
                  ],
                ]),
              ),
            ]),
          ),
        ),

        // ── Error banner ─────────────────────────────────────────────────────
        if (_error != null && !_loading)
          Container(
            width: double.infinity,
            color: AppTheme.error.withOpacity(0.12),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(children: [
              const Icon(Icons.error_outline, color: AppTheme.error, size: 16),
              const SizedBox(width: 8),
              const Expanded(
                child: Text('Failed to load team data.',
                  style: TextStyle(color: AppTheme.error, fontSize: 12)),
              ),
              TextButton(
                onPressed: _load,
                style: TextButton.styleFrom(
                  foregroundColor: AppTheme.error,
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                child: const Text('Retry', style: TextStyle(fontSize: 12)),
              ),
            ]),
          ),

        // ── Tabs ────────────────────────────────────────────────────────────
        Container(
          color: context.col.surface,
          child: TabBar(
            controller: _tabs,
            labelColor: AppTheme.primary,
            unselectedLabelColor: context.col.textMut,
            indicatorColor: AppTheme.primary,
            indicatorWeight: 2,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
            unselectedLabelStyle: const TextStyle(
                fontSize: 12, fontWeight: FontWeight.w500),
            tabs: const [
              Tab(text: 'Overview'),
              Tab(text: 'Fixtures'),
              Tab(text: 'Squad'),
              Tab(text: 'Stats'),
            ],
          ),
        ),

        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator(
                  color: AppTheme.primary))
              : TabBarView(
                  controller: _tabs,
                  children: [
                    _OverviewTab(team: _team ?? {}),
                    _FixturesTab(fixtures: _fixtures),
                    _SquadTab(squad: _squad),
                    _StatsTab(stats: _stats),
                  ],
                ),
        ),
      ]),
    );
  }

  String _fmt(dynamic v) {
    try {
      final n = int.parse(v.toString());
      if (n >= 1000) return '${(n / 1000).toStringAsFixed(0)}k';
      return n.toString();
    } catch (_) { return v.toString(); }
  }
}

// ── Overview tab ──────────────────────────────────────────────────────────────

class _OverviewTab extends StatelessWidget {
  final Map team;
  const _OverviewTab({required this.team});

  @override
  Widget build(BuildContext context) {
    final code    = team['code']?.toString();
    final country = team['country']?.toString();
    final founded = team['founded']?.toString();
    final national= team['national'] as bool? ?? false;

    final rows = <MapEntry<String, String>>[
      if (code    != null) MapEntry('Short Code', code),
      if (country != null) MapEntry('Country', country),
      if (founded != null) MapEntry('Founded', founded),
      MapEntry('Type', national ? 'National' : 'Club'),
    ];

    if (rows.isEmpty) {
      return Center(
          child: Text('No details available',
              style: TextStyle(color: context.col.textMut)));
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        GlassCard(
          padding: const EdgeInsets.all(16),
          child: Column(
            children: rows.map((e) => _InfoRow(label: e.key, value: e.value)).toList(),
          ),
        ),
      ],
    );
  }
}

class _InfoRow extends StatelessWidget {
  final String label, value;
  const _InfoRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(children: [
      Text(label, style: TextStyle(
          color: context.col.textMut, fontSize: 13, fontWeight: FontWeight.w500)),
      const Spacer(),
      Text(value, style: TextStyle(
          color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w700)),
    ]),
  );
}

// ── Fixtures tab ──────────────────────────────────────────────────────────────

class _FixturesTab extends StatelessWidget {
  final List fixtures;
  const _FixturesTab({required this.fixtures});

  @override
  Widget build(BuildContext context) {
    if (fixtures.isEmpty) {
      return Center(
          child: Text('No fixtures available',
              style: TextStyle(color: context.col.textMut, fontSize: 14)));
    }
    return ListView.separated(
      padding: const EdgeInsets.all(12),
      itemCount: fixtures.length,
      separatorBuilder: (_, __) =>
          Divider(height: 1, color: context.col.border.withOpacity(0.4)),
      itemBuilder: (context, i) => _FixtureRow(fixture: fixtures[i]),
    );
  }
}

class _FixtureRow extends StatelessWidget {
  final Map fixture;
  const _FixtureRow({required this.fixture});

  @override
  Widget build(BuildContext context) {
    // Backend shape (relative to this team):
    // { fixtureId, date, isHome, opponent:{id,name,logo}, scored, conceded, result }
    final opponent = fixture['opponent'] as Map? ?? {};
    final isHome   = fixture['isHome'] as bool? ?? true;
    final scored   = fixture['scored'];
    final conceded = fixture['conceded'];
    final result   = fixture['result']?.toString();
    final played    = scored != null && conceded != null;
    final dateStr  = fixture['date'] != null
        ? _formatDate(fixture['date'].toString())
        : '';

    Color resColor(String? r) {
      if (r == 'W') return AppTheme.primary;
      if (r == 'L') return AppTheme.error;
      return AppTheme.amber;
    }

    return GestureDetector(
      onTap: () {
        final id = fixture['fixtureId'] ?? fixture['fixture']?['id'];
        if (id != null) context.push('/match/$id');
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        child: Row(children: [
          SizedBox(
            width: 22,
            child: Text(isHome ? 'H' : 'A',
              style: TextStyle(color: context.col.textMut,
                  fontSize: 10, fontWeight: FontWeight.w700)),
          ),
          _MiniLogo(url: opponent['logo']?.toString()),
          const SizedBox(width: 8),
          Expanded(
            child: Text(opponent['name']?.toString() ?? 'TBD',
              style: TextStyle(color: context.col.textPri,
                  fontSize: 13, fontWeight: FontWeight.w600),
              maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
          if (played) ...[
            Text('$scored–$conceded',
              style: TextStyle(color: context.col.textPri,
                  fontSize: 13, fontWeight: FontWeight.w900)),
            const SizedBox(width: 8),
            Container(
              width: 20, height: 20,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: resColor(result).withOpacity(0.15),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(result ?? '',
                style: TextStyle(color: resColor(result),
                    fontSize: 10, fontWeight: FontWeight.w900)),
            ),
          ] else
            Text(dateStr,
              style: TextStyle(color: context.col.textMut, fontSize: 11)),
        ]),
      ),
    );
  }

  String _formatDate(String iso) {
    try {
      final d = DateTime.parse(iso).toLocal();
      return '${d.day}/${d.month}';
    } catch (_) { return iso; }
  }
}

// ── Squad tab ─────────────────────────────────────────────────────────────────

class _SquadTab extends StatelessWidget {
  final List squad;
  const _SquadTab({required this.squad});

  @override
  Widget build(BuildContext context) {
    if (squad.isEmpty) {
      return Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.people_outline, color: context.col.textMut, size: 44),
              const SizedBox(height: 12),
              Text('Squad data not available',
                  style: TextStyle(color: context.col.textMut, fontSize: 14)),
              const SizedBox(height: 6),
              Text('Open a match featuring this team\nto see lineup data',
                  style: TextStyle(color: context.col.textMut, fontSize: 12),
                  textAlign: TextAlign.center),
            ]),
          ));
    }
    return ListView.separated(
      padding: const EdgeInsets.all(12),
      itemCount: squad.length,
      separatorBuilder: (_, __) =>
          Divider(height: 1, color: context.col.border.withOpacity(0.4)),
      itemBuilder: (_, i) {
        final raw = squad[i] as Map;
        final p = (raw['player'] is Map) ? raw['player'] as Map : raw;
        final photo = p['photo'] ?? p['photo_url'];
        return ListTile(
          dense: true,
          leading: CircleAvatar(
            radius: 16,
            backgroundColor: AppTheme.primary.withOpacity(0.15),
            backgroundImage: photo != null
                ? NetworkImage(photo.toString())
                : null,
            child: photo == null
                ? const Icon(Icons.person, color: AppTheme.primary, size: 16)
                : null,
          ),
          title: Text(p['name']?.toString() ?? '',
              style: TextStyle(color: context.col.textPri,
                  fontSize: 13, fontWeight: FontWeight.w600)),
          trailing: Text(p['position']?.toString() ?? '',
              style: TextStyle(color: context.col.textMut, fontSize: 11)),
        );
      },
    );
  }
}

// ── Stats tab ─────────────────────────────────────────────────────────────────

class _StatsTab extends StatelessWidget {
  final Map<String, dynamic>? stats;
  const _StatsTab({this.stats});

  @override
  Widget build(BuildContext context) {
    if (stats == null) {
      return Center(
          child: Text('Stats not available',
              style: TextStyle(color: context.col.textMut, fontSize: 14)));
    }
    final form     = stats!['form']?.toString() ?? '';
    final fixtures = stats!['fixtures'] as Map? ?? {};
    final goals    = stats!['goals'] as Map? ?? {};
    final cs       = stats!['clean_sheet'] as Map? ?? {};
    final played   = fixtures['played']?['total'] ?? 0;
    final won      = fixtures['wins']?['total'] ?? 0;
    final drawn    = fixtures['draws']?['total'] ?? 0;
    final lost     = fixtures['loses']?['total'] ?? 0;
    final gf       = goals['for']?['total']?['total'] ?? 0;
    final ga       = goals['against']?['total']?['total'] ?? 0;
    final cleanSheets = cs['total'] ?? 0;

    // Average goals per game
    final avgGF = goals['for']?['average']?['total'];
    final avgGA = goals['against']?['average']?['total'];

    // Biggest win/loss from biggest map
    final biggest   = stats!['biggest'] as Map? ?? {};
    final biggestWin  = biggest['wins']?['home'] ?? biggest['wins']?['away'] ?? '';
    final biggestLoss = biggest['loses']?['home'] ?? biggest['loses']?['away'] ?? '';

    final tiles = <_StatTile>[
      _StatTile(label: 'Played',          value: played.toString(),   icon: Icons.sports_soccer),
      _StatTile(label: 'Won',             value: won.toString(),      icon: Icons.emoji_events,   color: AppTheme.primary),
      _StatTile(label: 'Drawn',           value: drawn.toString(),    icon: Icons.remove,         color: AppTheme.amber),
      _StatTile(label: 'Lost',            value: lost.toString(),     icon: Icons.close,          color: AppTheme.error),
      _StatTile(label: 'Goals For',       value: gf.toString(),       icon: Icons.arrow_upward,   color: AppTheme.primary),
      _StatTile(label: 'Goals Against',   value: ga.toString(),       icon: Icons.arrow_downward, color: AppTheme.error),
      _StatTile(label: 'Clean Sheets',    value: cleanSheets.toString(), icon: Icons.security,    color: AppTheme.blue),
      if (avgGF != null)
        _StatTile(label: 'Avg Goals/Game', value: avgGF.toString(),   icon: Icons.bar_chart,      color: AppTheme.purple),
      if (avgGA != null)
        _StatTile(label: 'Avg Conceded',  value: avgGA.toString(),    icon: Icons.bar_chart_outlined, color: AppTheme.amber),
      if (biggestWin.toString().isNotEmpty)
        _StatTile(label: 'Biggest Win',   value: biggestWin.toString(), icon: Icons.star,         color: AppTheme.primary),
      if (biggestLoss.toString().isNotEmpty)
        _StatTile(label: 'Biggest Loss',  value: biggestLoss.toString(), icon: Icons.star_border, color: AppTheme.error),
    ];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Grid of stat tiles
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.6,
          ),
          itemCount: tiles.length,
          itemBuilder: (_, i) => _StatCard(tile: tiles[i]),
        ),

        // Form string
        if (form.isNotEmpty) ...[
          const SizedBox(height: 16),
          GlassCard(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              Text('Recent Form',
                style: TextStyle(color: context.col.textMut,
                    fontSize: 13, fontWeight: FontWeight.w500)),
              const Spacer(),
              _FormString(form: form),
            ]),
          ),
        ],
      ],
    );
  }
}

class _StatTile {
  final String label;
  final String value;
  final IconData icon;
  final Color color;
  const _StatTile({
    required this.label,
    required this.value,
    required this.icon,
    this.color = AppTheme.textSec,
  });
}

class _StatCard extends StatelessWidget {
  final _StatTile tile;
  const _StatCard({required this.tile});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.col.border, width: 0.8),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(children: [
            Icon(tile.icon, color: tile.color, size: 14),
            const SizedBox(width: 5),
            Expanded(
              child: Text(tile.label,
                style: TextStyle(color: context.col.textMut,
                    fontSize: 11, fontWeight: FontWeight.w500),
                maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
          ]),
          const SizedBox(height: 6),
          Text(tile.value,
            style: TextStyle(color: tile.color,
                fontSize: 22, fontWeight: FontWeight.w900)),
        ],
      ),
    );
  }
}

class _FormString extends StatelessWidget {
  final String form;
  const _FormString({required this.form});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: form.split('').take(5).map((c) {
        final color = c == 'W' ? AppTheme.primary
            : c == 'L' ? AppTheme.error
            : AppTheme.amber;
        return Container(
          width: 20, height: 20,
          margin: const EdgeInsets.only(left: 3),
          decoration: BoxDecoration(
            color: color.withOpacity(0.15),
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: color.withOpacity(0.5)),
          ),
          child: Center(child: Text(c,
            style: TextStyle(color: color, fontSize: 10,
                fontWeight: FontWeight.w800))),
        );
      }).toList(),
    );
  }
}

// ── Shared helpers ────────────────────────────────────────────────────────────

class _TeamLogoWidget extends StatelessWidget {
  final String? url;
  final double size;
  const _TeamLogoWidget({this.url, required this.size});

  @override
  Widget build(BuildContext context) {
    if (url == null || url!.isEmpty) {
      return Container(
        width: size, height: size,
        decoration: BoxDecoration(
          color: AppTheme.primary.withOpacity(0.1),
          shape: BoxShape.circle,
        ),
        child: Icon(Icons.shield, color: AppTheme.primary, size: size * 0.5),
      );
    }
    return CachedNetworkImage(
      imageUrl: url!, width: size, height: size, fit: BoxFit.contain,
      errorWidget: (_, __, ___) => Icon(Icons.shield,
          color: context.col.textMut, size: size * 0.5),
    );
  }
}

class _MiniLogo extends StatelessWidget {
  final String? url;
  const _MiniLogo({this.url});

  @override
  Widget build(BuildContext context) {
    if (url == null) {
      return SizedBox(width: 20, height: 20,
          child: Icon(Icons.shield, color: context.col.textMut, size: 16));
    }
    return CachedNetworkImage(
      imageUrl: url!, width: 20, height: 20, fit: BoxFit.contain,
      errorWidget: (_, __, ___) => Icon(Icons.shield,
          color: context.col.textMut, size: 16),
    );
  }
}
