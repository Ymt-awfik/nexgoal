import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/visual_components.dart';

// ── Role options ──────────────────────────────────────────────────────────────
class _Role {
  final String id, label, description, emoji;
  const _Role(this.id, this.label, this.description, this.emoji);
}

const _roles = [
  _Role('fan',           'Football Fan',    'Follow your teams & scores',      '⚽'),
  _Role('fantasy_player','Fantasy Player',  'Dominate your fantasy leagues',    '🏆'),
  _Role('analyst',       'Sports Analyst',  'Deep stats & AI insights',         '📊'),
  _Role('coach',         'Coach / Manager', 'Tactics, lineups & performance',   '📋'),
  _Role('journalist',    'Journalist',      'Cover matches & breaking news',    '📰'),
];

// ── Subscription tiers ────────────────────────────────────────────────────────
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

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  int _step = 0; // 0 = role select, 1 = subscription, 2 = account details
  String _selectedRole = '';
  String _selectedTier = 'free';

  final _formKey  = GlobalKey<FormState>();
  final _name     = TextEditingController();
  final _email    = TextEditingController();
  final _password = TextEditingController();
  bool _obscure   = true;

  @override
  void dispose() {
    _name.dispose(); _email.dispose(); _password.dispose(); super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final ok = await context.read<AuthProvider>().register(
      _name.text.trim(), _email.text.trim(), _password.text,
      userType: _selectedRole.isEmpty ? 'fan' : _selectedRole,
      subscriptionTier: _selectedTier,
    );
    if (ok && mounted) context.go('/home');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      body: SpotlightBackground(
        child: SafeArea(
          child: _step == 0
              ? _RoleStep(
                  selected: _selectedRole,
                  onSelect: (r) => setState(() => _selectedRole = r),
                  onNext: () => setState(() => _step = 1),
                  onLogin: () => context.go('/login'),
                )
              : _step == 1
                  ? _SubscriptionStep(
                      selectedTier: _selectedTier,
                      onSelect: (t) => setState(() => _selectedTier = t),
                      onBack: () => setState(() => _step = 0),
                      onNext: () => setState(() => _step = 2),
                    )
                  : _DetailsStep(
                      formKey: _formKey,
                      nameCtrl: _name,
                      emailCtrl: _email,
                      passCtrl: _password,
                      obscure: _obscure,
                      selectedRole: _selectedRole,
                      selectedTier: _selectedTier,
                      onToggleObscure: () => setState(() => _obscure = !_obscure),
                      onBack: () => setState(() => _step = 1),
                      onSubmit: _submit,
                    ),
        ),
      ),
    );
  }
}

// ── Step 1: Role selection ────────────────────────────────────────────────────

class _RoleStep extends StatelessWidget {
  final String selected;
  final ValueChanged<String> onSelect;
  final VoidCallback onNext;
  final VoidCallback onLogin;
  const _RoleStep({
    required this.selected, required this.onSelect,
    required this.onNext, required this.onLogin,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 28),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(
          child: Container(
            width: 72, height: 72,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: AppTheme.primary.withOpacity(0.12),
              border: Border.all(color: AppTheme.primary.withOpacity(0.4), width: 1.5),
              boxShadow: [BoxShadow(
                  color: AppTheme.primary.withOpacity(0.2), blurRadius: 24)],
            ),
            child: const Icon(Icons.sports_soccer, size: 34, color: AppTheme.primary),
          ),
        ),
        const SizedBox(height: 18),
        GradientText('I am a...',
          style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900, letterSpacing: -0.5),
          textAlign: TextAlign.center),
        const SizedBox(height: 6),
        Text('Choose your role to personalise your experience',
          textAlign: TextAlign.center,
          style: TextStyle(color: context.col.textMut, fontSize: 13)),
        const SizedBox(height: 28),
        ...List.generate(_roles.length, (i) {
          final role = _roles[i];
          final active = selected == role.id;
          return GestureDetector(
            onTap: () => onSelect(role.id),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              decoration: BoxDecoration(
                color: active ? AppTheme.primary.withOpacity(0.12) : context.col.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: active ? AppTheme.primary.withOpacity(0.6) : context.col.border,
                  width: active ? 1.5 : 0.8,
                ),
                boxShadow: active
                    ? [BoxShadow(color: AppTheme.primary.withOpacity(0.15), blurRadius: 12)]
                    : [],
              ),
              child: Row(children: [
                Container(
                  width: 42, height: 42,
                  decoration: BoxDecoration(
                    color: active
                        ? AppTheme.primary.withOpacity(0.2)
                        : context.col.surface2,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Center(
                    child: Text(role.emoji,
                      style: const TextStyle(fontSize: 20)),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(role.label,
                    style: TextStyle(
                      color: active ? AppTheme.primary : context.col.textPri,
                      fontSize: 14, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text(role.description,
                    style: TextStyle(color: context.col.textMut, fontSize: 11)),
                ])),
                if (active)
                  Container(
                    width: 22, height: 22,
                    decoration: const BoxDecoration(
                      color: AppTheme.primary,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.check, color: Colors.white, size: 14),
                  ),
              ]),
            ),
          );
        }),
        const SizedBox(height: 24),
        SizedBox(
          width: double.infinity,
          child: GradientButton(
            label: selected.isEmpty ? 'Select a role to continue' : 'Continue',
            loading: false,
            onPressed: selected.isEmpty ? null : onNext,
          ),
        ),
        const SizedBox(height: 20),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Text('Already have an account?  ',
              style: TextStyle(color: context.col.textSec, fontSize: 13)),
          GestureDetector(
            onTap: onLogin,
            child: const Text('Sign In',
                style: TextStyle(
                  color: AppTheme.primary,
                  fontWeight: FontWeight.w800,
                  fontSize: 13)),
          ),
        ]),
      ]),
    );
  }
}

