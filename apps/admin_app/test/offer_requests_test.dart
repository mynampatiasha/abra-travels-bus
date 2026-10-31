import 'package:admin_app/features/marketing/admin_offer_requests_tab.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Map<String, Object?> json({String type = 'PERCENT', int value = 15, int? cap = 20000}) => <String, Object?>{
    'id': 'r1',
    'operatorName': 'Sri Travels',
    'code': 'FEST15',
    'title': 'Festive',
    'reason': null,
    'discountType': type,
    'value': value,
    'maxDiscountPaise': cap,
    'usageLimit': 0,
    'startsAt': '2026-11-01T00:00:00.000Z',
    'endsAt': '2026-11-30T18:29:59.000Z',
    'status': 'PENDING',
    'decisionNote': null,
  };

  test('a percentage request reads "15% up to Rs 200"', () {
    expect(OfferRequestRecord.fromJson(json()).discountText, '15% up to Rs 200');
  });

  test('a percentage without a cap, and a flat amount in rupees', () {
    expect(OfferRequestRecord.fromJson(json(cap: null)).discountText, '15%');
    expect(OfferRequestRecord.fromJson(json(type: 'FLAT', value: 5000, cap: null)).discountText, 'Rs 50');
    expect(OfferRequestRecord.fromJson(json(type: 'FLAT', value: 4950, cap: null)).discountText, 'Rs 49.50');
  });
}
