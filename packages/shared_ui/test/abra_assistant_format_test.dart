import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';

void main() {
  group('assistantReplySpans', () {
    test('shows **bold** in bold without the stars', () {
      final spans = assistantReplySpans('- **Fare:** ₹949 (starting price)');
      expect(spans.map((s) => s.text).join(), '• Fare: ₹949 (starting price)');
      final bold = spans.firstWhere((s) => s.text == 'Fare:');
      expect(bold.style?.fontWeight, FontWeight.w600);
    });

    test('drops heading marks and keeps line breaks', () {
      expect(assistantPlainReply('## Your trip\nDeparts **21:30**'), 'Your trip\nDeparts 21:30');
    });

    test('an unclosed ** while streaming is not shown', () {
      expect(assistantPlainReply('Here is **Fa'), 'Here is Fa');
    });

    test('plain text and multiplication stay as they are', () {
      expect(assistantPlainReply('You have no upcoming trips.'), 'You have no upcoming trips.');
      expect(assistantPlainReply('2 * 3 seats'), '2 * 3 seats');
    });
  });
}
