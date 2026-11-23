import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';

import 'client_staff_test.dart' show inDialog, openStaffRoles, tapOn, withPortalUsers;
import 'support/test_portal.dart';

/// The owner as the backend's OPERATOR_ADMIN role is for this page: users, roles.read and roles.manage.
Persona ownerWith(Set<String> extra) => Persona(
  name: Persona.owner.name,
  userType: Persona.owner.userType,
  roleKey: Persona.owner.roleKey,
  operatorId: Persona.owner.operatorId,
  permissions: <String>{
    ...Persona.owner.permissions,
    PermissionKeys.usersRead,
    PermissionKeys.usersCreate,
    PermissionKeys.usersUpdate,
    ...extra,
  },
);

Map<String, Object?> roleJson(String key, String name, {bool editable = false, int? holders, Map<String, String>? levels, List<String> extra = const []}) =>
    <String, Object?>{
      'key': key,
      'name': name,
      'isSystemRole': !editable,
      'editable': editable,
      'levels': levels ?? <String, String>{'buses': 'NONE', 'bookings': 'NONE'},
      'inexactPages': <String>[],
      'extraPermissionKeys': extra,
      'permissionKeys': <String>[],
      'holders': holders,
    };

/// The portal users fake plus a server-like `client/roles` with one company role held by 2 people.
FakeBackend withRoles(Persona persona) {
  final backend = withPortalUsers(persona);
  final custom = <Map<String, Object?>>[
    roleJson('OP_GATE_CHECKER_ABCDEF', 'Gate checker', editable: true, holders: 2, levels: <String, String>{'buses': 'VIEW', 'bookings': 'NONE'}),
  ];
  backend.overrides['GET client/users/roles'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{'key': 'ADMIN', 'name': 'Manager'},
    <String, Object?>{'key': 'SUPPORT', 'name': 'Booking staff'},
    <String, Object?>{'key': 'ACCOUNTS', 'name': 'Accounts'},
    for (final role in custom) <String, Object?>{'key': role['key'], 'name': role['name'], 'custom': true},
  ]);
  backend.overrides['GET client/roles'] = (_) => FakeResponse.ok(<String, Object?>{
    'levels': <Object?>[],
    'pages': <Object?>[
      <String, Object?>{'id': 'buses', 'title': 'Buses'},
      <String, Object?>{'id': 'bookings', 'title': 'Bookings'},
    ],
    'roles': <Object?>[
      roleJson('OPERATOR_ADMIN', 'Owner', levels: <String, String>{'buses': 'FULL', 'bookings': 'EDIT'}),
      roleJson('OPERATOR_MANAGER', 'Manager'),
      roleJson('BOOKING_STAFF', 'Booking staff'),
      roleJson('ACCOUNT_STAFF', 'Accounts'),
      ...custom,
    ],
    'grantableKeys': <String>['buses.read', 'operator-bookings.cancel'],
    'extraKeys': <Object?>[
      <String, Object?>{'key': 'operator-bookings.cancel', 'name': 'Cancel customer bookings (operator pays)'},
    ],
  });
  backend.overrides['POST client/roles'] = (request) {
    final body = request.body! as Map;
    final role = roleJson('OP_NEW_ROLE_ABCDEF', '${body['name']}', editable: true, holders: 0);
    custom.add(role);
    return FakeResponse.ok(role);
  };
  backend.overrides['PUT client/roles/OP_GATE_CHECKER_ABCDEF/pages/bookings'] = (request) {
    final body = request.body! as Map;
    (custom.first['levels']! as Map<String, String>)['bookings'] = '${body['level']}';
    return FakeResponse.ok(custom.first);
  };
  backend.overrides['PUT client/roles/OP_GATE_CHECKER_ABCDEF'] = (request) => FakeResponse.ok(custom.first);
  backend.overrides['DELETE client/roles/OP_GATE_CHECKER_ABCDEF'] = (request) {
    custom.removeAt(0);
    return FakeResponse.ok(<String, Object?>{'deleted': true, 'reassigned': 2});
  };
  return backend;
}

Future<void> openRolesTab(WidgetTester tester) async {
  await tapOn(tester, find.text('Roles'));
}

