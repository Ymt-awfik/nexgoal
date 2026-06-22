import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../config/theme.dart';
import 'visual_components.dart';

const _leagueColors = {
  39:  Color(0xFF3D195B), // Premier League
  140: Color(0xFFFF6900), // La Liga
  78:  Color(0xFFD3010C), // Bundesliga
  135: Color(0xFF024494), // Serie A
  61:  Color(0xFF062E63), // Ligue 1
  2:   Color(0xFF1A478A), // UCL
  3:   Color(0xFFC25E00), // UEL
  40:  Color(0xFF1E40AF), // Championship
  88:  Color(0xFFFF6900), // Eredivisie
  94:  Color(0xFF1B5E20), // Primeira Liga
  144: Color(0xFFB71C1C), // Belgian Pro League
  179: Color(0xFF003876), // Scottish Premiership
  203: Color(0xFFC8102E), // Süper Lig
  197: Color(0xFF1565C0), // Super League Greece
  1:   Color(0xFFC9A84C), // World Cup
  9:   Color(0xFF003DA5), // Copa America
};

Color _leagueColor(int? id) => _leagueColors[id] ?? AppTheme.primary;

class MatchCard extends StatelessWidget {
  final Map<String, dynamic> match;
  const MatchCard({super.key, required this.match});

  @override
  Widget build(BuildContext context) {
    final home    = match['teams']?['home']    as Map? ?? {};
    final away    = match['teams']?['away']    as Map? ?? {};
    final goals   = match['goals']             as Map? ?? {};
    final fixture = match['fixture']           as Map? ?? {};
    final league  = match['league']            as Map? ?? {};
    final pred    = match['prediction']        as Map?;

    final status   = fixture['status']?['short']   as String? ?? '';
    final elapsed  = fixture['status']?['elapsed'];
    final isLive   = ['1H','HT','2H','ET','P'].contains(status);
    final isDone   = ['FT','AET','PEN'].contains(status);
    final leagueId = league['id'] as int?;
    final accent   = _leagueColor(leagueId);

    String timeLabel;
    if (isLive) {
      timeLabel = elapsed != null ? "$elapsed'" : '•';
    } else if (isDone) {
      timeLabel = 'FT';
    } else {
      final dt = fixture['date'] as String?;
      if (dt != null) {
        try {
          final p = DateTime.parse(dt).toLocal();
          timeLabel = '${p.hour.toString().padLeft(2,'0')}:${p.minute.toString().padLeft(2,'0')}';
        } catch (_) { timeLabel = '--:--'; }
      } else { timeLabel = '--:--'; }
    }

    return GestureDetector(
      onTap: () {
        final id = fixture['id'];
        if (id != null) context.push('/match/$id', extra: match);
      },
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
        decoration: BoxDecoration(
          color: isLive
              ? context.col.surface
              : context.col.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isLive
                ? AppTheme.live.withOpacity(0.25)
                : context.col.border.withOpacity(0.7),
            width: isLive ? 1.0 : 0.8,
          ),
          boxShadow: isLive
              ? [
                  BoxShadow(color: AppTheme.live.withOpacity(0.08), blurRadius: 20),
                  BoxShadow(color: Colors.black.withOpacity(0.3), blurRadius: 12, offset: const Offset(0,4)),
                ]
              : [
                  BoxShadow(color: Colors.black.withOpacity(0.2), blurRadius: 8, offset: const Offset(0,2)),
                ],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Left accent bar (league color)
                Container(
                  width: 3,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [accent, accent.withOpacity(0.3)],
                    ),
                  ),
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // League row
                        Row(children: [
                          _SmallLogo(url: league['logo']?.toString()),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              '${league['name'] ?? ''}  •  ${league['country'] ?? ''}',
                              style: TextStyle(
                                color: context.col.textMut, fontSize: 10,
                                fontWeight: FontWeight.w500, letterSpacing: 0.2),
                              maxLines: 1, overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          if (isLive) LiveBadge(elapsed: elapsed?.toString()),
                        ]),

                        const SizedBox(height: 12),

                        // Teams + score row
                        Row(children: [
                          Expanded(child: _TeamCol(
                            logo: home['logo']?.toString(),
                            name: home['name']?.toString() ?? '',
                            isWinner: (isDone || isLive)
                                ? (goals['home'] ?? 0) > (goals['away'] ?? 0)
                                : false,
                          )),

                          // Score / time
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                            child: Column(mainAxisSize: MainAxisSize.min, children: [
                              if (isDone || isLive) ...[
                                _ScoreDisplay(
                                  homeGoals: goals['home'],
                                  awayGoals: goals['away'],
                                  isLive: isLive,
                                ),
                                const SizedBox(height: 4),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: isDone
                                        ? context.col.surface2
                                        : AppTheme.live.withOpacity(0.15),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    isLive ? "$elapsed'" : 'FT',
                                    style: TextStyle(
                                      color: isLive ? AppTheme.live : context.col.textMut,
                                      fontSize: 9, fontWeight: FontWeight.w800,
                                      letterSpacing: 0.3),
                                  ),
                                ),
                              ] else ...[
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                  decoration: BoxDecoration(
                                    color: context.col.surface2,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(timeLabel,
                                    style: TextStyle(
                                      color: context.col.textPri, fontSize: 14,
                                      fontWeight: FontWeight.w800)),
                                ),
                                const SizedBox(height: 4),
                                Text('KO', style: TextStyle(
                                  color: context.col.textMut, fontSize: 9)),
                              ],
                            ]),
                          ),

