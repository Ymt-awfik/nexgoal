// Visual flair widgets for match detail: the semicircular AI confidence gauge
// and the interactive 2.5D formation pitch. Used by the Aurora skin (and safe
// anywhere — all colors come from the active theme/skin tokens).
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../config/theme.dart';

// API-Football headshot URL for a player id (used in lineup chips + sheet).
String? _playerPhoto(dynamic id) =>
    id == null ? null : 'https://media.api-sports.io/football/players/$id.png';

// ─────────────────────────────────────────────────────────────────────────────
// Confidence gauge — semicircular "speedometer" with an animated needle.
// ─────────────────────────────────────────────────────────────────────────────

class ConfidenceGauge extends StatelessWidget {
  final double confidence; // 0..1
  final String tierLabel;  // High / Lean / Toss-up
  const ConfidenceGauge({super.key, required this.confidence, required this.tierLabel});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: confidence.clamp(0.0, 1.0)),
      duration: const Duration(milliseconds: 1100),
      curve: Curves.easeOutCubic,
      builder: (_, v, __) => Column(children: [
        SizedBox(
          width: 220, height: 120,
          child: CustomPaint(painter: _GaugePainter(value: v, track: c.surface2)),
        ),
        const SizedBox(height: 4),
        Text('${(v * 100).round()}%',
            style: TextStyle(color: c.textPri, fontSize: 26, fontWeight: FontWeight.w900, height: 1)),
        const SizedBox(height: 2),
        Text('$tierLabel Confidence',
            style: TextStyle(color: c.textSec, fontSize: 12, fontWeight: FontWeight.w600)),
      ]),
    );
  }
}

class _GaugePainter extends CustomPainter {
  final double value;
  final Color track;
  _GaugePainter({required this.value, required this.track});

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height - 6);
    final radius = math.min(size.width / 2, size.height) - 10;
    const start = math.pi, sweep = math.pi;
    final stroke = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 14
      ..strokeCap = StrokeCap.round;

    // Track
    stroke.color = track;
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius), start, sweep, false, stroke);

    // Colored value arc: low (orange) → mid (grey/amber) → high (neon green)
    stroke.shader = SweepGradient(
      startAngle: start, endAngle: start + sweep,
      colors: [AppTheme.awayWin, AppTheme.drawClr, AppTheme.homeWin],
      transform: const GradientRotation(0),
    ).createShader(Rect.fromCircle(center: center, radius: radius));
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius),
        start, sweep * value, false, stroke);

    // Ticks
    final tick = Paint()..color = track..strokeWidth = 2;
    for (var i = 0; i <= 10; i++) {
      final a = start + sweep * i / 10;
      final p1 = center + Offset(math.cos(a), math.sin(a)) * (radius - 16);
      final p2 = center + Offset(math.cos(a), math.sin(a)) * (radius - 22);
      canvas.drawLine(p1, p2, tick);
    }

    // Needle
    final angle = start + sweep * value;
    final needleEnd = center + Offset(math.cos(angle), math.sin(angle)) * (radius - 26);
    final needle = Paint()
      ..color = AppTheme.accent
      ..strokeWidth = 3.5
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(center, needleEnd, needle);
    canvas.drawCircle(center, 7, Paint()..color = AppTheme.accent);
    canvas.drawCircle(center, 3, Paint()..color = Colors.black);
  }

  @override
  bool shouldRepaint(_GaugePainter old) => old.value != value;
}

// ─────────────────────────────────────────────────────────────────────────────
// Formation pitch — both teams on one vertical pitch with a 2.5D perspective
// tilt. Players positioned from API-Football `grid` ("row:col"). Tap a chip
// for player details. Subs shown on a bench strip below.
// ─────────────────────────────────────────────────────────────────────────────

class FormationPitch extends StatelessWidget {
  final Map homeLineup, awayLineup; // raw API-Football lineup objects
  const FormationPitch({super.key, required this.homeLineup, required this.awayLineup});

