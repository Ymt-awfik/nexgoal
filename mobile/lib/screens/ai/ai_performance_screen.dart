import 'package:flutter/material.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

class AIPerformanceScreen extends StatefulWidget {
  const AIPerformanceScreen({super.key});

  @override
  State<AIPerformanceScreen> createState() => _AIPerformanceScreenState();
}

class _AIPerformanceScreenState extends State<AIPerformanceScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _error = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res = await ApiService().getModelPerformance();
      final raw = res.data;
      Map<String, dynamic> parsed = {};
      if (raw is Map) {
        final outer = raw['data'] is Map ? raw['data'] : raw;
        parsed = Map<String, dynamic>.from(outer as Map);
      }
      // Prefer the REAL most-recent resolved predictions for the "Past
      // predictions" list — falls back to the static showcase if none yet.
      try {
        final rf = await ApiService().getRecentForm();
        final d = rf.data is Map ? (rf.data['data'] ?? rf.data) as Map : {};
        final items = (d['items'] as List?) ?? [];
        if (items.isNotEmpty) parsed['sample_predictions'] = items;
      } catch (_) {}
      if (mounted) setState(() { _data = parsed; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = true; _loading = false; });
    }
  }

  int _pct(num? x) => ((x ?? 0) * 100).round();
  String _signed(num? x) {
    final v = (x ?? 0) * 100;
    return '${v >= 0 ? '+' : ''}${v.toStringAsFixed(1)}%';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg,
        elevation: 0,
        title: const Text('AI Performance'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : (_error || _data?['headline'] == null)
              ? Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('Performance data unavailable.',
                        style: TextStyle(color: context.col.textMut)),
                    const SizedBox(height: 16),
                    OutlinedButton(
                      onPressed: () { setState(() { _loading = true; _error = false; }); _load(); },
                      child: const Text('Retry'),
                    ),
                  ]),
                )
              : _buildContent(context),
    );
  }

  Widget _buildContent(BuildContext context) {
    final d = _data!;
    final h = Map<String, dynamic>.from(d['headline'] as Map);
    final conf = (d['accuracy_by_confidence'] as List?) ?? [];
    final roi = (d['roi_simulation'] as List?) ?? [];
    final matchup = (d['accuracy_by_matchup'] as List?) ?? [];
    final samples = (d['sample_predictions'] as List?) ?? [];
    final testN = d['test_matches'];
    final prob = d['probabilistic_metrics'] is Map
        ? Map<String, dynamic>.from(d['probabilistic_metrics'] as Map) : null;
    final calib = (d['calibration_curve'] as List?) ?? [];

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
      children: [
        Text('Back-tested on ${testN ?? '—'} real, unseen matches against bookmaker '
             'closing odds. No cherry-picking.',
          style: TextStyle(color: context.col.textMut, fontSize: 13, height: 1.4)),
        const SizedBox(height: 16),

        // Headline banner
        if (h['beats_bookmaker'] == true)
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppTheme.accent.withOpacity(0.10),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppTheme.accent.withOpacity(0.35)),
            ),
            child: Text.rich(TextSpan(
              style: TextStyle(color: context.col.textPri, fontSize: 13.5, height: 1.5),
              children: [
                const TextSpan(text: '🔥 On its high-confidence picks, the model is right '),
                TextSpan(text: '${_pct(h['high_confidence_accuracy'])}% ',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
                const TextSpan(text: 'of the time and turns a profit '),
                TextSpan(text: '(${_signed(h['high_confidence_roi'])} ROI) ',
                    style: TextStyle(fontWeight: FontWeight.w800, color: AppTheme.accent)),
                const TextSpan(text: 'against real bookmaker odds — beating the house margin.'),
              ],
            )),
          ),
        const SizedBox(height: 16),

        // Stat cards (2x2)
        Row(children: [
          _stat(context, '${_pct(h['high_confidence_accuracy'])}%', 'High-confidence\naccuracy', AppTheme.accent),
          const SizedBox(width: 10),
          _stat(context, '${_pct(h['overall_accuracy'])}%', 'Overall accuracy\n(bookie level)', AppTheme.blue),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          _stat(context, _signed(h['high_confidence_roi']), 'ROI on\nconfident picks',
              (h['high_confidence_roi'] ?? 0) >= 0 ? AppTheme.accent : AppTheme.error),
          const SizedBox(width: 10),
          _stat(context, '${testN ?? '—'}', 'Matches\nback-tested', AppTheme.aiAccent),
        ]),
        const SizedBox(height: 24),

        // Accuracy by confidence
        _sectionTitle(context, 'Accuracy rises with confidence'),
        _sectionSub(context, 'The more sure the model is, the more often it\'s right.'),
        const SizedBox(height: 12),
        ...conf.map((c) {
          final m = Map<String, dynamic>.from(c as Map);
          final acc = _pct(m['accuracy']);
          return _bar(context,
            label: '≥${_pct(m['threshold'])}%',
            value: acc,
            sub: '${m['matches']} matches',
            color: acc >= 70 ? AppTheme.accent : acc >= 60 ? const Color(0xFF84CC16) : AppTheme.amber);
        }),
        const SizedBox(height: 24),

        // ROI table
        _sectionTitle(context, 'Profit simulation vs the bookmaker'),
        _sectionSub(context, 'Flat 1-unit stakes vs real closing odds. Positive = beat the margin.'),
        const SizedBox(height: 12),
        ...roi.map((r) {
          final m = Map<String, dynamic>.from(r as Map);
          final isPos = (m['roi'] ?? 0) >= 0;
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: isPos ? AppTheme.accent.withOpacity(0.08) : context.col.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: isPos
                  ? AppTheme.accent.withOpacity(0.3)
                  : context.col.border.withOpacity(0.6)),
            ),
            child: Row(children: [
              Expanded(child: Text(m['strategy']?.toString() ?? '',
                  style: TextStyle(color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w600))),
              Text('${_pct(m['hit_rate'])}% hit  ',
                  style: TextStyle(color: context.col.textMut, fontSize: 12)),
              Text(_signed(m['roi']),
                  style: TextStyle(color: isPos ? AppTheme.accent : AppTheme.error,
                      fontSize: 14, fontWeight: FontWeight.w800)),
            ]),
          );
        }),
        const SizedBox(height: 24),

        // Matchup breakdown
        _sectionTitle(context, 'Where the model is strongest'),
        const SizedBox(height: 12),
        ...matchup.map((c) {
          final m = Map<String, dynamic>.from(c as Map);
          final acc = _pct(m['accuracy']);
          return _bar(context,
            label: m['label']?.toString() ?? '',
            value: acc,
            sub: '${m['matches']} matches',
            color: acc >= 60 ? AppTheme.accent : acc >= 45 ? AppTheme.amber : context.col.textMut,
            wideLabel: true);
        }),

        // Probability quality (Brier / RPS / log-loss / calibration) ─────────
        if (prob != null) ...[
          const SizedBox(height: 24),
          _sectionTitle(context, 'Probability quality, not just win/lose'),
          _sectionSub(context,
              'Proper scoring rules grade the probabilities themselves. Lower is '
              'better — and every score beats a no-skill (1-in-3) guess.'),
          const SizedBox(height: 12),
          Row(children: [
            _metricCard(context, 'RPS',
                (prob['rps'] as num?)?.toStringAsFixed(3) ?? '—',
                'vs ${_b(prob, 'rps')} guess', AppTheme.accent),
            const SizedBox(width: 10),
            _metricCard(context, 'Brier',
                (prob['brier_score'] as num?)?.toStringAsFixed(3) ?? '—',
                'vs ${_b(prob, 'brier')} guess', AppTheme.blue),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            _metricCard(context, 'Log-loss',
                (prob['log_loss'] as num?)?.toStringAsFixed(3) ?? '—',
                'vs ${_b(prob, 'logloss')} guess', AppTheme.aiAccent),
            const SizedBox(width: 10),
            _metricCard(context, 'Calibration err',
                '${((prob['ece'] as num? ?? 0) * 100).toStringAsFixed(1)}%',
                'avg confidence gap', AppTheme.purple),
          ]),
        ],

        // Reliability curve — stated confidence vs actual accuracy ───────────
        if (calib.isNotEmpty) ...[
          const SizedBox(height: 24),
          _sectionTitle(context, 'Is the AI as sure as it should be?'),
          _sectionSub(context,
              'When the model says “X% sure”, it’s actually right about X% of the '
              'time — close bars mean well-calibrated, trustworthy probabilities.'),
          const SizedBox(height: 12),
          ...calib.where((c) => (c as Map)['count'] != null && ((c['count'] as num) > 0))
              .map((c) => _calibRow(context, Map<String, dynamic>.from(c as Map))),
        ],

        // Past predictions vs actual ───────────────────────────────────────
        if (samples.isNotEmpty) ...[
          const SizedBox(height: 24),
          _sectionTitle(context, 'Recent predictions vs actual'),
          _sectionSub(context,
              'The AI’s most recent calls — predicted before kickoff vs the real result.'),
          const SizedBox(height: 12),
          ...samples.map((s) => _predRow(context, Map<String, dynamic>.from(s as Map))),
        ],

        const SizedBox(height: 20),
        Text(d['notes']?.toString() ?? '',
            style: TextStyle(color: context.col.textMut, fontSize: 11.5, height: 1.5)),
        const SizedBox(height: 8),
        Text('Predictions are for informational purposes only.',
            style: TextStyle(color: context.col.textMut, fontSize: 11,
                fontStyle: FontStyle.italic)),
      ],
    );
  }

  Widget _stat(BuildContext context, String value, String label, Color accent) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: accent.withOpacity(0.25)),
        ),
        child: Column(children: [
          Text(value, style: TextStyle(color: accent, fontSize: 24, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(label, textAlign: TextAlign.center,
              style: TextStyle(color: context.col.textSec, fontSize: 11.5, height: 1.3)),
        ]),
      ),
    );
  }

  // Uniform-baseline value for a metric key (for the "vs X guess" subtext).
  String _b(Map<String, dynamic> prob, String key) {
    final base = prob['baseline_uniform'];
    if (base is Map && base[key] is num) return (base[key] as num).toStringAsFixed(3);
    return '—';
  }

  Widget _metricCard(BuildContext context, String label, String value,
      String sub, Color accent) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 12),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: accent.withOpacity(0.25)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label.toUpperCase(),
              style: TextStyle(color: context.col.textMut, fontSize: 10.5,
                  fontWeight: FontWeight.w700, letterSpacing: 0.4)),
          const SizedBox(height: 6),
          Text(value, style: TextStyle(color: accent, fontSize: 22, fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          Text(sub, style: TextStyle(color: context.col.textMut, fontSize: 10.5)),
        ]),
      ),
    );
  }

  // One reliability-curve row: stated confidence vs measured accuracy in a bin.
  Widget _calibRow(BuildContext context, Map<String, dynamic> m) {
    final conf = ((m['confidence'] ?? 0) as num) * 100;
    final acc  = ((m['accuracy'] ?? 0) as num) * 100;
    final cnt  = m['count'];
    final gap  = (acc - conf).abs();
    final good = gap <= 5; // within 5pp = well calibrated
    final color = good ? AppTheme.accent : gap <= 12 ? AppTheme.amber : AppTheme.error;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(children: [
        SizedBox(width: 70, child: Text('~${conf.round()}% sure',
            style: TextStyle(color: context.col.textSec, fontSize: 11.5))),
        const SizedBox(width: 8),
        Expanded(child: Stack(children: [
          Container(height: 22, decoration: BoxDecoration(
              color: context.col.surface2, borderRadius: BorderRadius.circular(6))),
          FractionallySizedBox(
            widthFactor: (acc / 100).clamp(0.0, 1.0),
            child: Container(height: 22, decoration: BoxDecoration(
                color: color, borderRadius: BorderRadius.circular(6))),
          ),
          Positioned.fill(child: Padding(
            padding: const EdgeInsets.only(right: 8),
            child: Align(alignment: Alignment.centerRight,
              child: Text('right ${acc.round()}%',
                  style: const TextStyle(color: Colors.white, fontSize: 11,
                      fontWeight: FontWeight.w700))),
          )),
        ])),
        const SizedBox(width: 8),
        SizedBox(width: 58, child: Text('$cnt games', textAlign: TextAlign.right,
            style: TextStyle(color: context.col.textMut, fontSize: 10))),
      ]),
    );
  }

  Color _outColor(String o) {
    final s = o.toLowerCase();
    if (s.contains('home')) return AppTheme.homeWin;
    if (s.contains('draw')) return AppTheme.drawClr;
    return AppTheme.awayWin;
  }

  Widget _outChip(BuildContext context, String prefix, String outcome) {
    final c = _outColor(outcome);
    final short = outcome.replaceAll(' Win', '');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: c.withOpacity(0.14),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: c.withOpacity(0.35)),
      ),
      child: Text('$prefix $short',
          style: TextStyle(color: c, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }

  Widget _predRow(BuildContext context, Map<String, dynamic> m) {
    final correct = m['correct'] == true;
    final conf = ((m['confidence'] ?? 0) as num) * 100;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.col.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: (correct ? AppTheme.accent : AppTheme.error).withOpacity(0.30)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text('${m['date'] ?? ''}',
              style: TextStyle(color: context.col.textMut, fontSize: 10.5)),
          const Spacer(),
          Icon(correct ? Icons.check_circle : Icons.cancel,
              color: correct ? AppTheme.accent : AppTheme.error, size: 15),
          const SizedBox(width: 3),
          Text(correct ? 'Correct' : 'Missed',
              style: TextStyle(
                  color: correct ? AppTheme.accent : AppTheme.error,
                  fontSize: 10.5, fontWeight: FontWeight.w700)),
        ]),
        const SizedBox(height: 6),
        Row(children: [
          Expanded(
            child: Text('${m['home']} ${m['score'] ?? ''} ${m['away']}',
                style: TextStyle(
                    color: context.col.textPri, fontSize: 13, fontWeight: FontWeight.w700),
                maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
        ]),
        const SizedBox(height: 8),
        Row(children: [
          _outChip(context, 'AI:', m['predicted']?.toString() ?? ''),
          const SizedBox(width: 6),
          _outChip(context, 'Actual:', m['actual']?.toString() ?? ''),
          const Spacer(),
          Text('${conf.round()}% sure',
              style: TextStyle(color: context.col.textMut, fontSize: 10.5)),
        ]),
      ]),
    );
  }

  Widget _sectionTitle(BuildContext context, String t) => Text(t,
      style: TextStyle(color: context.col.textPri, fontSize: 16, fontWeight: FontWeight.w700));

  Widget _sectionSub(BuildContext context, String t) => Padding(
      padding: const EdgeInsets.only(top: 2),
      child: Text(t, style: TextStyle(color: context.col.textMut, fontSize: 12.5, height: 1.4)));

  Widget _bar(BuildContext context, {required String label, required int value,
      required String sub, required Color color, bool wideLabel = false}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(children: [
        SizedBox(width: wideLabel ? 120 : 48,
          child: Text(label, style: TextStyle(color: context.col.textSec, fontSize: 12),
              maxLines: 2, overflow: TextOverflow.ellipsis)),
        const SizedBox(width: 8),
        Expanded(child: Stack(children: [
          Container(height: 22,
            decoration: BoxDecoration(color: context.col.surface2,
                borderRadius: BorderRadius.circular(6))),
          FractionallySizedBox(
            widthFactor: (value / 100).clamp(0.0, 1.0),
            child: Container(height: 22,
              decoration: BoxDecoration(color: color,
                  borderRadius: BorderRadius.circular(6))),
          ),
          Positioned.fill(child: Padding(
            padding: const EdgeInsets.only(right: 8),
            child: Align(alignment: Alignment.centerRight,
              child: Text('$value%',
                  style: const TextStyle(color: Colors.white, fontSize: 11.5,
                      fontWeight: FontWeight.w700))),
          )),
        ])),
        const SizedBox(width: 8),
        SizedBox(width: 64,
          child: Text(sub, textAlign: TextAlign.right,
              style: TextStyle(color: context.col.textMut, fontSize: 10))),
      ]),
    );
  }
}
