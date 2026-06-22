import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:provider/provider.dart';
import 'config/theme.dart';
import 'config/app_localizations.dart';
import 'providers/auth_provider.dart';
import 'services/api_service.dart';
import 'router.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await ApiService().init();
  // Aurora is the app's one and only visual identity.
  runApp(const FootballAIApp(forceSkin: AppSkin.aurora));
}

/// Lets every scrollable (league tabs, date strips, lists, carousels) be
/// dragged with the mouse on web/desktop — i.e. treat the cursor like a finger,
/// in addition to the usual touch/trackpad/wheel.
class AppScrollBehavior extends MaterialScrollBehavior {
  const AppScrollBehavior();
  @override
  Set<PointerDeviceKind> get dragDevices => {
        PointerDeviceKind.touch,
        PointerDeviceKind.mouse,
        PointerDeviceKind.trackpad,
        PointerDeviceKind.stylus,
        PointerDeviceKind.invertedStylus,
      };
}

class FootballAIApp extends StatefulWidget {
  // When set, the app boots straight into this skin (used by the Aurora
  // preview entry point) instead of the user's saved choice.
  final AppSkin? forceSkin;
  const FootballAIApp({super.key, this.forceSkin});
  @override
  State<FootballAIApp> createState() => _FootballAIAppState();
}

class _FootballAIAppState extends State<FootballAIApp> {
  late final AuthProvider _auth;
  late final ThemeNotifier _themeNotifier;
  late final LocaleNotifier _localeNotifier;
  bool _booted = false;

  @override
  void initState() {
    super.initState();
    _auth = AuthProvider();
    _themeNotifier = ThemeNotifier(forceSkin: widget.forceSkin);
    _localeNotifier = LocaleNotifier();
    _auth.tryAutoLogin().then((_) {
      if (mounted) setState(() => _booted = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (!_booted) {
      return MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: AppTheme.dark,
        home: Scaffold(
          backgroundColor: AppTheme.bg,
          body: Center(child: CircularProgressIndicator(color: AppTheme.primary)),
        ),
      );
    }

    return MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: _auth),
        ChangeNotifierProvider<ThemeNotifier>.value(value: _themeNotifier),
        ChangeNotifierProvider<LocaleNotifier>.value(value: _localeNotifier),
      ],
      child: Consumer2<ThemeNotifier, LocaleNotifier>(
        builder: (context, themeNotifier, localeNotifier, _) {
          final router = buildRouter(context.read<AuthProvider>());
          // Let the API layer deep-link to the plan screen on a 403 upgrade gate.
          upgradeNavigator = () => router.go('/subscription');
          const localizationsDelegates = <LocalizationsDelegate>[
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ];
          final app = MaterialApp.router(
            title: 'NexGoal',
            debugShowCheckedModeBanner: false,
            scaffoldMessengerKey: rootMessengerKey,
            scrollBehavior: const AppScrollBehavior(),
            theme: AppTheme.light,
            darkTheme: AppTheme.dark,
            themeMode: themeNotifier.mode,
            locale: localeNotifier.locale,
            supportedLocales: AppLocalizations.supportedLocales,
            localizationsDelegates: localizationsDelegates,
            routerConfig: router,
          );

          if (kIsWeb) {
            return MaterialApp(
              debugShowCheckedModeBanner: false,
              scrollBehavior: const AppScrollBehavior(),
              theme: AppTheme.light,
              darkTheme: AppTheme.dark,
              themeMode: themeNotifier.mode,
              locale: localeNotifier.locale,
              supportedLocales: AppLocalizations.supportedLocales,
              localizationsDelegates: localizationsDelegates,
              home: _PhoneShell(child: app),
            );
          }

          return app;
        },
      ),
    );
  }
}

// ── Phone shell ───────────────────────────────────────────────────────────────

class _PhoneShell extends StatelessWidget {
  final Widget child;
  const _PhoneShell({required this.child});

  static const double _phoneW = 393.0;
  static const double _phoneH = 852.0;
  static const double _radius = 52.0;
  static const double _bezel  = 9.0;

  // Safe area insets injected into the app
  static const double _topInset    = 59.0; // Dynamic Island + status bar
  static const double _bottomInset = 30.0; // Home indicator

