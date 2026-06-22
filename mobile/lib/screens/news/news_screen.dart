import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

class NewsScreen extends StatefulWidget {
  const NewsScreen({super.key});

  @override
  State<NewsScreen> createState() => _NewsScreenState();
}

class _NewsScreenState extends State<NewsScreen> {
  List<dynamic> _articles = [];
  bool _loading = true;
  bool _error = false;

  static const _sourceColors = {
    'Top Stories':      Color(0xFF3B82F6),
    'Premier League':   Color(0xFF8B5CF6),
    'Champions League': Color(0xFF1A3A6B),
    'Transfers':        Color(0xFF22C55E),
    'Internationals':   Color(0xFFF59E0B),
    'European':         Color(0xFF06B6D4),
    'BBC Sport':        Color(0xFFBB1919),
    'Sky Sports':       Color(0xFFED1C24),
    'ESPN':             Color(0xFFCC0000),
    'The Guardian':     Color(0xFF052962),
  };

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (mounted) setState(() { _loading = true; _error = false; });
    try {
      final res = await ApiService().getNews();
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final outer = raw['data'] is Map ? raw['data'] : raw;
        list = (outer['articles'] as List?) ?? [];
      }
      // Only show articles that have a real image — placeholder cards look broken.
      list = list.where((a) {
        final img = (a as Map)['image']?.toString() ?? '';
        return img.startsWith('http');
      }).toList();
      if (mounted) setState(() { _articles = list; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = true; _loading = false; });
    }
  }

  String _timeAgo(String? iso) {
    if (iso == null) return '';
    final dt = DateTime.tryParse(iso);
    if (dt == null) return '';
    final d = DateTime.now().difference(dt);
    if (d.inMinutes < 1) return 'just now';
    if (d.inMinutes < 60) return '${d.inMinutes}m ago';
    if (d.inHours < 24) return '${d.inHours}h ago';
    return '${d.inDays}d ago';
  }

  Future<void> _open(String? url) async {
    if (url == null) return;
    final uri = Uri.tryParse(url);
    if (uri != null && await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg,
        elevation: 0,
        title: const Text('Football News'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: AppTheme.primary))
          : _error
              ? Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text("Couldn't load news.",
                        style: TextStyle(color: context.col.textMut)),
                    const SizedBox(height: 14),
                    OutlinedButton(onPressed: _load, child: const Text('Retry')),
                  ]),
                )
              : RefreshIndicator(
                  color: AppTheme.primary,
                  backgroundColor: context.col.surface,
                  onRefresh: _load,
                  child: _articles.isEmpty
                      ? ListView(children: [
                          const SizedBox(height: 120),
                          Center(child: Text('No news available right now.',
                              style: TextStyle(color: context.col.textMut))),
                        ])
                      : ListView.builder(
                          padding: const EdgeInsets.fromLTRB(14, 12, 14, 100),
                          itemCount: _articles.length,
                          itemBuilder: (_, i) => _NewsCard(
                            article: _articles[i] as Map,
                            sourceColor: _sourceColors[(_articles[i] as Map)['source']] ?? AppTheme.blue,
                            timeAgo: _timeAgo((_articles[i] as Map)['published_at'] as String?),
                            onTap: () => _open((_articles[i] as Map)['link'] as String?),
                          ),
                        ),
                ),
    );
  }
}

class _NewsCard extends StatelessWidget {
  final Map article;
  final Color sourceColor;
  final String timeAgo;
  final VoidCallback onTap;
  const _NewsCard({required this.article, required this.sourceColor, required this.timeAgo, required this.onTap});

  Widget _fallbackHeader(BuildContext context, String source) => Container(
    height: 150,
    width: double.infinity,
    decoration: BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topLeft, end: Alignment.bottomRight,
        colors: [sourceColor.withOpacity(0.30), sourceColor.withOpacity(0.05)],
      ),
    ),
    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
      Text('⚽', style: TextStyle(fontSize: 38, color: Colors.white.withOpacity(0.15))),
      const SizedBox(height: 6),
      Text(source.toUpperCase(),
        style: TextStyle(color: sourceColor, fontSize: 13, fontWeight: FontWeight.w800, letterSpacing: 0.5)),
    ]),
  );

  @override
  Widget build(BuildContext context) {
    final image = article['image'] as String?;
    final title = article['title']?.toString() ?? '';
    final summary = article['summary']?.toString() ?? '';
    final source = article['source']?.toString() ?? '';

    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        decoration: BoxDecoration(
          color: context.col.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: context.col.border.withOpacity(0.7), width: 0.8),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          (image != null)
            ? CachedNetworkImage(
                imageUrl: image,
                height: 180,
                width: double.infinity,
                fit: BoxFit.cover,
                placeholder: (_, __) => Container(height: 180, color: context.col.surface2),
                errorWidget: (_, __, ___) => _fallbackHeader(context, source),
              )
            : _fallbackHeader(context, source),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: sourceColor.withOpacity(0.15),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(source.toUpperCase(),
                      style: TextStyle(color: sourceColor, fontSize: 9.5, fontWeight: FontWeight.w800, letterSpacing: 0.3)),
                ),
                const SizedBox(width: 8),
                Text(timeAgo, style: TextStyle(color: context.col.textMut, fontSize: 11)),
              ]),
              const SizedBox(height: 8),
              Text(title,
                  style: TextStyle(color: context.col.textPri, fontSize: 15.5, fontWeight: FontWeight.w700, height: 1.3)),
              if (summary.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(summary,
                    maxLines: 3, overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: context.col.textMut, fontSize: 12.5, height: 1.4)),
              ],
            ]),
          ),
        ]),
      ),
    );
  }
}
