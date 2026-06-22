import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../config/app_localizations.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/visual_components.dart';
import '../../widgets/team_picker_sheet.dart';
import '../subscription/subscription_screen.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {

  void _showCoachDialog(BuildContext context) {
    showTeamPickerSheet(
      context,
      title: context.tr('coach_pick_team'),
      onPick: (apiId, name, logo) => context.push('/coach/$apiId',
          extra: {'name': name, 'logo': logo}),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth    = context.watch<AuthProvider>();
    final user    = auth.user;
    final name    = user?['full_name'] ?? user?['name'] ?? 'User';
    final email   = user?['email'] ?? '';
    final role    = user?['role'] ?? 'user';
    final isAdmin = role == 'admin';
    final subTier = user?['subscription_tier'] as String? ?? 'free';
    final initials = name.isNotEmpty
        ? name.trim().split(' ').map((p) => p.isNotEmpty ? p[0] : '').take(2).join().toUpperCase()
        : 'U';

    return AnimatedBackground(
      child: SafeArea(
        bottom: false,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: Column(children: [

            // ── Header ──────────────────────────────────────────────────────
            FadeInWidget(
              child: _ProfileHeader(
                name: name,
                email: email,
                initials: initials,
                isAdmin: isAdmin,
                subscriptionTier: subTier,
                onSettingsTap: () => context.push('/edit-profile'),
              ),
            ),

            const SizedBox(height: 16),

            // ── Quick links ──────────────────────────────────────────────────
            FadeInWidget(
              delay: const Duration(milliseconds: 180),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Row(children: [
                  Expanded(child: _QuickLink(
                    icon: Icons.insights_outlined,
                    label: context.tr('qa_ai_stats'),
                    color: AppTheme.amber,
                    onTap: () => context.push('/ai-performance'),
                  )),
                  const SizedBox(width: 10),
                  Expanded(child: _QuickLink(
                    icon: Icons.favorite_border,
                    label: context.tr('qa_favorites'),
                    color: AppTheme.error,
                    onTap: () => context.push('/favorites'),
                  )),
                  const SizedBox(width: 10),
                  Expanded(child: _QuickLink(
                    icon: Icons.notifications_outlined,
                    label: context.tr('qa_alerts'),
                    color: AppTheme.blue,
                    onTap: () => context.push('/notifications'),
                  )),
                ]),
              ),
            ),

            const SizedBox(height: 16),

            // ── Menu sections ────────────────────────────────────────────────
            FadeInWidget(
              delay: const Duration(milliseconds: 220),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  _SectionLabel(context.tr('sec_account')),
                  const SizedBox(height: 8),
                  _MenuItem(icon: Icons.person_outline_rounded, label: context.tr('edit_profile'),
                      iconColor: AppTheme.primary, onTap: () => context.push('/edit-profile')),
                  _MenuItem(icon: Icons.security_outlined, label: context.tr('security'),
                      iconColor: AppTheme.purple, onTap: () => context.push('/security')),
                  _MenuItem(icon: Icons.receipt_long_outlined, label: context.tr('billing'),
                      iconColor: AppTheme.amber, onTap: () => context.push('/billing')),

                  const SizedBox(height: 14),
                  _SectionLabel(context.tr('sec_tools')),
                  const SizedBox(height: 8),
                  _MenuItem(icon: Icons.bar_chart_rounded, label: context.tr('power_rankings'),
                      iconColor: AppTheme.primary, onTap: () => context.push('/rankings')),
                  _MenuItem(icon: Icons.person_rounded, label: context.tr('top_scorers'),
                      iconColor: AppTheme.blue, onTap: () => context.push('/scorers')),
                  _MenuItem(icon: Icons.table_chart_outlined, label: context.tr('standings'),
                      iconColor: AppTheme.purple, onTap: () => context.push('/standings/1')),
                  GestureDetector(
                    onTap: () => _showCoachDialog(context),
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      decoration: BoxDecoration(
                        color: context.col.surface,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: context.col.border, width: 0.6),
                      ),
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: AppTheme.amber.withOpacity(0.15),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: const Icon(Icons.sports, color: AppTheme.amber, size: 18),
                        ),
                        title: Text(context.tr('coach_dashboard'), style: TextStyle(color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w600)),
                        subtitle: Text(context.tr('coach_dashboard_sub'), style: TextStyle(color: context.col.textMut, fontSize: 11)),
                        trailing: Icon(Icons.arrow_forward_ios, color: context.col.textMut, size: 14),
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => SubscriptionScreen(currentTier: subTier),
                      ),
                    ),
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      decoration: BoxDecoration(
                        color: context.col.surface,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppTheme.primary.withOpacity(0.25), width: 0.8),
                      ),
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: AppTheme.primary.withOpacity(0.12),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: const Icon(Icons.workspace_premium, color: AppTheme.primary, size: 18),
                        ),
                        title: Text(context.tr('upgrade_plan'), style: TextStyle(color: context.col.textPri, fontSize: 14, fontWeight: FontWeight.w600)),
                        subtitle: Text(context.tr('upgrade_plan_sub'), style: TextStyle(color: context.col.textMut, fontSize: 11)),
                        trailing: Icon(Icons.arrow_forward_ios, color: context.col.textMut, size: 14),
                      ),
                    ),
                  ),

                  const SizedBox(height: 14),
                  _SectionLabel(context.tr('sec_preferences')),
                  const SizedBox(height: 8),
                  _ModeToggleTile(),
                  _LanguageTile(),

                  const SizedBox(height: 14),
                  _SectionLabel(context.tr('sec_support')),
                  const SizedBox(height: 8),
                  _MenuItem(icon: Icons.psychology_outlined, label: context.tr('how_ai_works'),
                      iconColor: AppTheme.accent, onTap: () => context.push('/about-ai')),
                  _MenuItem(icon: Icons.help_outline_rounded, label: context.tr('help_support'),
                      iconColor: context.col.textSec, onTap: () {}),
                  _MenuItem(icon: Icons.info_outline_rounded, label: context.tr('about'),
                      trailing: 'v1.0.0', iconColor: context.col.textSec, onTap: () {}),
                ]),
              ),
            ),

            const SizedBox(height: 16),

            // ── Sign out ─────────────────────────────────────────────────────
            FadeInWidget(
              delay: const Duration(milliseconds: 260),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: GestureDetector(
                  onTap: () async {
                    await auth.logout();
                    if (context.mounted) context.go('/login');
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 15),
                    decoration: BoxDecoration(
                      color: AppTheme.error.withOpacity(0.07),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppTheme.error.withOpacity(0.22)),
                    ),
                    child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      const Icon(Icons.logout_rounded, color: AppTheme.error, size: 18),
                      const SizedBox(width: 8),
                      Text(context.tr('sign_out'),
                        style: const TextStyle(color: AppTheme.error,
                          fontWeight: FontWeight.w700, fontSize: 14)),
                    ]),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 24),
            Text('NexGoal  •  v1.0.0',
              style: TextStyle(color: context.col.textMut, fontSize: 11)),
            const SizedBox(height: 100),
          ]),
        ),
      ),
    );
  }
}

