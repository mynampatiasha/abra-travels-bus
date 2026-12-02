// Opens the driver app's screens in all 8 languages on a small phone, with a fake
// server, and fails on two things: text that does not fit (a layout error) and
// English left on the screen in another language.
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/core/l10n/driver_strings.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:driver_app/routing/driver_router.dart';
import 'package:driver_app/routing/driver_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

import 'driver_languages_test.dart' show driverArb, filesOnDisk, launchLanguages, sharedArb;
import 'support/signed_in_driver.dart';

/// Everything the fake server "wrote" starts with §, so the check can tell the
/// server's words from the app's own.
const s = '§';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

Map<String, Object?> _trip(String status) => <String, Object?>{
  'id': 'trip1',
  'tripCode': '§T1',
  'status': status,
  'route': <String, Object?>{'from': '§Bengaluru', 'to': '§Tirupati'},
  'bus': <String, Object?>{'registrationNumber': '§KA01'},
  'departureAt': DateTime.now().add(const Duration(hours: 2)).toUtc().toIso8601String(),
  'delayMinutes': status == 'DELAYED' ? 30 : 0,
  'delayReason': status == 'DELAYED' ? 'Passenger medical' : '',
};

List<Map<String, Object?>> _items() => <Map<String, Object?>>[
  {'id': 'a1', 'label': '§licence', 'type': 'auto', 'level': 'BLOCK', 'locked': true, 'autoResult': {'ok': false, 'msg': '§missing'}},
  {'id': 'y1', 'label': '§brakes', 'type': 'yesno', 'level': 'BLOCK', 'photo': true},
  {'id': 'c1', 'label': '§fuel', 'type': 'choice', 'level': 'WARN', 'opts': ['§Full', '§Low']},
  {'id': 'n1', 'label': '§odometer', 'type': 'number', 'level': 'BLOCK', 'photo': true},
];

Object? _answer(String path, String status) {
  if (path.endsWith('driver/trips')) {
    return [
      _trip(status),
      {..._trip('SCHEDULED'), 'id': 'trip2'},
    ];
  }
  if (path.endsWith('/manifest')) {
    return [
      {'name': '§Asha', 'seatId': '§L1', 'bookingId': 'b1', 'pnr': '§PNR1', 'boardingPointName': '§Majestic', 'checkedIn': true},
      {'name': '§Ravi', 'seatId': '§L2', 'bookingId': 'b2', 'pnr': '§PNR2', 'boardingPointName': '§Silkboard', 'checkedIn': false},
    ];
  }
  if (path.endsWith('/tracking')) {
    return {'progressPercent': 42, 'nextStopName': '§Hosur', 'etaMinutes': 125, 'delayMinutes': 30};
  }
  if (path.endsWith('driver/profile')) {
    return {'licenceNumber': '§DL1', 'licenceExpiry': '§2027', 'operatorName': '§Operator', 'phone': '§9000'};
  }
  if (path.endsWith('driver/buses')) {
    return [
      {'id': 'bus1', 'registrationNumber': '§KA01', 'name': '§Sleeper', 'documentsExpired': 1, 'documentsExpiring': 0},
      {'id': 'bus2', 'registrationNumber': '§KA02', 'name': '§Seater', 'documentsExpired': 3, 'documentsExpiring': 0},
      {'id': 'bus3', 'registrationNumber': '§KA03', 'name': '§Seater', 'documentsExpired': 0, 'documentsExpiring': 1},
      {'id': 'bus4', 'registrationNumber': '§KA04', 'name': '§Seater', 'documentsExpired': 0, 'documentsExpiring': 2},
    ];
  }
  if (path.endsWith('/documents')) {
    return [
      for (final (id, state, days) in [('d1', 'EXPIRED', -3), ('d2', 'EXPIRING', 0), ('d3', 'EXPIRING', 1), ('d4', 'EXPIRING', 9), ('d5', 'VALID', 200)])
        {
          'id': id, 'docName': '§Permit', 'validTill': '2026-12-20', 'daysLeft': days, 'status': state,
          'files': [{'id': 'f$id', 'originalName': '§scan', 'mimeType': 'image/png', 'sizeBytes': 2048}],
        },
    ];
  }
  if (path.endsWith('reports/due')) {
    return {
      'dueList': [
        for (final state in ['DUE', 'OVERDUE', 'DRAFT'])
          {'key': state, 'state': state, 'label': '§week', 'period': '2026-12-01', 'type': {'id': 'ty1', 'name': '§Daily'}},
      ],
    };
  }
  if (path.endsWith('reports/types')) {
    return [{'id': 'ty2', 'name': '§Incident', 'freq': 'EVENT'}];
  }
  if (path.endsWith('reports/preview')) {
    return {
      'questions': [
        {'id': 'q1', 'label': '§hurt', 'type': 'yesno', 'required': true},
        {'id': 'q2', 'label': '§note', 'type': 'text'},
        {'id': 'q3', 'label': '§photos', 'type': 'file'},
      ],
    };
  }
  if (path.endsWith('driver/reports')) {
    return [
      for (final state in ['SUBMITTED', 'APPROVED', 'RETURNED'])
        {'id': state, 'status': state, 'typeId': 'ty1', 'typeName': '§Daily', 'period': '§p', 'reviewComment': '§redo'},
    ];
  }
  if (path.endsWith('end-checklist') || path.endsWith('checklist')) {
    return {'tripCode': '§T1', 'route': '§Route', 'busRegistration': '§KA01', 'items': _items()};
  }
  if (path.contains('unread-count')) return {'count': 1};
  if (path.contains('notifications')) {
    return [
      for (final (id, ago) in [('n1', 0), ('n2', 7), ('n3', 190), ('n4', 3000)])
        {
          'id': id, 'type': 'trip.driver-assigned', 'title': '§title', 'body': '§body', 'data': {'tripId': 'trip1'}, 'read': false,
          'createdAt': DateTime.now().subtract(Duration(minutes: ago)).toIso8601String(),
        },
    ];
  }
  return null;
}

