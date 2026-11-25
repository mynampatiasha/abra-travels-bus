import 'package:driver_app/app/providers.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_models/shared_models.dart';

/// A driver account, as `GET /me` returns it.
UserProfile testDriver({String name = 'Test Driver'}) => UserProfile(
  id: '66f0c0ffee00000000000042',
  name: name,
  phone: '+919000000000',
  userType: UserType.driver,
  status: UserStatus.active,
  preferredLanguage: 'en',
  emailVerified: false,
  phoneVerified: true,
  hasPassword: true,
  mfaEnabled: false,
);

/// The app starts signed in as [testDriver]; signing out goes back to the
/// sign-in screen. For screen tests that do not test the session itself.
class SignedInDriverAuth extends DriverAuthController {
  @override
  AuthState build() => AuthSignedIn(
    user: testDriver(),
    sessionId: '66f0c0ffee00000000000043',
    mfaEnrollmentRequired: false,
  );

  @override
  Future<void> signOut() async => state = const AuthSignedOut();
}

final signedInDriverOverride = driverAuthStateProvider.overrideWith(
  SignedInDriverAuth.new,
);