// ── Profile header ────────────────────────────────────────────────────────────

class _ProfileHeader extends StatelessWidget {
  final String name, email, initials;
  final bool isAdmin;
  final String subscriptionTier;
  final VoidCallback? onSettingsTap;
  const _ProfileHeader({required this.name, required this.email,
      required this.initials, required this.isAdmin,
      this.subscriptionTier = 'free',
      this.onSettingsTap});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: [
            const Color(0xFF0D2818),
            context.col.bg,
          ],
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
        ),
        border: Border(bottom: BorderSide(
          color: AppTheme.primary.withOpacity(0.12), width: 0.8)),
      ),
      child: Column(children: [
        Row(children: [
          GradientText(context.tr('profile'),
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
          const Spacer(),
          GestureDetector(
            onTap: onSettingsTap,
            child: Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: context.col.surface2,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: context.col.border),
              ),
              child: Icon(Icons.settings_outlined, color: context.col.textSec, size: 18),
            ),
          ),
        ]),

        const SizedBox(height: 24),

        // Avatar
        Container(
          width: 90, height: 90,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: AppTheme.primary.withOpacity(0.08),
            border: Border.all(color: AppTheme.primary.withOpacity(0.5), width: 2),
            boxShadow: [
              BoxShadow(color: AppTheme.primary.withOpacity(0.28),
                blurRadius: 24, spreadRadius: 2),
            ],
          ),
          child: Center(
            child: Text(initials,
              style: const TextStyle(color: AppTheme.primary,
                fontSize: 32, fontWeight: FontWeight.w900)),
          ),
        ),

        const SizedBox(height: 12),

        Text(name, style: TextStyle(
          color: context.col.textPri, fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 3),
        Text(email, style: TextStyle(color: context.col.textSec, fontSize: 13)),

        const SizedBox(height: 12),

        Row(mainAxisSize: MainAxisSize.min, children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 5),
            decoration: BoxDecoration(
              color: isAdmin
                  ? AppTheme.primary.withOpacity(0.12)
                  : AppTheme.purple.withOpacity(0.12),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(
                color: isAdmin
                    ? AppTheme.primary.withOpacity(0.4)
                    : AppTheme.purple.withOpacity(0.4),
              ),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(
                isAdmin ? Icons.verified_rounded : Icons.star_rounded,
                color: isAdmin ? AppTheme.primary : AppTheme.purple,
                size: 13,
              ),
              const SizedBox(width: 5),
              Text(
                isAdmin ? context.tr('admin') : context.tr('user'),
                style: TextStyle(
                  color: isAdmin ? AppTheme.primary : AppTheme.purple,
                  fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.6),
              ),
            ]),
          ),
          const SizedBox(width: 8),
          _TierBadge(tier: subscriptionTier),
        ]),
      ]),
    );
  }
}

