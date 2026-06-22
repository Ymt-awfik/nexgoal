import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/visual_components.dart';
import '../../widgets/payment_sheet.dart';

// ── Tier model (mirrors register_screen.dart) ─────────────────────────────────
class _Tier {
  final String id, name, price, period;
  final IconData icon;
  final List<String> features;
  final bool recommended;
  const _Tier(this.id, this.name, this.price, this.period, this.icon, this.features,
      {this.recommended = false});
}

const _tiers = [
  _Tier('scout', 'Scout', '\$9.99', 'per month', Icons.manage_search, [
    'Everything in Fan',
    'Unlimited AI predictions',
    'Player ratings',
    'Power rankings & H2H',
    'Form analysis',
  ]),
  _Tier('analyst', 'Analyst', '\$29.99', 'per month', Icons.analytics, [
    'Everything in Scout',
    'xG & advanced stats',
    'League overview analytics',
    'Historical trend data',
  ]),
  _Tier('club', 'Club', '\$79.99', 'per month', Icons.shield, [
    'Everything in Analyst',
    'Coach Dashboard',
    'Formation Recommender',
    'Opponent Scouting AI',
    'Squad health analysis',
    'Up to 5 staff accounts',
  ], recommended: true),
  _Tier('free', 'Fan', '\$0', 'Free forever', Icons.sports_soccer, [
    'Live scores & standings',
    '3 AI picks per day',
    'Match predictions',
    'Football news',
  ]),
];

// ── Subscription Screen ───────────────────────────────────────────────────────

class SubscriptionScreen extends StatefulWidget {
  final String currentTier;
  const SubscriptionScreen({super.key, this.currentTier = 'free'});

  @override
  State<SubscriptionScreen> createState() => _SubscriptionScreenState();
}

class _SubscriptionScreenState extends State<SubscriptionScreen> {
  late String _currentTier = widget.currentTier;
  String? _busy;

