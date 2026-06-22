import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'config/app_localizations.dart';

import 'providers/auth_provider.dart';
import 'screens/auth/login_screen.dart';
import 'screens/auth/register_screen.dart';
import 'screens/auth/forgot_password_screen.dart';
import 'screens/profile/edit_profile_screen.dart';
import 'screens/profile/security_screen.dart';
import 'screens/home/home_screen.dart';
import 'screens/live/live_screen.dart';
import 'screens/matches/match_detail_screen.dart';
import 'screens/predictions/predictions_screen.dart';
import 'screens/standings/standings_screen.dart';
import 'screens/profile/profile_screen.dart';
import 'screens/rankings/power_rankings_screen.dart';
import 'screens/ai/ai_performance_screen.dart';
import 'screens/news/news_screen.dart';
import 'screens/calendar/calendar_screen.dart';
import 'screens/compare/compare_screen.dart';
import 'screens/scorers/top_scorers_screen.dart';
import 'screens/discover/discover_screen.dart';
import 'screens/favorites/favorites_screen.dart';
import 'screens/notifications/notifications_screen.dart';
import 'screens/splash/splash_screen.dart';
import 'screens/team/team_detail_screen.dart';
import 'screens/coach/coach_dashboard_screen.dart';
import 'screens/subscription/subscription_screen.dart';
import 'screens/about/about_ai_screen.dart';
import 'screens/billing/billing_screen.dart';
import 'config/theme.dart';

final _rootKey  = GlobalKey<NavigatorState>();
final _shellKey = GlobalKey<NavigatorState>();

GoRouter buildRouter(AuthProvider auth) => GoRouter(
  navigatorKey: _rootKey,
  initialLocation: '/splash',
  redirect: (context, state) {
    final loggedIn  = auth.isLoggedIn;
    final authPaths = ['/login', '/register', '/forgot-password', '/splash'];
    final isAuth    = authPaths.contains(state.matchedLocation);
    if (!loggedIn && !isAuth) return '/login';
    if (loggedIn  &&  isAuth && state.matchedLocation != '/splash') return '/home';
    return null;
  },
  refreshListenable: auth,
  routes: [
    GoRoute(path: '/splash',
        parentNavigatorKey: _rootKey,
        builder: (_, __) => const SplashScreen()),
    GoRoute(path: '/login',            builder: (_, __) => const LoginScreen()),
    GoRoute(path: '/register',         builder: (_, __) => const RegisterScreen()),
    GoRoute(path: '/forgot-password',  builder: (_, __) => const ForgotPasswordScreen()),

    ShellRoute(
      navigatorKey: _shellKey,
      builder: (context, state, child) => _AppShell(child: child),
      routes: [
        GoRoute(path: '/home',       builder: (_, __) => const HomeScreen()),
        GoRoute(path: '/live',       builder: (_, __) => const LiveScreen()),
        GoRoute(path: '/picks',      builder: (_, __) => const PredictionsScreen()),
        GoRoute(path: '/explore',    builder: (_, __) => const DiscoverScreen()),
        GoRoute(path: '/news',       builder: (_, __) => const NewsScreen()),
        GoRoute(path: '/profile',    builder: (_, __) => const ProfileScreen()),
      ],
    ),

    // Full-screen routes (no bottom nav)
    GoRoute(path: '/edit-profile', parentNavigatorKey: _rootKey,
        builder: (_, __) => const EditProfileScreen()),
    GoRoute(path: '/security',     parentNavigatorKey: _rootKey,
        builder: (_, __) => const SecurityScreen()),

    GoRoute(
      path: '/match/:id',
      parentNavigatorKey: _rootKey,
      builder: (context, state) {
        final id    = int.tryParse(state.pathParameters['id']!) ?? 0;
        final extra = state.extra as Map<String, dynamic>?;
        return MatchDetailScreen(matchId: id, initialData: extra);
      },
    ),
    GoRoute(path: '/rankings',   parentNavigatorKey: _rootKey,
        builder: (_, __) => const PowerRankingsScreen()),
    GoRoute(path: '/ai-performance', parentNavigatorKey: _rootKey,
        builder: (_, __) => const AIPerformanceScreen()),
    GoRoute(path: '/about-ai', parentNavigatorKey: _rootKey,
        builder: (_, __) => const AboutAIScreen()),
    GoRoute(path: '/billing', parentNavigatorKey: _rootKey,
        builder: (_, __) => const BillingScreen()),
    GoRoute(path: '/calendar', parentNavigatorKey: _rootKey,
        builder: (_, __) => const CalendarScreen()),
    GoRoute(path: '/compare', parentNavigatorKey: _rootKey,
        builder: (_, __) => const CompareScreen()),
    GoRoute(path: '/scorers',    parentNavigatorKey: _rootKey,
        builder: (_, __) => const TopScorersScreen()),
    GoRoute(
      path: '/standings/:leagueId',
      parentNavigatorKey: _rootKey,
      builder: (context, state) {
        final id = int.tryParse(state.pathParameters['leagueId']!) ?? 39;
        return StandingsScreen(initialLeagueId: id);
      },
    ),
    GoRoute(path: '/favorites',     parentNavigatorKey: _rootKey,
        builder: (_, __) => const FavoritesScreen()),
    GoRoute(path: '/notifications', parentNavigatorKey: _rootKey,
        builder: (_, __) => const NotificationsScreen()),
    GoRoute(
      path: '/team/:id',
      parentNavigatorKey: _rootKey,
      builder: (context, state) {
        final id    = int.tryParse(state.pathParameters['id']!) ?? 0;
        final extra = state.extra as Map<String, dynamic>?;
        return TeamDetailScreen(
          teamId:   id,
          teamName: extra?['name']?.toString(),
          teamLogo: extra?['logo']?.toString(),
        );
      },
    ),
    GoRoute(
      path: '/coach/:teamId',
      parentNavigatorKey: _rootKey,
      builder: (context, state) {
        final id    = int.tryParse(state.pathParameters['teamId']!) ?? 0;
        final extra = state.extra as Map<String, dynamic>?;
        return CoachDashboardScreen(
          teamId:   id,
          teamName: extra?['name']?.toString(),
          teamLogo: extra?['logo']?.toString(),
        );
      },
    ),
    GoRoute(
      path: '/subscription',
      parentNavigatorKey: _rootKey,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>?;
        return SubscriptionScreen(currentTier: extra?['tier']?.toString() ?? 'free');
      },
    ),
  ],
);

