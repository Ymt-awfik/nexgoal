import 'package:flutter/foundation.dart';

/// API configuration.
/// Change [baseUrl] to your deployed backend URL before releasing.
class ApiConfig {
  static String get baseUrl {
    if (kIsWeb) return 'http://localhost:5000/api';
    return 'http://10.0.2.2:5000/api'; // Android emulator
  }

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 20);
}
