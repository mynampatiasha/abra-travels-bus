import 'dart:async';

import 'package:razorpay_flutter/razorpay_flutter.dart';

import 'razorpay_checkout_types.dart';

RazorpayCheckout createRazorpayCheckout() => _NativeCheckout();

/// Razorpay's own pay screen on Android and iOS (UPI apps installed on the phone, cards, net banking).
class _NativeCheckout implements RazorpayCheckout {
  @override
  Future<RazorpayOutcome> open(RazorpayRequest request) {
    final done = Completer<RazorpayOutcome>();
    final razorpay = Razorpay();
    void finish(RazorpayOutcome outcome) {
      if (done.isCompleted) return;
      razorpay.clear();
      done.complete(outcome);
    }

    razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse response) {
      final paymentId = response.paymentId;
      final orderId = response.orderId;
      final signature = response.signature;
      if (paymentId == null || orderId == null || signature == null) {
        finish(const RazorpayFailed('INCOMPLETE_RESPONSE'));
        return;
      }
      finish(RazorpayPaid(paymentId: paymentId, orderId: orderId, signature: signature));
    });
    razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse response) {
      finish(
        response.code == Razorpay.PAYMENT_CANCELLED
            ? const RazorpayClosed()
            : RazorpayFailed('${response.code ?? 'PAYMENT_FAILED'}'),
      );
    });
    razorpay.on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse response) {
      // The wallet app finishes the payment itself; the webhook confirms it to the backend.
      finish(const RazorpayClosed());
    });

    try {
      razorpay.open(<String, Object?>{
        'key': request.keyId,
        'order_id': request.orderId,
        'amount': request.amountPaise,
        'currency': 'INR',
        'name': request.name,
        'description': request.description,
        'prefill': <String, Object?>{
          if (request.contact != null) 'contact': request.contact,
          if (request.email != null) 'email': request.email,
        },
        'theme': <String, Object?>{'color': '#1677C8'},
      });
    } on Object {
      finish(const RazorpayFailed('CHECKOUT_NOT_AVAILABLE'));
    }
    return done.future;
  }
}
