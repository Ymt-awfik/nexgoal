import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:go_router/go_router.dart';
import '../config/theme.dart';

class AiPickCard extends StatelessWidget {
  final Map<String, dynamic> pick;
  const AiPickCard({super.key, required this.pick});

  @override
  Widget build(BuildContext context) {
    final home   = pick['teams']?['home'] ?? {};
    final away   = pick['teams']?['away'] ?? {};
    final pred   = pick['prediction'] ?? {};
    final fixture= pick['fixture'] ?? {};
    final winner = pred['winner'] ?? '';
    final conf   = (pred['confidence'] ?? 0.0) as num;
    final pHome  = (pred['home_prob'] ?? 0.0) as num;
    final pDraw  = (pred['draw_prob'] ?? 0.0) as num;
    final pAway  = (pred['away_prob'] ?? 0.0) as num;

    Color chipColor;
    String chipLabel;
    if (winner == 'home') { chipLabel = '1'; chipColor = AppTheme.primary; }
    else if (winner == 'draw') { chipLabel = 'X'; chipColor = AppTheme.amber; }
    else if (winner == 'away') { chipLabel = '2'; chipColor = AppTheme.purple; }
    else { chipLabel = '?'; chipColor = AppTheme.textMut; }

    return GestureDetector(
      onTap: () => context.push('/match/${fixture['id']}', extra: pick),
      child: Container(
        width: 200,
        margin: const EdgeInsets.only(right: 12),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: context.col.border, width: 0.8),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Teams row
            Row(children: [
              _Logo(url: home['logo']?.toString(), size: 22),
              const SizedBox(width: 6),
              Expanded(child: Text(home['name'] ?? '',
                style: TextStyle(color: context.col.textPri, fontSize: 12, fontWeight: FontWeight.w600),
                maxLines: 1, overflow: TextOverflow.ellipsis)),
            ]),
            const SizedBox(height: 6),
            Row(children: [
              _Logo(url: away['logo']?.toString(), size: 22),
              const SizedBox(width: 6),
              Expanded(child: Text(away['name'] ?? '',
                style: TextStyle(color: context.col.textSec, fontSize: 12),
                maxLines: 1, overflow: TextOverflow.ellipsis)),
            ]),

            const Spacer(),

            // Prob bars
            _MiniBar(value: pHome.toDouble(), color: AppTheme.primary),
            const SizedBox(height: 3),
            _MiniBar(value: pDraw.toDouble(), color: AppTheme.amber),
            const SizedBox(height: 3),
            _MiniBar(value: pAway.toDouble(), color: AppTheme.purple),

            const SizedBox(height: 10),

            // Chip
            Row(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: chipColor.withOpacity(0.15),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: chipColor.withOpacity(0.4)),
                ),
                child: Text(chipLabel,
                  style: TextStyle(color: chipColor, fontSize: 13, fontWeight: FontWeight.w900)),
              ),
              const Spacer(),
              Text('${(conf * 100).round()}%',
                style: TextStyle(color: context.col.textSec, fontSize: 11, fontWeight: FontWeight.w600)),
            ]),
          ],
        ),
      ),
    );
  }
}

class _MiniBar extends StatelessWidget {
  final double value;
  final Color color;
  const _MiniBar({required this.value, required this.color});

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(3),
    child: LinearProgressIndicator(
      value: value,
      backgroundColor: context.col.surface2,
      valueColor: AlwaysStoppedAnimation(color),
      minHeight: 4,
    ),
  );
}

class _Logo extends StatelessWidget {
  final String? url;
  final double size;
  const _Logo({this.url, required this.size});

  @override
  Widget build(BuildContext context) {
    if (url == null || url!.isEmpty) {
      return SizedBox(width: size, height: size,
        child: Icon(Icons.sports_soccer, color: context.col.textMut, size: size * 0.7));
    }
    return CachedNetworkImage(
      imageUrl: url!, width: size, height: size, fit: BoxFit.contain,
      errorWidget: (_, __, ___) => SizedBox(width: size, height: size,
        child: Icon(Icons.sports_soccer, color: context.col.textMut, size: size * 0.7)),
    );
  }
}
