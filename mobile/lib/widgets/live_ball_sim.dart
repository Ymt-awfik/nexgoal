// Live ball simulation — animated 2.5D pitch where the ball travels between
// numbered player dots in (pseudo) real time. Pass-by-pass data does not exist
// in any affordable feed, so — like the big betting-site trackers — the passing
// is SYNTHESIZED from real live data: actual lineups give the players, live
// possession/momentum (refreshed every 30s from real stats) decides who keeps
// the ball and which way play flows.
import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../config/theme.dart';

class LiveBallSim extends StatefulWidget {
  final Map homeLineup, awayLineup; // raw API-Football lineups
  final double momentum;            // 0..1 — 1 = home fully dominant
  final String homeName, awayName;
  const LiveBallSim({
    super.key,
    required this.homeLineup,
    required this.awayLineup,
    required this.momentum,
    required this.homeName,
    required this.awayName,
  });

  @override
  State<LiveBallSim> createState() => _LiveBallSimState();
}

class _SimDot {
  final double x, y;
  final String number;
  const _SimDot(this.x, this.y, this.number);
}

class _LiveBallSimState extends State<LiveBallSim> {
  final _rng = math.Random();
  Timer? _tick;
  late List<_SimDot> _home, _away;
  bool _homeHasBall = true;
  Offset _ball = const Offset(0.5, 0.5);
  String _holderNum = '';
  bool _holderHome = true;

