import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/visual_components.dart';

class DiscoverScreen extends StatefulWidget {
  const DiscoverScreen({super.key});
  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();

    return AnimatedBackground(
      child: SafeArea(
        bottom: false,
        child: CustomScrollView(slivers: [

          // Header
          SliverToBoxAdapter(
            child: FadeInWidget(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppTheme.blue.withOpacity(0.12),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: AppTheme.blue.withOpacity(0.25)),
                      ),
                      child: const Icon(Icons.explore, color: AppTheme.blue, size: 20),
                    ),
                    const SizedBox(width: 12),
                    Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('Explore',
                        style: TextStyle(
                          color: context.col.textPri, fontSize: 22, fontWeight: FontWeight.w900,
                          letterSpacing: -0.5)),
                      Text('Tools, rankings & stats',
                        style: TextStyle(color: context.col.textMut, fontSize: 12)),
                    ]),
                  ]),
                ]),
              ),
            ),
          ),

          // Section: Quick access grid
          SliverToBoxAdapter(
            child: FadeInWidget(
              delay: const Duration(milliseconds: 60),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
                child: Text('Quick Access',
                  style: TextStyle(
                    color: context.col.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
            sliver: SliverGrid(
              delegate: SliverChildListDelegate([
                FadeInWidget(delay: const Duration(milliseconds: 80),
                  child: _ToolCard(
                    icon: Icons.bar_chart_rounded,
                    label: 'Power Rankings',
                    description: 'AI team strength index',
                    color: AppTheme.primary,
                    onTap: () => context.push('/rankings'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 110),
                  child: _ToolCard(
                    icon: Icons.person_rounded,
                    label: 'Top Scorers',
                    description: 'Goals & assists leaders',
                    color: AppTheme.blue,
                    onTap: () => context.push('/scorers'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 170),
                  child: _ToolCard(
                    icon: Icons.table_chart_outlined,
                    label: 'Standings',
                    description: 'League tables & AI title sim',
                    color: AppTheme.purple,
                    onTap: () => context.push('/standings/1'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 230),
                  child: _ToolCard(
                    icon: Icons.psychology,
                    label: 'AI Predictions',
                    description: 'Match outcome forecasts',
                    color: AppTheme.purple,
                    onTap: () => context.go('/picks'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 260),
                  child: _ToolCard(
                    icon: Icons.newspaper,
                    label: 'Football News',
                    description: 'Latest & viral stories',
                    color: AppTheme.error,
                    onTap: () => context.go('/news'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 290),
                  child: _ToolCard(
                    icon: Icons.insights,
                    label: 'AI Performance',
                    description: 'Model accuracy & ROI',
                    color: const Color(0xFF06B6D4),
                    onTap: () => context.push('/ai-performance'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 320),
                  child: _ToolCard(
                    icon: Icons.calendar_month,
                    label: 'Calendar',
                    description: 'Fixtures by date',
                    color: AppTheme.blue,
                    onTap: () => context.push('/calendar'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 350),
                  child: _ToolCard(
                    icon: Icons.compare_arrows,
                    label: 'Compare',
                    description: 'Player vs player',
                    color: AppTheme.primary,
                    onTap: () => context.push('/compare'),
                  )),
                FadeInWidget(delay: const Duration(milliseconds: 380),
                  child: _ToolCard(
                    icon: Icons.workspace_premium_outlined,
                    label: 'Plans',
                    description: 'Upgrade your tier',
                    color: AppTheme.amber,
                    onTap: () {
                      final tier = context.read<AuthProvider>().user?['subscription_tier']?.toString() ?? 'free';
                      context.push('/subscription', extra: {'tier': tier});
                    },
                  )),
              ]),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.55,
              ),
            ),
          ),

          // Competitions
          SliverToBoxAdapter(
            child: FadeInWidget(
              delay: const Duration(milliseconds: 260),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 12),
                child: Text('Competitions',
                  style: TextStyle(
                    color: context.col.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
            sliver: SliverList(
              delegate: SliverChildBuilderDelegate(
                (_, i) => FadeInWidget(
                  delay: Duration(milliseconds: 280 + i * 40),
                  child: _LeagueRow(
                    league: kSupportedLeagues[i],
                    onTap: () => context.push('/standings/${kSupportedLeagues[i].id}'),
                  ),
                ),
                childCount: kSupportedLeagues.length,
              ),
            ),
          ),

          // My tools (authenticated)
          if (auth.isLoggedIn) ...[
            SliverToBoxAdapter(
              child: FadeInWidget(
                delay: const Duration(milliseconds: 400),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 20, 16, 12),
                  child: Text('My Tools',
                    style: TextStyle(
                      color: context.col.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
                ),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
              sliver: SliverList(
                delegate: SliverChildListDelegate([
                  FadeInWidget(
                    delay: const Duration(milliseconds: 420),
                    child: _MenuRow(
                      icon: Icons.favorite_border,
                      label: 'Favorite Teams',
                      subtitle: 'Your saved teams',
                      color: AppTheme.error,
                      onTap: () => context.push('/favorites'),
                    ),
                  ),
                  FadeInWidget(
                    delay: const Duration(milliseconds: 450),
                    child: _MenuRow(
                      icon: Icons.notifications_outlined,
                      label: 'Notifications',
                      subtitle: 'Match alerts & updates',
                      color: AppTheme.blue,
                      onTap: () => context.push('/notifications'),
                    ),
                  ),
                  FadeInWidget(
                    delay: const Duration(milliseconds: 480),
                    child: _MenuRow(
                      icon: Icons.newspaper_rounded,
                      label: 'Football News',
                      subtitle: 'Latest & viral stories',
                      color: AppTheme.amber,
                      onTap: () => context.go('/news'),
                    ),
                  ),
                ]),
              ),
            ),
          ],

          const SliverToBoxAdapter(child: SizedBox(height: 100)),
        ]),
      ),
    );
  }
}

class _ToolCard extends StatelessWidget {
  final IconData icon;
  final String label, description;
  final Color color;
  final VoidCallback onTap;
  const _ToolCard({required this.icon, required this.label,
    required this.description, required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Container(
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withOpacity(0.15), width: 0.8),
        boxShadow: [
          BoxShadow(color: color.withOpacity(0.06), blurRadius: 12),
          BoxShadow(color: Colors.black.withOpacity(0.2), blurRadius: 8, offset: const Offset(0,2)),
        ],
      ),
      padding: const EdgeInsets.all(14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: color.withOpacity(0.12),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, color: color, size: 20),
        ),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: TextStyle(
            color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w700)),
          Text(description, style: TextStyle(
            color: context.col.textMut, fontSize: 10),
            maxLines: 1, overflow: TextOverflow.ellipsis),
        ]),
      ]),
    ),
  );
}