                          Expanded(child: _TeamCol(
                            logo: away['logo']?.toString(),
                            name: away['name']?.toString() ?? '',
                            isWinner: (isDone || isLive)
                                ? (goals['away'] ?? 0) > (goals['home'] ?? 0)
                                : false,
                            rightAlign: true,
                          )),
                        ]),

                        // Prediction strip
                        if (pred != null) ...[
                          const SizedBox(height: 10),
                          _PredictionStrip(
                            pred: pred,
                            homeName: home['name']?.toString() ?? '1',
                            awayName: away['name']?.toString() ?? '2',
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ScoreDisplay extends StatelessWidget {
  final dynamic homeGoals, awayGoals;
  final bool isLive;
  const _ScoreDisplay({required this.homeGoals, required this.awayGoals, required this.isLive});

  @override
  Widget build(BuildContext context) {
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Text('${homeGoals ?? 0}',
        style: TextStyle(
          color: isLive ? AppTheme.live : context.col.textPri,
          fontSize: 20, fontWeight: FontWeight.w900)),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Text('-',
          style: TextStyle(
            color: isLive ? AppTheme.live.withOpacity(0.6) : context.col.textMut,
            fontSize: 16, fontWeight: FontWeight.w700)),
      ),
      Text('${awayGoals ?? 0}',
        style: TextStyle(
          color: isLive ? AppTheme.live.withOpacity(0.8) : context.col.textSec,
          fontSize: 20, fontWeight: FontWeight.w900)),
    ]);
  }
}

class _TeamCol extends StatelessWidget {
  final String? logo;
  final String name;
  final bool isWinner;
  final bool rightAlign;

  const _TeamCol({
    this.logo, required this.name,
    this.isWinner = false, this.rightAlign = false,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: rightAlign ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Container(
          width: 36, height: 36,
          decoration: BoxDecoration(
            color: context.col.surface2,
            shape: BoxShape.circle,
            border: Border.all(
              color: isWinner ? AppTheme.primary.withOpacity(0.4) : context.col.border,
              width: isWinner ? 1.5 : 0.8,
            ),
          ),
          child: ClipOval(
            child: logo != null && logo!.isNotEmpty
                ? Image.network(logo!, fit: BoxFit.contain,
                    errorBuilder: (_, __, ___) => Icon(Icons.sports_soccer,
                      color: context.col.textMut, size: 18))
                : Icon(Icons.sports_soccer, color: context.col.textMut, size: 18),
          ),
        ),
        const SizedBox(height: 5),
        Text(name,
          textAlign: rightAlign ? TextAlign.right : TextAlign.left,
          style: TextStyle(
            color: isWinner ? context.col.textPri : context.col.textSec,
            fontSize: 11,
            fontWeight: isWinner ? FontWeight.w700 : FontWeight.w500),
          maxLines: 1, overflow: TextOverflow.ellipsis),
      ],
    );
  }
}

