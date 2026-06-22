import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

// ── Dynamic color bundle (ThemeExtension) ─────────────────────────────────

@immutable
class AppColors extends ThemeExtension<AppColors> {
  final Color bg;
  final Color surface;
  final Color surface2;
  final Color border;
  final Color textPri;
  final Color textSec;
  final Color textMut;

  const AppColors({
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.border,
    required this.textPri,
    required this.textSec,
    required this.textMut,
  });

  @override
  AppColors copyWith({
    Color? bg, Color? surface, Color? surface2, Color? border,
    Color? textPri, Color? textSec, Color? textMut,
  }) => AppColors(
    bg:       bg       ?? this.bg,
    surface:  surface  ?? this.surface,
    surface2: surface2 ?? this.surface2,
    border:   border   ?? this.border,
    textPri:  textPri  ?? this.textPri,
    textSec:  textSec  ?? this.textSec,
    textMut:  textMut  ?? this.textMut,
  );

  @override
  AppColors lerp(AppColors? other, double t) {
    if (other == null) return this;
    return AppColors(
      bg:       Color.lerp(bg,       other.bg,       t)!,
      surface:  Color.lerp(surface,  other.surface,  t)!,
      surface2: Color.lerp(surface2, other.surface2, t)!,
      border:   Color.lerp(border,   other.border,   t)!,
      textPri:  Color.lerp(textPri,  other.textPri,  t)!,
      textSec:  Color.lerp(textSec,  other.textSec,  t)!,
      textMut:  Color.lerp(textMut,  other.textMut,  t)!,
    );
  }
}

// BuildContext shorthand: context.col.bg
extension AppColorsX on BuildContext {
  AppColors get col => Theme.of(this).extension<AppColors>()!;
}

// ── App style / skin ─────────────────────────────────────────────────────────
// Two switchable visual identities the user can toggle in Profile › Preferences:
//   classic — the original slate + green look
//   aurora  — the redesigned identity: electric-cyan primary, near-black canvas,
//             neon-green / grey / amber outcome colours.
enum AppSkin { classic, aurora }

// ── Theme notifier ─────────────────────────────────────────────────────────

class ThemeNotifier extends ChangeNotifier {
  ThemeMode _mode = ThemeMode.dark;
  ThemeMode get mode => _mode;
  bool get isDark => _mode == ThemeMode.dark;

  AppSkin _skin = AppSkin.classic;
  AppSkin get skin => _skin;
  bool get isAurora => _skin == AppSkin.aurora;

  // If set, overrides the saved skin at boot (used by the Aurora preview entry).
  final AppSkin? _forceSkin;

  ThemeNotifier({AppSkin? forceSkin}) : _forceSkin = forceSkin {
    if (forceSkin != null) AppTheme.applySkin(forceSkin);
    _skin = forceSkin ?? _skin;
    _load();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    final dark = prefs.getBool('isDarkTheme') ?? true;
    _mode = dark ? ThemeMode.dark : ThemeMode.light;
    _skin = _forceSkin ??
        ((prefs.getString('appSkin') == 'aurora') ? AppSkin.aurora : AppSkin.classic);
    AppTheme.applySkin(_skin);
    AppTheme.applyMode(dark);
    notifyListeners();
  }

  Future<void> toggle() async {
    _mode = _mode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
    AppTheme.applyMode(_mode == ThemeMode.dark);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('isDarkTheme', _mode == ThemeMode.dark);
    notifyListeners();
  }

  Future<void> setSkin(AppSkin skin) async {
    if (_skin == skin) return;
    _skin = skin;
    AppTheme.applySkin(skin);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('appSkin', skin == AppSkin.aurora ? 'aurora' : 'classic');
    notifyListeners();
  }
}

// ── Color palettes ─────────────────────────────────────────────────────────

class AppTheme {
  // ── Brand accents ─────────────────────────────────────────────────────────
  // `primary` is const (used pervasively in const widgets). The three outcome
  // colours + the active dark canvas are skin-dependent (mutable) so the Aurora
  // skin can re-tint the data viz and background at runtime via applySkin().
  static const Color primary = Color(0xFF10B981);
  static const Color blue   = Color(0xFF2563EB);
  static const Color purple = Color(0xFF8B5CF6);
  static const Color amber  = Color(0xFFF59E0B);
  static const Color error  = Color(0xFFEF4444);
  static const Color live   = Color(0xFFEF4444);