// ── App Shell with Glassmorphism Bottom Nav ───────────────────────────────────

class _AppShell extends StatelessWidget {
  final Widget child;
  const _AppShell({required this.child});

  static const _tabs = ['/home', '/live', '/picks', '/explore', '/news', '/profile'];

  // Labels are translation keys, resolved via context.tr() at render time.
  static const _items = [
    _NavItem(Icons.sports_soccer_outlined, Icons.sports_soccer,     'nav_matches'),
    _NavItem(Icons.radio_button_unchecked, Icons.radio_button_checked, 'nav_live'),
    _NavItem(Icons.psychology_outlined,    Icons.psychology,          'nav_ai_picks'),
    _NavItem(Icons.explore_outlined,       Icons.explore,             'nav_explore'),
    _NavItem(Icons.newspaper_outlined,     Icons.newspaper_rounded,   'nav_news'),
    _NavItem(Icons.person_outline_rounded, Icons.person_rounded,      'nav_profile'),
  ];

  @override
  Widget build(BuildContext context) {
    final location = GoRouterState.of(context).matchedLocation;
    final idx = _tabs.indexWhere((t) => location.startsWith(t));
    final current = idx < 0 ? 0 : idx;

    return Scaffold(
      backgroundColor: context.col.bg,
      body: child,
      extendBody: true,
      bottomNavigationBar: _GlassNavBar(
        current: current,
        onTap:   (i) => context.go(_tabs[i]),
        items:   _items,
      ),
    );
  }
}

class _NavItem {
  final IconData icon, activeIcon;
  final String label;
  const _NavItem(this.icon, this.activeIcon, this.label);
}

class _GlassNavBar extends StatelessWidget {
  final int current;
  final ValueChanged<int> onTap;
  final List<_NavItem> items;
  const _GlassNavBar({required this.current, required this.onTap, required this.items});

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).padding.bottom;
    return ClipRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
        child: Container(
          decoration: BoxDecoration(
            color: context.col.surface.withOpacity(0.88),
            border: Border(
              top: BorderSide(color: context.col.border, width: 0.8),
            ),
          ),
          padding: EdgeInsets.only(bottom: bottom > 0 ? bottom : 8, top: 8),
          child: Row(
            children: items.asMap().entries.map((e) {
              final i    = e.key;
              final item = e.value;
              final sel  = i == current;
              final isLive = i == 1;

              return Expanded(
                child: GestureDetector(
                  onTap: () => onTap(i),
                  behavior: HitTestBehavior.opaque,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      // Icon with active indicator
                      Stack(alignment: Alignment.topRight, children: [
                        AnimatedContainer(
                          duration: const Duration(milliseconds: 200),
                          padding: const EdgeInsets.all(7),
                          decoration: BoxDecoration(
                            color: sel
                                ? (isLive ? AppTheme.live : AppTheme.accent).withOpacity(0.15)
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(
                            sel ? item.activeIcon : item.icon,
                            color: sel
                                ? (isLive ? AppTheme.live : AppTheme.accent)
                                : context.col.textMut,
                            size: 22,
                          ),
                        ),
                        // Live pulsing dot
                        if (isLive)
                          Positioned(
                            top: 4, right: 4,
                            child: _LiveDot(),
                          ),
                      ]),
                      const SizedBox(height: 2),
                      AnimatedDefaultTextStyle(
                        duration: const Duration(milliseconds: 200),
                        style: TextStyle(
                          color: sel
                              ? (isLive ? AppTheme.live : AppTheme.accent)
                              : context.col.textMut,
                          fontSize: 10,
                          fontWeight: sel ? FontWeight.w700 : FontWeight.w500,
                        ),
                        child: Text(context.tr(item.label)),
                      ),
                    ]),
                  ),
                ),
              );
            }).toList(),
          ),
        ),
      ),
    );
  }
}

class _LiveDot extends StatefulWidget {
  @override
  State<_LiveDot> createState() => _LiveDotState();
}

class _LiveDotState extends State<_LiveDot> with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  late Animation<double> _anim;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 800))
      ..repeat(reverse: true);
    _anim = Tween<double>(begin: 0.3, end: 1.0)
        .animate(CurvedAnimation(parent: _ctrl, curve: Curves.easeInOut));
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _anim,
    builder: (_, __) => Container(
      width: 6, height: 6,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: AppTheme.live.withOpacity(_anim.value),
        boxShadow: [BoxShadow(
          color: AppTheme.live.withOpacity(_anim.value * 0.8), blurRadius: 4)],
      ),
    ),
  );
}
