import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../config/theme.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _email   = TextEditingController();

  bool _loading  = false;
  bool _sent     = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() { _loading = true; _error = null; });
    try {
      await ApiService().forgotPassword(_email.text.trim());
      if (mounted) setState(() => _sent = true);
    } catch (e) {
      setState(() {
        _error = e.toString().replaceAll('Exception:', '').trim();
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.col.bg,
      body: SpotlightBackground(
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Back button row
                Align(
                  alignment: Alignment.centerLeft,
                  child: GestureDetector(
                    onTap: () => context.go('/login'),
                    child: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: context.col.surface2,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: context.col.border),
                      ),
                      child: Icon(Icons.arrow_back_ios_new_rounded,
                          color: context.col.textSec, size: 18),
                    ),
                  ),
                ),

                const SizedBox(height: 36),

                // Icon
                Center(
                  child: Container(
                    width: 80,
                    height: 80,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: AppTheme.primary.withOpacity(0.08),
                      border: Border.all(
                          color: AppTheme.primary.withOpacity(0.4),
                          width: 1.5),
                      boxShadow: [
                        BoxShadow(
                          color: AppTheme.primary.withOpacity(0.25),
                          blurRadius: 28,
                          spreadRadius: 2,
                        ),
                      ],
                    ),
                    child: const Icon(Icons.lock_reset_rounded,
                        size: 38, color: AppTheme.primary),
                  ),
                ),

                const SizedBox(height: 20),

                GradientText(
                  'Forgot Password',
                  style: const TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.5),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Text(
                  _sent
                      ? 'Check your inbox for the reset link.'
                      : 'Enter your email and we\'ll send you a reset link.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                      color: context.col.textMut,
                      fontSize: 13,
                      height: 1.4),
                ),

                const SizedBox(height: 36),

                if (_sent) ...[
                  // ── Success state ──────────────────────────────────────────
                  GlassCard(
                    padding: const EdgeInsets.all(28),
                    borderRadius: BorderRadius.circular(20),
                    child: Column(children: [
                      Container(
                        width: 64,
                        height: 64,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: AppTheme.primary.withOpacity(0.1),
                          border: Border.all(
                              color: AppTheme.primary.withOpacity(0.35)),
                        ),
                        child: const Icon(Icons.mark_email_read_outlined,
                            color: AppTheme.primary, size: 30),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'Check your email for a reset link',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                            color: context.col.textPri,
                            fontSize: 15,
                            fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        _email.text.trim(),
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                            color: AppTheme.primary,
                            fontSize: 13,
                            fontWeight: FontWeight.w600),
                      ),
                    ]),
                  ),
                  const SizedBox(height: 20),
                  GradientButton(
                    label: 'Back to Login',
                    loading: false,
                    onPressed: () => context.go('/login'),
                  ),
                ] else ...[
                  // ── Form state ─────────────────────────────────────────────
                  GlassCard(
                    padding: const EdgeInsets.all(22),
                    borderRadius: BorderRadius.circular(20),
                    child: Form(
                      key: _formKey,
                      child: Column(children: [
                        TextFormField(
                          controller: _email,
                          keyboardType: TextInputType.emailAddress,
                          style: TextStyle(color: context.col.textPri),
                          decoration: InputDecoration(
                            labelText: 'Email',
                            prefixIcon: Icon(Icons.email_outlined,
                                color: context.col.textMut, size: 20),
                          ),
                          validator: (v) => v == null || !v.contains('@')
                              ? 'Enter a valid email'
                              : null,
                        ),

                        if (_error != null) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 14, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppTheme.error.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                  color: AppTheme.error.withOpacity(0.3)),
                            ),
                            child: Row(children: [
                              const Icon(Icons.error_outline,
                                  color: AppTheme.error, size: 16),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(_error!,
                                    style: const TextStyle(
                                        color: AppTheme.error,
                                        fontSize: 13)),
                              ),
                            ]),
                          ),
                        ],

                        const SizedBox(height: 22),

                        SizedBox(
                          width: double.infinity,
                          child: GradientButton(
                            label: 'Send Reset Link',
                            loading: _loading,
                            onPressed: _loading ? null : _submit,
                          ),
                        ),
                      ]),
                    ),
                  ),

                  const SizedBox(height: 20),

                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text(
                      'Remember your password?  ',
                      style: TextStyle(
                          color: context.col.textSec, fontSize: 13),
                    ),
                    GestureDetector(
                      onTap: () => context.go('/login'),
                      child: const Text(
                        'Sign In',
                        style: TextStyle(
                            color: AppTheme.primary,
                            fontWeight: FontWeight.w800,
                            fontSize: 13),
                      ),
                    ),
                  ]),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
