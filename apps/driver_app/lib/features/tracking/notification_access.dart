import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Android 13 and later hide an app's notifications until the person allows
/// them, including the "Trip in progress" notice shown while the location is
/// shared. The channel is answered by MainActivity.kt.
class NotificationAccess {
  const NotificationAccess();

  static const channel = MethodChannel('abra.driver/notifications');

  /// Asks the driver (Android shows its own question) and says whether
  /// notifications can be shown now.
  Future<bool> request() => _ask('request');

  /// The current answer, without asking.
  Future<bool> isAllowed() => _ask('isAllowed');

  Future<bool> _ask(String method) async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return true;
    try {
      return await channel.invokeMethod<bool>(method) ?? true;
    } on Object {
      // Not knowing must never stop location sharing
      return true;
    }
  }
}

final notificationAccessProvider = Provider<NotificationAccess>(
  (ref) => const NotificationAccess(),
);