// ── Tier badge ────────────────────────────────────────────────────────────────

class _TierBadge extends StatelessWidget {
  final String tier;
  const _TierBadge({required this.tier});

  static _TierInfo _info(String t) {
    switch (t) {
      case 'scout':    return _TierInfo('Scout',    AppTheme.blue,              Icons.manage_search);
      case 'analyst':  return _TierInfo('Analyst',  AppTheme.purple,            Icons.analytics);
      case 'club':     return _TierInfo('Club',     AppTheme.amber,             Icons.shield);
      case 'club_pro': return _TierInfo('Club Pro', const Color(0xFFFFD700),    Icons.workspace_premium);
      default:         return _TierInfo('Fan',      AppTheme.textSec,           Icons.sports_soccer);
    }
  }

  @override
  Widget build(BuildContext context) {
    final info = _info(tier);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: info.color.withOpacity(0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: info.color.withOpacity(0.4)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(info.icon, color: info.color, size: 12),
        const SizedBox(width: 5),
        Text(info.label,
          style: TextStyle(
            color: info.color,
            fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
      ]),
    );
  }
}

class _TierInfo {
  final String label;
  final Color color;
  final IconData icon;
  const _TierInfo(this.label, this.color, this.icon);
}

// ── Supporting widgets ────────────────────────────────────────────────────────

class _QuickLink extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback onTap;
  const _QuickLink({required this.icon, required this.label,
    required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        color: color.withOpacity(0.07),
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: color.withOpacity(0.18), width: 0.8),
      ),
      child: Column(children: [
        Icon(icon, color: color, size: 20),
        const SizedBox(height: 4),
        Text(label, style: TextStyle(
          color: color, fontSize: 10, fontWeight: FontWeight.w600),
          textAlign: TextAlign.center),
      ]),
    ),
  );
}

class _SectionLabel extends StatelessWidget {
  final String text;
  const _SectionLabel(this.text);
  @override
  Widget build(BuildContext context) => Text(text,
    style: TextStyle(color: context.col.textMut, fontSize: 11,
      fontWeight: FontWeight.w700, letterSpacing: 0.8));
}