class _LeagueRow extends StatelessWidget {
  final LeagueMeta league;
  final VoidCallback onTap;
  const _LeagueRow({required this.league, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: context.col.border, width: 0.7),
      ),
      child: Row(children: [
        Container(
          width: 38, height: 38,
          decoration: BoxDecoration(
            color: league.color.withOpacity(0.15),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: league.color.withOpacity(0.2)),
          ),
          child: Center(child: Text(league.flag, style: const TextStyle(fontSize: 18))),
        ),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(league.name,
            style: TextStyle(
              color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w600)),
        ])),
        Icon(Icons.chevron_right_rounded, color: context.col.textMut, size: 18),
      ]),
    ),
  );
}

class _MenuRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final String? subtitle;
  final Color color;
  final VoidCallback onTap;
  const _MenuRow({required this.icon, required this.label, this.subtitle,
    required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: context.col.border, width: 0.7),
      ),
      child: Row(children: [
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: color.withOpacity(0.1),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, color: color, size: 18),
        ),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: TextStyle(
            color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w600)),
          if (subtitle != null)
            Text(subtitle!, style: TextStyle(
              color: context.col.textMut, fontSize: 11)),
        ])),
        Icon(Icons.chevron_right_rounded, color: context.col.textMut, size: 18),
      ]),
    ),
  );
}