  // Aurora brand accent (electric cyan). Used by Aurora-skin widgets only.
  static const Color auroraCyan = Color(0xFF00F2FF);

  // The "active" accent. classic → green (== primary); aurora → electric cyan.
  // New (non-const) Aurora widgets read this; classic const widgets keep `primary`.
  static Color accent = primary;

  // Match-outcome colours (Home / Draw / Away). Prefer these over blue/amber/error
  // in prediction widgets so they re-skin correctly.
  static Color homeWin = const Color(0xFF2563EB); // classic blue  (Aurora: neon green)
  static Color drawClr = const Color(0xFFF59E0B); // classic amber (Aurora: grey)
  static Color awayWin = const Color(0xFFEF4444); // classic red   (Aurora: orange)

  // Active skin (defaults to classic; ThemeNotifier applies the saved one at boot).
  static AppSkin skin = AppSkin.classic;
  static bool get isAurora => skin == AppSkin.aurora;
  static bool isDarkMode = true;

  // Purple AI-branding accent that re-skins to electric cyan in Aurora.
  static Color get aiAccent => isAurora ? accent : purple;

  /// Re-tint the skin-dependent colours + active palettes. Called by
  /// ThemeNotifier; the app is rebuilt afterwards so new ThemeData is read.
  static void applySkin(AppSkin s) {
    skin = s;
    _activeDark  = s == AppSkin.aurora ? _auroraDark : _dark;
    _activeLight = s == AppSkin.aurora ? _auroraLight : _light;
    _retint();
  }

  /// Light/dark switch — the neon Aurora colours need darker, higher-contrast
  /// variants on a white canvas or they become unreadable.
  static void applyMode(bool dark) {
    isDarkMode = dark;
    _retint();
  }

  static void _retint() {
    if (skin == AppSkin.aurora) {
      if (isDarkMode) {
        accent  = auroraCyan;              // electric cyan #00F2FF
        homeWin = const Color(0xFF38FF14); // neon green
        drawClr = const Color(0xFFADAEC0); // grey
        awayWin = const Color(0xFFFB6F24); // orange
      } else {
        accent  = const Color(0xFF0096A8); // deep cyan — readable on white
        homeWin = const Color(0xFF16A34A); // green 600
        drawClr = const Color(0xFF64748B); // slate 500
        awayWin = const Color(0xFFEA580C); // orange 600
      }
    } else {
      accent  = primary;
      homeWin = const Color(0xFF2563EB);
      drawClr = const Color(0xFFF59E0B);
      awayWin = const Color(0xFFEF4444);
    }
  }

  // ── Dark palette (static const — safe for use in places without context) ─
  // Matched to the web frontend's CSS variables (slate palette).
  static const Color bg        = Color(0xFF0A0F1E);   // --bg-base
  static const Color surface   = Color(0xFF111827);   // --bg-surface
  static const Color surface2  = Color(0xFF1E293B);   // --bg-elevated
  static const Color border    = Color(0xFF334155);   // --border-default
  static const Color textPri   = Color(0xFFF1F5F9);   // --text-primary
  static const Color textSec   = Color(0xFF94A3B8);   // --text-secondary
  static const Color textMut   = Color(0xFF475569);   // --text-muted

  // ── League accent colors ─────────────────────────────────────────────────
  static const Color plPurple      = Color(0xFF3D195B);
  static const Color laLigaOrange  = Color(0xFFEE8707);
  static const Color bundesRed     = Color(0xFFD20515);
  static const Color serieBlue     = Color(0xFF024494);
  static const Color ligue1Navy    = Color(0xFF091C3E);
  static const Color uclBlue       = Color(0xFF1A3A6B);
  static const Color uelOrange     = Color(0xFFC25E00);

  // ── Dark AppColors ────────────────────────────────────────────────────────
  static const AppColors _dark = AppColors(
    bg:       Color(0xFF0A0F1E),
    surface:  Color(0xFF111827),
    surface2: Color(0xFF1E293B),
    border:   Color(0xFF334155),
    textPri:  Color(0xFFF1F5F9),
    textSec:  Color(0xFF94A3B8),
    textMut:  Color(0xFF475569),
  );

  // ── Light AppColors ───────────────────────────────────────────────────────
  static const AppColors _light = AppColors(
    bg:       Color(0xFFF1F5F9),
    surface:  Color(0xFFFFFFFF),
    surface2: Color(0xFFF8FAFC),
    border:   Color(0xFFE2E8F0),
    textPri:  Color(0xFF0F172A),
    textSec:  Color(0xFF475569),
    textMut:  Color(0xFF94A3B8),
  );

