# Football AI — Flutter Mobile App

## Prerequisites

### 1. Install Flutter SDK
1. Download Flutter: https://docs.flutter.dev/get-started/install/windows/mobile
2. Extract to `C:\flutter`
3. Add `C:\flutter\bin` to your PATH environment variable
4. Restart terminal, then run: `flutter doctor`

### 2. Install Android Studio
1. Download: https://developer.android.com/studio
2. During install, check **Android SDK**, **Android SDK Platform**, **Android Virtual Device**
3. Open Android Studio → More Actions → SDK Manager → SDK Tools → check **Android SDK Build-Tools**
4. Accept all licenses: `flutter doctor --android-licenses`

### 3. (iOS — Mac only)
- Install Xcode from the App Store
- Run: `sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer`
- Run: `sudo xcodebuild -license`

---

## Quick Start

```bash
cd mobile

# Install dependencies
flutter pub get

# Run on Android emulator (start one in Android Studio first)
flutter run

# Run on physical device (enable USB debugging)
flutter run

# Build APK for Android
flutter build apk --release

# Build App Bundle (for Play Store)
flutter build appbundle --release
```

---

## API Configuration

Edit `lib/config/api_config.dart`:

```dart
// Android emulator → host machine localhost
static const String baseUrl = 'http://10.0.2.2:5000/api';

// Physical device on same Wi-Fi (replace with your PC's local IP)
static const String baseUrl = 'http://192.168.1.100:5000/api';

// Production
static const String baseUrl = 'https://your-api-domain.com/api';
```

---

## Project Structure

```
lib/
├── main.dart                    # App entry point
├── router.dart                  # Navigation (GoRouter)
├── config/
│   ├── api_config.dart          # API URL + timeouts
│   └── theme.dart               # Dark theme (matches web app)
├── services/
│   ├── api_service.dart         # All HTTP calls (Dio)
│   └── storage_service.dart     # Token + user persistence
├── providers/
│   └── auth_provider.dart       # Authentication state
├── screens/
│   ├── auth/                    # Login + Register
│   ├── home/                    # Home (live matches + AI picks)
│   ├── matches/                 # Match detail (stats + AI prediction)
│   ├── predictions/             # AI predictions board
│   ├── standings/               # League standings
│   └── profile/                 # User profile
└── widgets/
    ├── match_card.dart           # Reusable match card
    └── ai_pick_card.dart         # AI prediction card (horizontal scroll)
```

---

## Features
- Login / Register (JWT auth from existing backend)
- Home: live matches + AI picks strip + today's schedule
- Match Detail: scoreboard, statistics bars, AI prediction panel
- AI Predictions board with probability bars
- League Standings (PL, La Liga, Bundesliga, Serie A, Ligue 1, UCL)
- User profile + logout
