import 'package:admin_app/core/browser_files.dart' as browser;
import 'package:admin_app/features/staff/add_staff_dialog.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_admin.dart';

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

Finder inDialog(Finder finder) =>
    find.descendant(of: find.byType(AlertDialog), matching: finder);

/// Fills the Add staff form (the role stays Support).
Future<void> fillAddStaff(
  WidgetTester tester, {
  String name = 'Kavita Manager',
  String email = 'kavita@abratravels.com',
  String phone = '9876543210',
  String? password,
}) async {
  await tester.enterText(find.byKey(const Key('add-staff-name')), name);
  await tester.enterText(find.byKey(const Key('add-staff-email')), email);
  await tester.enterText(find.byKey(const Key('add-staff-phone')), phone);
  if (password != null) {
    await tester.enterText(find.byKey(const Key('add-staff-password')), password);
  }
  await settle(tester);
}

String passwordFieldText(WidgetTester tester) => tester
    .widget<EditableText>(
      find.descendant(
        of: find.byKey(const Key('add-staff-password')),
        matching: find.byType(EditableText),
      ),
    )
    .controller
    .text;

Map<String, Object?> staffRecord({
  required String id,
  required String name,
  required String email,
  required String role,
  required String roleName,
  required String status,
  bool mfa = false,
  int overrides = 0,
  String? lastSeen,
}) => <String, Object?>{
  'id': id,
  'name': name,
  'email': email,
  'role': role,
  'roleName': roleName,
  'status': status,
  'mfa': mfa,
  'overrides': overrides,
  'lastSeen': lastSeen,
};

FakeBackend withStaff(Persona persona) {
  final backend = FakeBackend(persona);
  final staffList = <Map<String, Object?>>[
    staffRecord(
      id: 'staff-1',
      name: 'Asha Admin',
      email: 'asha@abratravels.com',
      role: 'SUPER_ADMIN',
      roleName: 'Super Admin',
      status: 'ACTIVE',
      mfa: true,
      lastSeen: '2026-10-15T12:00:00.000Z',
    ),
    staffRecord(
      id: 'staff-2',
      name: 'Devan Support',
      email: 'devan@abratravels.com',
      role: 'SUPPORT',
      roleName: 'Support',
      status: 'ACTIVE',
      mfa: false,
    ),
    staffRecord(
      id: 'staff-3',
      name: 'Farah Pending',
      email: 'farah@abratravels.com',
      role: 'ADMIN',
      roleName: 'Admin',
      status: 'INVITED',
      mfa: false,
    ),
  ];

  backend.overrides['GET admin/staff/roles'] = (request) {
    return FakeResponse.ok(<Map<String, Object?>>[
      {'key': 'SUPER_ADMIN', 'name': 'Super Admin'},
      {'key': 'ADMIN', 'name': 'Admin'},
      {'key': 'SUPPORT', 'name': 'Support'},
      {'key': 'ACCOUNTS', 'name': 'Accounts'},
    ]);
  };

  backend.overrides['GET admin/staff'] = (request) {
    final search = (request.options.queryParameters['search'] ?? '').toString().toLowerCase();
    final role = request.options.queryParameters['role'];
    final status = request.options.queryParameters['status'];

    final filtered = staffList.where((s) {
      if (search.isNotEmpty) {
        final matches = (s['name'] as String).toLowerCase().contains(search) ||
            (s['email'] as String).toLowerCase().contains(search);
        if (!matches) return false;
      }
      if (role != null && role != 'ALL' && s['role'] != role) return false;
      if (status != null && status != 'ALL' && s['status'] != status) return false;
      return true;
    }).toList();

    return FakeResponse.ok(
      filtered,
      meta: <String, Object?>{
        'page': 1,
        'pageSize': 15,
        'total': filtered.length,
      },
    );
  };

  backend.overrides['POST admin/staff'] = (request) {
    final body = (request.body as Map?) ?? const {};
    final role = (body['role'] as String?) ?? 'SUPPORT';
    const roleNames = {
      'SUPER_ADMIN': 'Super Admin',
      'ADMIN': 'Admin',
      'SUPPORT': 'Support',
      'ACCOUNTS': 'Accounts',
    };
    // As the server: active at once, with the phone, never the password
    final newMember = <String, Object?>{
      ...staffRecord(
        id: 'staff-new',
        name: (body['name'] as String?) ?? 'New Staff',
        email: (body['email'] as String?) ?? 'new@abratravels.com',
        role: role,
        roleName: roleNames[role] ?? role,
        status: 'ACTIVE',
      ),
      'phone': body['phone'],
    };
    staffList.add(newMember);
    return FakeResponse.ok(newMember);
  };

  backend.overrides['POST admin/staff/staff-3/resend'] = (request) {
    return FakeResponse.ok(<String, Object?>{'success': true});
  };

  backend.overrides['POST admin/staff/staff-2/deactivate'] = (request) {
    final target = staffList.firstWhere((s) => s['id'] == 'staff-2');
    target['status'] = 'DEACTIVATED';
    return FakeResponse.ok(target);
  };

  backend.overrides['GET admin/staff/export?page=1&pageSize=15&format=csv'] = (request) {
    return const FakeResponse(200, 'id,name,email\nstaff-1,Asha,asha@abratravels.com');
  };

  backend.overrides['POST staff-invitations/inspect'] = (request) {
    return FakeResponse.ok(<String, Object?>{
      'name': 'Farah Pending',
      'email': 'farah@abratravels.com',
      'roleKey': 'ADMIN',
      'roleName': 'Admin',
    });
  };

  backend.overrides['POST staff-invitations/accept'] = (request) {
    return FakeResponse.ok(<String, Object?>{'success': true});
  };

  backend.overrides['GET access-matrix'] = (_) => FakeResponse.ok(<String, Object?>{
    'audience': 'ADMIN',
    'levels': <Object?>[],
    'pages': <Object?>[<String, Object?>{'id': 'dashboard', 'title': 'Dashboard'}, <String, Object?>{'id': 'reports', 'title': 'Reports'}],
    'roles': <Object?>[
      <String, Object?>{'key': 'SUPER_ADMIN', 'name': 'Super administrator', 'locked': true, 'levels': <String, Object?>{'dashboard': 'FULL', 'reports': 'FULL'}},
      <String, Object?>{'key': 'SUPPORT', 'name': 'Support agent', 'locked': false, 'levels': <String, Object?>{'dashboard': 'VIEW', 'reports': 'NONE'}},
    ],
  });
  backend.overrides['PUT access-matrix/roles/SUPPORT/pages/reports'] = (_) => FakeResponse.ok(<String, Object?>{'key': 'SUPPORT'});
  backend.overrides['GET admin/staff/sessions'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{'id': 's1', 'person': 'Devan Support', 'email': 'devan@abratravels.com', 'device': 'Chrome on Windows', 'ip': '203.0.113.9', 'signedInAt': '2026-11-19T04:00:00.000Z'},
  ]);
  backend.overrides['DELETE admin/staff/sessions/s1'] = (_) => FakeResponse.ok(<String, Object?>{'id': 's1', 'revoked': true});
  return backend;
}