  // ── Aurora dark AppColors (the redesign canvas: #1A1824 base, near-black cards) ──
  static const AppColors _auroraDark = AppColors(
    bg:       Color(0xFF1A1824),   // brand base #1A1824 (page background)
    surface:  Color(0xFF100E18),   // near-black cards sit on the base
    surface2: Color(0xFF221F30),   // lifted chips / inset rows
    border:   Color(0xFF2C2937),
    textPri:  Color(0xFFF4F5FB),
    textSec:  Color(0xFFA0AEC0),
    textMut:  Color(0xFF6B7280),
  );

  // ── Aurora light AppColors (cool off-white canvas, designed for the skin) ──
  static const AppColors _auroraLight = AppColors(
    bg:       Color(0xFFF4F6FB),
    surface:  Color(0xFFFFFFFF),
    surface2: Color(0xFFEDF0F7),
    border:   Color(0xFFDCE1EC),
    textPri:  Color(0xFF14121E),
    textSec:  Color(0xFF4A5568),
    textMut:  Color(0xFF8A94A6),
  );

  // The palettes currently in effect (swapped by applySkin).
  static AppColors _activeDark = _dark;
  static AppColors _activeLight = _light;

  // ── Dark ThemeData ─────────────────────────────────────────────────────────
  static ThemeData get dark => ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    // Arabic glyphs fall back to Cairo so RTL text isn't rendered as boxes.
    fontFamilyFallback: const ['Cairo'],
    scaffoldBackgroundColor: _activeDark.bg,
    colorScheme: ColorScheme.dark(
      primary: accent,
      secondary: purple,
      surface: _activeDark.surface,
      error: error,
    ),
    extensions: [_activeDark],
    appBarTheme: AppBarTheme(
      backgroundColor: _activeDark.surface,
      foregroundColor: _activeDark.textPri,
      elevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(
        color: _activeDark.textPri,
        fontSize: 17,
        fontWeight: FontWeight.w700,
        letterSpacing: 0.3,
      ),
    ),
    bottomNavigationBarTheme: BottomNavigationBarThemeData(
      backgroundColor: _activeDark.surface,
      selectedItemColor: accent,
      unselectedItemColor: _activeDark.textMut,
      type: BottomNavigationBarType.fixed,
      elevation: 0,
      selectedLabelStyle: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
      unselectedLabelStyle: const TextStyle(fontSize: 11),
    ),
    cardTheme: CardThemeData(
      color: _activeDark.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: _activeDark.border, width: 0.8),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: _activeDark.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: _activeDark.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: _activeDark.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: accent, width: 1.5),
      ),
      labelStyle: TextStyle(color: _activeDark.textSec),
      hintStyle: TextStyle(color: _activeDark.textMut),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: accent,
        foregroundColor: Colors.black,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        padding: const EdgeInsets.symmetric(vertical: 15),
        textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
      ),
    ),
    textTheme: TextTheme(
      headlineLarge: TextStyle(color: _activeDark.textPri, fontWeight: FontWeight.w800),
      headlineMedium: TextStyle(color: _activeDark.textPri, fontWeight: FontWeight.w700),
      titleLarge: TextStyle(color: _activeDark.textPri, fontWeight: FontWeight.w700),
      titleMedium: TextStyle(color: _activeDark.textPri, fontWeight: FontWeight.w600),
      bodyLarge: TextStyle(color: _activeDark.textPri),
      bodyMedium: TextStyle(color: _activeDark.textSec),
      bodySmall: TextStyle(color: _activeDark.textMut),
      labelSmall: TextStyle(color: _activeDark.textMut),
    ),
    dividerColor: _activeDark.border,
    dividerTheme: DividerThemeData(color: _activeDark.border, thickness: 0.8),
  );

  // ── Light ThemeData ────────────────────────────────────────────────────────
  static ThemeData get light => ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    // Arabic glyphs fall back to Cairo so RTL text isn't rendered as boxes.
    fontFamilyFallback: const ['Cairo'],
    scaffoldBackgroundColor: _activeLight.bg,
    colorScheme: ColorScheme.light(
      primary: primary,
      secondary: purple,
      surface: _activeLight.surface,
      error: error,
    ),
    extensions: [_activeLight],
    appBarTheme: AppBarTheme(
      backgroundColor: _activeLight.surface,
      foregroundColor: _activeLight.textPri,
      elevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(
        color: _activeLight.textPri,
        fontSize: 17,
        fontWeight: FontWeight.w700,
        letterSpacing: 0.3,
      ),
    ),
    bottomNavigationBarTheme: BottomNavigationBarThemeData(
      backgroundColor: _activeLight.surface,
      selectedItemColor: primary,
      unselectedItemColor: _activeLight.textMut,
      type: BottomNavigationBarType.fixed,
      elevation: 0,
      selectedLabelStyle: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
      unselectedLabelStyle: const TextStyle(fontSize: 11),
    ),
    cardTheme: CardThemeData(
      color: _activeLight.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: _activeLight.border, width: 0.8),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: _activeLight.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: _activeLight.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: _activeLight.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: primary, width: 1.5),
      ),
      labelStyle: TextStyle(color: _activeLight.textSec),
      hintStyle: TextStyle(color: _activeLight.textMut),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: primary,
        foregroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        padding: const EdgeInsets.symmetric(vertical: 15),
        textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
      ),
    ),
    textTheme: TextTheme(
      headlineLarge: TextStyle(color: _activeLight.textPri, fontWeight: FontWeight.w800),
      headlineMedium: TextStyle(color: _activeLight.textPri, fontWeight: FontWeight.w700),
      titleLarge: TextStyle(color: _activeLight.textPri, fontWeight: FontWeight.w700),
      titleMedium: TextStyle(color: _activeLight.textPri, fontWeight: FontWeight.w600),
      bodyLarge: TextStyle(color: _activeLight.textPri),
      bodyMedium: TextStyle(color: _activeLight.textSec),
      bodySmall: TextStyle(color: _activeLight.textMut),
      labelSmall: TextStyle(color: _activeLight.textMut),
    ),
    dividerColor: _activeLight.border,
    dividerTheme: DividerThemeData(color: _activeLight.border, thickness: 0.8),
  );
}

