import 'dart:math';
import 'package:flutter/material.dart';
import '../config/theme.dart';

// ── Animated Orb Background ───────────────────────────────────────────────────
// 3 slowly drifting radial gradient orbs, matching the React frontend

class AnimatedBackground extends StatefulWidget {
  final Widget child;
  const AnimatedBackground({super.key, required this.child});

  @override
  State<AnimatedBackground> createState() => _AnimatedBackgroundState();
}

class _AnimatedBackgroundState extends State<AnimatedBackground>
    with TickerProviderStateMixin {
  late AnimationController _c1, _c2, _c3;
  late Animation<Offset> _o1, _o2, _o3;

  @override
  void initState() {
    super.initState();
    _c1 = AnimationController(vsync: this, duration: const Duration(seconds: 12))
      ..repeat(reverse: true);
    _c2 = AnimationController(vsync: this, duration: const Duration(seconds: 16))
      ..repeat(reverse: true);
    _c3 = AnimationController(vsync: this, duration: const Duration(seconds: 10))
      ..repeat(reverse: true);

    _o1 = Tween<Offset>(begin: const Offset(0.08, 0.05), end: const Offset(0.20, 0.18))
        .animate(CurvedAnimation(parent: _c1, curve: Curves.easeInOut));
    _o2 = Tween<Offset>(begin: const Offset(0.65, 0.08), end: const Offset(0.75, 0.20))
        .animate(CurvedAnimation(parent: _c2, curve: Curves.easeInOut));
    _o3 = Tween<Offset>(begin: const Offset(0.35, 0.55), end: const Offset(0.50, 0.45))
        .animate(CurvedAnimation(parent: _c3, curve: Curves.easeInOut));
  }

  @override
  void dispose() {
    _c1.dispose(); _c2.dispose(); _c3.dispose();
    super.dispose();
  }

  Widget _orb(Animation<Offset> anim, Color color, double radius) {
    return AnimatedBuilder(
      animation: anim,
      builder: (_, __) => Positioned(
        left: anim.value.dx * 400 - radius / 2,
        top:  anim.value.dy * 800 - radius / 2,
        child: Container(
          width: radius, height: radius,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(colors: [
              color.withOpacity(0.18),
              color.withOpacity(0.06),
              Colors.transparent,
            ], stops: const [0, 0.5, 1]),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    return Stack(children: [
      // Base solid background
      Container(color: context.col.bg),
      // Dot grid
      Positioned.fill(child: CustomPaint(painter: _DotGridPainter())),
      // Orbs
      Positioned.fill(child: Stack(children: [
        AnimatedBuilder(
          animation: Listenable.merge([_c1, _c2, _c3]),
          builder: (ctx, __) {
            final w = size.width;
            final h = size.height;
            return Stack(children: [
              Positioned(
                left: _o1.value.dx * w, top: _o1.value.dy * h,
                child: Container(
                  width: w * 0.9, height: w * 0.9,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(colors: [
                      AppTheme.primary.withOpacity(0.12),
                      Colors.transparent,
                    ]),
                  ),
                ),
              ),
              Positioned(
                right: (1 - _o2.value.dx) * w, top: _o2.value.dy * h,
                child: Container(
                  width: w * 0.75, height: w * 0.75,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(colors: [
                      AppTheme.purple.withOpacity(0.10),
                      Colors.transparent,
                    ]),
                  ),
                ),
              ),
              Positioned(
                left: _o3.value.dx * w, top: _o3.value.dy * h,
                child: Container(
                  width: w * 0.60, height: w * 0.60,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(colors: [
                      AppTheme.blue.withOpacity(0.09),
                      Colors.transparent,
                    ]),
                  ),
                ),
              ),
            ]);
          },
        ),
      ])),
      // Content
      widget.child,
    ]);
  }
}

// Subtle dot grid pattern matching React frontend
class _DotGridPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = Colors.white.withOpacity(0.025)
      ..style = PaintingStyle.fill;
    const spacing = 28.0;
    const radius = 1.2;
    for (double x = 0; x < size.width; x += spacing) {
      for (double y = 0; y < size.height; y += spacing) {
        canvas.drawCircle(Offset(x, y), radius, paint);
      }
    }
  }

  @override
  bool shouldRepaint(_) => false;
}

