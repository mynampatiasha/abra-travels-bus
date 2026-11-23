/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- e2e reads untyped JSON answers */
/**
 * Own staff roles per operator (owner decision of 22 Nov 2026). Own database:
 *   MONGODB_URI=mongodb://localhost:27017/abra_operator_roles_test?directConnection=true
 */
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { refresh, seedAndSignIn, seedUser, signIn, type SeededUser } from './rbac-e2e.harness';

type Caller = SeededUser & { tokens: Tokens };
const API = '/api/v1';

jest.setTimeout(120_000);

describe('Operator staff roles of their own (e2e, abra_operator_roles_test)', () => {
  let context: AuthTestContext;
  let ownerA: Caller;
  let ownerB: Caller;
  let managerA: Caller;
  let superAdmin: Caller;
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();

  const as = (who: { tokens: Tokens }) => ({
    get: (p: string) => client(context).get(`${API}${p}`).set(...bearer(who.tokens)),
    post: (p: string, body: object) => client(context).post(`${API}${p}`).set(...bearer(who.tokens)).send(body),
    patch: (p: string, body: object) => client(context).patch(`${API}${p}`).set(...bearer(who.tokens)).send(body),
    put: (p: string, body: object) => client(context).put(`${API}${p}`).set(...bearer(who.tokens)).send(body),
    del: (p: string, body: object = {}) => client(context).delete(`${API}${p}`).set(...bearer(who.tokens)).send(body),
  });
  let checker = '';
  const roleRow = (key: string) => context.connection.collection('roles').findOne({ key });

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_operator_roles_test?directConnection=true',
    });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opB });
    managerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_MANAGER'], operatorId: opA });
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    // The role the later tests share, made here so no test depends on another one passing
    const shared = await as(ownerA)
      .post('/client/roles', {
        name: 'Gate checker',
        levels: { bookings: 'VIEW', trips: 'VIEW', buses: 'VIEW' },
        extraPermissionKeys: ['operator-bookings.cancel'],
      })
      .expect(201);
    checker = dataOf<any>(shared).key;
  }, 180_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it('lists the system roles read-only with the ceiling of keys a role may hold', async () => {
    const view = dataOf<any>(await as(ownerA).get('/client/roles').expect(200));
    const system = (view.roles as Array<{ key: string; editable: boolean }>).filter((r) => r.key !== checker);
    expect(system.map((r) => r.key)).toEqual(['OPERATOR_ADMIN', 'OPERATOR_MANAGER', 'BOOKING_STAFF', 'ACCOUNT_STAFF']);
    expect(system.every((r) => r.editable === false)).toBe(true);
    expect((view.roles as Array<{ key: string; editable: boolean }>).find((r) => r.key === checker)?.editable).toBe(true);
    expect(view.pages.length).toBeGreaterThan(10);
    // Never the wildcard, never a key operator staff cannot hold, never one the owner lacks
    expect(view.grantableKeys).not.toContain('*');
    expect(view.grantableKeys).not.toContain('users.delete');
    expect(view.grantableKeys).not.toContain('settings.update');
    expect(view.grantableKeys).toEqual(expect.arrayContaining(['bookings.read', 'operator-bookings.cancel', 'roles.manage']));
    // A manager has no roles.read: the page is the owner's
    await as(managerA).get('/client/roles').expect(403);
    await as(managerA).post('/client/roles', { name: 'Not allowed' }).expect(403);
  });

  it('creates, renames and changes a role of the company; each change is audited', async () => {
    const created = dataOf<any>(
      await as(ownerA)
        .post('/client/roles', {
          name: 'Ticket checker',
          levels: { bookings: 'VIEW', trips: 'VIEW' },
          extraPermissionKeys: ['operator-bookings.cancel'],
        })
        .expect(201),
    );
    const ticket = created.key as string;
    expect(ticket).toMatch(/^OP_TICKET_CHECKER_[A-Z]{6}$/);
    expect(created.editable).toBe(true);
    expect(created.levels.bookings).toBe('VIEW');
    expect(created.levels.trips).toBe('VIEW');
    expect(created.levels.buses).toBe('NONE');
    expect(created.permissionKeys).toEqual(expect.arrayContaining(['bookings.read', 'trips.read', 'operator-bookings.cancel']));
    expect(created.permissionKeys).not.toContain('bookings.create');
    const stored = await roleRow(ticket);
    expect(String(stored?.operatorId)).toBe(opA.toHexString());
    expect(stored?.isSystemRole).toBe(false);
    expect(stored?.userType).toBe('OPERATOR_STAFF');

    // The same name twice is refused, also a system role's name
    expect(errorCodeOf(await as(ownerA).post('/client/roles', { name: 'ticket checker' }).expect(400))).toBe('VALIDATION_FAILED');
    expect(errorCodeOf(await as(ownerA).post('/client/roles', { name: 'Operator manager' }).expect(400))).toBe('VALIDATION_FAILED');

    // Another company's role of the same name is no clash, a role of this company is
    expect(errorCodeOf(await as(ownerA).patch(`/client/roles/${ticket}`, { name: 'Gate checker' }).expect(400))).toBe('VALIDATION_FAILED');
    const renamed = dataOf<any>(await as(ownerA).patch(`/client/roles/${ticket}`, { name: 'Ticket inspector' }).expect(200));
    expect(renamed.name).toBe('Ticket inspector');

    const changed = dataOf<any>(await as(ownerA).put(`/client/roles/${ticket}/pages/buses`, { level: 'VIEW' }).expect(200));
    expect(changed.levels.buses).toBe('VIEW');
    expect(changed.levels.bookings).toBe('VIEW');
    expect(changed.permissionKeys).toContain('buses.read');

    const entries = await context.connection.collection('audit_logs').find({ entityId: stored?._id }).toArray();
    expect(entries.map((e) => String(e.action)).sort()).toEqual(['operator-role.changed', 'operator-role.created', 'operator-role.renamed']);
    expect(entries.every((e) => String(e.operatorId) === opA.toHexString())).toBe(true);
  });

  it('can never hold more than the operator administrator holds, nor the wildcard', async () => {
    for (const key of ['*', 'users.delete', 'settings.update', 'refunds.manage', 'operators.approve', 'not.a-key']) {
      const res = await as(ownerA).put(`/client/roles/${checker}`, { extraPermissionKeys: [key] }).expect(403);
      expect(errorCodeOf(res)).toBe('PERMISSION_DENIED');
    }
    await as(ownerA).post('/client/roles', { name: 'Sneaky', extraPermissionKeys: ['*'] }).expect(403);
    // Edit and delete on the staff page: users.delete is outside the ceiling, so it is left out
    const full = dataOf<any>(await as(ownerA).put(`/client/roles/${checker}/pages/staff`, { level: 'FULL' }).expect(200));
    expect(full.permissionKeys).not.toContain('users.delete');
    expect(full.permissionKeys).not.toContain('*');
    const stored = await roleRow(checker);
    expect(stored?.permissionKeys).not.toContain('users.delete');
    // Copying the owner role gives no more than the ceiling either
    const copy = dataOf<any>(await as(ownerA).post('/client/roles', { name: 'Deputy owner', copyFromRoleKey: 'OPERATOR_ADMIN' }).expect(201));
    const ceiling = dataOf<any>(await as(ownerA).get('/client/roles').expect(200)).grantableKeys as string[];
    expect((copy.permissionKeys as string[]).every((k) => ceiling.includes(k))).toBe(true);
    await as(ownerA).del(`/client/roles/${copy.key}`).expect(200);
  });

  it('the system roles cannot be changed here; another operator cannot see or touch the role', async () => {
    expect(errorCodeOf(await as(ownerA).put('/client/roles/BOOKING_STAFF/pages/buses', { level: 'FULL' }).expect(403))).toBe('PERMISSION_DENIED');
    await as(ownerA).patch('/client/roles/OPERATOR_ADMIN', { name: 'Boss' }).expect(403);
    await as(ownerA).del('/client/roles/OPERATOR_MANAGER').expect(403);
    await as(ownerA).put('/client/roles/SUPER_ADMIN', { levels: { buses: 'FULL' } }).expect(404);

    const bView = dataOf<any>(await as(ownerB).get('/client/roles').expect(200));
    expect((bView.roles as Array<{ key: string }>).some((r) => r.key === checker)).toBe(false);
    await as(ownerB).patch(`/client/roles/${checker}`, { name: 'Mine now' }).expect(404);
    await as(ownerB).put(`/client/roles/${checker}/pages/buses`, { level: 'FULL' }).expect(404);
    await as(ownerB).del(`/client/roles/${checker}`).expect(404);
    // Nor through the portal user forms, the role catalogue or the access matrix
    const bRoles = dataOf<any[]>(await as(ownerB).get('/client/users/roles').expect(200));
    expect(bRoles.some((r) => r.key === checker)).toBe(false);
    const bInvite = await as(ownerB).post('/client/users', { name: 'Raju', email: 'raju.b@example.com', role: checker }).expect(400);
    expect(errorCodeOf(bInvite)).toBe('VALIDATION_FAILED');
    const catalogue = dataOf<any[]>(await as(ownerB).get('/roles').expect(200));
    expect(catalogue.some((r) => r.key === checker)).toBe(false);
    const matrix = dataOf<any>(await as(ownerB).get('/access-matrix?audience=OPERATOR').expect(200));
    expect((matrix.roles as Array<{ key: string }>).some((r) => r.key === checker)).toBe(false);
    // Platform staff see it
    const adminMatrix = dataOf<any>(await as(superAdmin).get('/access-matrix?audience=OPERATOR').expect(200));
    expect((adminMatrix.roles as Array<{ key: string }>).some((r) => r.key === checker)).toBe(true);
    // The admin role assignment refuses it for a person of another operator
    const personB = await seedUser(context, { roleKeys: ['BOOKING_STAFF'], operatorId: opB });
    const assign = await as(superAdmin).put(`/users/${personB.id}/roles`, { roleKeys: [checker] }).expect(400);
    expect(errorCodeOf(assign)).toBe('VALIDATION_FAILED');
  });

  it('the portal invite and edit accept the company role and still refuse owner, driver, conductor and platform roles', async () => {
    const roles = dataOf<any[]>(await as(ownerA).get('/client/users/roles').expect(200));
    expect(roles.find((r) => r.key === checker)?.name).toBe('Gate checker');
    const invited = dataOf<any>(
      await as(ownerA).post('/client/users', { name: 'Kavya', email: 'kavya.a@example.com', role: checker }).expect(201),
    );
    expect(invited.role).toBe(checker);
    expect(invited.roleName).toBe('Gate checker');
    for (const role of ['SUPER_ADMIN', 'OPERATOR_ADMIN', 'DRIVER', 'CONDUCTOR', 'ACCOUNTS_X', 'PARTNER', 'CUSTOMER']) {
      const res = await as(ownerA).post('/client/users', { name: 'Bad', email: `bad.${role.toLowerCase()}@example.com`, role }).expect(400);
      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
    }
    const edit = await as(ownerA).patch(`/client/users/${invited.id}`, { role: 'OPERATOR_ADMIN' }).expect(400);
    expect(errorCodeOf(edit)).toBe('VALIDATION_FAILED');
  });

  it('a holder gets exactly the role keys, and a change reaches them on the next token', async () => {
    const person = await seedUser(context, { roleKeys: ['BOOKING_STAFF'], operatorId: opA });
    await as(ownerA).patch(`/client/users/${person.id}`, { role: checker }).expect(200);
    const tokens = await signIn(context, person);
    const mine = dataOf<any>(await client(context).get(`${API}/me/permissions`).set(...bearer(tokens)).expect(200));
    const stored = await roleRow(checker);
    expect([...mine.permissions].sort()).toEqual([...(stored?.permissionKeys as string[])].sort());
    expect(mine.permissions).toContain('operator-bookings.cancel');
    expect(mine.permissions).not.toContain('bookings.create');

    // The owner takes the bookings page away: the old token is refused, a fresh one has less
    await as(ownerA).put(`/client/roles/${checker}`, { levels: { bookings: 'NONE' }, extraPermissionKeys: [] }).expect(200);
    const stale = await client(context).get(`${API}/client/bookings`).set(...bearer(tokens)).expect(401);
    expect(errorCodeOf(stale)).toBe('PERMISSIONS_CHANGED');
    const fresh = await refresh(context, tokens);
    const after = dataOf<any>(await client(context).get(`${API}/me/permissions`).set(...bearer(fresh)).expect(200));
    expect(after.permissions).not.toContain('bookings.read');
    expect(after.permissions).not.toContain('operator-bookings.cancel');
    await client(context).get(`${API}/client/bookings`).set(...bearer(fresh)).expect(403);
  });

  it('deleting a role somebody holds is refused, or moves them to another role first', async () => {
    // A holder of its own (earlier tests may have added more)
    const holder = await seedUser(context, { roleKeys: ['BOOKING_STAFF'], operatorId: opA });
    await as(ownerA).patch(`/client/users/${holder.id}`, { role: checker }).expect(200);
    const refused = await as(ownerA).del(`/client/roles/${checker}`).expect(409);
    expect(errorCodeOf(refused)).toBe('RESOURCE_IN_USE');
    expect(await roleRow(checker)).toBeTruthy();
    // Not to the owner role, nor to another operator's role
    await as(ownerA).del(`/client/roles/${checker}`, { reassignToRoleKey: 'OPERATOR_ADMIN' }).expect(400);
    const bRole = dataOf<any>(await as(ownerB).post('/client/roles', { name: 'B only' }).expect(201));
    await as(ownerA).del(`/client/roles/${checker}`, { reassignToRoleKey: bRole.key }).expect(400);

    const roleId = (await roleRow(checker))?._id;
    const holders = await context.connection.collection('users').find({ roleIds: roleId }).toArray();
    expect(holders.map((u) => String(u._id))).toContain(holder.id);
    const versions = holders.map((u) => u.permissionVersion as number);
    const done = dataOf<any>(
      await as(ownerA).del(`/client/roles/${checker}`, { reassignToRoleKey: 'BOOKING_STAFF', reason: 'Merged into counter staff' }).expect(200),
    );
    expect(done).toEqual({ deleted: true, reassigned: holders.length });
    expect(await roleRow(checker)).toBeNull();
    const booking = await roleRow('BOOKING_STAFF');
    for (const [i, holder] of holders.entries()) {
      const now = await context.connection.collection('users').findOne({ _id: holder._id });
      expect((now?.roleIds as Types.ObjectId[]).map(String)).toEqual([String(booking?._id)]);
      expect(now?.permissionVersion).toBe((versions[i] ?? 0) + 1);
    }
    // One delete, one entry (other tests delete roles of their own)
    const deleted = await context.connection.collection('audit_logs').find({ action: 'operator-role.deleted', entityId: roleId }).toArray();
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.after).toMatchObject({ deleted: true, reassignedTo: 'BOOKING_STAFF', reassigned: holders.length });
    // A role nobody holds is simply deleted
    await as(ownerB).del(`/client/roles/${bRole.key}`).expect(200);
  });
});