// ── Step 2: Subscription tier selection ──────────────────────────────────────

class _SubscriptionStep extends StatelessWidget {
  final String selectedTier;
  final ValueChanged<String> onSelect;
  final VoidCallback onBack;
  final VoidCallback onNext;
  const _SubscriptionStep({
    required this.selectedTier,
    required this.onSelect,
    required this.onBack,
    required this.onNext,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        // Back button + step indicator
        Row(children: [
          IconButton(
            onPressed: onBack,
            icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18,
                color: Colors.white70),
            padding: EdgeInsets.zero,
          ),
          const SizedBox(width: 6),
          Text('Step 2 of 3',
            style: TextStyle(color: context.col.textMut, fontSize: 12)),
        ]),
        const SizedBox(height: 12),
        GradientText('Choose Your Plan',
          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, letterSpacing: -0.5),
          textAlign: TextAlign.center),
        const SizedBox(height: 6),
        Text('Select a plan that fits your needs. You can upgrade anytime.',
          textAlign: TextAlign.center,
          style: TextStyle(color: context.col.textMut, fontSize: 13)),
        const SizedBox(height: 20),

        // Tier cards
        ...List.generate(_tiers.length, (i) {
          final tier = _tiers[i];
          final active = selectedTier == tier.id;
          final isFree = tier.id == 'free';
          return _TierCard(
            tier: tier,
            active: active,
            isFree: isFree,
            onSelect: () {
              onSelect(tier.id);
            },
          );
        }),

        const SizedBox(height: 24),
        SizedBox(
          width: double.infinity,
          child: GradientButton(
            label: 'Continue',
            loading: false,
            onPressed: onNext,
          ),
        ),
        const SizedBox(height: 20),
      ]),
    );
  }
}

class _TierCard extends StatelessWidget {
  final _Tier tier;
  final bool active;
  final bool isFree;
  final VoidCallback onSelect;
  const _TierCard({
    required this.tier,
    required this.active,
    required this.isFree,
    required this.onSelect,
  });

