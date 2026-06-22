import 'package:flutter/material.dart';
import '../../config/theme.dart';

/// "How the AI works" — transparency page for demos & defense questions.
/// All numbers here mirror the live backtest in saved_models/performance_metrics.json.
class AboutAIScreen extends StatelessWidget {
  const AboutAIScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return Scaffold(
      backgroundColor: c.bg,
      appBar: AppBar(
        backgroundColor: c.bg,
        elevation: 0,
        title: const Text('How the AI Works'),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          _section(context, Icons.storage_rounded, 'Training data',
              '44,397 real club matches across 12 leagues (Premier League, La Liga, '
              'Bundesliga, Serie A, Ligue 1 and more), seasons 2014/15 – 2024/25, '
              'including bookmaker closing odds for every match.'),
          _section(context, Icons.psychology_rounded, 'The models',
              'A gradient-boosted ensemble (CatBoost + LightGBM, tuned blend) '
              'combined with a Dixon-Coles Poisson goal model. A dedicated '
              'INTERNATIONAL model — trained on 26,500 real national-team matches '
              'with a replayed World Football Elo — powers World Cup predictions. '
              'A separate in-play model updates predictions live from the current '
              'score, shots and momentum.'),
          _section(context, Icons.tune_rounded, 'What it looks at',
              'Team strength (Elo ratings — including national-team Elo for the '
              'World Cup), recent form, venue form, head-to-head, goals & shots '
              'averages, an xG proxy, injuries, rest days, bookmaker odds and '
              'league identity. World Cup matches are treated as neutral-venue: '
              'no team gets a home-advantage boost.'),
          _section(context, Icons.fact_check_rounded, 'Honest accuracy',
              'Back-tested on 8,880 held-out club matches the models never saw:\n\n'
              '•  Overall: 55.3% (random = 33%, bookmaker favourite = 53.1%)\n'
              '•  When ≥60% confident: right 72.8% of the time\n'
              '•  When ≥70% confident: right 80.2% of the time\n'
              '•  High-confidence picks return +5.1% ROI vs real bookmaker odds\n'
              '•  Internationals: 60.3% on 2,543 unseen 2024–26 matches\n\n'
              'Draw probabilities are calibrated to within ±0.4pp of reality. '
              'Finished predictions are resolved automatically and shown as '
              'correct / missed — nothing is hidden or cherry-picked.'),
          _section(context, Icons.local_fire_department_rounded, 'Confidence tiers',
              'Every pick is labelled by how sure the model is:\n\n'
              '🔥 High (≥60%) — historically ~76% correct\n'
              '⚖️ Lean (45–60%) — historically ~60% correct\n'
              '🎲 Toss-up (<45%) — genuinely close game'),
          const SizedBox(height: 8),
          Text('Predictions are for informational purposes only.',
              textAlign: TextAlign.center,
              style: TextStyle(color: c.textMut, fontSize: 11, fontStyle: FontStyle.italic)),
        ],
      ),
    );
  }

  Widget _section(BuildContext context, IconData icon, String title, String body) {
    final c = context.col;
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: c.border),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppTheme.accent.withOpacity(0.12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: AppTheme.accent, size: 18),
          ),
          const SizedBox(width: 10),
          Expanded(child: Text(title,
              style: TextStyle(color: c.textPri, fontSize: 15, fontWeight: FontWeight.w800))),
        ]),
        const SizedBox(height: 10),
        Text(body, style: TextStyle(color: c.textSec, fontSize: 12.5, height: 1.55)),
      ]),
    );
  }
}
