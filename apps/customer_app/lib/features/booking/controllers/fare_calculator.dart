import '../models/booking_models.dart';

/// The tax and the fee a booking is charged. The backend says which (`GET /bookings/pricing`: the
/// admin's Payout and fees settings); [standard] is used until that answer arrives.
class FeeRates {
  const FeeRates({required this.gstPercent, required this.convenienceFeePaise});

  /// 5% GST and a Rs 49 fee: what the backend charges until the admin saves other values.
  static const standard = FeeRates(gstPercent: 5, convenienceFeePaise: 4900);

  factory FeeRates.fromJson(Map<String, Object?> json) => FeeRates(
    gstPercent: (json['gstPercent'] as num?) ?? standard.gstPercent,
    convenienceFeePaise:
        (json['convenienceFeePaise'] as num?)?.toInt() ??
        standard.convenienceFeePaise,
  );

  final num gstPercent;
  final int convenienceFeePaise;
}

/// The fare of a booking from the seat fares, without any widget so it can
/// be tested on its own. The amounts shown are an estimate: the backend
/// calculates the amount to pay when the booking is created.
abstract final class FareCalculator {
  /// GST on the base fare, in percent.
  static const gstPercent = 5;

  /// A flat fee per booking, in paise.
  static const convenienceFeePaise = 4900;

  /// [basePaise] is the sum of the seat fares. The discount never exceeds
  /// the base fare, so the total is never negative.
  static FareBreakup compute({
    required int basePaise,
    int discountPaise = 0,
    FeeRates rates = FeeRates.standard,
  }) {
    final discount = discountPaise.clamp(0, basePaise);
    return FareBreakup(
      basePaise: basePaise,
      gstPaise: gstOf(basePaise, rates.gstPercent),
      convenienceFeePaise: basePaise == 0 ? 0 : rates.convenienceFeePaise,
      discountPaise: discount,
    );
  }

  /// [gstPercent] of [basePaise], rounded to the nearest paisa (half up). Worked in basis points, as the
  /// backend does, so a rate such as 5.5 gives the same paise on both sides.
  static int gstOf(
    int basePaise, [
    num gstPercent = FareCalculator.gstPercent,
  ]) => (basePaise * (gstPercent * 100).round() + 5000) ~/ 10000;
}
