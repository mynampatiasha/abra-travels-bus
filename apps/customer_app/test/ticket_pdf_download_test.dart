// "Download PDF" saves the server's ticket (the same file the messages carry),
// whatever language the app is shown in, and never saves a failed download.
import 'dart:convert';
import 'dart:io';

import 'package:customer_app/app/providers.dart';
import 'package:customer_app/features/booking/controllers/ticket_actions.dart';
import 'package:customer_app/features/booking/models/ticket_models.dart';
import 'package:customer_app/features/booking/ticket_screen.dart';
import 'package:customer_app/l10n/customer_strings.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import 'support/test_app.dart';

const languages = ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'];
const pdfPath = 'bookings/booking-1/ticket/pdf';
const serverPdf = '%PDF-1.3 the server ticket';

/// The real texts of every language, read from the files.
final MemoryTranslationSource allLanguages = MemoryTranslationSource({
  for (final tag in languages)
    tag: <String, String>{
      ...parseArb(
        File('../../packages/shared_localization/l10n/app_$tag.arb')
            .readAsStringSync(),
      ),
      ...parseArb(File('l10n/customer_$tag.arb').readAsStringSync()),
    },
});

final Ticket ticket = Ticket(
  bookingId: 'booking-1',
  tripId: 'trip-1',
  pnr: 'ABR7K2M9QX',
  operatorName: 'Kaveri Express',
  busTypeName: 'AC Sleeper',
  originName: 'Hyderabad',
  destinationName: 'Vijayawada',
  travelDate: '2026-12-05',
  timezone: 'Asia/Kolkata',
  departureAt: DateTime.utc(2026, 12, 5, 15, 30),
  arrivalAt: DateTime.utc(2026, 12, 5, 21),
  durationMinutes: 330,
  passengers: const <TicketPassenger>[
    TicketPassenger(name: 'Sagar Kumar', seatId: 'L6'),
  ],
  boarding: TicketPoint(
    name: 'Ameerpet Metro',
    time: DateTime.utc(2026, 12, 5, 15, 15),
  ),
  dropping: TicketPoint(name: 'Benz Circle', time: DateTime.utc(2026, 12, 5, 21)),
  paidPaise: 115000,
  currency: 'INR',
  qrPayload: 'ABRA1.booking-1.ABR7K2M9QX.signature',
);

Future<void> settleReal(WidgetTester tester, [int times = 8]) async {
  for (var i = 0; i < times; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 30)),
    );
    await tester.pump(const Duration(milliseconds: 100));
  }
}

/// Opens the ticket screen signed in, presses "Download PDF" and returns what
/// was saved. [answer] is what the server says to the PDF request.
Future<(TestApp, List<(List<int>, String)>)> download(
  WidgetTester tester, {
  required Future<FakeResponse> Function(RecordedRequest request) answer,
  String language = 'en',
}) async {
  final app = TestApp(
    translations: allLanguages,
    stored: storedSession,
    handler: (request) async =>
        request.path == pdfPath ? answer(request) : currentUserResponse,
  );
  final saved = <(List<int>, String)>[];
  final router = GoRouter(
    routes: [
      GoRoute(
        path: '/',
        builder: (_, _) => const TicketScreen(bookingId: 'booking-1'),
      ),
    ],
  );
  addTearDown(router.dispose);
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(500, 1400);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        appDependenciesProvider.overrideWithValue(app.dependencies),
        ticketProvider.overrideWith((ref, id) async => ticket),
        pdfSaverProvider.overrideWithValue(
          (bytes, name) async => saved.add((bytes, name)),
        ),
      ],
      child: MaterialApp.router(
        routerConfig: router,
        theme: AbraTheme.light(),
        locale: Locale(language),
        supportedLocales: AbraLocaleConfig().supportedLocales,
        localizationsDelegates: [
          AbraLocalizationsDelegate(
            config: AbraLocaleConfig(),
            source: allLanguages,
          ),
          ...GlobalMaterialLocalizations.delegates,
        ],
      ),
    ),
  );
  await settleReal(tester);
  final button = find.byIcon(Icons.download_rounded);
  await tester.ensureVisible(button);
  await tester.tap(button);
  await settleReal(tester, 15);
  return (app, saved);
}

Iterable<RecordedRequest> pdfRequests(TestApp app) =>
    app.adapter.requests.where((r) => r.path == pdfPath);

void main() {
  for (final language in languages) {
    testWidgets('saves the server ticket with the app in "$language"', (
      tester,
    ) async {
      final (app, saved) = await download(
        tester,
        language: language,
        answer: (_) async => const FakeResponse(200, serverPdf),
      );
      final request = pdfRequests(app).single;
      expect(request.method, 'GET');
      expect(request.header('Authorization'), 'Bearer access-1');
      final (bytes, name) = saved.single;
      expect(utf8.decode(bytes), serverPdf);
      expect(name, 'abra-ticket-ABR7K2M9QX.pdf');
      await tester.pump(const Duration(seconds: 3));
    });
  }

  final failures = <String, Future<FakeResponse> Function(RecordedRequest)>{
    'there is no connection': (request) async => throw connectionError(request),
    'the server fails': (_) async => FakeResponse.error(500, 'INTERNAL_ERROR'),
    'the booking is not found': (_) async =>
        FakeResponse.error(404, 'RESOURCE_NOT_FOUND'),
    'what arrives is not a PDF': (_) async =>
        const FakeResponse(200, '<html>maintenance</html>'),
  };
  failures.forEach((name, answer) {
    testWidgets('saves nothing and says so when $name', (tester) async {
      final (app, saved) = await download(tester, answer: answer);
      expect(pdfRequests(app), isNotEmpty);
      expect(saved, isEmpty);
      final l10n = AbraLocalizations.of(
        tester.element(find.byType(TicketScreen)),
      );
      expect(find.text(l10n.text(CustomerStrings.ticketPdfFailed)), findsOneWidget);
      // The button works again.
      expect(find.byIcon(Icons.download_rounded), findsOneWidget);
      await tester.pump(const Duration(seconds: 5));
    });
  });
}