void main() {
  group('Staff > Roles: the company roles', () {
    testWidgets('no Roles tab without roles.read', (tester) async {
      await openStaffRoles(tester, withRoles(ownerWith(const <String>{})));
      expect(find.text('Roles'), findsNothing);
    });

    testWidgets('system roles are read-only; the company role can be changed page by page', (tester) async {
      final backend = withRoles(ownerWith(const <String>{PermissionKeys.rolesRead, PermissionKeys.rolesManage}));
      final app = await openStaffRoles(tester, backend);
      await openRolesTab(tester);

      expect(find.text('Gate checker'), findsOneWidget);
      expect(find.text('2 people'), findsOneWidget);
      expect(find.text('System role'), findsNWidgets(4));
      expect(find.byKey(const Key('level-OPERATOR_ADMIN-buses')), findsNothing);
      expect(find.byKey(const Key('level-BOOKING_STAFF-buses')), findsNothing);
      expect(find.byKey(const Key('role-menu-OPERATOR_MANAGER')), findsNothing);
      expect(find.byKey(const Key('level-OP_GATE_CHECKER_ABCDEF-buses')), findsOneWidget);

      await tapOn(tester, find.byKey(const Key('level-OP_GATE_CHECKER_ABCDEF-bookings')));
      await tapOn(tester, find.text('View').last);
      final sent = app.requestsTo('client/roles/OP_GATE_CHECKER_ABCDEF/pages/bookings', 'PUT');
      expect(sent, hasLength(1));
      expect(sent.single.body, <String, Object?>{'level': 'VIEW'});
    });

    testWidgets('adds a role by name', (tester) async {
      final backend = withRoles(ownerWith(const <String>{PermissionKeys.rolesRead, PermissionKeys.rolesManage}));
      final app = await openStaffRoles(tester, backend);
      await openRolesTab(tester);
      await tapOn(tester, find.byKey(const Key('add-role')));
      await tester.enterText(find.byKey(const Key('role-name')), 'Night desk');
      await tapOn(tester, find.byKey(const Key('role-name-save')));
      expect(app.requestsTo('client/roles', 'POST').single.body, <String, Object?>{'name': 'Night desk'});
      expect(find.text('Night desk'), findsOneWidget);
    });

    testWidgets('more permissions sends the chosen extra keys', (tester) async {
      final backend = withRoles(ownerWith(const <String>{PermissionKeys.rolesRead, PermissionKeys.rolesManage}));
      final app = await openStaffRoles(tester, backend);
      await openRolesTab(tester);
      await tapOn(tester, find.byKey(const Key('role-menu-OP_GATE_CHECKER_ABCDEF')));
      await tapOn(tester, find.text('More permissions'));
      await tapOn(tester, find.byKey(const Key('extra-operator-bookings.cancel')));
      await tapOn(tester, find.byKey(const Key('extra-save')));
      expect(app.requestsTo('client/roles/OP_GATE_CHECKER_ABCDEF', 'PUT').single.body, <String, Object?>{
        'extraPermissionKeys': <Object?>['operator-bookings.cancel'],
      });
    });

    testWidgets('deleting a held role first asks where its people go', (tester) async {
      final backend = withRoles(ownerWith(const <String>{PermissionKeys.rolesRead, PermissionKeys.rolesManage}));
      final app = await openStaffRoles(tester, backend);
      await openRolesTab(tester);
      await tapOn(tester, find.byKey(const Key('role-menu-OP_GATE_CHECKER_ABCDEF')));
      await tapOn(tester, find.text('Delete'));
      expect(inDialog(find.textContaining('2 person(s) have this role')), findsOneWidget);
      expect(inDialog(find.byKey(const Key('reassign-role'))), findsOneWidget);
      await tapOn(tester, find.byKey(const Key('role-delete-confirm')));
      final sent = app.requestsTo('client/roles/OP_GATE_CHECKER_ABCDEF', 'DELETE');
      expect(sent, hasLength(1));
      expect(sent.single.body, <String, Object?>{'reassignToRoleKey': 'OPERATOR_MANAGER'});
      expect(find.text('Gate checker'), findsNothing);
    });

    testWidgets('without roles.manage the roles are shown but cannot be changed', (tester) async {
      await openStaffRoles(tester, withRoles(ownerWith(const <String>{PermissionKeys.rolesRead})));
      await openRolesTab(tester);
      expect(find.text('Gate checker'), findsOneWidget);
      expect(find.byKey(const Key('add-role')), findsNothing);
      expect(find.byKey(const Key('level-OP_GATE_CHECKER_ABCDEF-buses')), findsNothing);
      expect(find.byKey(const Key('role-menu-OP_GATE_CHECKER_ABCDEF')), findsNothing);
    });

    testWidgets("the invite form offers the company's own role", (tester) async {
      final backend = withRoles(ownerWith(const <String>{PermissionKeys.rolesRead}));
      await openStaffRoles(tester, backend);
      await tapOn(tester, find.text('Add user'));
      await tapOn(tester, inDialog(find.byType(DropdownButtonFormField<String>)));
      expect(find.text('Gate checker'), findsWidgets);
    });
  });
}