  @override
  Widget build(BuildContext context) {
    final screenH = MediaQuery.of(context).size.height;
    final screenW = MediaQuery.of(context).size.width;

    final shellW = _phoneW + _bezel * 2;
    final shellH = _phoneH + _bezel * 2;

    final scaleH = (screenH - 32) / shellH;
    final scaleW = (screenW - 40) / shellW;
    final scale  = (scaleH < scaleW ? scaleH : scaleW).clamp(0.45, 1.0);

    return Scaffold(
      backgroundColor: const Color(0xFF06080F),
      body: Stack(children: [
        // Background glow
        Center(
          child: Container(
            width: shellW * scale + 160,
            height: shellH * scale + 160,
            decoration: BoxDecoration(
              gradient: RadialGradient(colors: [
                AppTheme.primary.withOpacity(0.07),
                AppTheme.purple.withOpacity(0.04),
                Colors.transparent,
              ]),
            ),
          ),
        ),

        Center(
          child: Transform.scale(
            scale: scale,
            child: SizedBox(
              width: shellW,
              height: shellH,
              child: Stack(alignment: Alignment.center, children: [

                // Outer phone body
                Positioned.fill(
                  child: Container(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(_radius),
                      gradient: const LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [Color(0xFF2C2C30), Color(0xFF1C1C1F), Color(0xFF101013)],
                        stops: [0, 0.5, 1],
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withOpacity(0.85),
                          blurRadius: 60, spreadRadius: 8,
                          offset: const Offset(0, 24),
                        ),
                        BoxShadow(
                          color: Colors.white.withOpacity(0.05),
                          blurRadius: 1,
                          offset: const Offset(-1, -1),
                        ),
                      ],
                    ),
                  ),
                ),

                // Screen
                Positioned(
                  left: _bezel, right: _bezel,
                  top: _bezel, bottom: _bezel,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(_radius - _bezel),
                    child: MediaQuery(
                      // Inject phone safe-area insets so SafeArea works correctly
                      data: MediaQueryData(
                        size: const Size(_phoneW, _phoneH),
                        devicePixelRatio: 3.0,
                        padding: const EdgeInsets.only(
                          top: _topInset,
                          bottom: _bottomInset,
                        ),
                        viewPadding: const EdgeInsets.only(
                          top: _topInset,
                          bottom: _bottomInset,
                        ),
                      ),
                      child: Stack(children: [
                        // App content
                        child,

                        // Status bar (sits on top, non-interactive)
                        Positioned(
                          top: 0, left: 0, right: 0,
                          child: _StatusBar(),
                        ),

                        // Dynamic Island
                        Positioned(
                          top: 11, left: 0, right: 0,
                          child: Center(
                            child: Container(
                              width: 120, height: 35,
                              decoration: BoxDecoration(
                                color: Colors.black,
                                borderRadius: BorderRadius.circular(20),
                              ),
                            ),
                          ),
                        ),

                        // Home indicator
                        Positioned(
                          bottom: 8, left: 0, right: 0,
                          child: Center(
                            child: Container(
                              width: 130, height: 5,
                              decoration: BoxDecoration(
                                color: Colors.white.withOpacity(0.28),
                                borderRadius: BorderRadius.circular(3),
                              ),
                            ),
                          ),
                        ),
                      ]),
                    ),
                  ),
                ),

                // Side buttons
                Positioned(right: -2, top: _phoneH * 0.30,
                  child: const _SideButton(height: 76)),
                Positioned(left: -2, top: _phoneH * 0.18,
                  child: const _SideButton(height: 30)),
                Positioned(left: -2, top: _phoneH * 0.26,
                  child: const _SideButton(height: 60)),
                Positioned(left: -2, top: _phoneH * 0.26 + 68,
                  child: const _SideButton(height: 60)),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}

// ── Status bar ────────────────────────────────────────────────────────────────

class _StatusBar extends StatefulWidget {
  @override
  State<_StatusBar> createState() => _StatusBarState();
}

class _StatusBarState extends State<_StatusBar> {
  late String _time;

  @override
  void initState() {
    super.initState();
    _updateTime();
    // Update every 30s
    Future.doWhile(() async {
      await Future.delayed(const Duration(seconds: 30));
      if (!mounted) return false;
      setState(_updateTime);
      return true;
    });
  }

  void _updateTime() {
    final now = DateTime.now();
    _time = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 50,
      child: Row(children: [
        const SizedBox(width: 24),
        Text(_time,
          style: const TextStyle(
            color: Colors.white, fontSize: 15,
            fontWeight: FontWeight.w700, letterSpacing: 0.2)),
        const Spacer(),
        // Signal bars
        Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: List.generate(4, (i) => Container(
            width: 3, height: 5.0 + i * 3.0,
            margin: const EdgeInsets.only(right: 1.5),
            decoration: BoxDecoration(
              color: Colors.white.withOpacity(i < 3 ? 0.9 : 0.3),
              borderRadius: BorderRadius.circular(0.5),
            ),
          )),
        ),
        const SizedBox(width: 6),
        const Icon(Icons.wifi, color: Colors.white, size: 15),
        const SizedBox(width: 6),
        // Battery
        Row(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 22, height: 11,
            decoration: BoxDecoration(
              border: Border.all(color: Colors.white.withOpacity(0.6), width: 1.2),
              borderRadius: BorderRadius.circular(2.5),
            ),
            padding: const EdgeInsets.all(1.5),
            child: FractionallySizedBox(
              widthFactor: 0.70,
              alignment: Alignment.centerLeft,
              child: Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(1),
                ),
              ),
            ),
          ),
          Container(
            width: 2.5, height: 5,
            margin: const EdgeInsets.only(left: 1),
            decoration: BoxDecoration(
              color: Colors.white.withOpacity(0.5),
              borderRadius: const BorderRadius.horizontal(right: Radius.circular(1)),
            ),
          ),
        ]),
        const SizedBox(width: 18),
      ]),
    );
  }
}

class _SideButton extends StatelessWidget {
  final double height;
  const _SideButton({required this.height});

  @override
  Widget build(BuildContext context) => Container(
    width: 4, height: height,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(2),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF2A2A2E), Color(0xFF0F0F12)],
      ),
      boxShadow: [
        BoxShadow(color: Colors.black.withOpacity(0.5), blurRadius: 4),
      ],
    ),
  );
}
