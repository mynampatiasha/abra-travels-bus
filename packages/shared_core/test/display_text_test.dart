import 'package:shared_core/shared_core.dart';
import 'package:test/test.dart';

void main() {
  group('displayText', () {
    test('plain values are shown as they are, trimmed', () {
      expect(displayText(' Kaveri Express '), 'Kaveri Express');
      expect(displayText(42), '42');
      expect(displayText(true), 'true');
    });

    test('nothing to show gives the fallback', () {
      expect(displayText(null), '');
      expect(displayText(''), '');
      expect(displayText('null'), '');
      expect(displayText(null, fallback: '-'), '-');
    });

    test('a route object reads "from → to"', () {
      expect(
        displayText(<String, Object?>{'from': 'Hyderabad', 'to': 'Bengaluru'}),
        'Hyderabad → Bengaluru',
      );
    });

    test('an object reads its name, never the map itself', () {
      expect(
        displayText(<String, Object?>{'id': 'o1', 'name': 'Kaveri Express'}),
        'Kaveri Express',
      );
      expect(
        displayText(<String, Object?>{'id': 'o1', 'companyName': 'Kaveri'}),
        'Kaveri',
      );
      expect(
        displayText(<String, Object?>{'id': 'b1', 'registrationNumber': 'KA01'}),
        'KA01',
      );
    });

    test('an object without a readable name gives the fallback', () {
      for (final value in <Object?>[
        <String, Object?>{'name': null, 'email': null},
        <String, Object?>{'name': 'null'},
        <String, Object?>{'userId': 'u1', 'userType': 'STAFF'},
        <String, Object?>{'from': 'Hyderabad'},
      ]) {
        final text = displayText(value, fallback: '-');
        expect(text, '-', reason: '$value');
        expect(text, isNot(contains('{')));
      }
    });

    test('a list reads its readable items', () {
      expect(
        displayText(<Object?>[
          <String, Object?>{'name': 'A'},
          null,
          'B',
        ]),
        'A, B',
      );
      expect(displayText(<Object?>[]), '');
    });
  });
}
