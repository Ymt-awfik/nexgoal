import 'dart:convert';
import 'package:flutter/foundation.dart';
import '../services/api_service.dart';
import '../services/storage_service.dart';

class AuthProvider extends ChangeNotifier {
  Map<String, dynamic>? _user;
  bool _loading = false;
  String? _error;

  Map<String, dynamic>? get user    => _user;
  bool                   get loading => _loading;
  String?                get error   => _error;
  bool                   get isLoggedIn => _user != null;

  Future<void> tryAutoLogin() async {
    final token = await StorageService.getToken();
    if (token == null) return;
    try {
      final res  = await ApiService().getProfile();
      final body = res.data['data'] ?? res.data;
      _user = body['user'] ?? body;
      notifyListeners();
    } catch (e) {
      // Only clear token on explicit auth rejection — not on network errors
      final status = _statusCode(e);
      if (status == 401 || status == 403) {
        await StorageService.clear();
      }
    }
  }

  int? _statusCode(dynamic e) {
    try { return (e as dynamic).response?.statusCode as int?; } catch (_) { return null; }
  }

  Future<bool> login(String email, String password) async {
    _loading = true; _error = null; notifyListeners();
    try {
      final res  = await ApiService().login(email, password);
      final body = res.data['data'] ?? res.data;
      final token = body['token'];
      _user = body['user'];
      await StorageService.saveToken(token);
      await StorageService.saveUser(jsonEncode(_user));
      return true;
    } catch (e) {
      _error = _extractError(e);
      return false;
    } finally {
      _loading = false; notifyListeners();
    }
  }

  Future<bool> register(String name, String email, String password, {
    String userType = 'fan',
    String subscriptionTier = 'free',
  }) async {
    _loading = true; _error = null; notifyListeners();
    try {
      final res  = await ApiService().register(name, email, password,
          userType: userType, subscriptionTier: subscriptionTier);
      final body = res.data['data'] ?? res.data;
      final token = body['token'];
      _user = body['user'];
      await StorageService.saveToken(token);
      await StorageService.saveUser(jsonEncode(_user));
      return true;
    } catch (e) {
      _error = _extractError(e);
      return false;
    } finally {
      _loading = false; notifyListeners();
    }
  }

  Future<void> refreshProfile() async {
    try {
      final res  = await ApiService().getProfile();
      final body = res.data['data'] ?? res.data;
      _user = body['user'] ?? body;
      notifyListeners();
    } catch (_) {}
  }

  /// Cancel back to the free plan (paid upgrades go through the payment
  /// gateway — see ApiService.checkout + applyTierLocally).
  Future<void> setSubscriptionTier(String tier) async {
    await ApiService().updateSubscription(tier);
    applyTierLocally(tier);
  }

  /// Update the cached user's tier after a successful checkout (the backend
  /// already changed it server-side as part of payment processing).
  void applyTierLocally(String tier) {
    if (_user != null) {
      _user = {..._user!, 'subscription_tier': tier};
      StorageService.saveUser(jsonEncode(_user));
      notifyListeners();
    }
  }

  Future<void> logout() async {
    await StorageService.clear();
    _user = null;
    notifyListeners();
  }

  String _extractError(dynamic e) {
    try {
      // Validation failures carry the specific reason in details[0].message
      final details = e.response?.data?['details'];
      if (details is List && details.isNotEmpty) {
        final m = details.first is Map ? details.first['message'] : null;
        if (m != null && m.toString().isNotEmpty) return m.toString();
      }
      final msg = e.response?.data?['error'];
      if (msg != null && msg.toString().isNotEmpty) return msg.toString();
      final status = e.response?.statusCode;
      if (status == 401) return 'Invalid email or password.';
      if (status == 403) return 'Account is deactivated.';
      if (status == 409) return 'Email already registered.';
      if (status != null) return 'Server error ($status). Please try again.';
      return 'Connection failed. Make sure the server is running.';
    } catch (_) {
      return 'Connection failed. Make sure the server is running.';
    }
  }
}
