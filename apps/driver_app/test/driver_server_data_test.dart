import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('the passenger list the server sends', () {
    test('a plain list gives the passengers and how many are checked in', () {
      final manifest = manifestOf(<Object?>[
        <String, Object?>{'name': 'Asha', 'checkedIn': true},
        <String, Object?>{'name': 'Ravi', 'checkedIn': false},
      ]);
      expect(manifest['manifest'], hasLength(2));
      expect(manifest['checkedInCount'], 1);
    });

    test('nothing readable gives no passengers', () {
      expect(manifestOf(null), isEmpty);
    });
  });
}
