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
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { type CouponView } from '../coupons.service';
import { type OfferRequestView } from '../offer_requests.service';

const API = '/api/v1';
interface Caller { tokens: Tokens }

describe('Offer requests e2e (abra_supply_test)', () => {
  let context: AuthTestContext;
  let admin: Caller;
  let customer: Caller;
  let owner: Caller;
  let rival: Caller;
  let driver: Caller;
  const operatorId = new Types.ObjectId();
  const suffix = Date.now().toString(36).toUpperCase();
  const code = (name: string) => `${name}${suffix}`.slice(0, 20);
  const auth = (caller: Caller) => bearer(caller.tokens);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

  const ask = (caller: Caller, body: Record<string, unknown> = {}) =>
    client(context).post(`${API}/client/offer-requests`).set(...auth(caller)).send({
      code: code('REQ'),
      title: 'Weekend special',
      discountType: 'PERCENT',
      value: 10,
      startsAt: day(-1),
      endsAt: day(30),
      reason: 'Fill the Friday buses',
      ...body,
    });
  const mine = async (caller: Caller) =>
    dataOf<OfferRequestView[]>(await client(context).get(`${API}/client/offer-requests`).set(...auth(caller)).expect(200));

  beforeAll(async () => {
    context = await createAuthTestApp({ MONGODB_URI: 'mongodb://localhost:27017/abra_supply_test?directConnection=true' });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    owner = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], userType: 'OPERATOR_STAFF', operatorId });
    rival = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], userType: 'OPERATOR_STAFF', operatorId: new Types.ObjectId() });
    driver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER', operatorId });
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('offer_requests').deleteMany({ code: { $regex: `${suffix}$` } });
    await context.connection.collection('coupons').deleteMany({ code: { $regex: `${suffix}$` } });
    await context.close();
  }, 60_000);

  it('lets an operator ask, shows the request only to that operator, and lets it take the request back', async () => {
    const made = dataOf<OfferRequestView>(await ask(owner, { code: code('MINE') }).expect(201));
    expect(made.status).toBe('PENDING');
    expect(made.code).toBe(code('MINE'));
    expect((await mine(owner)).map((r) => r.id)).toContain(made.id);
    expect((await mine(rival)).map((r) => r.id)).not.toContain(made.id);
    // Another operator cannot take it back; the answer is the same as for a request that does not exist
    await client(context).delete(`${API}/client/offer-requests/${made.id}`).set(...auth(rival)).expect(404);
    const cancelled = dataOf<OfferRequestView>(
      await client(context).delete(`${API}/client/offer-requests/${made.id}`).set(...auth(owner)).expect(200),
    );
    expect(cancelled.status).toBe('CANCELLED');
    const again = await client(context).delete(`${API}/client/offer-requests/${made.id}`).set(...auth(owner)).expect(409);
    expect(errorCodeOf(again)).toBe('INVALID_STATE_TRANSITION');
  });

  it('refuses customers, drivers and staff on the operator side, and operators on the staff side', async () => {
    await ask(customer).expect(403);
    await ask(driver).expect(403);
    await client(context).get(`${API}/client/offer-requests`).set(...auth(admin)).expect(403);
    await client(context).get(`${API}/admin/offer-requests`).set(...auth(owner)).expect(403);
    await client(context).get(`${API}/admin/offer-requests`).set(...auth(customer)).expect(403);
  });

  it('checks the request: percent up to 100, the end after the start, the end in the future, a code used once', async () => {
    expect(errorCodeOf(await ask(owner, { value: 150 }).expect(400))).toBe('VALIDATION_FAILED');
    expect(errorCodeOf(await ask(owner, { startsAt: day(5), endsAt: day(2) }).expect(400))).toBe('VALIDATION_FAILED');
    expect(errorCodeOf(await ask(owner, { startsAt: day(-10), endsAt: day(-5) }).expect(400))).toBe('VALIDATION_FAILED');
    const first = code('ONCE');
    await ask(owner, { code: first }).expect(201);
    expect(errorCodeOf(await ask(rival, { code: first.toLowerCase() }).expect(409))).toBe('ALREADY_REGISTERED');
  });

  it('turns an approved request into a coupon that the operator pays for and that works only on its trips', async () => {
    const wanted = code('OKAY');
    const made = dataOf<OfferRequestView>(await ask(owner, { code: wanted, value: 15, maxDiscountPaise: 20_000 }).expect(201));
    const all = dataOf<OfferRequestView[]>(await client(context).get(`${API}/admin/offer-requests?status=PENDING`).set(...auth(admin)).expect(200));
    expect(all.map((r) => r.id)).toContain(made.id);

    const approved = dataOf<OfferRequestView>(
      await client(context).post(`${API}/admin/offer-requests/${made.id}/approve`).set(...auth(admin)).send({ note: 'Fine' }).expect(200),
    );
    expect(approved.status).toBe('APPROVED');
    expect(approved.coupon?.usedCount).toBe(0);

    const coupons = dataOf<CouponView[]>(await client(context).get(`${API}/admin/coupons`).set(...auth(admin)).expect(200));
    const coupon = coupons.find((c) => c.code === wanted);
    expect(coupon).toMatchObject({ fundedBy: 'OPERATOR', discountType: 'PERCENT', value: 15, maxDiscountPaise: 20_000 });
    const stored = await context.connection.collection('coupons').findOne({ code: wanted });
    expect((stored?.restrictions as { operatorIds: Types.ObjectId[] }).operatorIds.map(String)).toEqual([operatorId.toHexString()]);

    // Decided once: neither a second approval nor a rejection nor a cancel goes through
    expect(errorCodeOf(await client(context).post(`${API}/admin/offer-requests/${made.id}/approve`).set(...auth(admin)).send({}).expect(409))).toBe('INVALID_STATE_TRANSITION');
    await client(context).post(`${API}/admin/offer-requests/${made.id}/reject`).set(...auth(admin)).send({ note: 'Not now' }).expect(409);
    await client(context).delete(`${API}/client/offer-requests/${made.id}`).set(...auth(owner)).expect(409);
    expect((await mine(owner)).find((r) => r.id === made.id)?.status).toBe('APPROVED');
  });

  it('rejects with a reason the operator can read, and makes no coupon', async () => {
    const wanted = code('NOPE');
    const made = dataOf<OfferRequestView>(await ask(owner, { code: wanted }).expect(201));
    await client(context).post(`${API}/admin/offer-requests/${made.id}/reject`).set(...auth(admin)).send({}).expect(400);
    const rejected = dataOf<OfferRequestView>(
      await client(context).post(`${API}/admin/offer-requests/${made.id}/reject`).set(...auth(admin)).send({ note: 'Too generous' }).expect(200),
    );
    expect(rejected.status).toBe('REJECTED');
    expect((await mine(owner)).find((r) => r.id === made.id)?.decisionNote).toBe('Too generous');
    const coupons = dataOf<CouponView[]>(await client(context).get(`${API}/admin/coupons`).set(...auth(admin)).expect(200));
    expect(coupons.some((c) => c.code === wanted)).toBe(false);
  });
});
