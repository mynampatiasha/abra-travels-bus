import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_localization/shared_localization.dart';

class _SyncDriverLocalizationsDelegate
    extends LocalizationsDelegate<AbraLocalizations> {
  const _SyncDriverLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) => true;

  @override
  Future<AbraLocalizations> load(Locale locale) {
    Map<String, String> driver = const {};
    Map<String, String> shared = const {};
    try {
      driver = parseArb(
        File('l10n/driver_${locale.languageCode}.arb').readAsStringSync(),
      );
    } catch (_) {
      try {
        driver = parseArb(File('l10n/driver_en.arb').readAsStringSync());
      } catch (_) {}
    }
    try {
      shared = parseArb(
        File(
          '../../packages/shared_localization/l10n/app_${locale.languageCode}.arb',
        ).readAsStringSync(),
      );
    } catch (_) {
      try {
        shared = parseArb(
          File(
            '../../packages/shared_localization/l10n/app_en.arb',
          ).readAsStringSync(),
        );
      } catch (_) {}
    }
    return SynchronousFuture<AbraLocalizations>(
      AbraLocalizations(
        locale: locale,
        layers: [driver, shared],
      ),
    );
  }

  @override
  bool shouldReload(_SyncDriverLocalizationsDelegate old) => false;
}

List<LocalizationsDelegate<dynamic>> get driverTestLocalizationsDelegates =>
    const [
      _SyncDriverLocalizationsDelegate(),
      ...GlobalMaterialLocalizations.delegates,
    ];