  @override
  void initState() {
    super.initState();
    _home = _extract(widget.homeLineup, homeSide: true);
    _away = _extract(widget.awayLineup, homeSide: false);
    _homeHasBall = widget.momentum >= 0.5;
    _passBall();
    _tick = Timer.periodic(const Duration(milliseconds: 2100), (_) => _passBall());
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  /// Player dot positions from the formation grid ("row:col").
  List<_SimDot> _extract(Map lineup, {required bool homeSide}) {
    final list = (lineup['startXI'] as List?) ?? [];
    final rows = <int, List<Map>>{};
    for (final e in list) {
      final p = (e is Map ? e['player'] : null) as Map?;
      if (p == null) continue;
      final g = (p['grid'] ?? '1:1').toString().split(':');
      rows.putIfAbsent(int.tryParse(g[0]) ?? 1, () => []).add(p);
    }
    final maxRow = rows.keys.isEmpty ? 1 : rows.keys.reduce(math.max);
    final out = <_SimDot>[];
    rows.forEach((r, players) {
      players.sort((a, b) =>
          (int.tryParse((a['grid'] ?? '1:1').toString().split(':').last) ?? 1)
              .compareTo(
                  int.tryParse((b['grid'] ?? '1:1').toString().split(':').last) ?? 1));
      for (var i = 0; i < players.length; i++) {
        final x = (i + 1) / (players.length + 1);
        final depth = 0.07 + 0.40 * ((r - 1) / math.max(1, maxRow - 1)) * 0.92;
        out.add(_SimDot(homeSide ? x : 1 - x, homeSide ? 1 - depth : depth,
            (players[i]['number'] ?? '').toString()));
      }
    });
    return out;
  }

  void _passBall() {
    if (!mounted || _home.isEmpty || _away.isEmpty) return;
    // Possession: the dominant side keeps the ball more often. Driven by the
    // REAL momentum value, which refreshes from live stats every 30s.
    final keepProb = _homeHasBall
        ? 0.50 + (widget.momentum - 0.5) * 0.8
        : 0.50 - (widget.momentum - 0.5) * 0.8;
    if (_rng.nextDouble() > keepProb.clamp(0.25, 0.92)) {
      _homeHasBall = !_homeHasBall;
    }

    final dots = _homeHasBall ? _home : _away;
    // Bias passes toward the opponent goal (home attacks upward).
    final sorted = [...dots]
      ..sort((a, b) => _homeHasBall ? a.y.compareTo(b.y) : b.y.compareTo(a.y));
    final pool = _rng.nextDouble() < 0.65 ? sorted.take(6).toList() : sorted;
    final target = pool[_rng.nextInt(pool.length)];

    setState(() {
      _ball = Offset(
        (target.x + (_rng.nextDouble() - 0.5) * 0.04).clamp(0.03, 0.97),
        (target.y + (_rng.nextDouble() - 0.5) * 0.03).clamp(0.03, 0.97),
      );
      _holderNum = target.number;
      _holderHome = _homeHasBall;
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppTheme.live.withOpacity(0.35)),
      ),
      child: Column(children: [
        Row(children: [
          Container(width: 7, height: 7,
              decoration:
                  const BoxDecoration(color: AppTheme.live, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Text('LIVE MATCH VIEW',
              style: TextStyle(color: c.textSec, fontSize: 11,
                  fontWeight: FontWeight.w800, letterSpacing: 0.6)),
          const Spacer(),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 300),
            child: Container(
              key: ValueKey('$_holderHome$_holderNum'),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: (_holderHome ? AppTheme.accent : AppTheme.awayWin)
                    .withOpacity(0.14),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                '#$_holderNum · ${_holderHome ? widget.homeName : widget.awayName}',
                style: TextStyle(
                    color: _holderHome ? AppTheme.accent : AppTheme.awayWin,
                    fontSize: 10.5, fontWeight: FontWeight.w800),
              ),
            ),
          ),
        ]),
        const SizedBox(height: 10),

        // 2.5D pitch with player dots + travelling ball
        Transform(
          alignment: Alignment.center,
          transform: Matrix4.identity()
            ..setEntry(3, 2, 0.0012)
            ..rotateX(0.30),
          child: AspectRatio(
            aspectRatio: 0.78,
            child: LayoutBuilder(builder: (context, box) {
              final w = box.maxWidth, h = box.maxHeight;
              return ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Stack(children: [
                  Positioned.fill(child: CustomPaint(painter: _SimPitchPainter())),
                  for (final d in _home) _dot(d, w, h, AppTheme.accent),
                  for (final d in _away) _dot(d, w, h, AppTheme.awayWin),
                  // The ball — animates between players
                  AnimatedPositioned(
                    duration: const Duration(milliseconds: 850),
                    curve: Curves.easeInOutCubic,
                    left: _ball.dx * w - 9,
                    top: _ball.dy * h - 9,
                    child: Container(
                      width: 18, height: 18,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                              color: Colors.black.withOpacity(0.6),
                              blurRadius: 6, offset: const Offset(0, 2)),
                        ],
                      ),
                      child: const Text('⚽', style: TextStyle(fontSize: 11)),
                    ),
                  ),
                ]),
              );
            }),
          ),
        ),
        const SizedBox(height: 8),
        Row(children: [
          _teamKey(AppTheme.accent, widget.homeName, c),
          const Spacer(),
          Text('simulated from live possession & events',
              style: TextStyle(color: c.textMut, fontSize: 8.5,
                  fontStyle: FontStyle.italic)),
          const Spacer(),
          _teamKey(AppTheme.awayWin, widget.awayName, c),
        ]),
      ]),
    );
  }

  Widget _dot(_SimDot d, double w, double h, Color color) => Positioned(
        left: d.x * w - 11,
        top: d.y * h - 11,
        child: Container(
          width: 22, height: 22,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: const Color(0xFF0D1B12),
            shape: BoxShape.circle,
            border: Border.all(color: color, width: 1.4),
          ),
          child: Text(d.number,
              style: TextStyle(color: color, fontSize: 9, fontWeight: FontWeight.w900)),
        ),
      );

  Widget _teamKey(Color color, String name, AppColors c) =>
      Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 8, height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
        const SizedBox(width: 4),
        SizedBox(
          width: 90,
          child: Text(name,
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: TextStyle(color: c.textSec, fontSize: 10,
                  fontWeight: FontWeight.w700)),
        ),
      ]);
}

class _SimPitchPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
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
    canvas.drawRect(Rect.fromLTWH(2, 2, w - 4, h - 4), line);
    canvas.drawLine(Offset(2, h / 2), Offset(w - 2, h / 2), line);
    canvas.drawCircle(Offset(w / 2, h / 2), w * 0.13, line);
    canvas.drawRect(Rect.fromLTWH(w * 0.22, 2, w * 0.56, h * 0.13), line);
    canvas.drawRect(Rect.fromLTWH(w * 0.22, h - 2 - h * 0.13, w * 0.56, h * 0.13), line);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}
