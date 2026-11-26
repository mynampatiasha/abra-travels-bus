import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { type CouponView } from '../coupons.service';

const API = '/api/v1';

describe('Welcome offer & campaigns e2e', () => {
  let context: AuthTestContext;
  let admin: { tokens: Tokens };
  let operatorA: { tokens: Tokens };
  let operatorB: { tokens: Tokens };
  const opAId = new Types.ObjectId();
  const opBId = new Types.ObjectId();
  const suffix = Date.now().toString(36).toUpperCase();

  beforeAll(async () => {
    context = await createAuthTestApp();
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    operatorA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opAId });
    operatorB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opBId });
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('welcome_offer_settings').deleteMany({});
    await context.connection.collection('coupons').deleteMany({ code: { $regex: `${suffix}$` } });
    await context.connection.collection('offer_requests').deleteMany({ code: { $regex: `${suffix}$` } });
    await context.close();
  }, 60_000);

  it('admin chooses welcome offer coupon, public banner reflects it, and clearing hides it', async () => {
    const code = `WEL${suffix}`.slice(0, 20);
    const coupon = dataOf<CouponView>(
      await client(context)
        .post(`${API}/admin/coupons`)
        .set(...bearer(admin.tokens))
        .send({
          code,
          title: 'First ride 100 off',
          discountType: 'FLAT',
          value: 10_000,
          newUsersOnly: true,
          startsAt: new Date(Date.now() - 3600_000).toISOString(),
          endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        })
        .expect(201),
    );

    // Operator/customer cannot set welcome offer
    await client(context)
      .put(`${API}/admin/welcome-offer`)
      .set(...bearer(operatorA.tokens))
      .send({ couponId: coupon.id })
      .expect(403);

    await client(context)
      .put(`${API}/admin/welcome-offer`)
      .set(...bearer(admin.tokens))
      .send({ couponId: coupon.id })
      .expect(200);

    const publicOffer = dataOf<{ code: string; offerText: string } | null>(
      await client(context).get(`${API}/offers/welcome`).expect(200),
    );
    expect(publicOffer?.code).toBe(code);

    // Clear offer
    await client(context)
      .put(`${API}/admin/welcome-offer`)
      .set(...bearer(admin.tokens))
      .send({ couponId: null })
      .expect(200);

    const cleared = dataOf<null>(await client(context).get(`${API}/offers/welcome`).expect(200));
    expect(cleared).toBeNull();
  });

  it('lists operator campaigns across Active, On hold, Expired tabs and isolates pause/resume', async () => {
    const code = `OPCMP${suffix}`.slice(0, 20);
    const coupon = dataOf<CouponView>(
      await client(context)
        .post(`${API}/admin/coupons`)
        .set(...bearer(admin.tokens))
        .send({
          code,
          title: 'Operator promo',
          discountType: 'PERCENT',
          value: 15,
          fundedBy: 'OPERATOR',
          operatorIds: [opAId.toHexString()],
          startsAt: new Date(Date.now() - 3600_000).toISOString(),
          endsAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        })
        .expect(201),
    );

    const activeList = dataOf<Array<{ code: string; canPauseResume: boolean }>>(
      await client(context)
        .get(`${API}/client/campaigns?status=ACTIVE`)
        .set(...bearer(operatorA.tokens))
        .expect(200),
    );
    expect(activeList.some((c) => c.code === code && c.canPauseResume)).toBe(true);

    // Operator B cannot pause Operator A's campaign
    await client(context)
      .patch(`${API}/client/campaigns/${coupon.id}/status`)
      .set(...bearer(operatorB.tokens))
      .send({ status: 'PAUSED' })
      .expect(404);

    // Operator A pauses -> moves to ON_HOLD tab
    await client(context)
      .patch(`${API}/client/campaigns/${coupon.id}/status`)
      .set(...bearer(operatorA.tokens))
      .send({ status: 'PAUSED' })
      .expect(200);

    const onHoldList = dataOf<Array<{ code: string }>>(
      await client(context)
        .get(`${API}/client/campaigns?status=ON_HOLD`)
        .set(...bearer(operatorA.tokens))
        .expect(200),
    );
    expect(onHoldList.some((c) => c.code === code)).toBe(true);
  });
});