// ── Football Field Background Painter ────────────────────────────────────────

class FootballFieldPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = Colors.white.withOpacity(0.028)
      ..strokeWidth = 1.0
      ..style = PaintingStyle.stroke;

    final cx = size.width / 2;
    final cy = size.height * 0.5;

    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(size.width * 0.04, size.height * 0.04,
            size.width * 0.92, size.height * 0.88),
        const Radius.circular(4)),
      p);
    canvas.drawLine(Offset(size.width * 0.04, cy), Offset(size.width * 0.96, cy), p);
    canvas.drawCircle(Offset(cx, cy), size.width * 0.18, p);
    canvas.drawCircle(Offset(cx, cy), 3.5,
        Paint()..color = Colors.white.withOpacity(0.04)..style = PaintingStyle.fill);

    final pw = size.width * 0.48;
    final ph = size.height * 0.16;
    canvas.drawRect(Rect.fromLTWH(cx - pw / 2, size.height * 0.04, pw, ph), p);
    canvas.drawRect(Rect.fromLTWH(cx - pw / 2, size.height * 0.92 - ph, pw, ph), p);

    final ca = Paint()
      ..color = Colors.white.withOpacity(0.022)
      ..strokeWidth = 1.0
      ..style = PaintingStyle.stroke;
    const r = 16.0;
    final lx = size.width * 0.04;
    final rx = size.width * 0.96;
    final ty = size.height * 0.04;
    final by = size.height * 0.92;
    canvas.drawArc(Rect.fromCircle(center: Offset(lx, ty), radius: r), 0, pi / 2, false, ca);
    canvas.drawArc(Rect.fromCircle(center: Offset(rx, ty), radius: r), pi / 2, pi / 2, false, ca);
    canvas.drawArc(Rect.fromCircle(center: Offset(lx, by), radius: r), -pi / 2, pi / 2, false, ca);
    canvas.drawArc(Rect.fromCircle(center: Offset(rx, by), radius: r), pi, pi / 2, false, ca);
  }

  @override
  bool shouldRepaint(_) => false;
}

// ── Glassmorphism Card ────────────────────────────────────────────────────────

class GlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry? padding;
  final BorderRadius? borderRadius;
  final Color? borderColor;
  final List<BoxShadow>? shadows;
  final Color? backgroundColor;

  const GlassCard({
    super.key,
    required this.child,
    this.padding,
    this.borderRadius,
    this.borderColor,
    this.shadows,
    this.backgroundColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding ?? const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: backgroundColor ?? context.col.surface.withOpacity(0.85),
        borderRadius: borderRadius ?? BorderRadius.circular(18),
        border: Border.all(
          color: borderColor ?? Colors.white.withOpacity(0.06),
          width: 1,
        ),
        boxShadow: shadows ?? [
          BoxShadow(
            color: Colors.black.withOpacity(0.4),
            blurRadius: 24,
            offset: const Offset(0, 8),
          ),
          BoxShadow(
            color: AppTheme.primary.withOpacity(0.04),
            blurRadius: 40,
            offset: const Offset(0, 0),
          ),
        ],
      ),
      child: child,
    );
  }
}

// ── Gradient Text ─────────────────────────────────────────────────────────────

class GradientText extends StatelessWidget {
  final String text;
  final TextStyle? style;
  final List<Color> colors;
  final TextAlign? textAlign;

  const GradientText(this.text, {
    super.key,
    this.style,
    this.colors = const [Color(0xFF10B981), Color(0xFF3B82F6)],
    this.textAlign,
  });

  @override
  Widget build(BuildContext context) {
    return ShaderMask(
      shaderCallback: (bounds) => LinearGradient(colors: colors)
          .createShader(Rect.fromLTWH(0, 0, bounds.width, bounds.height)),
      child: Text(text,
        textAlign: textAlign,
        style: (style ?? const TextStyle()).copyWith(color: Colors.white)),
    );
  }
}

// ── Animated Live Badge ───────────────────────────────────────────────────────

class LiveBadge extends StatefulWidget {
  final String? elapsed;
  const LiveBadge({super.key, this.elapsed});

