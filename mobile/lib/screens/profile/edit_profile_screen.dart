import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../config/theme.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../widgets/visual_components.dart';

class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _email;
  late final TextEditingController _bio;
  late final TextEditingController _team;

  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final user = context.read<AuthProvider>().user;
    _name  = TextEditingController(text: user?['full_name'] ?? user?['name'] ?? '');
    _email = TextEditingController(text: user?['email'] ?? '');
    _bio   = TextEditingController(text: user?['bio'] ?? '');
    _team  = TextEditingController(text: user?['favorite_team'] ?? '');
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _bio.dispose();
    _team.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() { _loading = true; _error = null; });
    try {
      await ApiService().updateProfile({
        'full_name':      _name.text.trim(),
        'bio':            _bio.text.trim(),
        'favorite_team':  _team.text.trim(),
      });
      // Refresh local auth user
      await context.read<AuthProvider>().refreshProfile();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Profile updated'),
            backgroundColor: AppTheme.primary,
          ),
        );
        Navigator.pop(context);
      }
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
      appBar: AppBar(
        backgroundColor: context.col.bg,
        elevation: 0,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_ios_new_rounded,
              color: context.col.textPri, size: 20),
          onPressed: () => Navigator.pop(context),
        ),
        title: GradientText(
          'Edit Profile',
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        centerTitle: true,
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(
            height: 0.8,
            color: AppTheme.primary.withOpacity(0.12),
          ),
        ),
      ),
      body: AnimatedBackground(
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
            child: Form(
              key: _formKey,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                GlassCard(
                  padding: const EdgeInsets.all(20),
                  borderRadius: BorderRadius.circular(18),
                  child: Column(children: [
                    _buildField(
                      controller: _name,
                      label: 'Full Name',
                      icon: Icons.person_outline_rounded,
                      validator: (v) =>
                          v == null || v.trim().isEmpty ? 'Name is required' : null,
                    ),
                    const SizedBox(height: 14),
                    _buildField(
                      controller: _email,
                      label: 'Email',
                      icon: Icons.email_outlined,
                      readOnly: true,
                      hint: 'Email cannot be changed',
                    ),
                    const SizedBox(height: 14),
                    _buildField(
                      controller: _bio,
                      label: 'Bio (optional)',
                      icon: Icons.notes_rounded,
                      maxLines: 3,
                    ),
                    const SizedBox(height: 14),
                    _buildField(
                      controller: _team,
                      label: 'Favorite Team (optional)',
                      icon: Icons.sports_soccer_rounded,
                    ),
                  ]),
                ),

                if (_error != null) ...[
                  const SizedBox(height: 14),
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
                                color: AppTheme.error, fontSize: 13)),
                      ),
                    ]),
                  ),
                ],

                const SizedBox(height: 24),

                GradientButton(
                  label: 'Save Changes',
                  loading: _loading,
                  onPressed: _loading ? null : _save,
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildField({
    required TextEditingController controller,
    required String label,
    required IconData icon,
    bool readOnly = false,
    String? hint,
    int maxLines = 1,
    String? Function(String?)? validator,
  }) {
    return TextFormField(
      controller: controller,
      readOnly: readOnly,
      maxLines: maxLines,
      style: TextStyle(
        color: readOnly ? context.col.textMut : context.col.textPri,
      ),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        hintStyle: TextStyle(color: context.col.textMut, fontSize: 12),
        prefixIcon: Icon(icon, color: context.col.textMut, size: 20),
        filled: readOnly,
        fillColor: readOnly ? context.col.surface2.withOpacity(0.5) : null,
      ),
      validator: validator,
    );
  }
}
