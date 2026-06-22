import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// App-wide language support: English, Arabic (RTL), French, Spanish.
///
/// Usage in any widget:  `context.tr('profile')`
/// Switch language:       `context.read<LocaleNotifier>().setLanguage('ar')`
///
/// New strings: add a key to [_strings] with all four translations, then call
/// `context.tr('your_key')`. Missing translations fall back to English, then
/// to the key itself, so the app never crashes on an untranslated string.
class LocaleNotifier extends ChangeNotifier {
  static const _prefsKey = 'appLanguage';
  Locale _locale = const Locale('en');

  LocaleNotifier() {
    _load();
  }

  Locale get locale => _locale;
  String get code => _locale.languageCode;

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_prefsKey);
    if (saved != null && AppLocalizations.isSupported(saved)) {
      _locale = Locale(saved);
      notifyListeners();
    }
  }

  Future<void> setLanguage(String code) async {
    if (!AppLocalizations.isSupported(code) || code == _locale.languageCode) return;
    _locale = Locale(code);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsKey, code);
  }
}

/// Static translation table + lookup. Driven by [LocaleNotifier] via
/// `MaterialApp.locale`, so changing the locale rebuilds the whole tree.
class AppLocalizations {
  /// Languages offered in the picker — code, English name, native name, flag.
  static const languages = <Map<String, String>>[
    {'code': 'en', 'name': 'English',  'native': 'English',  'flag': '🇬🇧'},
    {'code': 'ar', 'name': 'Arabic',   'native': 'العربية',   'flag': '🇸🇦'},
    {'code': 'fr', 'name': 'French',   'native': 'Français',  'flag': '🇫🇷'},
    {'code': 'es', 'name': 'Spanish',  'native': 'Español',   'flag': '🇪🇸'},
  ];

  static List<Locale> get supportedLocales =>
      languages.map((l) => Locale(l['code']!)).toList();

  static bool isSupported(String code) =>
      languages.any((l) => l['code'] == code);

  static String nativeName(String code) =>
      languages.firstWhere((l) => l['code'] == code,
          orElse: () => languages.first)['native']!;

