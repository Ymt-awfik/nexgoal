// Manager tools — AI Optimal XI on a 2.5D pitch + rotation planner.
import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../../config/theme.dart';

class LineupTab extends StatelessWidget {
  final Map<String, dynamic>? lineup;   // /manager/lineup/:teamId
  final Map<String, dynamic>? rotation; // /manager/rotation/:teamId
  const LineupTab({super.key, this.lineup, this.rotation});

  num _score(Map p) =>
      ((p['readiness'] ?? 0) as num) * 10 + ((p['aiRating'] ?? 0) as num);

  /// Build a complete 4-3-3 (GK 1, DEF 4, MID 3, FWD 3). Prefer players in
  /// their real position; if a line is short (common for national-team squads
  /// where the feed lacks GK/DEF tags), backfill from the best remaining
  /// players so the pitch always shows a full XI.
  Map<String, List<Map>> _bestXI(List squadRaw) {
    final squad = squadRaw.whereType<Map>().toList()
      ..sort((a, b) => _score(b).compareTo(_score(a)));
    final used = <Object>{};
    final formation = {'GK': 1, 'DEF': 4, 'MID': 3, 'FWD': 3};
    final out = <String, List<Map>>{'GK': [], 'DEF': [], 'MID': [], 'FWD': []};

    // Pass 1: fill from matching positions (already readiness-sorted)
    formation.forEach((pos, n) {
      for (final p in squad) {
        if (out[pos]!.length >= n) break;
        if ((p['position'] ?? '') == pos && used.add(p['playerId'] ?? p)) {
          out[pos]!.add(p);
        }
      }
    });
    // Pass 2: backfill short lines with best remaining players
    formation.forEach((pos, n) {
      for (final p in squad) {
        if (out[pos]!.length >= n) break;
        if (used.add(p['playerId'] ?? p)) out[pos]!.add(p);
      }
    });
    return out;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final squad = (lineup?['squad'] as List?) ?? [];
    if (squad.isEmpty) {
      return Center(
        child: Text('Lineup data unavailable for this squad',
            style: TextStyle(color: c.textMut, fontSize: 13)),
      );
    }
    final xi = _bestXI(squad);

    // Rotation alerts
    final rotSquad = (rotation?['squad'] as List?) ?? [];
    final alerts = rotSquad.whereType<Map>().where((p) {
      final band = p['fatigueBand']?.toString() ?? '';
      final recs = (p['recommendations'] as List?) ?? [];
      return recs.isNotEmpty || band == 'Tired' || band == 'Exhausted';
    }).take(6).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 100),
      children: [
        Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: AppTheme.accent.withOpacity(0.07),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppTheme.accent.withOpacity(0.35)),
          ),
          child: Row(children: [
            Icon(Icons.auto_awesome_rounded, color: AppTheme.accent, size: 18),
            const SizedBox(width: 9),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('AI OPTIMAL XI — 4-3-3',
                    style: TextStyle(color: c.textPri, fontSize: 13.5,
                        fontWeight: FontWeight.w800)),
                Text('Best available by readiness: fitness + form + AI rating',
                    style: TextStyle(color: c.textMut, fontSize: 10.5)),
              ]),
            ),
          ]),
        ),
        const SizedBox(height: 12),

        // The visual pitch
        _OptimalXIPitch(xi: xi),
        const SizedBox(height: 14),

        if (alerts.isNotEmpty) ...[
          Text('ROTATION ALERTS',
              style: TextStyle(color: c.textMut, fontSize: 10.5,
                  fontWeight: FontWeight.w800, letterSpacing: 0.6)),
          const SizedBox(height: 6),
          ...alerts.map((p) {
            final recs = (p['recommendations'] as List?) ?? [];
            final band = p['fatigueBand'] ?? '';
            final msg = recs.isNotEmpty
                ? recs.first.toString()
                : 'High fatigue ($band) - consider resting';
            return Container(
              margin: const EdgeInsets.only(bottom: 7),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: AppTheme.amber.withOpacity(0.07),
                borderRadius: BorderRadius.circular(11),
                border: Border.all(color: AppTheme.amber.withOpacity(0.35)),
              ),
              child: Row(children: [
                const Icon(Icons.warning_amber_rounded,
                    color: AppTheme.amber, size: 16),
                const SizedBox(width: 9),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${p['name'] ?? ''}',
                            style: TextStyle(color: c.textPri, fontSize: 12.5,
                                fontWeight: FontWeight.w700)),
                        Text(msg, style: TextStyle(color: c.textSec, fontSize: 11)),
                      ]),
                ),
              ]),
            );
          }),
        ],
      ],
    );
  }
}

