import 'package:client_portal/shell/portal_shell.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('the header names the owner and each portal role, not "Operator Staff" for everyone', () {
    expect(portalRoleLabel(<String>{'OPERATOR_ADMIN'}), 'Owner');
    expect(portalRoleLabel(<String>{'ADMIN'}), 'Manager');
    expect(portalRoleLabel(<String>{'SUPPORT'}), 'Booking staff');
    expect(portalRoleLabel(<String>{'ACCOUNTS'}), 'Accounts');
    expect(portalRoleLabel(<String>{'OP_NIGHT_DESK_X1'}), 'Staff');
  });
}