  Color _accentColor(String id) {
    switch (id) {
      case 'free':     return AppTheme.textSec;
      case 'scout':    return AppTheme.blue;
      case 'analyst':  return AppTheme.purple;
      case 'club':     return AppTheme.amber;
      case 'club_pro': return const Color(0xFFFFD700);
      default:         return AppTheme.primary;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.surface,
        title: const Text('Subscription Plans'),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 32),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          // Header
          GradientText('Choose Your Plan',
            style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, letterSpacing: -0.5),
            textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text('Upgrade anytime to unlock more features.',
            textAlign: TextAlign.center,
            style: TextStyle(color: context.col.textMut, fontSize: 13)),
          const SizedBox(height: 8),
          Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              decoration: BoxDecoration(
                color: AppTheme.primary.withOpacity(0.1),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: AppTheme.primary.withOpacity(0.3)),
              ),
              child: const Text('Demo mode — instant & free, no payment',
                style: TextStyle(color: AppTheme.primary, fontSize: 10.5, fontWeight: FontWeight.w600)),
            ),
          ),
          const SizedBox(height: 20),

          // Tier cards — Aurora: mockup-style side-by-side carousel; Classic: stacked
          if (AppTheme.isAurora)
            _AuroraTierRow(
              tiers: _tiers,
              currentTier: _currentTier,
              busy: _busy,
              onChoose: _changeTier,
            )
          else
          ...List.generate(_tiers.length, (i) {
            final tier = _tiers[i];
            final isCurrent = _currentTier == tier.id;
            final isFree = tier.id == 'free';
            final accent = _accentColor(tier.id);
            final isBusy = _busy == tier.id;

            return AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: context.col.surface2,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: isCurrent
                      ? AppTheme.primary.withOpacity(0.7)
                      : (tier.recommended
                          ? AppTheme.amber.withOpacity(0.35)
                          : context.col.border),
                  width: isCurrent ? 1.8 : 0.8,
                ),
                boxShadow: isCurrent
                    ? [BoxShadow(color: AppTheme.primary.withOpacity(0.18), blurRadius: 16)]
                    : tier.recommended
                        ? [BoxShadow(color: AppTheme.amber.withOpacity(0.12), blurRadius: 12)]
                        : [],
              ),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  // Header row
                  Row(children: [
                    Container(
                      width: 38, height: 38,
                      decoration: BoxDecoration(
                        color: (isCurrent ? AppTheme.primary : accent).withOpacity(0.15),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Icon(tier.icon,
                        color: isCurrent ? AppTheme.primary : accent, size: 20),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Text(tier.name,
                            style: TextStyle(
                              color: isCurrent ? AppTheme.primary : context.col.textPri,
                              fontSize: 15, fontWeight: FontWeight.w800)),
                          if (tier.recommended) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                              decoration: BoxDecoration(
                                color: AppTheme.amber.withOpacity(0.18),
                                borderRadius: BorderRadius.circular(6),
                                border: Border.all(color: AppTheme.amber.withOpacity(0.45)),
                              ),
                              child: const Text('RECOMMENDED',
                                style: TextStyle(
                                  color: AppTheme.amber,
                                  fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
                            ),
                          ],
                        ]),
                        const SizedBox(height: 2),
                        RichText(
                          text: TextSpan(
                            children: [
                              TextSpan(
                                text: tier.price,
                                style: TextStyle(
                                  color: isCurrent ? AppTheme.primary : accent,
                                  fontSize: 16, fontWeight: FontWeight.w900),
                              ),
                              TextSpan(
                                text: '  ${tier.period}',
                                style: TextStyle(
                                  color: context.col.textMut, fontSize: 11),
                              ),
                            ],
                          ),
                        ),
                      ]),
                    ),
                    if (isCurrent)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: AppTheme.primary.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: AppTheme.primary.withOpacity(0.4)),
                        ),
                        child: const Text('CURRENT',
                          style: TextStyle(
                            color: AppTheme.primary,
                            fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
                      ),
                  ]),

                  const SizedBox(height: 10),
                  Divider(color: context.col.border, thickness: 0.6),
                  const SizedBox(height: 8),

                  // Feature list
                  ...tier.features.map((f) => Padding(
                    padding: const EdgeInsets.only(bottom: 5),
                    child: Row(children: [
                      Icon(Icons.check_circle_outline,
                        color: isFree ? context.col.textSec : Colors.green.shade400,
                        size: 14),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(f,
                          style: TextStyle(color: context.col.textSec, fontSize: 12)),
                      ),
                    ]),
                  )),

                  const SizedBox(height: 12),

                  // Action button
                  SizedBox(
                    width: double.infinity,
                    child: isCurrent
                        ? OutlinedButton(
                            onPressed: null,
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: AppTheme.primary.withOpacity(0.4)),
                              foregroundColor: AppTheme.primary,
                              shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(10)),
                              padding: const EdgeInsets.symmetric(vertical: 10),
                            ),
                            child: const Text('Current Plan',
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                          )
                        : isFree
                            ? OutlinedButton(
                                onPressed: isBusy ? null : () => _changeTier(tier.id, tier.name),
                                style: OutlinedButton.styleFrom(
                                  side: BorderSide(color: context.col.textMut.withOpacity(0.4)),
                                  foregroundColor: context.col.textSec,
                                  shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(10)),
                                  padding: const EdgeInsets.symmetric(vertical: 10),
                                ),
                                child: Text(isBusy ? 'Updating…' : 'Downgrade to Free',
                                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                              )
                            : ElevatedButton(
                                onPressed: isBusy ? null : () => _changeTier(tier.id, tier.name),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: accent.withOpacity(0.18),
                                  foregroundColor: accent,
                                  shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(10)),
                                  padding: const EdgeInsets.symmetric(vertical: 10),
                                  elevation: 0,
                                ),
                                child: Text(isBusy ? 'Updating…' : 'Upgrade to ${tier.name}',
                                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                              ),
                  ),
                ]),
              ),
            );
          }),
        ]),
      ),
    );
  }

  Future<void> _changeTier(String tierId, String tierName) async {
    // Paid plans go through the card checkout; only "free" is a direct change.
    if (tierId != 'free') {
      final tierObj = _tiers.firstWhere((t) => t.id == tierId);
      final receipt = await showPaymentSheet(context,
          tier: tierId, planLabel: tierName, price: tierObj.price);
      if (receipt == null || !mounted) return; // dismissed or failed
      context.read<AuthProvider>().applyTierLocally(tierId);
      setState(() { _currentTier = tierId; _busy = null; });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text('✓ Payment successful — ${receipt['invoice_number'] ?? ''} · '
            'You\'re now on $tierName!'),
        backgroundColor: context.col.surface2,
        behavior: SnackBarBehavior.floating,
      ));
      return;
    }

    setState(() => _busy = tierId);
    try {
      await context.read<AuthProvider>().setSubscriptionTier(tierId);
      if (!mounted) return;
      setState(() { _currentTier = tierId; _busy = null; });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Row(children: [
            const Icon(Icons.check_circle, color: AppTheme.primary, size: 18),
            const SizedBox(width: 10),
            Expanded(
              child: Text('You\'re now on the $tierName plan! 🎉',
                style: TextStyle(color: context.col.textPri, fontSize: 13)),
            ),
          ]),
          backgroundColor: context.col.surface2,
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: BorderSide(color: AppTheme.primary.withOpacity(0.3)),
          ),
          duration: const Duration(seconds: 3),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = null);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not update plan. Please try again.')),
      );
    }
  }
}