  List<_Chip> _chips(Map lineup, {required bool homeSide}) {
    final list = (lineup['startXI'] as List?) ?? [];
    // Group players by grid row
    final rows = <int, List<Map>>{};
    for (final e in list) {
      final p = (e is Map ? e['player'] : null) as Map?;
      if (p == null) continue;
      final g = (p['grid'] ?? '1:1').toString().split(':');
      final r = int.tryParse(g[0]) ?? 1;
      rows.putIfAbsent(r, () => []).add(p);
    }
    final maxRow = rows.keys.isEmpty ? 1 : rows.keys.reduce(math.max);
    final out = <_Chip>[];
    rows.forEach((r, players) {
      players.sort((a, b) {
        int col(Map p) => int.tryParse((p['grid'] ?? '1:1').toString().split(':').last) ?? 1;
        return col(a).compareTo(col(b));
      });
      for (var i = 0; i < players.length; i++) {
        final x = (i + 1) / (players.length + 1);
        // Row 1 = GK at the team's own end; rows advance toward midfield.
        final depth = 0.06 + 0.40 * ((r - 1) / math.max(1, maxRow - 1)) * 0.95;
        final y = homeSide ? 1 - depth : depth;
        out.add(_Chip(player: players[i], x: homeSide ? x : 1 - x, y: y, home: homeSide));
      }
    });
    return out;
  }

  void _showPlayer(BuildContext context, Map p, bool home, Map lineup) {
    final c = context.col;
    final teamName = lineup['team']?['name']?.toString() ?? '';
    showModalBottomSheet(
      context: context,
      backgroundColor: c.surface,
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 28),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Builder(builder: (_) {
            final accent = home ? AppTheme.accent : AppTheme.awayWin;
            final photo = _playerPhoto(p['id']);
            final numAvatar = CircleAvatar(
              radius: 32,
              backgroundColor: accent.withOpacity(0.18),
              child: Text('${p['number'] ?? '–'}',
                  style: TextStyle(color: accent, fontSize: 20, fontWeight: FontWeight.w900)),
            );
            if (photo == null) return numAvatar;
            return Container(
              width: 64, height: 64,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: accent, width: 2),
              ),
              child: CachedNetworkImage(imageUrl: photo, fit: BoxFit.cover,
                  placeholder: (_, __) => numAvatar,
                  errorWidget: (_, __, ___) => numAvatar),
            );
          }),
          const SizedBox(height: 10),
          Text(p['name']?.toString() ?? '',
              style: TextStyle(color: c.textPri, fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text('$teamName  ·  ${_posName(p['pos']?.toString())}',
              style: TextStyle(color: c.textSec, fontSize: 13)),
        ]),
      ),
    );
  }

  static String _posName(String? pos) => switch (pos) {
        'G' => 'Goalkeeper', 'D' => 'Defender', 'M' => 'Midfielder', 'F' => 'Forward',
        _ => pos ?? '',
      };

  @override
  Widget build(BuildContext context) {
    final chips = [
      ..._chips(homeLineup, homeSide: true),
      ..._chips(awayLineup, homeSide: false),
    ];

    return Column(children: [
      // 2.5D tilt
      Transform(
        alignment: Alignment.center,
        transform: Matrix4.identity()
          ..setEntry(3, 2, 0.0012)
          ..rotateX(0.28),
        child: AspectRatio(
          aspectRatio: 0.72,
          child: LayoutBuilder(builder: (context, box) {
            return Stack(clipBehavior: Clip.none, children: [
              Positioned.fill(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: CustomPaint(painter: _PitchPainter()),
                ),
              ),
              for (final ch in chips)
                Positioned(
                  left: ch.x * box.maxWidth - 24,
                  top: ch.y * box.maxHeight - 24,
                  width: 48, height: 54,
                  child: GestureDetector(
                    onTap: () => _showPlayer(context, ch.player, ch.home,
                        ch.home ? homeLineup : awayLineup),
                    child: _PlayerChip(player: ch.player, home: ch.home),
                  ),
                ),
            ]);
          }),
        ),
      ),
      const SizedBox(height: 14),
      _Bench(lineup: homeLineup, home: true),
      const SizedBox(height: 8),
      _Bench(lineup: awayLineup, home: false),
    ]);
  }
}

