import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_storage/shared_storage.dart';
import 'app/driver_app.dart';
import 'app/providers.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final preferences = await DevicePreferencesStore.open();
  final container = ProviderContainer(
    overrides: [driverPreferencesProvider.overrideWithValue(preferences)],
  );
  // Admin-edited texts: fetched at start and whenever the language changes;
  // the cached ones are shown meanwhile and when there is no connection.
  container.listen<String>(driverLanguageProvider, (_, language) {
    final locale = LocaleTags.tryParse(language);
    if (locale != null) {
      container.read(driverTranslationOverridesProvider).refresh(locale);
    }
  }, fireImmediately: true);
  runApp(
    UncontrolledProviderScope(
      container: container,
      child: const DriverApp(),
    ),
  );
}