// ── 2.5D pitch laying out the chosen XI by formation line ─────────────────────
class _OptimalXIPitch extends StatelessWidget {
  final Map<String, List<Map>> xi;
  const _OptimalXIPitch({required this.xi});

  @override
  Widget build(BuildContext context) {
    // y per line (1 = own goal at bottom)
    const yFor = {'GK': 0.90, 'DEF': 0.68, 'MID': 0.45, 'FWD': 0.21};

    return Transform(
      alignment: Alignment.center,
      transform: Matrix4.identity()
        ..setEntry(3, 2, 0.0011)
        ..rotateX(0.32),
      child: AspectRatio(
        aspectRatio: 0.74,
        child: LayoutBuilder(builder: (context, box) {
          final w = box.maxWidth, h = box.maxHeight;
          final dots = <Widget>[];
          xi.forEach((line, players) {
            for (var i = 0; i < players.length; i++) {
              final x = (i + 1) / (players.length + 1);
              dots.add(Positioned(
                left: x * w - 33,
                top: yFor[line]! * h - 22,
                width: 66,
                child: _PlayerPin(player: players[i]),
              ));
            }
          });
          return ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: Stack(children: [
              Positioned.fill(child: CustomPaint(painter: _PitchPainter())),
              ...dots,
            ]),
          );
        }),
      ),
    );
  }
}

Color _readinessColor(double r) =>
    r >= 70 ? AppTheme.homeWin : r >= 45 ? AppTheme.amber : AppTheme.error;

class _PlayerPin extends StatelessWidget {
  final Map player;
  const _PlayerPin({required this.player});

  @override
  Widget build(BuildContext context) {
    final readiness = ((player['readiness'] ?? 0) as num).toDouble();
    final color = _readinessColor(readiness);
    final last = (player['name']?.toString() ?? '').split(' ').last;
    final photo = player['photo']?.toString();
    // Counter the 3D tilt so dots + text stay upright and readable.
    return Transform(
      alignment: Alignment.center,
      transform: Matrix4.identity()..rotateX(-0.32),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => showCoachPlayerSheet(context, player),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
            // Player photo in the circle (falls back to the readiness number).
            Container(
              width: 40, height: 40,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: const Color(0xFF0D1B12),
                shape: BoxShape.circle,
                border: Border.all(color: color, width: 2),
                boxShadow: [BoxShadow(color: color.withOpacity(0.5), blurRadius: 8)],
              ),
              child: (photo != null && photo.isNotEmpty)
                  ? CachedNetworkImage(
                      imageUrl: photo, fit: BoxFit.cover,
                      placeholder: (_, __) => _fallback(readiness, color),
                      errorWidget: (_, __, ___) => _fallback(readiness, color))
                  : _fallback(readiness, color),
            ),
            // Readiness badge so the score isn't lost behind the photo.
            Positioned(
              bottom: -5,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 0.5),
                decoration: BoxDecoration(
                  color: color,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xFF0D1B12), width: 1),
                ),
                child: Text(readiness.toStringAsFixed(0),
                    style: const TextStyle(color: Colors.white, fontSize: 8,
                        fontWeight: FontWeight.w900)),
              ),
            ),
          ]),
          const SizedBox(height: 7),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
            decoration: BoxDecoration(
              color: Colors.black.withOpacity(0.55),
              borderRadius: BorderRadius.circular(4),
            ),
            child: Text(last,
                maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 8.5,
                    fontWeight: FontWeight.w700)),
          ),
        ]),
      ),
    );
  }

  Widget _fallback(double readiness, Color color) => Container(
        color: const Color(0xFF0D1B12),
        alignment: Alignment.center,
        child: Text(readiness.toStringAsFixed(0),
            style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w900)),
      );
}

// ── Tap-a-player detail sheet (photo + readiness + AI rating + form) ──────────
String _posName(String? pos) => switch (pos) {
      'GK' => 'Goalkeeper', 'DEF' => 'Defender',
      'MID' => 'Midfielder', 'FWD' => 'Forward',
      _ => pos ?? '—',
    };

