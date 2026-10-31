import 'package:customer_app/features/booking/controllers/fare_calculator.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('the standard rates are 5% GST and a Rs 49 fee, as the backend uses before settings are saved', () {
    final fare = FareCalculator.compute(basePaise: 85000);
    expect(fare.gstPaise, 4250);
    expect(fare.convenienceFeePaise, 4900);
    expect(fare.totalPaise, 94150);
  });

  test('uses the GST percent and the fee the backend sends', () {
    final rates = FeeRates.fromJson(<String, Object?>{'gstPercent': 12, 'convenienceFeePaise': 2000});
    final fare = FareCalculator.compute(basePaise: 85000, rates: rates);
    expect(fare.gstPaise, 10200);
    expect(fare.convenienceFeePaise, 2000);
    expect(fare.totalPaise, 97200);
  });

  test('a GST percent with decimals gives the same paise as the backend', () {
    expect(FareCalculator.gstOf(100000, 5.5), 5500);
    expect(FareCalculator.gstOf(85000, 18), 15300);
  });

  test('a missing answer falls back to the standard rates', () {
    final rates = FeeRates.fromJson(<String, Object?>{});
    expect(rates.gstPercent, 5);
    expect(rates.convenienceFeePaise, 4900);
  });
}
