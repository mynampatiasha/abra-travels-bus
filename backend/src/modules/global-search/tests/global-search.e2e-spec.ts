import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  signInWithOtp,
  type Tokens,
  uniqueIp,
  uniquePhone,
} from '../../authentication/tests/auth-e2e.harness';
import { Types } from 'mongoose';
import { seedAndSignIn, seedUser, signIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import { type GlobalSearchOutput } from '../global_search_admin_manage.service';

type Caller = SeededUser & { tokens: Tokens };

describe('Global Search e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let support: Caller;
  let accounts: Caller;
  let customerTokens: Tokens;

  const testPhone = uniquePhone();
  const testEmail = `search-${Date.now()}@example.com`;
  const testName = 'SearchTarget Customer';
  const testPnr = `PNR${Date.now().toString().slice(-6)}`;

  beforeAll(async () => {
    context = await createAuthTestApp();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'] });
    // Accounts has Bookings View (plan Appendix C), so the "no bookings" case is an Accounts user
    // whose bookings.read is taken away by a DENY override
    const noBookings = await seedUser(context, { roleKeys: ['ACCOUNTS'] });
    await context.connection.collection('permission_overrides').insertOne({
      userId: new Types.ObjectId(noBookings.id),
      permissionKey: 'bookings.read',
      effect: 'DENY',
      reason: 'Test: a staff member without booking access',
      grantedBy: new Types.ObjectId(),
    });
    accounts = { ...noBookings, tokens: await signIn(context, noBookings) };
    customerTokens = await signInWithOtp(context, uniquePhone(), uniqueIp());

    // Seed a customer record
    const userRes = await context.connection.collection('users').insertOne({
      name: testName,
      phone: testPhone,
      email: testEmail,
      userType: 'CUSTOMER',
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    // Seed a booking record matching testPnr
    await context.connection.collection('bookings').insertOne({
      pnr: testPnr,
      lockId: 'lock-test-pnr',
      customerId: userRes.insertedId,
      contact: {
        mobile: testPhone,
        email: testEmail,
      },
      passengers: [{ name: testName, seatNumber: 'A1', gender: 'FEMALE' }],
      status: 'CONFIRMED',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
  }, 120_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it('refuses customer accounts from calling admin search', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=Hyderabad')
      .set(...bearer(customerTokens))
      .expect(403);

    expect(errorCodeOf(res)).toBe('PERMISSION_DENIED');
  });

  it('returns empty results for queries under 2 characters', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=H')
      .set(...bearer(superAdmin.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(data.groups).toHaveLength(0);
    expect(data.items).toHaveLength(0);
  });

  it('runs search across permitted groups and masks phone and email based on role', async () => {
    const res = await client(context)
      .get(`/api/v1/admin/search?q=${testName.slice(0, 10)}`)
      .set(...bearer(support.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(Array.isArray(data.groups)).toBe(true);

    for (const group of data.groups) {
      expect(group.items.length).toBeLessThanOrEqual(5);
      expect(group.seeAllRoute).toContain('/' + group.group.toLowerCase());
      expect(group.seeAllRoute).toContain('?search=');
    }

    // Support role (View only): phone numbers and emails must be masked!
    const customerGroup = data.groups.find((g) => g.group === 'Customers');
    if (customerGroup && customerGroup.items.length > 0) {
      const match = customerGroup.items.find((i) => i.id);
      if (match) {
        expect(match.title).not.toContain(testPhone); // phone should be masked
        expect(match.subtitle).not.toBe(testEmail); // email should be masked
      }
    }
  });

  it('Super Admin sees unmasked phone and email in search results', async () => {
    const res = await client(context)
      .get(`/api/v1/admin/search?q=${testName.slice(0, 10)}`)
      .set(...bearer(superAdmin.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(data).toHaveProperty('query');

    const customerGroup = data.groups.find((g) => g.group === 'Customers');
    expect(customerGroup).toBeDefined();
    const item = customerGroup!.items.find((i) => i.title.includes(testPhone));
    expect(item).toBeDefined(); // Super Admin sees real phone number unmasked
    expect(item!.subtitle).toBe(testEmail); // Super Admin sees real email unmasked
  });

  it('a staff member without View on bookings gets no bookings group', async () => {
    const res = await client(context)
      .get(`/api/v1/admin/search?q=${testPnr}`)
      .set(...bearer(accounts.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    const bookingGroup = data.groups.find((g) => g.group === 'Bookings');
    expect(bookingGroup).toBeUndefined();
  });

  it('searching 10-digit number "9876501234" finds that customer and that booking', async () => {
    const raw10 = '9876501234';
    const e164 = `+91${raw10}`;
    const userRes = await context.connection.collection('users').insertOne({
      name: 'TenDigit Customer',
      phone: e164,
      email: 'tendigit@example.com',
      userType: 'CUSTOMER',
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    await context.connection.collection('bookings').insertOne({
      pnr: 'PNR987650',
      lockId: 'lock-test-tendigit',
      customerId: userRes.insertedId,
      contact: {
        mobile: e164,
        email: 'tendigit@example.com',
      },
      passengers: [{ name: 'TenDigit Passenger', seatNumber: 'B1', gender: 'MALE' }],
      status: 'CONFIRMED',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const res = await client(context)
      .get(`/api/v1/admin/search?q=${raw10}`)
      .set(...bearer(superAdmin.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    const customerGroup = data.groups.find((g) => g.group === 'Customers');
    expect(customerGroup).toBeDefined();
    expect(customerGroup!.items.some((i) => i.id === userRes.insertedId.toHexString())).toBe(true);

    const bookingGroup = data.groups.find((g) => g.group === 'Bookings');
    expect(bookingGroup).toBeDefined();
    expect(bookingGroup!.items.some((i) => i.title.includes('PNR987650'))).toBe(true);
  });
});