Future<TestAdmin> openStaff(WidgetTester tester, FakeBackend backend) async {
  final app = TestAdmin.signedIn(backend);
  await app.pump(tester, size: const Size(1440, 1000));
  await open(tester, AdminRoutes.staff);
  return app;
}

void main() {
  group('Admin Staff Management Screen', () {
    testWidgets('renders tabs and lists staff members', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      await openStaff(tester, backend);

      expect(find.textContaining('Staff ('), findsOneWidget);
      expect(find.text('Permission matrix'), findsOneWidget);
      expect(find.text('Sessions'), findsOneWidget);

      expect(find.text('Asha Admin'), findsWidgets);
      expect(find.text('Devan Support'), findsOneWidget);
      expect(find.text('Farah Pending'), findsOneWidget);

      expect(find.text('asha@abratravels.com'), findsOneWidget);
      expect(find.text('ACTIVE'), findsWidgets);
      expect(find.text('INVITED'), findsOneWidget);
    });

    testWidgets('allows searching staff by name', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      await openStaff(tester, backend);

      final searchField = find.widgetWithText(TextField, 'Name or email');
      expect(searchField, findsOneWidget);

      await tester.enterText(searchField, 'Devan');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await settle(tester);

      expect(find.text('Devan Support'), findsOneWidget);
      expect(find.text('Farah Pending'), findsNothing);
    });

    testWidgets('Add staff creates the account with a password; no email box', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      final app = await openStaff(tester, backend);

      await tapOn(tester, find.text('Add staff'));
      expect(find.textContaining('gets an email with a link'), findsNothing);
      expect(inDialog(find.text('Send invitation')), findsNothing);

      await fillAddStaff(tester);
      await tapOn(tester, find.byKey(const Key('add-staff-generate')));
      final password = passwordFieldText(tester);
      expect(password, hasLength(12));

      await tapOn(tester, find.byKey(const Key('add-staff-create')));

      final body = app.requestsTo('admin/staff', 'POST').single.body as Map;
      expect(body, <String, Object?>{
        'name': 'Kavita Manager',
        'email': 'kavita@abratravels.com',
        'phone': '+919876543210',
        'role': 'SUPPORT',
        'password': password,
        'mustChangePassword': true,
      });

      // The dialog stays open with the summary; the password is masked
      expect(find.text('Staff created'), findsOneWidget);
      expect(inDialog(find.text('kavita@abratravels.com')), findsOneWidget);
      expect(find.text(password), findsNothing);
      expect(find.text('•' * 12), findsOneWidget);

      await tapOn(tester, find.byKey(const Key('add-staff-done')));
      expect(find.byType(AlertDialog), findsNothing);
      expect(find.text('Kavita Manager'), findsOneWidget);
    });

    testWidgets('Add staff validates the form and shows the server error inline', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      backend.overrides['POST admin/staff'] = (_) => FakeResponse.error(
        409,
        'ALREADY_REGISTERED',
        message: 'Email already exists.',
      );
      final app = await openStaff(tester, backend);
      await tapOn(tester, find.text('Add staff'));

      await tapOn(tester, find.byKey(const Key('add-staff-create')));
      expect(find.text('Full name is required'), findsOneWidget);
      expect(find.text('Phone number is required'), findsOneWidget);
      expect(find.text('Password is required'), findsOneWidget);
      expect(app.requestsTo('admin/staff', 'POST'), isEmpty);

      await fillAddStaff(tester, phone: '12345', password: 'short');
      await tapOn(tester, find.byKey(const Key('add-staff-create')));
      expect(find.text('Enter a 10-digit mobile number'), findsOneWidget);
      expect(find.text('Use at least 10 characters'), findsOneWidget);

      await fillAddStaff(tester, password: 'Kx7#mQ2!vR9p');
      await tapOn(tester, find.byKey(const Key('add-staff-create')));
      expect(find.text('Email already exists.'), findsOneWidget);
      expect(find.text('Staff created'), findsNothing);
    });

    testWidgets('exports staff CSV list', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      await openStaff(tester, backend);

      final exportBtn = find.text('Export CSV');
      expect(exportBtn, findsOneWidget);
      await tapOn(tester, exportBtn);

      expect(browser.lastDownloadName, 'staff.csv');
      expect(find.text('Staff list downloaded (CSV)'), findsOneWidget);
    });

    testWidgets('handles resend invitation and deactivation', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      await openStaff(tester, backend);

      // Resend invitation for Farah Pending
      final resendBtn = find.text('Resend invite');
      expect(resendBtn, findsOneWidget);
      await tapOn(tester, resendBtn);

      expect(find.text('Invitation resent to farah@abratravels.com'), findsOneWidget);

      // Dismiss prior snackbar so new one can render cleanly
      ScaffoldMessenger.of(tester.element(find.byType(Scaffold).first)).clearSnackBars();
      await tester.pump();

      // Deactivate Devan (second active member)
      final deactivateBtns = find.text('Deactivate');
      expect(deactivateBtns, findsWidgets);
      await tapOn(tester, deactivateBtns.at(1));

      // Deactivation dialog
      expect(find.text('Deactivate Devan Support'), findsOneWidget);
      final confirmBtn = inDialog(find.text('Deactivate'));
      await tapOn(tester, confirmBtn);

      expect(find.text('Deactivate Devan Support'), findsNothing);
      expect(find.text('DEACTIVATED'), findsOneWidget);
      expect(find.text('Activate'), findsOneWidget);
    });
  });

  group('Staff Invitation Set-Password Screen', () {
    testWidgets('renders invitation preview and sets password', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1440, 1000));
      await open(tester, '/staff-invitation?token=valid-token-123');

      expect(find.text('Join Abra Travels Staff'), findsOneWidget);
      expect(find.textContaining('Farah Pending'), findsOneWidget);
      expect(find.textContaining('farah@abratravels.com'), findsOneWidget);

      final pwFields = find.byType(TextField);
      expect(pwFields, findsNWidgets(2));

      await tester.enterText(pwFields.at(0), 'Secret@123456');
      await tester.enterText(pwFields.at(1), 'Secret@123456');
      await settle(tester);

      final submitBtn = find.text('Set password & activate');
      await tapOn(tester, submitBtn);

      expect(find.text('Account Activated'), findsOneWidget);
      expect(find.text('Sign in now'), findsOneWidget);
    });
  });

  group('Permission matrix and sessions (Phase 7B)', () {
    testWidgets('the matrix shows every role on every page; Super Admin changes one cell', (tester) async {
      final app = await openStaff(tester, withStaff(Persona.superAdmin));
      await tester.tap(find.text('Permission matrix'));
      await settle(tester);
      expect(find.text('Support agent'), findsWidgets);
      expect(find.text('Edit + Delete'), findsWidgets);
      await tester.tap(find.byKey(const Key('cell-SUPPORT-reports')));
      await settle(tester);
      await tester.tap(find.text('View').last);
      await settle(tester);
      expect(app.requestsTo('access-matrix/roles/SUPPORT/pages/reports', 'PUT').single.body, <String, Object?>{'level': 'VIEW'});
    });

    testWidgets('sessions list every signed-in staff device; Sign out ends one', (tester) async {
      final app = await openStaff(tester, withStaff(Persona.superAdmin));
      await tester.tap(find.text('Sessions'));
      await settle(tester);
      expect(find.text('Chrome on Windows'), findsOneWidget);
      expect(find.text('203.0.113.9'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const Key('signout-s1')));
      await tester.tap(find.byKey(const Key('signout-s1')), warnIfMissed: false);
      await settle(tester);
      expect(app.requestsTo('admin/staff/sessions/s1', 'DELETE'), hasLength(1));
    });
  });

  group('staff invitation link sharing', () {
    const link = 'http://localhost:5002/staff-invitation?token=STAFFTOKEN';
    late List<Uri> opened;
    setUp(() {
      opened = <Uri>[];
      AbraShare.opener = (uri) async {
        opened.add(uri);
        return true;
      };
    });

    testWidgets('after creating, WhatsApp opens their chat with the welcome message', (
      tester,
    ) async {
      final backend = withStaff(Persona.superAdmin);
      await openStaff(tester, backend);
      await tapOn(tester, find.text('Add staff'));
      await fillAddStaff(tester, password: 'Kx7#mQ2!vR9p');
      await tapOn(tester, find.byKey(const Key('add-staff-create')));

      await tapOn(tester, find.byKey(const Key('add-staff-whatsapp')));
      const message =
          'Hi Kavita, welcome to Abra Travels! 🎉\n'
          'Your staff account is ready.\n\n'
          'Email: kavita@abratravels.com\n'
          'Password: Kx7#mQ2!vR9p\n'
          'Role: Support\n\n'
          'Please change your password after your first login.';
      expect(
        opened.single.toString(),
        'https://wa.me/919876543210?text=${Uri.encodeComponent(message)}',
      );
      expect(message, isNot(contains('http')));

      String? clipboard;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            clipboard = (call.arguments as Map<Object?, Object?>)['text'] as String?;
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger
            .setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await tapOn(tester, find.byKey(const Key('add-staff-copy')));
      expect(clipboard, message);
      expect(find.text('Copied'), findsOneWidget);
    });

    test('the welcome message leaves out the last line when no change is asked', () {
      final message = staffWelcomeMessage(
        name: 'Kavita Manager',
        email: 'k@abra.test',
        password: 'pw',
        role: 'Support',
        askToChangePassword: false,
      );
      expect(message, startsWith('Hi Kavita, welcome'));
      expect(message, isNot(contains('change your password')));
    });

    test('generated passwords have 12 characters of every kind', () {
      for (var i = 0; i < 50; i++) {
        final password = generateStaffPassword();
        expect(password, hasLength(12));
        expect(password, matches(RegExp('[A-Z]')));
        expect(password, matches(RegExp('[a-z]')));
        expect(password, matches(RegExp(r'\d')));
        expect(password, matches(RegExp(r'[^A-Za-z0-9]')));
      }
    });

    testWidgets('resending gives a fresh link to share', (tester) async {
      final backend = withStaff(Persona.superAdmin);
      backend.overrides['POST admin/staff/staff-3/resend'] = (_) =>
          FakeResponse.ok(<String, Object?>{'resent': true, 'inviteUrl': link});
      await openStaff(tester, backend);
      await tapOn(tester, find.text('Resend invite'));
      expect(find.text(link), findsOneWidget);
      await tapOn(tester, find.byKey(const Key('invite-whatsapp')));
      expect(opened.single.toString(), startsWith('https://wa.me/?text=Hello%20Farah'));
    });
  });
}
