import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../../config/theme.dart';
import 'lineup_tab.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

class CoachDashboardScreen extends StatefulWidget {
  final int teamId;
  final String? teamName;
  final String? teamLogo;

  const CoachDashboardScreen({
    super.key,
    required this.teamId,
    this.teamName,
    this.teamLogo,
  });

  @override
  State<CoachDashboardScreen> createState() => _CoachDashboardScreenState();
}

class _CoachDashboardScreenState extends State<CoachDashboardScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;

  Map<String, dynamic>? _squadHealth;
  Map<String, dynamic>? _nextMatch;
  Map<String, dynamic>? _scouting;
  Map<String, dynamic>? _lineup;   // AI lineup builder (squad readiness)
  Map<String, dynamic>? _rotation; // rotation planner (who to rest)
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 4, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  // The /ai/coach/* endpoints wrap their payload in a {success, data} envelope
  // (res.success), whereas /manager/* return the object raw (res.json). Unwrap
  // the envelope so the tabs read the real fields instead of null.
  Map<String, dynamic> _unwrap(dynamic raw) {
    if (raw is Map) {
      final inner = raw['data'];
      if (inner is Map) return Map<String, dynamic>.from(inner);
      return Map<String, dynamic>.from(raw);
    }
    return <String, dynamic>{};
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        ApiService()
            .getCoachSquadHealth(widget.teamId)
            .then((r) => _unwrap(r.data))
            .catchError((_) => <String, dynamic>{}),
        ApiService()
            .getCoachNextMatch(widget.teamId)
            .then((r) => _unwrap(r.data))
            .catchError((_) => <String, dynamic>{}),
        ApiService()
            .getCoachScouting(widget.teamId)
            .then((r) => _unwrap(r.data))
            .catchError((_) => <String, dynamic>{}),
        ApiService()
            .getManagerLineup(widget.teamId)
            .then((r) => r.data as Map<String, dynamic>? ?? <String, dynamic>{})
            .catchError((_) => <String, dynamic>{}),
        ApiService()
            .getManagerRotation(widget.teamId)
            .then((r) => r.data as Map<String, dynamic>? ?? <String, dynamic>{})
            .catchError((_) => <String, dynamic>{}),
      ]);
      if (mounted) {
        setState(() {
          _squadHealth = results[0].isNotEmpty ? results[0] : null;
          _nextMatch   = results[1].isNotEmpty ? results[1] : null;
          _scouting    = results[2].isNotEmpty ? results[2] : null;
          _lineup      = results[3].isNotEmpty ? results[3] : null;
          _rotation    = results[4].isNotEmpty ? results[4] : null;
          _loading     = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final teamName = widget.teamName ?? 'Team ${widget.teamId}';

    return Scaffold(
      backgroundColor: context.col.bg,
      body: Column(
        children: [
          // ── Header ─────────────────────────────────────────────────────────
          _buildHeader(teamName),

          // ── Tab Bar ────────────────────────────────────────────────────────
          Container(
            color: context.col.surface,
            child: TabBar(
              controller: _tabController,
              isScrollable: true,
              tabAlignment: TabAlignment.start,
              labelColor: AppTheme.primary,
              unselectedLabelColor: context.col.textMut,
              indicatorColor: AppTheme.primary,
              indicatorSize: TabBarIndicatorSize.label,
              labelStyle: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.2,
              ),
              unselectedLabelStyle: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
              ),
              tabs: const [
                Tab(text: 'Overview'),
                Tab(text: 'Lineup'),
                Tab(text: 'Next Match'),
                Tab(text: 'Scouting'),
              ],
            ),
          ),

          // ── Tab Views ──────────────────────────────────────────────────────
          Expanded(
            child: _loading
                ? const Center(
                    child: CircularProgressIndicator(color: AppTheme.primary),
                  )
                : TabBarView(
                    controller: _tabController,
                    children: [
                      _OverviewTab(data: _squadHealth),
                      LineupTab(lineup: _lineup, rotation: _rotation),
                      _NextMatchTab(data: _nextMatch),
                      _ScoutingTab(data: _scouting),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeader(String teamName) {
    return Container(
      color: context.col.surface,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 8, 16, 12),
          child: Row(
            children: [
              // Back button
              IconButton(
                onPressed: () => context.pop(),
                icon: Icon(
                  Icons.arrow_back_ios_new_rounded,
                  color: context.col.textPri,
                  size: 20,
                ),
              ),

              // Team logo
              _buildTeamLogo(),
              const SizedBox(width: 10),

              // Team name + badge
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      teamName,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 3),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(
                        color: AppTheme.amber.withOpacity(0.15),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(
                            color: AppTheme.amber.withOpacity(0.35),
                            width: 0.8),
                      ),
                      child: const Text(
                        'COACH MODE',
                        style: TextStyle(
                          color: AppTheme.amber,
                          fontSize: 9,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 0.8,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTeamLogo() {
    final logo = widget.teamLogo;
    if (logo != null && logo.isNotEmpty) {
      return ClipOval(
        child: CachedNetworkImage(
          imageUrl: logo,
          width: 52,
          height: 52,
          fit: BoxFit.contain,
          placeholder: (_, __) => _logoFallback(),
          errorWidget: (_, __, ___) => _logoFallback(),
        ),
      );
    }
    return _logoFallback();
  }

  Widget _logoFallback() {
    return Container(
      width: 52,
      height: 52,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: context.col.surface2,
        border: Border.all(color: context.col.border, width: 1),
      ),
      child: Icon(Icons.shield, color: context.col.textMut, size: 26),
    );
  }
}

// ── Tab 1: Overview ───────────────────────────────────────────────────────────

class _OverviewTab extends StatelessWidget {
  final Map<String, dynamic>? data;
  const _OverviewTab({required this.data});

  @override
  Widget build(BuildContext context) {
    if (data == null || data!.isEmpty) {
      return _emptyState('Squad health data unavailable');
    }

    final form           = data!['form'] as Map<String, dynamic>? ?? {};
    final recentMatches  = (data!['recent_matches'] as List?) ?? [];
    final fitnessAlert   = data!['fitness_alert'] as String?;

    final last5          = form['last5'] as String? ?? '';
    final goalsScored    = form['goals_scored_avg'] as num?;
    final goalsConceded  = form['goals_conceded_avg'] as num?;
    final points         = form['points'];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Fitness alert banner
        if (fitnessAlert != null && fitnessAlert.isNotEmpty) ...[
          FadeInWidget(
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppTheme.amber.withOpacity(0.12),
                borderRadius: BorderRadius.circular(12),
                border:
                    Border.all(color: AppTheme.amber.withOpacity(0.4), width: 1),
              ),
              child: Row(
                children: [
                  const Icon(Icons.warning_amber_rounded,
                      color: AppTheme.amber, size: 18),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      fitnessAlert,
                      style: const TextStyle(
                        color: AppTheme.amber,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
        ],

        // Form string
        if (last5.isNotEmpty) ...[
          FadeInWidget(
            delay: const Duration(milliseconds: 60),
            child: GlassCard(
              padding: const EdgeInsets.all(14),
              borderRadius: BorderRadius.circular(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Recent Form',
                    style: TextStyle(
                      color: context.col.textSec,
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 0.5,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: last5
                        .split('')
                        .map((l) => Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: _FormBadge(letter: l),
                            ))
                        .toList(),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],

        // Stats row
        FadeInWidget(
          delay: const Duration(milliseconds: 100),
          child: GlassCard(
            padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
            borderRadius: BorderRadius.circular(14),
            child: IntrinsicHeight(
              child: Row(
                children: [
                  Expanded(
                    child: _StatTile(
                      label: 'Goals Scored',
                      value: goalsScored?.toStringAsFixed(1) ?? '-',
                    ),
                  ),
                  VerticalDivider(
                      color: context.col.border, width: 1, thickness: 0.8),
                  Expanded(
                    child: _StatTile(
                      label: 'Goals Conceded',
                      value: goalsConceded?.toStringAsFixed(1) ?? '-',
                    ),
                  ),
                  VerticalDivider(
                      color: context.col.border, width: 1, thickness: 0.8),
                  Expanded(
                    child: _StatTile(
                      label: 'Points',
                      value: points == null ? '–' : '$points',
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),

        const SizedBox(height: 16),

        // Recent results
        if (recentMatches.isNotEmpty) ...[
          Text(
            'Recent Results',
            style: TextStyle(
              color: context.col.textPri,
              fontSize: 14,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 10),
          ...recentMatches.take(5).map<Widget>((m) {
            final match  = m as Map<String, dynamic>;
            final home   = match['home'] as String? ?? '';
            final away   = match['away'] as String? ?? '';
            final score  = match['score'] as String? ?? '';
            final venue  = match['venue'] as String? ?? '';
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _MatchRow(
                  home: home, away: away, score: score, venue: venue),
            );
          }),
        ] else
          _emptyState('No recent matches'),
      ],
    );
  }
}

// ── Tab 2: Next Match ─────────────────────────────────────────────────────────

class _NextMatchTab extends StatelessWidget {
  final Map<String, dynamic>? data;
  const _NextMatchTab({required this.data});

  @override
  Widget build(BuildContext context) {
    final nextMatchData = data?['next_match'] as Map<String, dynamic>?;

    if (data == null || nextMatchData == null) {
      return _emptyState(
        'No upcoming matches scheduled',
        icon: Icons.event_busy_outlined,
      );
    }

    final myForm       = data!['my_form']       as Map<String, dynamic>? ?? {};
    final opponentForm = data!['opponent_form']  as Map<String, dynamic>? ?? {};
    final h2h          = data!['h2h']            as Map<String, dynamic>? ?? {};

    final myTeam   = nextMatchData['my_team']   as Map<String, dynamic>? ?? {};
    final opponent = nextMatchData['opponent']  as Map<String, dynamic>? ?? {};
    final league   = nextMatchData['league']    as Map<String, dynamic>? ?? {};

    final dateStr  = nextMatchData['date']  as String? ?? '';
    final venue    = nextMatchData['venue'] as String? ?? '';
    final round    = nextMatchData['round'] as String? ?? '';

    final weakness = opponentForm['weakness'] as String?;
    final strength = opponentForm['strength'] as String?;

    final h2hWins   = h2h['wins']   ?? 0;
    final h2hDraws  = h2h['draws']  ?? 0;
    final h2hLosses = h2h['losses'] ?? 0;
    final h2hRecent = (h2h['recent'] as List?) ?? [];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Match card
        FadeInWidget(
          child: GlassCard(
            padding: const EdgeInsets.all(16),
            borderRadius: BorderRadius.circular(16),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    Expanded(child: _TeamDisplay(team: myTeam)),
                    Text(
                      'VS',
                      style: TextStyle(
                        color: context.col.textSec,
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 1,
                      ),
                    ),
                    Expanded(child: _TeamDisplay(team: opponent, alignRight: true)),
                  ],
                ),
                const SizedBox(height: 12),
                if (dateStr.isNotEmpty)
                  Text(
                    _formatDate(dateStr),
                    style: TextStyle(
                      color: context.col.textSec,
                      fontSize: 12,
                    ),
                  ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    // Venue pill
                    if (venue.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: venue.toLowerCase().contains('home')
                              ? AppTheme.primary.withOpacity(0.15)
                              : AppTheme.amber.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: venue.toLowerCase().contains('home')
                                ? AppTheme.primary.withOpacity(0.4)
                                : AppTheme.amber.withOpacity(0.4),
                            width: 0.8,
                          ),
                        ),
                        child: Text(
                          venue,
                          style: TextStyle(
                            color: venue.toLowerCase().contains('home')
                                ? AppTheme.primary
                                : AppTheme.amber,
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    if (venue.isNotEmpty && round.isNotEmpty)
                      const SizedBox(width: 8),
                    if (round.isNotEmpty)
                      Text(
                        round,
                        style: TextStyle(
                          color: context.col.textMut,
                          fontSize: 11,
                        ),
                      ),
                  ],
                ),
                if (league.isNotEmpty && league['name'] != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    league['name']?.toString() ?? '',
                    style: TextStyle(
                      color: context.col.textMut,
                      fontSize: 11,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),

        const SizedBox(height: 14),

        // Form comparison
        FadeInWidget(
          delay: const Duration(milliseconds: 60),
          child: GlassCard(
            padding: const EdgeInsets.all(14),
            borderRadius: BorderRadius.circular(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Form Comparison',
                  style: TextStyle(
                    color: context.col.textPri,
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: _FormColumn(label: 'My Form', form: myForm)),
                    const SizedBox(width: 12),
                    Expanded(
                        child: _FormColumn(
                            label: 'Opponent Form', form: opponentForm)),
                  ],
                ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 14),

        // Opponent analysis
        if (weakness != null || strength != null)
          FadeInWidget(
            delay: const Duration(milliseconds: 100),
            child: GlassCard(
              padding: const EdgeInsets.all(14),
              borderRadius: BorderRadius.circular(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Opponent Analysis',
                    style: TextStyle(
                      color: context.col.textPri,
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (weakness != null && weakness.isNotEmpty)
                        _TagChip(
                          label: weakness,
                          color: AppTheme.error,
                          icon: Icons.warning_rounded,
                          prefix: 'Weakness',
                        ),
                      if (strength != null && strength.isNotEmpty)
                        _TagChip(
                          label: strength,
                          color: AppTheme.primary,
                          icon: Icons.bolt_rounded,
                          prefix: 'Strength',
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),

        if (weakness != null || strength != null) const SizedBox(height: 14),

        // H2H card
        FadeInWidget(
          delay: const Duration(milliseconds: 140),
          child: GlassCard(
            padding: const EdgeInsets.all(14),
            borderRadius: BorderRadius.circular(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Head to Head',
                  style: TextStyle(
                    color: context.col.textPri,
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    _H2HCount(label: 'Wins', value: h2hWins,
                        color: AppTheme.primary),
                    _H2HCount(label: 'Draws', value: h2hDraws,
                        color: context.col.textSec),
                    _H2HCount(label: 'Losses', value: h2hLosses,
                        color: AppTheme.error),
                  ],
                ),
                if (h2hRecent.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Divider(color: context.col.border, height: 1),
                  const SizedBox(height: 10),
                  ...h2hRecent.take(3).map<Widget>((m) {
                    final match = m as Map<String, dynamic>;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: _MatchRow(
                        home:  match['home']  as String? ?? '',
                        away:  match['away']  as String? ?? '',
                        score: match['score'] as String? ?? '',
                      ),
                    );
                  }),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

  String _formatDate(String dateStr) {
    try {
      final dt = DateTime.parse(dateStr).toLocal();
      return '${dt.day}/${dt.month}/${dt.year}  ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
    } catch (_) {
      return dateStr;
    }
  }
}

// ── Tab 3: Scouting ───────────────────────────────────────────────────────────

class _ScoutingTab extends StatelessWidget {
  final Map<String, dynamic>? data;
  const _ScoutingTab({required this.data});

  @override
  Widget build(BuildContext context) {
    if (data == null || data!.isEmpty) {
      return _emptyState('Scouting data unavailable');
    }

    final stats         = data!['stats']          as Map<String, dynamic>? ?? {};
    final insights      = (data!['insights']       as List?) ?? [];
    final recentResults = (data!['recent_results'] as List?) ?? [];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Stats 2x2 grid
        if (stats.isNotEmpty) ...[
          FadeInWidget(
            child: GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.8,
              children: [
                _GridStatTile(
                  label: 'Goals Scored',
                  value: stats['goals_scored_avg']?.toStringAsFixed(1) ?? '-',
                  icon: Icons.sports_soccer,
                  color: AppTheme.primary,
                ),
                _GridStatTile(
                  label: 'Goals Conceded',
                  value: stats['goals_conceded_avg']?.toStringAsFixed(1) ?? '-',
                  icon: Icons.sports_soccer,
                  color: AppTheme.error,
                ),
                _GridStatTile(
                  label: 'Home Avg',
                  value: stats['home_goals_avg']?.toStringAsFixed(1) ?? '-',
                  icon: Icons.home_outlined,
                  color: AppTheme.blue,
                ),
                _GridStatTile(
                  label: 'Away Avg',
                  value: stats['away_goals_avg']?.toStringAsFixed(1) ?? '-',
                  icon: Icons.flight_takeoff_outlined,
                  color: AppTheme.purple,
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
        ],

        // Insights
        if (insights.isNotEmpty) ...[
          Text(
            'Insights',
            style: TextStyle(
              color: context.col.textPri,
              fontSize: 14,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 10),
          ...insights.map<Widget>((ins) {
            final insight = ins as Map<String, dynamic>;
            final type    = insight['type']   as String? ?? 'pattern';
            final label   = insight['label']  as String? ?? '';
            final detail  = insight['detail'] as String? ?? '';
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _InsightRow(type: type, label: label, detail: detail),
            );
          }),
          const SizedBox(height: 16),
        ] else ...[
          _emptyState('No insights available'),
          const SizedBox(height: 16),
        ],

        // Recent results
        if (recentResults.isNotEmpty) ...[
          Text(
            'Recent Results',
            style: TextStyle(
              color: context.col.textPri,
              fontSize: 14,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 10),
          ...recentResults.take(5).map<Widget>((m) {
            final match = m as Map<String, dynamic>;
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _MatchRow(
                home:  match['home']  as String? ?? '',
                away:  match['away']  as String? ?? '',
                score: match['score'] as String? ?? '',
                venue: match['venue'] as String? ?? '',
              ),
            );
          }),
        ],
      ],
    );
  }
}

// ── Helper: empty state ───────────────────────────────────────────────────────

Widget _emptyState(String message, {IconData icon = Icons.info_outline}) {
  return Center(
    child: Padding(
      padding: const EdgeInsets.all(40),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: AppTheme.textMut, size: 48),
          const SizedBox(height: 14),
          Text(
            message,
            style: const TextStyle(color: AppTheme.textMut, fontSize: 14),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    ),
  );
}

// ── Private helper widgets ────────────────────────────────────────────────────

class _FormBadge extends StatelessWidget {
  final String letter;
  const _FormBadge({required this.letter});

  @override
  Widget build(BuildContext context) {
    final Color color;
    switch (letter.toUpperCase()) {
      case 'W':
        color = AppTheme.primary;
        break;
      case 'D':
        color = context.col.textSec;
        break;
      case 'L':
        color = AppTheme.error;
        break;
      default:
        color = context.col.textMut;
    }
    return Container(
      width: 26,
      height: 26,
      decoration: BoxDecoration(
        color: color.withOpacity(0.18),
        borderRadius: BorderRadius.circular(5),
        border: Border.all(color: color.withOpacity(0.45), width: 0.8),
      ),
      alignment: Alignment.center,
      child: Text(
        letter.toUpperCase(),
        style: TextStyle(
          color: color,
          fontSize: 11,
          fontWeight: FontWeight.w900,
        ),
      ),
    );
  }
}

class _StatTile extends StatelessWidget {
  final String label;
  final String value;
  const _StatTile({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          value,
          style: TextStyle(
            color: context.col.textPri,
            fontSize: 18,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          label,
          style: TextStyle(
            color: context.col.textMut,
            fontSize: 10,
            fontWeight: FontWeight.w500,
          ),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}

class _InsightRow extends StatelessWidget {
  final String type;
  final String label;
  final String detail;
  const _InsightRow(
      {required this.type, required this.label, required this.detail});

  @override
  Widget build(BuildContext context) {
    final Color borderColor;
    final Color iconColor;
    final IconData iconData;

    switch (type.toLowerCase()) {
      case 'strength':
        borderColor = AppTheme.primary;
        iconColor   = AppTheme.primary;
        iconData    = Icons.check_circle;
        break;
      case 'weakness':
        borderColor = AppTheme.error;
        iconColor   = AppTheme.error;
        iconData    = Icons.warning;
        break;
      case 'pattern':
      default:
        borderColor = AppTheme.amber;
        iconColor   = AppTheme.amber;
        iconData    = Icons.insights;
    }

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border(
          left: BorderSide(color: borderColor, width: 3),
          top: BorderSide(color: context.col.border, width: 0.5),
          right: BorderSide(color: context.col.border, width: 0.5),
          bottom: BorderSide(color: context.col.border, width: 0.5),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(iconData, color: iconColor, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    color: context.col.textPri,
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (detail.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    detail,
                    style: TextStyle(
                      color: context.col.textSec,
                      fontSize: 11,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _MatchRow extends StatelessWidget {
  final String home;
  final String away;
  final String score;
  final String? venue;
  const _MatchRow(
      {required this.home,
      required this.away,
      required this.score,
      this.venue});

  @override
  Widget build(BuildContext context) {
    final isHome = venue?.toLowerCase().contains('home') ?? false;
    final hasVenue = venue != null && venue!.isNotEmpty;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: context.col.border, width: 0.6),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              home,
              style: TextStyle(
                color: context.col.textPri,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
            decoration: BoxDecoration(
              color: context.col.surface2,
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              score,
              style: TextStyle(
                color: context.col.textPri,
                fontSize: 13,
                fontWeight: FontWeight.w900,
              ),
            ),
          ),
          Expanded(
            child: Text(
              away,
              style: TextStyle(
                color: context.col.textPri,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
              textAlign: TextAlign.right,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          if (hasVenue) ...[
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(
                color: isHome
                    ? AppTheme.blue.withOpacity(0.15)
                    : context.col.textMut.withOpacity(0.15),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Text(
                venue!,
                style: TextStyle(
                  color: isHome ? AppTheme.blue : context.col.textSec,
                  fontSize: 9,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// ── Additional helper sub-widgets ─────────────────────────────────────────────

class _TeamDisplay extends StatelessWidget {
  final Map<String, dynamic> team;
  final bool alignRight;
  const _TeamDisplay({required this.team, this.alignRight = false});

  @override
  Widget build(BuildContext context) {
    final name = team['name'] as String? ?? '';
    final logo = team['logo'] as String? ?? '';

    return Column(
      children: [
        ClipOval(
          child: logo.isNotEmpty
              ? CachedNetworkImage(
                  imageUrl: logo,
                  width: 48,
                  height: 48,
                  fit: BoxFit.contain,
                  placeholder: (_, __) => _fallbackLogo(context),
                  errorWidget: (_, __, ___) => _fallbackLogo(context),
                )
              : _fallbackLogo(context),
        ),
        const SizedBox(height: 6),
        Text(
          name,
          style: TextStyle(
            color: context.col.textPri,
            fontSize: 12,
            fontWeight: FontWeight.w700,
          ),
          textAlign: alignRight ? TextAlign.right : TextAlign.left,
          overflow: TextOverflow.ellipsis,
          maxLines: 2,
        ),
      ],
    );
  }

  Widget _fallbackLogo(BuildContext context) {
    return Container(
      width: 48,
      height: 48,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: context.col.surface2,
        border: Border.all(color: context.col.border),
      ),
      child: Icon(Icons.shield, color: context.col.textMut, size: 22),
    );
  }
}

class _FormColumn extends StatelessWidget {
  final String label;
  final Map<String, dynamic> form;
  const _FormColumn({required this.label, required this.form});

  @override
  Widget build(BuildContext context) {
    final last5          = form['last5'] as String? ?? '';
    final goalsScored    = form['goals_scored_avg'];
    final goalsConceded  = form['goals_conceded_avg'];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            color: context.col.textSec,
            fontSize: 11,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        if (last5.isNotEmpty)
          Wrap(
            spacing: 4,
            children: last5
                .split('')
                .map((l) => _FormBadge(letter: l))
                .toList(),
          ),
        const SizedBox(height: 8),
        Text(
          'Scored: ${goalsScored?.toStringAsFixed(1) ?? '-'} avg',
          style: TextStyle(color: context.col.textSec, fontSize: 11),
        ),
        const SizedBox(height: 2),
        Text(
          'Conceded: ${goalsConceded?.toStringAsFixed(1) ?? '-'} avg',
          style: TextStyle(color: context.col.textSec, fontSize: 11),
        ),
      ],
    );
  }
}

class _TagChip extends StatelessWidget {
  final String label;
  final Color color;
  final IconData icon;
  final String prefix;
  const _TagChip(
      {required this.label,
      required this.color,
      required this.icon,
      required this.prefix});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withOpacity(0.10),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withOpacity(0.35), width: 0.8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: color, size: 13),
          const SizedBox(width: 5),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                prefix.toUpperCase(),
                style: TextStyle(
                  color: color,
                  fontSize: 8,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 0.5,
                ),
              ),
              Text(
                label,
                style: TextStyle(
                  color: color,
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _H2HCount extends StatelessWidget {
  final String label;
  final dynamic value;
  final Color color;
  const _H2HCount(
      {required this.label, required this.value, required this.color});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          '$value',
          style: TextStyle(
            color: color,
            fontSize: 28,
            fontWeight: FontWeight.w900,
          ),
        ),
        Text(
          label,
          style: TextStyle(
            color: context.col.textMut,
            fontSize: 11,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}

class _GridStatTile extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  final Color color;
  const _GridStatTile(
      {required this.label,
      required this.value,
      required this.icon,
      required this.color});

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      padding: const EdgeInsets.all(12),
      borderRadius: BorderRadius.circular(12),
      child: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: color.withOpacity(0.12),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(icon, color: color, size: 18),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  value,
                  style: TextStyle(
                    color: color,
                    fontSize: 18,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                Text(
                  label,
                  style: TextStyle(
                    color: context.col.textMut,
                    fontSize: 10,
                    fontWeight: FontWeight.w500,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
