import 'dart:convert';
import 'dart:typed_data';

import 'package:admin_app/core/browser_files_stub.dart' as files;
import 'package:admin_app/features/settings/admin_translations_page.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_admin.dart';

/// A staff member who may read help content but not change it.
const contentViewer = Persona(
  name: 'Vani Viewer',
  userType: 'STAFF',
  roleKey: 'CONTENT_VIEWER',
  permissions: {'content.read'},
);

Map<String, Object?> row({
  String namespace = 'driver',
  String language = 'hi',
  required String key,
  required String english,
  List<String> placeholders = const <String>[],
  String? bundled,
  String? override,
}) {
  final text = override ?? bundled;
  return <String, Object?>{
    'namespace': namespace,
    'language': language,
    'key': key,
    'english': english,
    'placeholders': placeholders,
    'bundled': bundled,
    'override': override,
    'text': text,
    'missing': text == null,
    'version': override == null ? null : 4,
    'updatedByName': override == null ? null : 'Asha Admin',
    'updatedAt': null,
  };
}

final List<Map<String, Object?>> hindiRows = <Map<String, Object?>>[
  row(key: 'driverProfile', english: 'Driver Profile', bundled: 'ड्राइवर प्रोफ़ाइल'),
  row(key: 'driverSignOut', english: 'Sign Out', bundled: 'साइन आउट', override: 'लॉग आउट'),
  row(
    namespace: 'shared',
    key: 'commonRequestReference',
    english: 'Reference: {requestId}',
    placeholders: <String>['requestId'],
  ),
];

final Map<String, Object?> hindiReport = <String, Object?>{
  'language': 'hi',
  'total': 1865,
  'translated': 67,
  'missing': 1798,
  'namespaces': <Map<String, Object?>>[
    {'namespace': 'shared', 'total': 44, 'translated': 0, 'missing': 44, 'missingKeys': <String>[]},
    {'namespace': 'driver', 'total': 67, 'translated': 67, 'missing': 0, 'missingKeys': <String>[]},
  ],
};

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  FocusManager.instance.primaryFocus?.unfocus();
  await settle(tester);
  await tester.ensureVisible(finder);
  await settle(tester);
  await tester.tap(finder);
  await settle(tester);
}

Future<TestAdmin> openTranslations(
  WidgetTester tester,
  Persona persona, {
  void Function(FakeBackend backend)? prepare,
}) async {
  final backend = FakeBackend(persona);
  backend.overrides['GET admin/translations'] = (request) =>
      FakeResponse.ok(
        request.options.queryParameters['missingOnly'] == 'true'
            ? hindiRows.where((r) => r['missing'] == true).toList()
            : hindiRows,
        meta: <String, Object?>{'page': 1, 'pageSize': 50, 'total': 3},
      );
  backend.overrides['GET admin/translations/missing'] = (_) => FakeResponse.ok(hindiReport);
  prepare?.call(backend);
  final app = TestAdmin.signedIn(backend);
  await app.pump(tester, size: const Size(1440, 1400));
  await open(tester, AdminRoutes.translations);
  return app;
}

