// The Passengers step keeps every field typed, even when a card is drawn again with the values it
// was first given (seen in the browser: only the last field of each card was kept).
import 'package:customer_app/features/booking/controllers/booking_draft_controller.dart';
import 'package:customer_app/features/booking/models/booking_models.dart';
import 'package:customer_app/features/booking/models/seat_models.dart';
import 'package:customer_app/features/booking/widgets/passenger_forms.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';

import 'support/test_app.dart' show englishTranslations;

const _seat = Seat(
  id: '9',
  deck: SeatDeck.lower,
  row: 3,
  column: 0,
  status: SeatStatus.available,
  farePaise: 93500,
);

Widget _app(Widget child) {
  final config = AbraLocaleConfig();
  return ProviderScope(
    child: MaterialApp(
      supportedLocales: config.supportedLocales,
      localizationsDelegates: <LocalizationsDelegate<Object?>>[
        AbraLocalizationsDelegate(config: config, source: englishTranslations),
        ...GlobalMaterialLocalizations.delegates,
      ],
      home: Scaffold(body: SingleChildScrollView(child: child)),
    ),
  );
}

void main() {
  testWidgets(
    'every passenger and contact field is kept, not only the last one typed',
    (tester) async {
      late BookingDraftController draft;
      late BookingDraft Function() current;
      await tester.pumpWidget(
        _app(
          Consumer(
            builder: (context, ref, _) {
              draft = ref.read(bookingDraftProvider('t1').notifier);
              current = () => ref.read(bookingDraftProvider('t1'));
              // On purpose the cards always get the empty values they started with
              return Column(
                children: <Widget>[
                  PassengerCard(
                    number: 1,
                    seat: _seat,
                    entry: const PassengerEntry(),
                    errors: const PassengerErrors(),
                    showErrors: false,
                    onChanged: (change) => draft.editPassenger('9', change),
                  ),
                  ContactCard(
                    contact: const ContactEntry(),
                    showMobileError: false,
                    showEmailError: false,
                    onChanged: draft.editContact,
                  ),
                ],
              );
            },
          ),
        ),
      );
      // The words load before the first frame that shows them
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextField, 'Full name'),
        'Test Meera',
      );
      await tester.enterText(find.widgetWithText(TextField, 'Age'), '28');
      await tester.tap(find.text('Female'));
      await tester.enterText(
        find.widgetWithText(TextField, 'Mobile'),
        '9876500034',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Email'),
        'meera.test@example.com',
      );
      await tester.pump();

      final saved = current();
      expect(saved.passengerFor('9').name, 'Test Meera');
      expect(saved.passengerFor('9').age, '28');
      expect(saved.passengerFor('9').gender, isNotNull);
      expect(saved.contact.mobile, '9876500034');
      expect(saved.contact.email, 'meera.test@example.com');
    },
  );
}
