import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/match_card.dart';
import '../../widgets/visual_components.dart';

class CalendarScreen extends StatefulWidget {
  const CalendarScreen({super.key});

  @override
  State<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends State<CalendarScreen> {
  DateTime _selected = DateTime.now();
  List<dynamic> _matches = [];
  bool _loading = true;
  bool _error = false;

  // 21-day window centred on today (7 back, 14 forward)
  late final List<DateTime> _days = List.generate(
    22, (i) => DateTime.now().subtract(const Duration(days: 7)).add(Duration(days: i)));

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = false; });
    try {
      final ds = DateFormat('yyyy-MM-dd').format(_selected);
      final res = await ApiService().getMatchesByDate(ds);
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final outer = raw['data'] is Map ? raw['data'] : raw;
        list = (outer['matches'] as List?) ?? (outer['response'] as List?) ?? (raw['matches'] as List?) ?? [];
      } else if (raw is List) {
        list = raw;
      }
      if (mounted) setState(() { _matches = list; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = true; _loading = false; });
    }
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _selected,
      firstDate: DateTime.now().subtract(const Duration(days: 365)),
      lastDate: DateTime.now().add(const Duration(days: 365)),
      builder: (ctx, child) => Theme(
        data: Theme.of(ctx).copyWith(
          colorScheme: ColorScheme.dark(primary: AppTheme.primary, surface: context.col.surface),
        ),
        child: child!,
      ),
    );
    if (picked != null) { setState(() => _selected = picked); _load(); }
  }

  bool _sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg,
        elevation: 0,
        title: const Text('Calendar'),
        actions: [
          IconButton(icon: const Icon(Icons.calendar_month), onPressed: _pickDate),
        ],
      ),
      body: Column(children: [
        // Date strip
        SizedBox(
          height: 78,
          child: ListView.builder(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            itemCount: _days.length,
            controller: ScrollController(initialScrollOffset: 7 * 60.0 - 60),
            itemBuilder: (_, i) {
              final d = _days[i];
              final sel = _sameDay(d, _selected);
              final today = _sameDay(d, DateTime.now());
              return GestureDetector(
                onTap: () { setState(() => _selected = d); _load(); },
                child: Container(
                  width: 52,
                  margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 12),
                  decoration: BoxDecoration(
                    gradient: sel ? const LinearGradient(colors: [AppTheme.primary, AppTheme.blue]) : null,
                    color: sel ? null : context.col.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: sel ? Colors.transparent : context.col.border.withOpacity(0.6)),
                  ),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text(DateFormat('EEE').format(d).toUpperCase(),
                      style: TextStyle(color: sel ? Colors.white70 : context.col.textMut, fontSize: 9, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 3),
                    Text('${d.day}',
                      style: TextStyle(color: sel ? Colors.white : context.col.textPri, fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(DateFormat('MMM').format(d),
                      style: TextStyle(color: sel ? Colors.white70 : (today ? AppTheme.primary : context.col.textMut), fontSize: 9)),
                  ]),
                ),
              );
            },
          ),
        ),
        Divider(height: 1, color: context.col.border.withOpacity(0.5)),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Row(children: [
            Text(DateFormat('EEEE, d MMMM').format(_selected),
              style: TextStyle(color: context.col.textPri, fontSize: 15, fontWeight: FontWeight.w700)),
            const Spacer(),
            Text('${_matches.length} matches',
              style: TextStyle(color: context.col.textMut, fontSize: 12)),
          ]),
        ),
        Expanded(
          child: _loading
            ? const Center(child: CircularProgressIndicator(color: AppTheme.primary))
            : _error
              ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text('Could not load matches.', style: TextStyle(color: context.col.textMut)),
                  const SizedBox(height: 12),
                  OutlinedButton(onPressed: _load, child: const Text('Retry')),
                ]))
              : _matches.isEmpty
                ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Icon(Icons.event_busy, color: context.col.textMut, size: 40),
                    const SizedBox(height: 12),
                    Text('No matches on this date', style: TextStyle(color: context.col.textMut)),
                  ]))
                : RefreshIndicator(
                    color: AppTheme.primary,
                    backgroundColor: context.col.surface,
                    onRefresh: _load,
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 100),
                      itemCount: _matches.length,
                      itemBuilder: (_, i) => FadeInWidget(
                        delay: Duration(milliseconds: 30 * i.clamp(0, 10)),
                        child: MatchCard(match: Map<String, dynamic>.from(_matches[i] as Map)),
                      ),
                    ),
                  ),
        ),
      ]),
    );
  }
}