void main() {
  group('Translations page', () {
    testWidgets('is in the System group and lists the texts of one language with the missing report', (
      tester,
    ) async {
      final app = await openTranslations(tester, Persona.superAdmin);

      expect(locationOf(tester), AdminRoutes.translations);
      expect(find.text('Translations'), findsWidgets);
      expect(find.text('driverProfile'), findsOneWidget);
      expect(find.text('ड्राइवर प्रोफ़ाइल'), findsOneWidget);
      expect(find.text('Changed here'), findsOneWidget);
      expect(find.text('From the app'), findsOneWidget);
      expect(find.text('Missing'), findsOneWidget);
      expect(find.text('Not translated: English is shown'), findsOneWidget);
      expect(find.text('Missing in हिन्दी: 1798 of 1865 texts'), findsOneWidget);
      expect(find.text('Driver app: 0 missing'), findsOneWidget);
      expect(find.textContaining('Nothing is machine translated'), findsOneWidget);

      final list = app.requestsTo('admin/translations', 'GET').single;
      expect(list.options.queryParameters['language'], 'hi');
      expect(list.options.queryParameters['missingOnly'], 'false');
      expect(app.requestsTo('admin/translations/missing', 'GET'), hasLength(1));
    });

    testWidgets('offers the 8 languages and asks again for the one chosen', (tester) async {
      final app = await openTranslations(tester, Persona.superAdmin);
      await tapOn(tester, find.byKey(const ValueKey<String>('translations-language')));
      for (final name in ['English (en)', 'తెలుగు (te)', 'ಕನ್ನಡ (kn)', 'தமிழ் (ta)', 'മലയാളം (ml)', 'मराठी (mr)', 'বাংলা (bn)']) {
        expect(find.text(name), findsWidgets, reason: name);
      }
      await tapOn(tester, find.text('తెలుగు (te)').last);
      expect(app.requestsTo('admin/translations', 'GET').last.options.queryParameters['language'], 'te');
    });

    testWidgets('Missing only asks for the missing texts', (tester) async {
      final app = await openTranslations(tester, Persona.superAdmin);
      await tapOn(tester, find.widgetWithText(FilterChip, 'Missing only'));
      expect(app.requestsTo('admin/translations', 'GET').last.options.queryParameters['missingOnly'], 'true');
      expect(find.text('driverProfile'), findsNothing);
      expect(find.text('commonRequestReference'), findsOneWidget);
    });

    testWidgets('editing a text keeps the placeholders and sends it', (tester) async {
      final app = await openTranslations(tester, Persona.superAdmin, prepare: (backend) {
        backend.overrides['PUT admin/translations/shared/hi/commonRequestReference'] =
            (_) => FakeResponse.ok(row(namespace: 'shared', key: 'commonRequestReference', english: 'Reference: {requestId}'));
      });
      final tile = find.byKey(const ValueKey<String>('translation-shared-commonRequestReference'));
      await tapOn(tester, find.descendant(of: tile, matching: find.byTooltip('Edit')));
      expect(find.text('Keep these placeholders: {requestId}'), findsOneWidget);

      // A dropped placeholder is refused before anything is sent
      await tester.enterText(find.byKey(const ValueKey<String>('translation-text')), 'संदर्भ');
      await tapOn(tester, find.widgetWithText(FilledButton, 'Save'));
      expect(find.text('Keep exactly these placeholders: {requestId}'), findsOneWidget);
      expect(app.requestsTo('admin/translations/shared/hi/commonRequestReference', 'PUT'), isEmpty);

      await tester.enterText(find.byKey(const ValueKey<String>('translation-text')), 'संदर्भ: {requestId}');
      await tapOn(tester, find.widgetWithText(FilledButton, 'Save'));
      final put = app.requestsTo('admin/translations/shared/hi/commonRequestReference', 'PUT').single;
      expect(put.body, {'text': 'संदर्भ: {requestId}'});
      expect(find.text('Saved. The apps show it on their next start.'), findsOneWidget);
    });

    testWidgets('the server refusal is shown in the dialog', (tester) async {
      await openTranslations(tester, Persona.superAdmin, prepare: (backend) {
        backend.overrides['PUT admin/translations/driver/hi/driverProfile'] = (_) => const FakeResponse(400, <String, Object?>{
          'success': false,
          'error': <String, Object?>{
            'code': 'VALIDATION_FAILED',
            'message': 'Request validation failed',
            'details': <String, Object?>{
              'issues': <Object?>[
                {'path': 'text', 'code': 'custom', 'message': 'The text is longer than 2000 characters'},
              ],
            },
          },
        });
      });
      final tile = find.byKey(const ValueKey<String>('translation-driver-driverProfile'));
      await tapOn(tester, find.descendant(of: tile, matching: find.byTooltip('Edit')));
      await tester.enterText(find.byKey(const ValueKey<String>('translation-text')), 'प्रोफ़ाइल');
      await tapOn(tester, find.widgetWithText(FilledButton, 'Save'));
      expect(find.text('The text is longer than 2000 characters'), findsOneWidget);
    });

    testWidgets('Undo change removes the override', (tester) async {
      final app = await openTranslations(tester, Persona.superAdmin, prepare: (backend) {
        backend.overrides['PUT admin/translations/driver/hi/driverSignOut'] =
            (_) => FakeResponse.ok(row(key: 'driverSignOut', english: 'Sign Out', bundled: 'साइन आउट'));
      });
      final tile = find.byKey(const ValueKey<String>('translation-driver-driverSignOut'));
      await tapOn(tester, find.descendant(of: tile, matching: find.byTooltip('Edit')));
      await tapOn(tester, find.widgetWithText(TextButton, 'Undo change'));
      expect(app.requestsTo('admin/translations/driver/hi/driverSignOut', 'PUT').single.body, {'text': null});
    });

    testWidgets('import checks the file first, shows refused rows, then saves', (tester) async {
      Map<String, Object?> answer(bool dryRun) => <String, Object?>{
        'dryRun': dryRun,
        'changed': 2,
        'unchanged': 1,
        'refused': <Object?>[
          {
            'line': 3,
            'app': 'shared',
            'key': 'commonRequestReference',
            'language': 'hi',
            'reason': 'The text must keep the placeholders {requestId} of the English message, no more and no fewer',
          },
        ],
        'ignoredColumns': <String>['comment'],
        'version': dryRun ? null : 9,
      };
      final app = await openTranslations(tester, Persona.superAdmin, prepare: (backend) {
        backend.overrides['POST admin/translations/import?dryRun=true'] = (_) => FakeResponse.ok(answer(true));
        backend.overrides['POST admin/translations/import?dryRun=false'] = (_) => FakeResponse.ok(answer(false));
      });
      pickTranslationFile = () async => (
        'pack.csv',
        Uint8List.fromList(utf8.encode('app,key,hi\ndriver_app,driverPhone,फ़ोन\n')),
      );

      await tapOn(tester, find.widgetWithText(OutlinedButton, 'Import CSV'));
      expect(app.requestsTo('admin/translations/import?dryRun=true', 'POST'), hasLength(1));
      expect(app.requestsTo('admin/translations/import?dryRun=false', 'POST'), isEmpty);
      expect(find.text('2 texts will change. 1 are the same as now.'), findsOneWidget);
      expect(find.text('1 texts are refused and will be left out:'), findsOneWidget);
      expect(find.textContaining('Line 3 · commonRequestReference (hi)'), findsOneWidget);
      expect(find.text('Columns not used: comment.'), findsOneWidget);

      await tapOn(tester, find.widgetWithText(FilledButton, 'Save 2 texts'));
      expect(app.requestsTo('admin/translations/import?dryRun=false', 'POST'), hasLength(1));
      expect(find.text('2 texts saved. The apps show them on their next start.'), findsOneWidget);
    });

    testWidgets('Download CSV saves the translation pack', (tester) async {
      final app = await openTranslations(tester, Persona.superAdmin, prepare: (backend) {
        backend.overrides['GET admin/translations/export'] = (_) => FakeResponse.ok('csv');
      });
      files.lastDownloadName = null;
      await tapOn(tester, find.widgetWithText(OutlinedButton, 'Download CSV'));
      expect(app.requestsTo('admin/translations/export', 'GET'), hasLength(1));
      expect(files.lastDownloadName, 'abra-translations-all.csv');
    });

    testWidgets('staff who may only read see the texts but cannot change or import', (tester) async {
      await openTranslations(tester, contentViewer);
      expect(locationOf(tester), AdminRoutes.translations);
      expect(find.text('driverProfile'), findsOneWidget);
      expect(find.byTooltip('Edit'), findsNothing);
      expect(find.widgetWithText(OutlinedButton, 'Import CSV'), findsNothing);
      expect(find.widgetWithText(OutlinedButton, 'Download CSV'), findsOneWidget);
    });

    testWidgets('staff without the content permission cannot open it', (tester) async {
      final app = await openTranslations(tester, Persona.support);
      // The page is replaced by the "no access" view and asks the server nothing
      expect(find.byType(AbraStateView), findsOneWidget);
      expect(find.byType(AdminTranslationsPage), findsNothing);
      expect(app.requestsTo('admin/translations', 'GET'), isEmpty);
    });
  });
}