  /// key → { en, ar, fr, es }
  static const Map<String, Map<String, String>> _strings = {
    // ── Bottom navigation ────────────────────────────────────────────────
    'nav_matches':  {'en': 'Matches',  'ar': 'المباريات', 'fr': 'Matchs',    'es': 'Partidos'},
    'nav_live':     {'en': 'Live',     'ar': 'مباشر',     'fr': 'En direct', 'es': 'En vivo'},
    'nav_ai_picks': {'en': 'AI Picks', 'ar': 'اختيارات الذكاء', 'fr': 'Pronostics IA', 'es': 'Pronósticos IA'},
    'nav_explore':  {'en': 'Explore',  'ar': 'استكشاف',   'fr': 'Explorer',  'es': 'Explorar'},
    'nav_news':     {'en': 'News',     'ar': 'الأخبار',   'fr': 'Actualités','es': 'Noticias'},
    'nav_profile':  {'en': 'Profile',  'ar': 'الملف',     'fr': 'Profil',    'es': 'Perfil'},

    // ── Profile screen ───────────────────────────────────────────────────
    'profile':        {'en': 'Profile',   'ar': 'الملف الشخصي', 'fr': 'Profil',     'es': 'Perfil'},
    'qa_ai_stats':    {'en': 'AI Stats',  'ar': 'إحصائيات الذكاء', 'fr': 'Stats IA',   'es': 'Estadísticas IA'},
    'qa_favorites':   {'en': 'Favorites', 'ar': 'المفضلة',     'fr': 'Favoris',    'es': 'Favoritos'},
    'qa_alerts':      {'en': 'Alerts',    'ar': 'التنبيهات',   'fr': 'Alertes',    'es': 'Alertas'},

    'sec_account':     {'en': 'ACCOUNT',     'ar': 'الحساب',     'fr': 'COMPTE',       'es': 'CUENTA'},
    'sec_tools':       {'en': 'TOOLS',       'ar': 'الأدوات',    'fr': 'OUTILS',       'es': 'HERRAMIENTAS'},
    'sec_preferences': {'en': 'PREFERENCES', 'ar': 'التفضيلات',  'fr': 'PRÉFÉRENCES',  'es': 'PREFERENCIAS'},
    'sec_support':     {'en': 'SUPPORT',     'ar': 'الدعم',      'fr': 'ASSISTANCE',   'es': 'SOPORTE'},

    'edit_profile':  {'en': 'Edit Profile',        'ar': 'تعديل الملف الشخصي', 'fr': 'Modifier le profil', 'es': 'Editar perfil'},
    'security':      {'en': 'Security',            'ar': 'الأمان',          'fr': 'Sécurité',          'es': 'Seguridad'},
    'billing':       {'en': 'Billing & Receipts',  'ar': 'الفواتير والإيصالات', 'fr': 'Facturation et reçus', 'es': 'Facturación y recibos'},

    'power_rankings':       {'en': 'Power Rankings', 'ar': 'تصنيف القوة',  'fr': 'Classement de puissance', 'es': 'Ranking de poder'},
    'top_scorers':          {'en': 'Top Scorers',    'ar': 'الهدافون',      'fr': 'Meilleurs buteurs',       'es': 'Goleadores'},
    'standings':            {'en': 'Standings',      'ar': 'الترتيب',       'fr': 'Classement',              'es': 'Clasificación'},
    'coach_dashboard':      {'en': 'Coach Dashboard','ar': 'لوحة المدرب',   'fr': "Tableau de l'entraîneur", 'es': 'Panel del entrenador'},
    'coach_dashboard_sub':  {'en': 'Team analytics & scouting', 'ar': 'تحليلات الفريق والاستكشاف', 'fr': "Analyses d'équipe et recrutement", 'es': 'Análisis de equipo y ojeo'},
    'coach_pick_team':      {'en': 'Coach Dashboard — pick a team', 'ar': 'لوحة المدرب — اختر فريقاً', 'fr': "Tableau de l'entraîneur — choisissez une équipe", 'es': 'Panel del entrenador — elige un equipo'},
    'upgrade_plan':         {'en': 'Upgrade Plan',   'ar': 'ترقية الخطة',   'fr': 'Améliorer le forfait',    'es': 'Mejorar plan'},
    'upgrade_plan_sub':     {'en': 'View available subscription tiers', 'ar': 'عرض باقات الاشتراك المتاحة', 'fr': 'Voir les abonnements disponibles', 'es': 'Ver planes de suscripción'},

    'appearance':     {'en': 'Appearance',          'ar': 'المظهر',       'fr': 'Apparence',   'es': 'Apariencia'},
    'mode_dark_sub':  {'en': 'Dark — Aurora night', 'ar': 'داكن — أورورا ليلاً', 'fr': 'Sombre — Aurora nuit', 'es': 'Oscuro — Aurora noche'},
    'mode_light_sub': {'en': 'Light — Aurora day',  'ar': 'فاتح — أورورا نهاراً', 'fr': 'Clair — Aurora jour',  'es': 'Claro — Aurora día'},
    'language':       {'en': 'Language',            'ar': 'اللغة',        'fr': 'Langue',      'es': 'Idioma'},
    'choose_language':{'en': 'Choose language',     'ar': 'اختر اللغة',   'fr': 'Choisir la langue', 'es': 'Elegir idioma'},

    'how_ai_works': {'en': 'How the AI Works', 'ar': 'كيف يعمل الذكاء الاصطناعي', 'fr': "Comment fonctionne l'IA", 'es': 'Cómo funciona la IA'},
    'help_support': {'en': 'Help & Support',   'ar': 'المساعدة والدعم',  'fr': 'Aide et assistance', 'es': 'Ayuda y soporte'},
    'about':        {'en': 'About',            'ar': 'حول التطبيق',      'fr': 'À propos',           'es': 'Acerca de'},

    'sign_out': {'en': 'Sign Out', 'ar': 'تسجيل الخروج', 'fr': 'Se déconnecter', 'es': 'Cerrar sesión'},
    'admin':    {'en': 'ADMIN',    'ar': 'مشرف',         'fr': 'ADMIN',          'es': 'ADMIN'},
    'user':     {'en': 'USER',     'ar': 'مستخدم',       'fr': 'UTILISATEUR',    'es': 'USUARIO'},
  };

  static String translate(String key, String langCode) {
    final entry = _strings[key];
    if (entry == null) return key;
    return entry[langCode] ?? entry['en'] ?? key;
  }
}

/// `context.tr('key')` — resolves against the current locale, rebuilds when the
/// locale changes (because MaterialApp.locale drives Localizations).
extension Tr on BuildContext {
  String tr(String key) =>
      AppLocalizations.translate(key, Localizations.localeOf(this).languageCode);
}