  @override
  State<LiveBadge> createState() => _LiveBadgeState();
}

class _LiveBadgeState extends State<LiveBadge>
    with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  late Animation<double> _anim;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));
    _anim = Tween<double>(begin: 0.3, end: 1.0)
        .animate(CurvedAnimation(parent: _ctrl, curve: Curves.easeInOut));
    _ctrl.repeat(reverse: true);
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: AppTheme.live.withOpacity(0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppTheme.live.withOpacity(0.35)),
        boxShadow: [BoxShadow(color: AppTheme.live.withOpacity(0.2), blurRadius: 8)],
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        AnimatedBuilder(
          animation: _anim,
          builder: (_, __) => Container(
            width: 5, height: 5,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: AppTheme.live.withOpacity(_anim.value),
              boxShadow: [BoxShadow(
                color: AppTheme.live.withOpacity(_anim.value * 0.8),
                blurRadius: 4)],
            ),
          ),
        ),
        const SizedBox(width: 5),
        Text(
          widget.elapsed != null ? "${widget.elapsed}' LIVE" : 'LIVE',
          style: const TextStyle(
            color: AppTheme.live, fontSize: 10, fontWeight: FontWeight.w800,
            letterSpacing: 0.5),
        ),
      ]),
    );
  }
}

// ── Glow Container ────────────────────────────────────────────────────────────

class GlowBox extends StatelessWidget {
  final Widget child;
  final Color glowColor;
  final double glowRadius;
  final EdgeInsetsGeometry? margin;

  const GlowBox({
    super.key,
    required this.child,
    required this.glowColor,
    this.glowRadius = 20,
    this.margin,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: margin,
      decoration: BoxDecoration(
        boxShadow: [
          BoxShadow(
            color: glowColor.withOpacity(0.25),
            blurRadius: glowRadius,
            spreadRadius: 0,
          ),
        ],
      ),
      child: child,
    );
  }
}

// ── Gradient Button ───────────────────────────────────────────────────────────

class GradientButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final List<Color> colors;
  final double height;

  const GradientButton({
    super.key,
    required this.label,
    this.onPressed,
    this.loading = false,
    this.colors = const [Color(0xFF10B981), Color(0xFF059669)],
    this.height = 52,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: height,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: onPressed == null
                ? [Colors.grey.shade700, Colors.grey.shade800]
                : colors,
          ),
          borderRadius: BorderRadius.circular(14),
          boxShadow: onPressed != null ? [
            BoxShadow(
              color: colors.first.withOpacity(0.40),
              blurRadius: 20, offset: const Offset(0, 6)),
          ] : [],
        ),
        child: ElevatedButton(
          onPressed: onPressed,
          style: ElevatedButton.styleFrom(
            backgroundColor: Colors.transparent,
            shadowColor: Colors.transparent,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          child: loading
              ? const SizedBox(width: 22, height: 22,
                  child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : Text(label,
                  style: const TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w900, color: Colors.white,
                    letterSpacing: 0.3)),
        ),
      ),
    );
  }
}

// ── Confidence Badge ──────────────────────────────────────────────────────────

class ConfidenceBadge extends StatelessWidget {
  final double confidence;
  const ConfidenceBadge({super.key, required this.confidence});

  @override
  Widget build(BuildContext context) {
    final isHot   = confidence >= 0.70;
    final isMed   = confidence >= 0.55;
    final color   = isHot ? AppTheme.primary : isMed ? AppTheme.amber : AppTheme.textMut;
    final label   = isHot ? '🔥 HOT' : isMed ? 'GOOD' : 'LOW';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withOpacity(0.14),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withOpacity(0.35), width: 0.8),
      ),
      child: Text(label,
        style: TextStyle(
          color: color, fontSize: 9, fontWeight: FontWeight.w900, letterSpacing: 0.5)),
    );
  }
}

// ── Team Logo Circle ──────────────────────────────────────────────────────────

class TeamCircle extends StatelessWidget {
  final String? logoUrl;
  final double size;
  final Color? borderColor;

