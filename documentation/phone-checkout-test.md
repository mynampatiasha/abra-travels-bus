# Phone Checkout Device Test Script (Android & iOS)

This test script validates the native checkout experience using Razorpay test mode on real mobile devices (Android APK and iOS build).

## Prerequisites
- Customer app installed on test device (Android debug APK or iOS test build).
- Backend running with webhook endpoint reachable or configured via test tunnel.
- Razorpay test mode credentials active.

---

## Numbered Test Scenarios

### 1. Fresh Installation & Setup
1. Install the customer app on the mobile device.
2. Launch the app and grant necessary permissions (notifications).
3. Sign in using test phone OTP (read code from backend logs).
4. Verify home screen, search banner, and popular routes load without errors.

### 2. Standard Booking with Test Card
1. Search for a trip (e.g. Hyderabad to Bangalore for tomorrow).
2. Select an available trip from search results.
3. Tap on an available seat (confirm 10-minute hold countdown begins).
4. Select Boarding and Dropping points, then tap **Continue**.
5. Fill passenger details (Name, Age, Gender) and contact info.
6. Review booking fare summary and tap **Proceed to Pay**.
7. In the Razorpay checkout sheet, choose **Cards**.
8. Enter a standard Razorpay test card (e.g., `4111 1111 1111 1111`, any valid future expiry, any 3-digit CVV, OTP `123456`).
9. **Expected result:** Payment succeeds immediately; app transitions to "Booking Confirmed" screen showing PNR and ticket download link.

### 3. Native UPI Intent & Collect Test
1. Select a trip and seat as in Scenario 2.
2. At checkout, select **UPI**.
3. Choose UPI Intent (or enter test VPA `success@razorpay`).
4. Authorize test payment.
5. **Expected result:** Return to app; booking confirmed with PNR and instant push/event notification.

### 4. Cancel Payment Mid-Way
1. Proceed through booking until the Razorpay checkout overlay appears.
2. Tap the close/cancel button `(X)` on the payment sheet or select "Payment failed/cancelled".
3. **Expected result:** App catches payment dismissal gracefully; shows "Payment cancelled or failed" with options to "Retry" or "Change method"; seat hold remains active until the 10-minute hold window expires.

### 5. Hardware Back Button Handling (Android)
1. Proceed to the payment screen.
2. While the payment options modal or 3D Secure OTP page is open, press the Android hardware/system Back button.
3. **Expected result:** Confirmation dialog prompts "Are you sure you want to cancel payment?"; confirming aborts cleanly without crash or unhandled exception.

### 6. App Killed / Network Drop During Payment (Webhook Recovery)
1. Initiate payment with a test card.
2. At the bank OTP stage, submit valid OTP.
3. **Immediately force-quit/kill the customer app** before it returns to the confirmation screen.
4. Verify backend: Razorpay sends `payment.captured` / `order.paid` webhook to `POST /api/v1/payments/webhook`.
5. Re-open the customer app and navigate to **My Trips**.
6. **Expected result:** The booking is present under "Upcoming" in `CONFIRMED` status with full ticket details, confirming webhook-driven background reconciliation.