class _PredictionStrip extends StatelessWidget {
  final Map pred;
  final String homeName, awayName;
  const _PredictionStrip({required this.pred, required this.homeName, required this.awayName});

  @override
  Widget build(BuildContext context) {
    final pHome = (pred['home_prob'] ?? 0.0) as num;
    final pDraw = (pred['draw_prob'] ?? 0.0) as num;
    final pAway = (pred['away_prob'] ?? 0.0) as num;
    final winner = pred['winner'] ?? '';
    final total = pHome + pDraw + pAway;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: context.col.surface2.withOpacity(0.5),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: context.col.border.withOpacity(0.5)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        // Probability bar
        if (total > 0) ...[
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: SizedBox(
              height: 6,
              child: Row(children: [
                Flexible(
                  flex: (pHome / total * 100).toInt(),
                  child: Container(color: AppTheme.homeWin),
                ),
                Flexible(
                  flex: (pDraw / total * 100).toInt(),
                  child: Container(color: AppTheme.drawClr),
                ),
                Flexible(
                  flex: ((1 - pHome/total - pDraw/total) * 100).toInt().clamp(0, 100),
                  child: Container(color: AppTheme.awayWin),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 6),
        ],
        Row(children: [
          _PredChip(label: '1', value: pHome.toDouble(),
              active: winner == 'home', color: AppTheme.homeWin),
          const SizedBox(width: 4),
          _PredChip(label: 'X', value: pDraw.toDouble(),
              active: winner == 'draw', color: AppTheme.drawClr),
          const SizedBox(width: 4),
          _PredChip(label: '2', value: pAway.toDouble(),
              active: winner == 'away', color: AppTheme.awayWin),
          const Spacer(),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: AppTheme.purple.withOpacity(0.1),
              borderRadius: BorderRadius.circular(6),
              border: Border.all(color: AppTheme.purple.withOpacity(0.2)),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.psychology, color: AppTheme.purple, size: 10),
              const SizedBox(width: 2),
              const Text('AI', style: TextStyle(
                color: AppTheme.purple, fontSize: 9, fontWeight: FontWeight.w700)),
            ]),
          ),
        ]),
      ]),
    );
  }
}

class _PredChip extends StatelessWidget {
  final String label;
  final double value;
  final bool active;
  final Color color;
  const _PredChip({required this.label, required this.value,
      required this.active, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: active ? color.withOpacity(0.18) : context.col.surface2,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(
          color: active ? color.withOpacity(0.5) : Colors.transparent,
          width: active ? 0.8 : 0),
        boxShadow: active ? [BoxShadow(color: color.withOpacity(0.2), blurRadius: 6)] : [],
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Text(label, style: TextStyle(
            color: active ? color : context.col.textMut,
            fontSize: 10, fontWeight: FontWeight.w800)),
        const SizedBox(width: 3),
        Text('${(value * 100).round()}%', style: TextStyle(
            color: active ? color.withOpacity(0.8) : context.col.textMut,
            fontSize: 9, fontWeight: FontWeight.w600)),
      ]),
    );
  }
}

class _SmallLogo extends StatelessWidget {
  final String? url;
  const _SmallLogo({this.url});

  @override
  Widget build(BuildContext context) {
    if (url == null || url!.isEmpty) {
      return SizedBox(width: 14, height: 14,
        child: Icon(Icons.sports_soccer, color: context.col.textMut, size: 10));
    }
    return SizedBox(
      width: 14, height: 14,
      child: Image.network(url!, fit: BoxFit.contain,
        errorBuilder: (_, __, ___) =>
            Icon(Icons.sports_soccer, color: context.col.textMut, size: 10)),
    );
  }
}
