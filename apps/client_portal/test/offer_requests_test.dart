import 'package:client_portal/features/offers/client_offers_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Map<String, Object?> json({String status = 'APPROVED', Object? coupon}) => <String, Object?>{
    'id': 'r1',
    'code': 'FEST15',
    'title': 'Festive',
    'description': null,
    'discountType': 'PERCENT',
    'value': 15,
    'maxDiscountPaise': 20000,
    'usageLimit': 100,
    'endsAt': '2026-11-30T18:29:59.000Z',
    'status': status,
    'decisionNote': null,
    'coupon': coupon,
  };

  test('shows how much was used once the offer is approved', () {
    final request = OfferRequest.fromJson(json(coupon: <String, Object?>{'id': 'c1', 'status': 'ACTIVE', 'usedCount': 7}));
    expect(request.usedCount, 7);
    expect(request.discountText, '15% up to ₹200');
  });

  test('a request still waiting has no uses', () {
    expect(OfferRequest.fromJson(json(status: 'PENDING')).usedCount, isNull);
  });
}