class _MenuItem extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String label;
  final String? trailing;
  final VoidCallback onTap;
  const _MenuItem({required this.icon, required this.iconColor,
      required this.label, this.trailing, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(13),
          border: Border.all(color: context.col.border, width: 0.6),
        ),
        child: Row(children: [
          Container(
            width: 32, height: 32,
            decoration: BoxDecoration(
              color: iconColor.withOpacity(0.1),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(icon, color: iconColor, size: 17),
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(label,
            style: TextStyle(color: context.col.textPri,
              fontSize: 14, fontWeight: FontWeight.w500))),
          if (trailing != null) ...[
            Text(trailing!, style: TextStyle(color: context.col.textMut, fontSize: 13)),
            const SizedBox(width: 4),
          ],
          Icon(Icons.chevron_right_rounded, color: context.col.textMut, size: 18),
        ]),
      ),
    );
  }
}

/// Switches between the Classic and Aurora app styles (re-skins the whole app).

// ── Light / dark mode toggle ──────────────────────────────────────────────────
class _ModeToggleTile extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final notifier = context.watch<ThemeNotifier>();
    final isDark = notifier.isDark;
    return GestureDetector(
      onTap: () => context.read<ThemeNotifier>().toggle(),
      child: Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(13),
          border: Border.all(color: context.col.border, width: 0.6),
        ),
        child: Row(children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppTheme.accent.withOpacity(0.12),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(isDark ? Icons.dark_mode_outlined : Icons.light_mode_outlined,
                color: AppTheme.accent, size: 18),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Appearance',
                  style: TextStyle(color: context.col.textPri, fontSize: 14,
                      fontWeight: FontWeight.w600)),
              Text(isDark ? 'Dark — Aurora night' : 'Light — Aurora day',
                  style: TextStyle(color: context.col.textMut, fontSize: 11)),
            ]),
          ),
          Switch(
            value: isDark,
            onChanged: (_) => context.read<ThemeNotifier>().toggle(),
            activeColor: AppTheme.accent,
            inactiveTrackColor: context.col.surface2,
            inactiveThumbColor: context.col.textMut,
          ),
        ]),
      ),
    );
  }
}

// ── Language picker tile ──────────────────────────────────────────────────────
class _LanguageTile extends StatelessWidget {
  void _openPicker(BuildContext context) {
    final notifier = context.read<LocaleNotifier>();
    showModalBottomSheet(
      context: context,
      backgroundColor: context.col.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (sheetCtx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 12),
          Container(width: 40, height: 4, decoration: BoxDecoration(
            color: sheetCtx.col.border, borderRadius: BorderRadius.circular(2))),
          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(context.tr('choose_language'),
                style: TextStyle(color: sheetCtx.col.textPri,
                    fontSize: 16, fontWeight: FontWeight.w800)),
            ),
          ),
          const SizedBox(height: 8),
          ...AppLocalizations.languages.map((lang) {
            final selected = lang['code'] == notifier.code;
            return ListTile(
              leading: Text(lang['flag']!, style: const TextStyle(fontSize: 22)),
              title: Text(lang['native']!,
                  style: TextStyle(color: sheetCtx.col.textPri,
                      fontSize: 15,
                      fontWeight: selected ? FontWeight.w800 : FontWeight.w500)),
              subtitle: Text(lang['name']!,
                  style: TextStyle(color: sheetCtx.col.textMut, fontSize: 11)),
              trailing: selected
                  ? const Icon(Icons.check_circle, color: AppTheme.primary, size: 20)
                  : null,
              onTap: () {
                notifier.setLanguage(lang['code']!);
                Navigator.pop(sheetCtx);
              },
            );
          }),
          const SizedBox(height: 12),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final code = context.watch<LocaleNotifier>().code;
    return GestureDetector(
      onTap: () => _openPicker(context),
      child: Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(13),
          border: Border.all(color: context.col.border, width: 0.6),
        ),
        child: Row(children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppTheme.blue.withOpacity(0.12),
              borderRadius: BorderRadius.circular(8),
            ),
            child: const Icon(Icons.translate_rounded, color: AppTheme.blue, size: 18),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(context.tr('language'),
                  style: TextStyle(color: context.col.textPri, fontSize: 14,
                      fontWeight: FontWeight.w600)),
              Text(AppLocalizations.nativeName(code),
                  style: TextStyle(color: context.col.textMut, fontSize: 11)),
            ]),
          ),
          Icon(Icons.chevron_right_rounded, color: context.col.textMut, size: 18),
        ]),
      ),
    );
  }
}
