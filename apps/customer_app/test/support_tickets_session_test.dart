import 'package:customer_app/app/providers.dart';
import 'package:customer_app/features/support/controllers/support_controller.dart';
import 'package:customer_app/features/support/models/support_models.dart';
import 'package:customer_app/features/support/repositories/support_repository.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_models/shared_models.dart';

/// After a page reload the tickets are asked for before sign-in is restored.
class _Auth extends AuthStateNotifier {
  @override
  AuthState build() => const AuthUnknown();

  void become(AuthState next) => state = next;
}

class _Repository implements SupportRepository {
  int loads = 0;

  @override
  Future<List<SupportTicket>> getTickets({required String customerId}) async {
    loads++;
    return const <SupportTicket>[];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  UserProfile user(String id) => UserProfile.fromJson(<String, Object?>{
    'id': id,
    'name': 'Test',
    'userType': 'CUSTOMER',
    'status': 'ACTIVE',
    'emailVerified': false,
    'phoneVerified': true,
    'preferredLanguage': 'en',
    'hasPassword': false,
    'mfaEnabled': false,
  });

  test('tickets are not asked for before sign-in and reload for a different person', () async {
    final repository = _Repository();
    final container = ProviderContainer(
      overrides: [
        authStateProvider.overrideWith(_Auth.new),
        supportRepositoryProvider.overrideWithValue(repository),
      ],
    );
    addTearDown(container.dispose);
    container.listen(supportTicketsProvider, (_, _) {});
    final auth = container.read(authStateProvider.notifier) as _Auth;

    await Future<void>.delayed(Duration.zero);
    expect(repository.loads, 0);

    auth.become(AuthSignedIn(user: user('a'), sessionId: 's-a', mfaEnrollmentRequired: false));
    await container.read(supportTicketsProvider.future);
    expect(repository.loads, 1);

    auth.become(const AuthSignedOut());
    await container.read(supportTicketsProvider.future);
    expect(repository.loads, 1);

    auth.become(AuthSignedIn(user: user('b'), sessionId: 's-b', mfaEnrollmentRequired: false));
    await container.read(supportTicketsProvider.future);
    expect(repository.loads, 2);
  });
}