  Color get _accentColor {
    switch (tier.id) {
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
    final accent = active ? AppTheme.primary : _accentColor;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: context.col.surface2,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: active
              ? AppTheme.primary.withOpacity(0.7)
              : (tier.recommended
                  ? AppTheme.amber.withOpacity(0.35)
                  : context.col.border),
          width: active ? 1.8 : 0.8,
        ),
        boxShadow: active
            ? [BoxShadow(color: AppTheme.primary.withOpacity(0.18), blurRadius: 16)]
            : tier.recommended
                ? [BoxShadow(color: AppTheme.amber.withOpacity(0.12), blurRadius: 12)]
                : [],
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Header row: icon + name + price + recommended badge
          Row(children: [
            Container(
              width: 38, height: 38,
              decoration: BoxDecoration(
                color: accent.withOpacity(0.15),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(tier.icon, color: accent, size: 20),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text(tier.name,
                    style: TextStyle(
                      color: active ? AppTheme.primary : context.col.textPri,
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
                          color: accent,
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
            if (active)
              Container(
                width: 22, height: 22,
                decoration: const BoxDecoration(
                  color: AppTheme.primary,
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.check, color: Colors.white, size: 14),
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

          // Select button
          SizedBox(
            width: double.infinity,
            child: isFree
                ? OutlinedButton(
                    onPressed: onSelect,
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(
                        color: active
                            ? AppTheme.primary
                            : context.col.textMut.withOpacity(0.5)),
                      foregroundColor: active ? AppTheme.primary : context.col.textSec,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(vertical: 10),
                    ),
                    child: Text(active ? 'Selected' : 'Get started free',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                  )
                : ElevatedButton(
                    onPressed: onSelect,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: active
                          ? AppTheme.primary
                          : accent.withOpacity(0.18),
                      foregroundColor: active ? Colors.black : accent,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      elevation: 0,
                    ),
                    child: Text(active ? 'Selected' : 'Select Plan',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                  ),
          ),
        ]),
      ),
    );
  }
}

// ── Step 3: Account details ───────────────────────────────────────────────────

class _DetailsStep extends StatelessWidget {
  final GlobalKey<FormState> formKey;
  final TextEditingController nameCtrl, emailCtrl, passCtrl;
  final bool obscure;
  final String selectedRole;
  final String selectedTier;
  final VoidCallback onToggleObscure, onBack, onSubmit;
  const _DetailsStep({
    required this.formKey, required this.nameCtrl, required this.emailCtrl,
    required this.passCtrl, required this.obscure, required this.selectedRole,
    required this.selectedTier,
    required this.onToggleObscure, required this.onBack, required this.onSubmit,
  });

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final roleObj = _roles.firstWhere((r) => r.id == selectedRole,
        orElse: () => const _Role('fan', 'Football Fan', '', '⚽'));
    final tierObj = _tiers.firstWhere((t) => t.id == selectedTier,
        orElse: () => _tiers.last);

    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          IconButton(
            onPressed: onBack,
            icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18,
                color: Colors.white70),
            padding: EdgeInsets.zero,
          ),
          const SizedBox(width: 6),
          // Role badge
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: AppTheme.primary.withOpacity(0.12),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppTheme.primary.withOpacity(0.3)),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Text(roleObj.emoji, style: const TextStyle(fontSize: 13)),
              const SizedBox(width: 6),
              Text(roleObj.label,
                style: const TextStyle(color: AppTheme.primary,
                    fontSize: 11, fontWeight: FontWeight.w700)),
            ]),
          ),
          const SizedBox(width: 6),
          // Tier badge
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: _tierBadgeColor(selectedTier).withOpacity(0.12),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: _tierBadgeColor(selectedTier).withOpacity(0.35)),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(tierObj.icon,
                color: _tierBadgeColor(selectedTier), size: 12),
              const SizedBox(width: 5),
              Text(tierObj.name,
                style: TextStyle(
                  color: _tierBadgeColor(selectedTier),
                  fontSize: 11, fontWeight: FontWeight.w700)),
            ]),
          ),
        ]),
        const SizedBox(height: 20),
        GradientText('Create Account',
          style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900, letterSpacing: -0.5),
          textAlign: TextAlign.center),
        const SizedBox(height: 6),
        Text('Fill in your details to get started',
          textAlign: TextAlign.center,
          style: TextStyle(color: context.col.textMut, fontSize: 13)),
        const SizedBox(height: 28),
        GlassCard(
          padding: const EdgeInsets.all(22),
          child: Form(
            key: formKey,
            child: Column(children: [
              TextFormField(
                controller: nameCtrl,
                style: TextStyle(color: context.col.textPri),
                decoration: InputDecoration(
                  labelText: 'Full Name',
                  prefixIcon: Icon(Icons.person_outline, color: context.col.textMut, size: 20),
                ),
                validator: (v) => v == null || v.trim().isEmpty ? 'Enter your name' : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: emailCtrl,
                keyboardType: TextInputType.emailAddress,
                style: TextStyle(color: context.col.textPri),
                decoration: InputDecoration(
                  labelText: 'Email',
                  prefixIcon: Icon(Icons.email_outlined, color: context.col.textMut, size: 20),
                ),
                validator: (v) => v == null || !v.contains('@') ? 'Enter a valid email' : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: passCtrl,
                obscureText: obscure,
                style: TextStyle(color: context.col.textPri),
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: Icon(Icons.lock_outline, color: context.col.textMut, size: 20),
                  suffixIcon: IconButton(
                    icon: Icon(
                      obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                      color: context.col.textMut, size: 20),
                    onPressed: onToggleObscure,
                  ),
                ),
                validator: (v) {
                  if (v == null || v.length < 8) return 'Minimum 8 characters';
                  if (!RegExp(r'^(?=.*[A-Za-z])(?=.*\d)').hasMatch(v)) {
                    return 'Must include a letter and a number';
                  }
                  return null;
                },
              ),
              if (auth.error != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppTheme.error.withOpacity(0.1),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppTheme.error.withOpacity(0.3)),
                  ),
                  child: Row(children: [
                    const Icon(Icons.error_outline, color: AppTheme.error, size: 16),
                    const SizedBox(width: 8),
                    Expanded(child: Text(auth.error!,
                      style: const TextStyle(color: AppTheme.error, fontSize: 13))),
                  ]),
                ),
              ],
              const SizedBox(height: 22),
              SizedBox(
                width: double.infinity,
                child: GradientButton(
                  label: 'Create Account',
                  loading: auth.loading,
                  onPressed: auth.loading ? null : onSubmit,
                ),
              ),
            ]),
          ),
        ),
        const SizedBox(height: 24),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Text('Already have an account?  ',
              style: TextStyle(color: context.col.textSec, fontSize: 13)),
          GestureDetector(
            onTap: () => context.go('/login'),
            child: const Text('Sign In',
                style: TextStyle(
                  color: AppTheme.primary,
                  fontWeight: FontWeight.w800,
                  fontSize: 13)),
          ),
        ]),
      ]),
    );
  }
}

Color _tierBadgeColor(String tier) {
  switch (tier) {
    case 'free':     return AppTheme.textSec;
    case 'scout':    return AppTheme.blue;
    case 'analyst':  return AppTheme.purple;
    case 'club':     return AppTheme.amber;
    case 'club_pro': return const Color(0xFFFFD700);
    default:         return AppTheme.primary;
  }
}