// ── League metadata ──────────────────────────────────────────────────────────

class LeagueMeta {
  final int id;
  final String name;
  final String flag;
  final Color color;
  const LeagueMeta({required this.id, required this.name, required this.flag, required this.color});
}

const List<LeagueMeta> kSupportedLeagues = [
  LeagueMeta(id: 39,  name: 'Premier League',    flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', color: Color(0xFF3D195B)),
  LeagueMeta(id: 140, name: 'La Liga',            flag: '🇪🇸', color: Color(0xFFEE8707)),
  LeagueMeta(id: 78,  name: 'Bundesliga',         flag: '🇩🇪', color: Color(0xFFD20515)),
  LeagueMeta(id: 135, name: 'Serie A',            flag: '🇮🇹', color: Color(0xFF024494)),
  LeagueMeta(id: 61,  name: 'Ligue 1',            flag: '🇫🇷', color: Color(0xFF091C3E)),
  LeagueMeta(id: 2,   name: 'Champions League',   flag: '🏆', color: Color(0xFF1A3A6B)),
  LeagueMeta(id: 3,   name: 'Europa League',      flag: '🌍', color: Color(0xFFC25E00)),
  LeagueMeta(id: 40,  name: 'Championship',       flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', color: Color(0xFF1E40AF)),
  LeagueMeta(id: 88,  name: 'Eredivisie',         flag: '🇳🇱', color: Color(0xFFFF6900)),
  LeagueMeta(id: 94,  name: 'Primeira Liga',      flag: '🇵🇹', color: Color(0xFF1B5E20)),
  LeagueMeta(id: 144, name: 'Belgian Pro League', flag: '🇧🇪', color: Color(0xFFB71C1C)),
  LeagueMeta(id: 179, name: 'Scottish Prem',      flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', color: Color(0xFF003876)),
  LeagueMeta(id: 203, name: 'Süper Lig',          flag: '🇹🇷', color: Color(0xFFC8102E)),
  LeagueMeta(id: 197, name: 'Super League Greece',flag: '🇬🇷', color: Color(0xFF1565C0)),
  LeagueMeta(id: 1,   name: 'World Cup',          flag: '🌐', color: Color(0xFFC9A84C)),
  LeagueMeta(id: 9,   name: 'Copa America',       flag: '🏅', color: Color(0xFF003DA5)),
];
