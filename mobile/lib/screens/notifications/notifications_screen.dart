import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});
  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  List<dynamic> _notifications = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final res = await ApiService().getNotifications();
      final raw = res.data;
      List<dynamic> list = [];
      if (raw is Map) {
        final d = raw['data'];
        if (d is List) list = d;
        else if (d is Map) list = (d['notifications'] as List?) ?? (d['items'] as List?) ?? [];
      }
      if (mounted) setState(() { _notifications = list; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = 'Failed to load notifications'; });
    }
  }

  Future<void> _markAllRead() async {
    try {
      await ApiService().markAllRead();
      await _load();
    } catch (_) {}
  }

  void _markOneRead(int i) {
    setState(() {
      _notifications[i] = Map<String, dynamic>.from(_notifications[i] as Map)
        ..['read'] = true;
    });
  }

  void _dismiss(int i) {
    final removed = _notifications[i];
    setState(() => _notifications.removeAt(i));
    ScaffoldMessenger.of(context).clearSnackBars();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('Notification dismissed'),
        backgroundColor: context.col.surface,
        action: SnackBarAction(
          label: 'Undo',
          textColor: AppTheme.primary,
          onPressed: () {
            setState(() => _notifications.insert(i, removed));
          },
        ),
      ),
    );
  }

  void _handleTap(Map notif) {
    final i = _notifications.indexOf(notif);
    if (i >= 0) _markOneRead(i);

    final type = notif['type'] as String?;
    switch (type) {
      case 'match':
        final matchId = notif['match_id'];
        if (matchId != null) context.push('/match/$matchId');
        break;
      case 'prediction':
        context.go('/picks');
        break;
      case 'system':
        final body = (notif['body'] ?? notif['message'] ?? notif['content'] ?? '').toString();
        final title = (notif['title'] as String?) ?? 'Notification';
        showDialog(
          context: context,
          builder: (_) => AlertDialog(
            backgroundColor: context.col.surface,
            title: Text(title,
              style: TextStyle(color: context.col.textPri, fontWeight: FontWeight.w700)),
            content: Text(body,
              style: TextStyle(color: context.col.textSec)),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Close', style: TextStyle(color: AppTheme.primary)),
              ),
            ],
          ),
        );
        break;
      default:
        break;
    }
  }

  String _timeAgo(String? isoDate) {
    if (isoDate == null) return '';
    try {
      final dt = DateTime.parse(isoDate);
      final diff = DateTime.now().difference(dt);
      if (diff.inMinutes < 1) return 'just now';
      if (diff.inHours < 1) return '${diff.inMinutes}m ago';
      if (diff.inDays < 1) return '${diff.inHours}h ago';
      return '${diff.inDays}d ago';
    } catch (_) { return ''; }
  }

  IconData _iconFor(String? type) {
    switch (type) {
      case 'match': return Icons.sports_soccer;
      case 'prediction': return Icons.psychology;
      case 'achievement': return Icons.emoji_events;
      case 'system': return Icons.info_outline;
      default: return Icons.notifications_outlined;
    }
  }

  Color _colorFor(String? type) {
    switch (type) {
      case 'match': return AppTheme.primary;
      case 'prediction': return AppTheme.purple;
      case 'achievement': return AppTheme.amber;
      case 'system': return AppTheme.blue;
      default: return context.col.textSec;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      appBar: AppBar(
        backgroundColor: context.col.bg,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_ios_new, color: context.col.textPri, size: 18),
          onPressed: () => context.canPop() ? context.pop() : context.go('/explore'),
        ),
        title: Text('Notifications',
          style: TextStyle(color: context.col.textPri, fontWeight: FontWeight.w800)),
        actions: [
          if (_notifications.isNotEmpty)
            TextButton(
              onPressed: _markAllRead,
              child: const Text('Mark all read',
                style: TextStyle(color: AppTheme.primary, fontSize: 12)),
            ),
        ],
      ),
      body: _loading
        ? const Center(child: CircularProgressIndicator(color: AppTheme.primary, strokeWidth: 2.5))
        : _error != null
          ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.error_outline, color: context.col.textMut, size: 36),
              const SizedBox(height: 12),
              Text(_error!, style: TextStyle(color: context.col.textSec)),
              const SizedBox(height: 12),
              TextButton(onPressed: _load, child: const Text('Retry')),
            ]))
          : _notifications.isEmpty
            ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                Container(
                  width: 72, height: 72,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: AppTheme.primary.withOpacity(0.1),
                    border: Border.all(color: AppTheme.primary.withOpacity(0.2)),
                  ),
                  child: const Icon(Icons.notifications_none, color: AppTheme.primary, size: 32),
                ),
                const SizedBox(height: 16),
                Text('No notifications yet',
                  style: TextStyle(color: context.col.textSec, fontSize: 15)),
                const SizedBox(height: 6),
                Text('Check back later for updates',
                  style: TextStyle(color: context.col.textMut, fontSize: 13)),
              ]))
            : RefreshIndicator(
                color: AppTheme.primary,
                backgroundColor: context.col.surface,
                onRefresh: _load,
                child: ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _notifications.length,
                  itemBuilder: (_, i) {
                    final n = _notifications[i] as Map;
                    final type    = n['type'] as String?;
                    final title   = n['title'] as String? ?? 'Notification';
                    final body    = n['body'] ?? n['message'] ?? n['content'] ?? '';
                    final isRead  = n['read'] == true || n['is_read'] == true;
                    final dateStr = n['created_at'] ?? n['createdAt'];
                    final color   = _colorFor(type);

                    return Dismissible(
                      key: ValueKey(n['id'] ?? '$i-${n['title']}'),
                      direction: DismissDirection.endToStart,
                      onDismissed: (_) => _dismiss(i),
                      background: Container(
                        alignment: Alignment.centerRight,
                        padding: const EdgeInsets.only(right: 20),
                        margin: const EdgeInsets.only(bottom: 10),
                        decoration: BoxDecoration(
                          color: AppTheme.error.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Icon(Icons.delete_outline, color: AppTheme.error, size: 24),
                      ),
                      child: GestureDetector(
                        onTap: () => _handleTap(n),
                        onLongPress: isRead ? null : () => _markOneRead(i),
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: isRead ? context.col.surface : context.col.surface2,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: isRead ? context.col.border : color.withOpacity(0.3),
                              width: 0.8,
                            ),
                          ),
                          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Container(
                              width: 40, height: 40,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: color.withOpacity(0.12),
                              ),
                              child: Icon(_iconFor(type), color: color, size: 20),
                            ),
                            const SizedBox(width: 12),
                            Expanded(child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(children: [
                                  Expanded(child: Text(title,
                                    style: TextStyle(
                                      color: context.col.textPri,
                                      fontSize: 14,
                                      fontWeight: isRead ? FontWeight.w500 : FontWeight.w700,
                                    ))),
                                  if (!isRead) ...[
                                    // Unread dot — tap to mark as read
                                    GestureDetector(
                                      onTap: () => _markOneRead(i),
                                      child: Container(
                                        width: 10, height: 10,
                                        margin: const EdgeInsets.only(left: 6, top: 2),
                                        decoration: BoxDecoration(
                                          shape: BoxShape.circle,
                                          color: color,
                                          boxShadow: [BoxShadow(
                                            color: color.withOpacity(0.4), blurRadius: 4)],
                                        ),
                                      ),
                                    ),
                                  ],
                                ]),
                                if (body.toString().isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text(body.toString(),
                                    style: TextStyle(color: context.col.textSec, fontSize: 13),
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ],
                                if (dateStr != null) ...[
                                  const SizedBox(height: 6),
                                  Text(_timeAgo(dateStr.toString()),
                                    style: TextStyle(color: context.col.textMut, fontSize: 11)),
                                ],
                              ],
                            )),
                          ]),
                        ),
                      ),
                    );
                  },
                ),
              ),
    );
  }
}
