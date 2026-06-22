import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../config/theme.dart';
import '../services/api_service.dart';

/// Card checkout bottom sheet (demo gateway — validates like a real one).
/// Returns the receipt map on success, or null if dismissed.
Future<Map<String, dynamic>?> showPaymentSheet(
  BuildContext context, {
  required String tier,
  required String planLabel,
  required String price,
}) {
  return showModalBottomSheet<Map<String, dynamic>>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _PaymentSheet(tier: tier, planLabel: planLabel, price: price),
  );
}

class _PaymentSheet extends StatefulWidget {
  final String tier, planLabel, price;
  const _PaymentSheet({required this.tier, required this.planLabel, required this.price});

  @override
  State<_PaymentSheet> createState() => _PaymentSheetState();
}

class _PaymentSheetState extends State<_PaymentSheet> {
  final _number = TextEditingController();
  final _expiry = TextEditingController();
  final _cvc = TextEditingController();
  final _name = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _number.dispose(); _expiry.dispose(); _cvc.dispose(); _name.dispose();
    super.dispose();
  }

  Future<void> _pay() async {
    final exp = _expiry.text.split('/');
    setState(() { _busy = true; _error = null; });
    try {
      final res = await ApiService().checkout(widget.tier, {
        'number': _number.text,
        'exp_month': exp.isNotEmpty ? int.tryParse(exp[0].trim()) ?? 0 : 0,
        'exp_year': exp.length > 1 ? int.tryParse(exp[1].trim()) ?? 0 : 0,
        'cvc': _cvc.text,
        'name': _name.text,
      });
      final data = res.data is Map ? (res.data['data'] ?? res.data) as Map : {};
      if (!mounted) return;
      Navigator.pop(context, Map<String, dynamic>.from(data['receipt'] as Map? ?? {}));
    } on DioException catch (e) {
      // Gateway declines arrive as 402 with {error, decline_code} in the body.
      final body = e.response?.data;
      final msg = (body is Map ? (body['error'] ?? body['message']) : null)?.toString() ??
          'Payment failed. Please check your connection and try again.';
      if (mounted) setState(() { _busy = false; _error = msg; });
    } catch (_) {
      if (mounted) setState(() { _busy = false; _error = 'Payment failed. Please try again.'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.col;
    final inset = MediaQuery.of(context).viewInsets.bottom;
    return Container(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + inset),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Center(child: Container(width: 42, height: 4,
          decoration: BoxDecoration(color: c.border, borderRadius: BorderRadius.circular(2)))),
        const SizedBox(height: 16),
        Row(children: [
          Container(
            padding: const EdgeInsets.all(9),
            decoration: BoxDecoration(
              color: AppTheme.accent.withOpacity(0.12),
              borderRadius: BorderRadius.circular(12)),
            child: Icon(Icons.lock_rounded, color: AppTheme.accent, size: 18),
          ),
          const SizedBox(width: 10),
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Secure checkout', style: TextStyle(
                color: c.textPri, fontSize: 16, fontWeight: FontWeight.w800)),
            Text('${widget.planLabel} plan · ${widget.price}/month',
                style: TextStyle(color: c.textMut, fontSize: 11.5)),
          ]),
        ]),
        const SizedBox(height: 18),

        _field(context, 'Card number', _number, hint: '4242 4242 4242 4242',
            keyboard: TextInputType.number,
            formatters: [FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(19), _CardNumberFormatter()]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: _field(context, 'Expiry', _expiry, hint: 'MM/YY',
              keyboard: TextInputType.number,
              formatters: [FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(5), _ExpiryFormatter()])),
          const SizedBox(width: 10),
          Expanded(child: _field(context, 'CVC', _cvc, hint: '123',
              keyboard: TextInputType.number,
              formatters: [FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(4)])),
        ]),
        const SizedBox(height: 10),
        _field(context, 'Cardholder name', _name, hint: 'Name on card'),

        if (_error != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(10),
            width: double.infinity,
            decoration: BoxDecoration(
              color: AppTheme.error.withOpacity(0.10),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppTheme.error.withOpacity(0.4))),
            child: Text(_error!, style: TextStyle(color: AppTheme.error, fontSize: 12)),
          ),
        ],
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: ElevatedButton(
            onPressed: _busy ? null : _pay,
            style: ElevatedButton.styleFrom(
              backgroundColor: AppTheme.accent,
              foregroundColor: Colors.black,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: _busy
                ? const SizedBox(width: 20, height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.black))
                : Text('Pay ${widget.price}',
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          ),
        ),
        const SizedBox(height: 8),
        Center(child: Text('Demo gateway — no real charge. Test card: 4242 4242 4242 4242',
            style: TextStyle(color: c.textMut, fontSize: 10))),
      ]),
    );
  }

  Widget _field(BuildContext context, String label, TextEditingController ctrl,
      {String? hint, TextInputType? keyboard, List<TextInputFormatter>? formatters}) {
    final c = context.col;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(label, style: TextStyle(color: c.textSec, fontSize: 11, fontWeight: FontWeight.w600)),
      const SizedBox(height: 5),
      TextField(
        controller: ctrl,
        keyboardType: keyboard,
        inputFormatters: formatters,
        style: TextStyle(color: c.textPri, fontSize: 14, letterSpacing: 0.5),
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: TextStyle(color: c.textMut.withOpacity(0.6)),
          filled: true, fillColor: c.surface2,
          contentPadding: const EdgeInsets.symmetric(horizontal: 13, vertical: 12),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(11), borderSide: BorderSide.none),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(11),
            borderSide: BorderSide(color: c.border, width: 0.8)),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(11),
            borderSide: BorderSide(color: AppTheme.accent, width: 1.4)),
        ),
      ),
    ]);
  }
}

/// "4242424242424242" → "4242 4242 4242 4242"
class _CardNumberFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue old, TextEditingValue v) {
    final digits = v.text.replaceAll(' ', '');
    final buf = StringBuffer();
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && i % 4 == 0) buf.write(' ');
      buf.write(digits[i]);
    }
    return TextEditingValue(
      text: buf.toString(),
      selection: TextSelection.collapsed(offset: buf.length),
    );
  }
}

/// "1227" → "12/27"
class _ExpiryFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue old, TextEditingValue v) {
    final digits = v.text.replaceAll('/', '');
    final buf = StringBuffer();
    for (var i = 0; i < digits.length && i < 4; i++) {
      if (i == 2) buf.write('/');
      buf.write(digits[i]);
    }
    return TextEditingValue(
      text: buf.toString(),
      selection: TextSelection.collapsed(offset: buf.length),
    );
  }
}