  const TeamCircle({super.key, this.logoUrl, this.size = 36, this.borderColor});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size, height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: context.col.surface2,
        border: Border.all(
          color: borderColor ?? context.col.border, width: 1),
      ),
      child: ClipOval(
        child: logoUrl != null && logoUrl!.isNotEmpty
            ? Image.network(logoUrl!,
                fit: BoxFit.contain,
                errorBuilder: (_, __, ___) => Icon(
                    Icons.sports_soccer, color: context.col.textMut, size: size * 0.5))
            : Icon(Icons.sports_soccer, color: context.col.textMut, size: size * 0.5),
      ),
    );
  }
}

// ── Section Header ────────────────────────────────────────────────────────────

class SectionHeader extends StatelessWidget {
  final String title;
  final Widget? trailing;
  final EdgeInsetsGeometry? padding;

  const SectionHeader({super.key, required this.title, this.trailing, this.padding});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding ?? const EdgeInsets.fromLTRB(20, 20, 20, 10),
      child: Row(children: [
        Text(title,
          style: TextStyle(
            color: context.col.textPri, fontSize: 15,
            fontWeight: FontWeight.w800, letterSpacing: -0.2)),
        const Spacer(),
        if (trailing != null) trailing!,
      ]),
    );
  }
}

// ── Spotlight Background ──────────────────────────────────────────────────────

class SpotlightBackground extends StatelessWidget {
  final Widget child;
  final Color spotColor;

  const SpotlightBackground({
    super.key, required this.child,
    this.spotColor = const Color(0xFF10B981),
  });

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    return Stack(children: [
      Container(color: context.col.bg),
      Positioned.fill(child: CustomPaint(painter: _DotGridPainter())),
      Positioned(
        top: -size.width * 0.3, left: size.width * 0.15,
        child: Container(
          width: size.width * 0.7, height: size.width * 0.7,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(
              colors: [spotColor.withOpacity(0.14), Colors.transparent],
            ),
          ),
        ),
      ),
      Positioned(
        top: size.height * 0.3, right: -size.width * 0.1,
        child: Container(
          width: size.width * 0.5, height: size.width * 0.5,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(
              colors: [AppTheme.purple.withOpacity(0.08), Colors.transparent],
            ),
          ),
        ),
      ),
      child,
    ]);
  }
}

// ── Fade-in Widget (staggered entrance animation) ─────────────────────────────

class FadeInWidget extends StatefulWidget {
  final Widget child;
  final Duration delay;
  final Duration duration;

  const FadeInWidget({
    super.key,
    required this.child,
    this.delay = Duration.zero,
    this.duration = const Duration(milliseconds: 400),
  });

  @override
  State<FadeInWidget> createState() => _FadeInWidgetState();
}

class _FadeInWidgetState extends State<FadeInWidget>
    with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  late Animation<double> _opacity;
  late Animation<Offset> _slide;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: widget.duration);
    _opacity = Tween<double>(begin: 0, end: 1)
        .animate(CurvedAnimation(parent: _ctrl, curve: Curves.easeOut));
    _slide = Tween<Offset>(begin: const Offset(0, 0.06), end: Offset.zero)
        .animate(CurvedAnimation(parent: _ctrl, curve: Curves.easeOut));

    Future.delayed(widget.delay, () {
      if (mounted) _ctrl.forward();
    });
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, child) => FadeTransition(
        opacity: _opacity,
        child: SlideTransition(position: _slide, child: child),
      ),
      child: widget.child,
    );
  }
}

// ── Score Ticker (infinite horizontal scroll) ─────────────────────────────────

class ScoreTicker extends StatefulWidget {
  final List<Map<String, dynamic>> matches;
  const ScoreTicker({super.key, required this.matches});

  @override
  State<ScoreTicker> createState() => _ScoreTickerState();
}