void showCoachPlayerSheet(BuildContext context, Map p) {
  final c = context.col;
  final readiness = ((p['readiness'] ?? 0) as num).toDouble();
  final rColor = _readinessColor(readiness);
  final photo = p['photo']?.toString();
  final ai = p['aiRating'];
  final form = (p['recentForm']?.toString() ?? '');

  Widget stat(String label, String value, Color color) => Expanded(
        child: Column(children: [
          Text(value, style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w900)),
          const SizedBox(height: 2),
          Text(label, textAlign: TextAlign.center,
              style: TextStyle(color: c.textMut, fontSize: 10)),
        ]),
      );

  showModalBottomSheet(
    context: context,
    backgroundColor: c.surface,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (_) => Padding(
      padding: const EdgeInsets.fromLTRB(22, 12, 22, 28),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(
          color: c.border, borderRadius: BorderRadius.circular(2)))),
        const SizedBox(height: 18),
        Row(children: [
          Container(
            width: 64, height: 64,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              shape: BoxShape.circle, color: c.surface2,
              border: Border.all(color: rColor, width: 2),
            ),
            child: (photo != null && photo.isNotEmpty)
                ? CachedNetworkImage(imageUrl: photo, fit: BoxFit.cover,
                    errorWidget: (_, __, ___) => Icon(Icons.person, color: c.textMut))
                : Icon(Icons.person, color: c.textMut),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p['name']?.toString() ?? '',
                  style: TextStyle(color: c.textPri, fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              Text([
                _posName(p['position']?.toString()),
                if (p['age'] != null) 'Age ${p['age']}',
              ].join('  ·  '), style: TextStyle(color: c.textSec, fontSize: 13)),
            ]),
          ),
        ]),
        const SizedBox(height: 18),
        // Readiness bar
        Row(children: [
          Text('Readiness', style: TextStyle(color: c.textSec, fontSize: 12)),
          const Spacer(),
          Text('${readiness.toStringAsFixed(0)}%',
              style: TextStyle(color: rColor, fontSize: 13, fontWeight: FontWeight.w800)),
        ]),
        const SizedBox(height: 6),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: LinearProgressIndicator(
            value: (readiness / 100).clamp(0.0, 1.0),
            minHeight: 7,
            backgroundColor: c.surface2,
            valueColor: AlwaysStoppedAnimation(rColor),
          ),
        ),
        const SizedBox(height: 18),
        Row(children: [
          stat('AI Rating', ai != null ? (ai as num).toStringAsFixed(1) : '—', AppTheme.accent),
          stat('Goals', '${p['goals'] ?? 0}', c.textPri),
          stat('Assists', '${p['assists'] ?? 0}', c.textPri),
          stat('Apps', '${p['appearances'] ?? 0}', c.textPri),
        ]),
        if (form.isNotEmpty) ...[
          const SizedBox(height: 18),
          Text('RECENT FORM', style: TextStyle(color: c.textMut, fontSize: 10,
              fontWeight: FontWeight.w800, letterSpacing: 0.6)),
          const SizedBox(height: 8),
          Row(children: form.split('').map((f) {
            final col = switch (f) {
              'W' => AppTheme.homeWin, 'G' => AppTheme.accent,
              'P' => AppTheme.error, _ => c.textMut,
            };
            return Container(
              margin: const EdgeInsets.only(right: 6),
              width: 24, height: 24, alignment: Alignment.center,
              decoration: BoxDecoration(
                color: col.withOpacity(0.18), borderRadius: BorderRadius.circular(6),
                border: Border.all(color: col.withOpacity(0.5)),
              ),
              child: Text(f, style: TextStyle(color: col, fontSize: 11, fontWeight: FontWeight.w900)),
            );
          }).toList()),
        ],
      ]),
    ),
  );
}

class _PitchPainter extends CustomPainter {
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
    canvas.drawRect(Rect.fromLTWH(w * 0.22, 2, w * 0.56, h * 0.12), line);
    canvas.drawRect(Rect.fromLTWH(w * 0.22, h - 2 - h * 0.12, w * 0.56, h * 0.12), line);
    canvas.drawCircle(Offset(w / 2, h * 0.5), 2.5, Paint()..color = line.color);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}
