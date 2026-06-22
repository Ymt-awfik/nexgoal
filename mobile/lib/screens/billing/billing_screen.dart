import 'package:flutter/material.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';

/// Billing & receipts — the user's payment history from the gateway.
class BillingScreen extends StatefulWidget {
  const BillingScreen({super.key});
  @override
  State<BillingScreen> createState() => _BillingScreenState();
}

class _BillingScreenState extends State<BillingScreen> {
  List<dynamic> _payments = [];
  bool _loading = true;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    try {
      final res = await ApiService().getPaymentHistory();
      final data = res.data is Map ? (res.data['data'] ?? res.data) as Map : {};
      if (mounted) {
        setState(() { _payments = (data['payments'] as List?) ?? []; _loading = false; });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _date(String? iso) {
    if (iso == null) return '';
    try {
      final d = DateTime.parse(iso).toLocal();
      const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return '${d.day} ${m[d.month - 1]} ${d.year}';
    } catch (_) { return iso; }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    return Scaffold(
      backgroundColor: c.bg,
      appBar: AppBar(backgroundColor: c.bg, elevation: 0, title: const Text('Billing & Receipts')),
      body: _loading
          ? Center(child: CircularProgressIndicator(color: AppTheme.accent))
          : _payments.isEmpty
              ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.receipt_long_outlined, color: c.textMut.withOpacity(0.4), size: 52),
                  const SizedBox(height: 12),
                  Text('No payments yet', style: TextStyle(color: c.textSec, fontSize: 14)),
                  const SizedBox(height: 4),
                  Text('Receipts appear here after you subscribe to a plan',
                      style: TextStyle(color: c.textMut, fontSize: 12)),
                ]))
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                  itemCount: _payments.length,
                  itemBuilder: (_, i) {
                    final p = _payments[i] as Map;
                    final ok = p['status'] == 'succeeded';
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: c.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: c.border),
                      ),
                      child: Row(children: [
                        Container(
                          padding: const EdgeInsets.all(9),
                          decoration: BoxDecoration(
                            color: (ok ? AppTheme.homeWin : AppTheme.error).withOpacity(0.12),
                            borderRadius: BorderRadius.circular(10)),
                          child: Icon(ok ? Icons.check_rounded : Icons.close_rounded,
                              color: ok ? AppTheme.homeWin : AppTheme.error, size: 18),
                        ),
                        const SizedBox(width: 12),
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('${(p['tier'] ?? '').toString()[0].toUpperCase()}${(p['tier'] ?? '').toString().substring(1)} plan',
                              style: TextStyle(color: c.textPri, fontSize: 13.5, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 2),
                          Text('${p['invoice_number'] ?? ''} · ${p['card_brand'] ?? ''} •••• ${p['card_last4'] ?? ''}',
                              style: TextStyle(color: c.textMut, fontSize: 10.5)),
                        ])),
                        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text('\$${p['amount']}', style: TextStyle(
                              color: c.textPri, fontSize: 14, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 2),
                          Text(_date(p['created_at']?.toString()),
                              style: TextStyle(color: c.textMut, fontSize: 10.5)),
                        ]),
                      ]),
                    );
                  },
                ),
    );
  }
}