class _ScoreTickerState extends State<ScoreTicker>
    with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  late ScrollController _scroll;

  @override
  void initState() {
    super.initState();
    _scroll = ScrollController();
    _ctrl = AnimationController(
      vsync: this,
      duration: Duration(seconds: widget.matches.length * 3 + 10),
    )..addListener(_tick)..repeat();
  }

  double _pos = 0;
  void _tick() {
    if (!_scroll.hasClients) return;
    final max = _scroll.position.maxScrollExtent;
    if (max <= 0) return;
    _pos = (_ctrl.value * max * 1.5) % max;
    _scroll.jumpTo(_pos);
  }

  @override
  void dispose() {
    _ctrl.removeListener(_tick);
    _ctrl.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.matches.isEmpty) return const SizedBox.shrink();
    // Duplicate for seamless loop
    final items = [...widget.matches, ...widget.matches];
    return SizedBox(
      height: 40,
      child: ListView.builder(
        controller: _scroll,
        scrollDirection: Axis.horizontal,
        physics: const NeverScrollableScrollPhysics(),
        itemCount: items.length,
        itemBuilder: (_, i) => _TickerItem(match: items[i]),
      ),
    );
  }
}

class _TickerItem extends StatelessWidget {
  final Map<String, dynamic> match;
  const _TickerItem({required this.match});

  @override
  Widget build(BuildContext context) {
    final home = match['teams']?['home'] as Map? ?? {};
    final away = match['teams']?['away'] as Map? ?? {};
    final goals = match['goals'] as Map? ?? {};
    final status = match['fixture']?['status']?['short'] as String? ?? '';
    final isLive = ['1H','HT','2H','ET','P'].contains(status);
    final isDone = ['FT','AET','PEN'].contains(status);
    final elapsed = match['fixture']?['status']?['elapsed'];

    String homeScore = isDone || isLive ? '${goals['home'] ?? 0}' : '-';
    String awayScore = isDone || isLive ? '${goals['away'] ?? 0}' : '-';

    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 6),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: isLive
            ? AppTheme.live.withOpacity(0.08)
            : context.col.surface.withOpacity(0.6),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: isLive ? AppTheme.live.withOpacity(0.3) : context.col.border.withOpacity(0.5),
          width: 0.8,
        ),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (isLive) ...[
          Container(
            width: 5, height: 5,
            decoration: BoxDecoration(
              shape: BoxShape.circle, color: AppTheme.live,
              boxShadow: [BoxShadow(color: AppTheme.live, blurRadius: 3)],
            ),
          ),
          const SizedBox(width: 5),
        ],
        Text(
          home['name']?.toString().split(' ').last ?? 'Home',
          style: TextStyle(
            color: isLive ? context.col.textPri : context.col.textSec,
            fontSize: 11, fontWeight: FontWeight.w600),
        ),
        const SizedBox(width: 6),
        Text('$homeScore - $awayScore',
          style: TextStyle(
            color: isLive ? AppTheme.live : context.col.textPri,
            fontSize: 11, fontWeight: FontWeight.w900),
        ),
        const SizedBox(width: 6),
        Text(
          away['name']?.toString().split(' ').last ?? 'Away',
          style: TextStyle(
            color: isLive ? context.col.textPri : context.col.textSec,
            fontSize: 11, fontWeight: FontWeight.w600),
        ),
        if (isLive && elapsed != null) ...[
          const SizedBox(width: 5),
          Text("$elapsed'",
            style: TextStyle(color: context.col.textMut, fontSize: 9)),
        ],
      ]),
    );
  }
}

// ── Shimmer Loading Widget ────────────────────────────────────────────────────

class ShimmerBox extends StatefulWidget {
  final double width, height;
  final BorderRadius? borderRadius;
  const ShimmerBox({super.key, required this.width, required this.height, this.borderRadius});

  @override
  State<ShimmerBox> createState() => _ShimmerBoxState();
}

class _ShimmerBoxState extends State<ShimmerBox> with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  late Animation<double> _anim;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400))
      ..repeat();
    _anim = Tween<double>(begin: -1.5, end: 2.0)
        .animate(CurvedAnimation(parent: _ctrl, curve: Curves.easeInOut));
  }

  @override
  void dispose() { _ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _anim,
      builder: (_, __) => Container(
        width: widget.width, height: widget.height,
        decoration: BoxDecoration(
          borderRadius: widget.borderRadius ?? BorderRadius.circular(8),
          gradient: LinearGradient(
            begin: Alignment(_anim.value - 1, 0),
            end: Alignment(_anim.value + 1, 0),
            colors: [
              context.col.surface2,
              const Color(0xFF243048),
              context.col.surface2,
            ],
          ),
        ),
      ),
    );
  }
}