/// Names and units that stay in Latin letters in every language.
const _allowed = {'Abra', 'Travels', 'PNR', 'QR', 'SOS', 'GPS', 'OTP', 'km', 'AM', 'PM', 'KB', 'MB', 'English', 'UPI', 'am', 'pm'};

final _problems = <String>{};

void _check(WidgetTester tester, String language, String screen) {
  if (language == 'en') return;
  for (final widget in tester.widgetList<RichText>(find.byType(RichText))) {
    // The signed-in driver's name comes from the account, and "Abra Driver" is the app's name.
    final shown = widget.text
        .toPlainText()
        .replaceAll(RegExp(r'§[A-Za-z0-9]*'), '')
        .replaceAll('Test Driver', '')
        .replaceAll('Abra Driver', '');
    final latin = RegExp(r'[A-Za-z]{2,}').allMatches(shown).map((m) => m[0]!).where((w) => !_allowed.contains(w));
    if (latin.isNotEmpty) _problems.add('$language $screen: English "${widget.text.toPlainText()}"');
  }
}

void main() {
  setUpAll(() async {
    // The test font draws every letter as a square. Nirmala (on Windows) has
    // real Latin and Indian letters, so widths are close to a phone's.
    final file = File(r'C:\Windows\Fonts\Nirmala.ttf');
    if (file.existsSync()) {
      final bytes = ByteData.sublistView(file.readAsBytesSync());
      await (FontLoader('Roboto')..addFont(Future.value(bytes))).load();
    }
  });

  for (final language in launchLanguages) {
    testWidgets('every signed-in screen fits and is translated: $language', (tester) async {
      _problems.clear();
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(360, 740);
      addTearDown(tester.view.reset);

      var status = 'SCHEDULED';
      final adapter = FakeHttpAdapter((request) async {
        final data = _answer(request.path, status);
        return data == null ? FakeResponse.error(404, 'RESOURCE_NOT_FOUND') : FakeResponse.ok(data);
      });
      final client = ApiClient(
        config: AppConfig(
          environment: AppEnvironment.test,
          appKind: AppKind.driver,
          apiBaseUrl: Uri.parse('http://localhost:4000'),
          clientType: ClientType.mobile,
        ),
        dio: Dio()..httpClientAdapter = adapter,
      )..attachTokenSource(_SignedIn());
      final container = ProviderContainer(
        retry: (_, _) => null,
        overrides: [
          driverApiClientProvider.overrideWithValue(client),
          signedInDriverOverride,
          driverTranslationsProvider.overrideWithValue(filesOnDisk()),
        ],
      );
      addTearDown(container.dispose);
      container.read(driverLanguageProvider.notifier).set(language);

      var where = 'start';
      final original = FlutterError.onError;
      FlutterError.onError = (details) {
        final text = details.exceptionAsString().split('\n').first;
        final place = details.toString().split('\n').firstWhere((l) => l.contains('.dart:'), orElse: () => '').trim();
        _problems.add('$language $where: $text $place');
      };

      final words = <String, String>{...sharedArb(language), ...driverArb(language)};
      String t(String key) => words[key]!;

      Future<void> settle() async {
        for (var i = 0; i < 12; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
      }

      Future<void> see(String screen) async {
        where = screen;
        await settle();
        _check(tester, language, screen);
      }

      /// A screen that only shows "could not load" would pass the other checks,
      /// so each one must also show its own content.
      void shows(String content) {
        if (find.textContaining(content).evaluate().isEmpty) {
          _problems.add('$language $where: does not show "$content"');
        }
      }

      Future<void> tapAndSee(Finder finder, String screen) async {
        where = screen;
        if (finder.evaluate().isEmpty) {
          _problems.add('$language $screen: could not be opened');
          return;
        }
        await tester.ensureVisible(finder.first);
        await settle();
        await tester.tap(finder.first);
        await see(screen);
      }

      Future<void> scrollDown() async {
        final scrollable = find.byType(Scrollable);
        if (scrollable.evaluate().isEmpty) return;
        for (var i = 0; i < 4; i++) {
          await tester.drag(scrollable.first, const Offset(0, -500), warnIfMissed: false);
          await see(where);
        }
      }

      /// Closes the sheet or page on top. Reports it when there is none.
      Future<void> back() async {
        final open = tester
            .stateList<NavigatorState>(find.byType(Navigator))
            .toList()
            .reversed
            .where((navigator) => navigator.canPop());
        if (open.isEmpty) {
          _problems.add('$language $where: nothing opened to close');
          return;
        }
        open.first.pop();
        await settle();
      }

      try {
        await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const DriverApp()));
        await settle();
        final router = container.read(driverRouterProvider);

        for (final state in ['SCHEDULED', 'BOARDING', 'IN_TRANSIT', 'DELAYED', 'COMPLETED']) {
          status = state;
          where = 'home $state';
          router.go(DriverRoutes.home);
          await settle();
          container.invalidate(driverTripsProvider);
          await see('home $state');
          shows('§Bengaluru');
          if (state == 'IN_TRANSIT') {
            await tapAndSee(find.text(t(DriverStrings.reportDelay)), 'delay sheet');
            shows(t(DriverStrings.confirmNotify));
            await back();
          }
        }

        status = 'IN_TRANSIT';
        container.invalidate(driverTripsProvider);
        await settle();
        router.go(DriverRoutes.trip);
        await see('trip');
        shows('§Ravi');
        shows('§Hosur');
        await tapAndSee(find.text(t(DriverStrings.scanTicket)), 'scan sheet');
        shows(t(DriverStrings.verifyCheckIn));
        await back();
        await scrollDown();

        router.go(DriverRoutes.home);
        await settle();
        await tapAndSee(find.byWidgetPredicate((w) => w is FloatingActionButton && w.heroTag == 'driver_sos_fab'), 'SOS sheet');
        shows(t(DriverStrings.sosTitle));
        await back();

        where = 'assistant';
        await tester.tap(find.byWidgetPredicate((w) => w is FloatingActionButton && w.heroTag == 'driver_ai_fab'));
        await settle();
        shows('Driver assistant');
        await back();

        await tester.runAsync(() => container.read(driverNotificationCenterProvider).refresh());
        router.go(DriverRoutes.alerts);
        await see('alerts');
        shows('§title');
        router.go(DriverRoutes.profile);
        await see('profile');
        shows('§DL1');
        await scrollDown();

        router.go(DriverRoutes.home);
        await settle();
        await tapAndSee(find.byIcon(Icons.folder_open_outlined), 'buses');
        await tapAndSee(find.text('§KA01'), 'bus documents');
        shows('§Permit');
        await scrollDown();
        await back();
        await back();

        router.go(DriverRoutes.reports);
        await see('reports');
        shows('§week');
        shows('§Incident');
        await scrollDown();
        for (final (key, screen) in [('due-DRAFT', 'report form'), ('report-RETURNED', 'returned report'), ('report-APPROVED', 'approved report')]) {
          router.go(DriverRoutes.reports);
          await settle();
          // Back to the top of the list, then down until the card is built
          await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000), warnIfMissed: false);
          await settle();
          for (var i = 0; i < 6 && find.byKey(Key(key)).evaluate().isEmpty; i++) {
            await tester.drag(find.byType(Scrollable).first, const Offset(0, -300), warnIfMissed: false);
            await settle();
          }
          await tapAndSee(find.byKey(Key(key)), screen);
          shows('§hurt');
          await scrollDown();
          await back();
        }

        status = 'BOARDING';
        router.push(DriverRoutes.preTripPath('trip1'));
        await see('before you start');
        shows('§brakes');
        await scrollDown();
        await back();
        status = 'IN_TRANSIT';
        router.push(DriverRoutes.endTripPath('trip1'));
        await see('end of trip');
        shows('§brakes');
        await scrollDown();
        await back();
      } finally {
        // Ends the app so that its timers stop with the test
        await tester.pumpWidget(const SizedBox.shrink());
        container.dispose();
        await tester.pump(const Duration(seconds: 30));
        FlutterError.onError = original;
      }

      expect(_problems, isEmpty, reason: '\n${_problems.join('\n')}');
    });

    testWidgets('sign-in and the empty screens fit and are translated: $language', (tester) async {
      _problems.clear();
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(360, 740);
      addTearDown(tester.view.reset);

      // A server with nothing for this driver
      final adapter = FakeHttpAdapter((request) async {
        final path = request.path;
        if (path.endsWith('driver/trips') || path.endsWith('driver/buses') || path.endsWith('reports/types') ||
            path.endsWith('driver/reports')) {
          return FakeResponse.ok(<Object?>[]);
        }
        if (path.endsWith('reports/due')) return FakeResponse.ok(<String, Object?>{'dueList': <Object?>[]});
        if (path.contains('unread-count')) return FakeResponse.ok(<String, Object?>{'count': 0});
        if (path.contains('notifications')) return FakeResponse.ok(<Object?>[]);
        return FakeResponse.error(404, 'RESOURCE_NOT_FOUND');
      });
      final client = ApiClient(
        config: AppConfig(
          environment: AppEnvironment.test,
          appKind: AppKind.driver,
          apiBaseUrl: Uri.parse('http://localhost:4000'),
          clientType: ClientType.mobile,
        ),
        dio: Dio()..httpClientAdapter = adapter,
      )..attachTokenSource(_SignedIn());

      final words = <String, String>{...sharedArb(language), ...driverArb(language)};
      String t(String key) => words[key]!;
      var where = 'start';
      final original = FlutterError.onError;

      Future<void> settle() async {
        for (var i = 0; i < 12; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
      }

      Future<void> see(String screen, String content) async {
        where = screen;
        await settle();
        _check(tester, language, screen);
        if (find.textContaining(content).evaluate().isEmpty) {
          _problems.add('$language $screen: does not show "$content"');
        }
      }

      FlutterError.onError = (details) {
        _problems.add('$language $where: ${details.exceptionAsString().split('\n').first}');
      };
      try {
        for (final signedIn in [false, true]) {
          final container = ProviderContainer(
            retry: (_, _) => null,
            overrides: [
              driverApiClientProvider.overrideWithValue(client),
              signedIn ? signedInDriverOverride : driverAuthStateProvider.overrideWith(_SignedOutAuth.new),
              driverTranslationsProvider.overrideWithValue(filesOnDisk()),
            ],
          );
          container.read(driverLanguageProvider.notifier).set(language);
          await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const DriverApp()));
          await settle();
          final router = container.read(driverRouterProvider);
          if (!signedIn) {
            router.go(DriverRoutes.signIn);
            await see('sign-in', t(DriverStrings.loginTitle));
            await tester.tap(find.widgetWithText(ElevatedButton, t(AbraStrings.commonSignIn)));
            await see('sign-in with nothing typed', t(DriverStrings.phoneInvalid));
          } else {
            router.go(DriverRoutes.home);
            await see('home with no trip', t(DriverStrings.noTripToday));
            router.go(DriverRoutes.trip);
            await see('no trip tab', t(DriverStrings.noActiveTripToday));
            router.go(DriverRoutes.alerts);
            await see('no alerts', t(DriverStrings.noNotifications));
            router.go(DriverRoutes.reports);
            await see('no reports', t(DriverStrings.noReportSent));
            router.go(DriverRoutes.home);
            await settle();
            await tester.tap(find.byIcon(Icons.folder_open_outlined));
            await see('no bus', t(DriverStrings.noBusYet));
          }
          await tester.pumpWidget(const SizedBox.shrink());
          container.dispose();
          await tester.pump(const Duration(seconds: 30));
        }
      } finally {
        FlutterError.onError = original;
      }

      expect(_problems, isEmpty, reason: '\n${_problems.join('\n')}');
    });
  }
}

class _SignedOutAuth extends DriverAuthController {
  @override
  AuthState build() => const AuthSignedOut();
}