// ── Aurora pricing layout: side-by-side cards, Analyst elevated in cyan ───────
class _AuroraTierRow extends StatelessWidget {
  final List<_Tier> tiers;
  final String currentTier;
  final String? busy;
  final void Function(String id, String name) onChoose;
  const _AuroraTierRow({required this.tiers, required this.currentTier,
      required this.busy, required this.onChoose});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    // Mockup order: Fan, Analyst (featured, centre), Club — then Scout after.
    final ordered = [...tiers]..sort((a, b) =>
        ['free', 'scout', 'analyst', 'club'].indexOf(a.id) -
        ['free', 'scout', 'analyst', 'club'].indexOf(b.id));

    return SizedBox(
      height: 470,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
        itemCount: ordered.length,
        separatorBuilder: (_, __) => const SizedBox(width: 12),
        itemBuilder: (_, i) {
          final t = ordered[i];
          final featured = t.id == 'analyst';
          final isCurrent = t.id == currentTier;
          final isBusy = busy == t.id;
          final accent = featured ? AppTheme.accent : c.textSec;

          return AnimatedScale(
            scale: featured ? 1.0 : 0.96,
            duration: const Duration(milliseconds: 200),
            child: Container(
              width: 215,
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 16),
              decoration: BoxDecoration(
                color: c.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: isCurrent
                      ? AppTheme.accent
                      : featured ? AppTheme.accent.withOpacity(0.7) : c.border,
                  width: featured || isCurrent ? 1.6 : 0.9,
                ),
                boxShadow: featured
                    ? [BoxShadow(color: AppTheme.accent.withOpacity(0.25), blurRadius: 22)]
                    : [],
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Icon(t.icon, color: accent, size: 22),
                  const Spacer(),
                  if (isCurrent)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppTheme.accent.withOpacity(0.14),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text('CURRENT', style: TextStyle(
                          color: AppTheme.accent, fontSize: 9, fontWeight: FontWeight.w800)),
                    )
                  else if (featured)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppTheme.accent.withOpacity(0.14),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text('POPULAR', style: TextStyle(
                          color: AppTheme.accent, fontSize: 9, fontWeight: FontWeight.w800)),
                    ),
                ]),
                const SizedBox(height: 12),
                Text(t.name, style: TextStyle(
                    color: c.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text(t.price, style: TextStyle(
                    color: featured ? AppTheme.accent : c.textPri,
                    fontSize: 30, fontWeight: FontWeight.w900, height: 1)),
                Text(t.period, style: TextStyle(color: c.textMut, fontSize: 11)),
                const SizedBox(height: 14),
                Expanded(
                  child: ListView(
                    physics: const NeverScrollableScrollPhysics(),
                    padding: EdgeInsets.zero,
                    children: t.features.map((f) => Padding(
                      padding: const EdgeInsets.only(bottom: 7),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Icon(Icons.check_rounded,
                            color: featured ? AppTheme.accent : AppTheme.homeWin, size: 14),
                        const SizedBox(width: 6),
                        Expanded(child: Text(f, style: TextStyle(
                            color: c.textSec, fontSize: 11.5, height: 1.3))),
                      ]),
                    )).toList(),
                  ),
                ),
                SizedBox(
                  width: double.infinity,
                  child: isCurrent
                      ? OutlinedButton(
                          onPressed: null,
                          style: OutlinedButton.styleFrom(
                            side: BorderSide(color: AppTheme.accent.withOpacity(0.5)),
                            padding: const EdgeInsets.symmetric(vertical: 11),
                            shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12)),
                          ),
                          child: Text('Current Plan', style: TextStyle(
                              color: AppTheme.accent, fontSize: 12.5,
                              fontWeight: FontWeight.w700)),
                        )
                      : ElevatedButton(
                          onPressed: isBusy ? null : () => onChoose(t.id, t.name),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: featured ? AppTheme.accent : c.surface2,
                            foregroundColor: featured ? Colors.black : c.textPri,
                            elevation: 0,
                            padding: const EdgeInsets.symmetric(vertical: 11),
                            shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12)),
                          ),
                          child: Text(isBusy ? 'Updating…' : 'Subscribe',
                              style: const TextStyle(
                                  fontSize: 12.5, fontWeight: FontWeight.w800)),
                        ),
                ),
              ]),
            ),
          );
        },
      ),
    );
  }
}