class _Chip {
  final Map player;
  final double x, y;
  final bool home;
  _Chip({required this.player, required this.x, required this.y, required this.home});
}

class _PlayerChip extends StatelessWidget {
  final Map player;
  final bool home;
  const _PlayerChip({required this.player, required this.home});

  @override
  Widget build(BuildContext context) {
    final color = home ? AppTheme.accent : AppTheme.awayWin;
    final last = (player['name']?.toString() ?? '').split(' ').last;
    final photo = _playerPhoto(player['id']);
    Widget numberFallback() => Container(
          color: const Color(0xFF0D1B12),
          alignment: Alignment.center,
          child: Text('${player['number'] ?? ''}',
              style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w900)),
        );
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        width: 32, height: 32,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: const Color(0xFF0D1B12),
          border: Border.all(color: color, width: 1.6),
          boxShadow: [BoxShadow(color: color.withOpacity(0.45), blurRadius: 8)],
        ),
        alignment: Alignment.center,
        child: photo == null
            ? numberFallback()
            : CachedNetworkImage(imageUrl: photo, fit: BoxFit.cover,
                placeholder: (_, __) => numberFallback(),
                errorWidget: (_, __, ___) => numberFallback()),
      ),
      const SizedBox(height: 2),
      Text(last,
          maxLines: 1, overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: Colors.white, fontSize: 8.5,
              fontWeight: FontWeight.w700, shadows: [Shadow(blurRadius: 3, color: Colors.black)])),
    ]);
  }
}

class _Bench extends StatelessWidget {
  final Map lineup;
  final bool home;
  const _Bench({required this.lineup, required this.home});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final subs = (lineup['substitutes'] as List?) ?? [];
    if (subs.isEmpty) return const SizedBox.shrink();
    final color = home ? AppTheme.accent : AppTheme.awayWin;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: c.border),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${lineup['team']?['name'] ?? ''} — bench',
            style: TextStyle(color: c.textMut, fontSize: 10, fontWeight: FontWeight.w700,
                letterSpacing: 0.4)),
        const SizedBox(height: 6),
        SizedBox(
          height: 30,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: subs.length,
            separatorBuilder: (_, __) => const SizedBox(width: 6),
            itemBuilder: (_, i) {
              final p = (subs[i] is Map ? subs[i]['player'] : null) as Map? ?? {};
              return Container(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: color.withOpacity(0.08),
                  borderRadius: BorderRadius.circular(15),
                  border: Border.all(color: color.withOpacity(0.25)),
                ),
                child: Text('${p['number'] ?? ''}  ${p['name'] ?? ''}',
                    style: TextStyle(color: c.textSec, fontSize: 10.5, fontWeight: FontWeight.w600)),
              );
            },
          ),
        ),
      ]),
    );
  }
}

class _PitchPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    // Grass: alternating dark-green horizontal bands
    const bands = 10;
    for (var i = 0; i < bands; i++) {
      canvas.drawRect(
        Rect.fromLTWH(0, size.height * i / bands, size.width, size.height / bands),
        Paint()..color = i.isEven ? const Color(0xFF0E3B22) : const Color(0xFF11472A),
      );
    }
    final line = Paint()
      ..color = Colors.white.withOpacity(0.30)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4;

    final w = size.width, h = size.height;
    canvas.drawRect(Rect.fromLTWH(2, 2, w - 4, h - 4), line);                  // border
    canvas.drawLine(Offset(2, h / 2), Offset(w - 2, h / 2), line);             // halfway
    canvas.drawCircle(Offset(w / 2, h / 2), w * 0.13, line);                    // centre circle
    canvas.drawCircle(Offset(w / 2, h / 2), 2.5, Paint()..color = line.color); // centre spot
    // Penalty boxes
    canvas.drawRect(Rect.fromLTWH(w * 0.22, 2, w * 0.56, h * 0.13), line);
    canvas.drawRect(Rect.fromLTWH(w * 0.36, 2, w * 0.28, h * 0.055), line);
    canvas.drawRect(Rect.fromLTWH(w * 0.22, h - 2 - h * 0.13, w * 0.56, h * 0.13), line);
    canvas.drawRect(Rect.fromLTWH(w * 0.36, h - 2 - h * 0.055, w * 0.28, h * 0.055), line);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live momentum bar — "where is the ball?" Real-time pressure indicator built
// from possession + 30-second shot/corner deltas. The ball drifts toward the
// side that is dominating; the bar fills with their colour.
// ─────────────────────────────────────────────────────────────────────────────

class LiveMomentumBar extends StatelessWidget {
  final double momentum; // 0..1 — 1 = home fully dominant
  final String homeName, awayName;
  const LiveMomentumBar({
    super.key,
    required this.momentum,
    required this.homeName,
    required this.awayName,
  });

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final homeDominant = momentum >= 0.5;
    final strength = ((momentum - 0.5).abs() * 2 * 100).round(); // 0-100

    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppTheme.live.withOpacity(0.35)),
        boxShadow: [BoxShadow(color: AppTheme.live.withOpacity(0.08), blurRadius: 12)],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(width: 7, height: 7,
              decoration: const BoxDecoration(color: AppTheme.live, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Text('LIVE PRESSURE', style: TextStyle(color: c.textSec, fontSize: 11,
              fontWeight: FontWeight.w800, letterSpacing: 0.6)),
          const Spacer(),
          Text(
            strength < 12
                ? 'Even battle'
                : '${homeDominant ? homeName : awayName} pushing',
            style: TextStyle(color: AppTheme.accent, fontSize: 11, fontWeight: FontWeight.w700),
          ),
        ]),
        const SizedBox(height: 12),

        // The pitch bar
        ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: SizedBox(
            height: 38,
            child: Stack(children: [
              // Pitch background with halfway line
              Row(children: [
                Expanded(child: Container(color: const Color(0xFF11472A))),
                Container(width: 1.5, color: Colors.white.withOpacity(0.35)),
                Expanded(child: Container(color: const Color(0xFF0E3B22))),
              ]),
              // Pressure fill flowing from the dominant side
              AnimatedAlign(
                duration: const Duration(milliseconds: 900),
                curve: Curves.easeInOut,
                alignment: Alignment(homeDominant ? -1 : 1, 0),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 900),
                  width: 30 + 250 * (momentum - 0.5).abs() * 2,
                  height: 38,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: homeDominant ? Alignment.centerLeft : Alignment.centerRight,
                      end: homeDominant ? Alignment.centerRight : Alignment.centerLeft,
                      colors: [
                        AppTheme.accent.withOpacity(0.45),
                        AppTheme.accent.withOpacity(0.0),
                      ],
                    ),
                  ),
                ),
              ),
              // The ball — drifts to where the action is
              AnimatedAlign(
                duration: const Duration(milliseconds: 900),
                curve: Curves.easeInOut,
                alignment: Alignment((momentum * 2 - 1), 0),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 4),
                  child: Text('⚽', style: TextStyle(fontSize: 20)),
                ),
              ),
            ]),
          ),
        ),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(child: Text(homeName,
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: TextStyle(color: c.textPri, fontSize: 11, fontWeight: FontWeight.w700))),
          Text('updates every 30s',
              style: TextStyle(color: c.textMut, fontSize: 9)),
          Expanded(child: Text(awayName, textAlign: TextAlign.right,
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: TextStyle(color: c.textPri, fontSize: 11, fontWeight: FontWeight.w700))),
        ]),
      ]),
    );
  }
}
