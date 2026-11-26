import { Types } from 'mongoose';
import { CampaignsClientService } from '../campaigns_client';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);

describe('CampaignsClientService', () => {
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const routeId = new Types.ObjectId();

  function setup(couponsData: unknown[], requestsData: unknown[] = []) {
    const leanChain = (v: unknown) => ({
      sort: () => ({ limit: () => ({ lean: () => ({ exec: () => Promise.resolve(v) }) }) }),
      lean: () => ({ exec: () => Promise.resolve(v) }),
    });
    const connection = {
      collection: jest.fn(() => ({
        find: () => ({
          toArray: () => Promise.resolve([{ _id: routeId, name: 'Hyderabad to Bengaluru' }]),
        }),
      })),
    };
    const coupons = {
      find: jest.fn(() => leanChain(couponsData)),
      findOne: jest.fn((q: { _id: Types.ObjectId; 'restrictions.operatorIds': Types.ObjectId }) =>
        leanChain(
          couponsData.find(
            (c: any) =>
              c._id.equals(q._id) &&
              c.restrictions.operatorIds.some((id: Types.ObjectId) =>
                id.equals(q['restrictions.operatorIds']),
              ),
          ) ?? null,
        ),
      ),
    };
    const requests = {
      find: jest.fn(() => leanChain(requestsData)),
    };
    const couponsService = {
      setStatus: jest.fn().mockResolvedValue({ id: 'c1', status: 'PAUSED' }),
    };
    return {
      service: new CampaignsClientService(
        connection as never,
        coupons as never,
        requests as never,
        couponsService as never,
      ),
      couponsService,
    };
  }

  it('groups coupons and requests into Active, On hold and Expired tabs with route names', async () => {
    const activeOp = {
      _id: new Types.ObjectId(),
      code: 'OPACTIVE',
      title: 'Weekend 10%',
      discountType: 'PERCENT',
      value: 10,
      usageLimit: 100,
      usedCount: 5,
      fundedBy: 'OPERATOR',
      restrictions: { operatorIds: [opA], routeIds: [routeId], newUsersOnly: false },
      startsAt: day(-1),
      endsAt: day(10),
      status: 'ACTIVE',
    };
    const pausedPlatform = {
      _id: new Types.ObjectId(),
      code: 'ABRAHOLD',
      title: 'Platform promo',
      discountType: 'FLAT',
      value: 5000,
      usageLimit: 0,
      usedCount: 0,
      fundedBy: 'ABRA',
      restrictions: { operatorIds: [opA], routeIds: [], newUsersOnly: false },
      startsAt: day(-1),
      endsAt: day(10),
      status: 'PAUSED',
    };
    const expired = {
      _id: new Types.ObjectId(),
      code: 'OLDDEAL',
      title: 'Old deal',
      discountType: 'FLAT',
      value: 2000,
      usageLimit: 0,
      usedCount: 2,
      fundedBy: 'OPERATOR',
      restrictions: { operatorIds: [opA], routeIds: [], newUsersOnly: false },
      startsAt: day(-10),
      endsAt: day(-1),
      status: 'ACTIVE',
    };
    const pendingReq = {
      _id: new Types.ObjectId(),
      operatorId: opA,
      code: 'NEWREQ',
      title: 'Pending request',
      discountType: 'FLAT',
      value: 5000,
      usageLimit: 50,
      startsAt: day(0),
      endsAt: day(20),
      status: 'PENDING',
    };

    const { service } = setup([activeOp, pausedPlatform, expired], [pendingReq]);
    const actor = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'OPERATOR_STAFF' as const,
      operatorId: opA.toHexString(),
    };

    const all = await service.list(actor as never);
    expect(all).toHaveLength(4);

    const active = await service.list(actor as never, 'ACTIVE');
    expect(active.map((c) => c.code)).toEqual(['OPACTIVE']);
    expect(active[0]?.routeNames).toEqual(['Hyderabad to Bengaluru']);
    expect(active[0]?.canPauseResume).toBe(true);

    const onHold = await service.list(actor as never, 'ON_HOLD');
    expect(onHold.map((c) => c.code)).toEqual(['ABRAHOLD', 'NEWREQ']);
    expect(onHold[0]?.routeNames).toEqual([]);
    expect(onHold[0]?.canPauseResume).toBe(false);

    const exp = await service.list(actor as never, 'EXPIRED');
    expect(exp.map((c) => c.code)).toEqual(['OLDDEAL']);
    expect(exp[0]?.canPauseResume).toBe(false);
  });

  it('prevents pausing another operator coupon or platform-funded coupon', async () => {
    const otherOpCoupon = {
      _id: new Types.ObjectId(),
      code: 'OTHER',
      fundedBy: 'OPERATOR',
      restrictions: { operatorIds: [opB], routeIds: [] },
    };
    const abraFunded = {
      _id: new Types.ObjectId(),
      code: 'ABRAFUND',
      fundedBy: 'ABRA',
      restrictions: { operatorIds: [opA], routeIds: [] },
    };
    const ownFunded = {
      _id: new Types.ObjectId(),
      code: 'OWNFUND',
      fundedBy: 'OPERATOR',
      restrictions: { operatorIds: [opA], routeIds: [] },
    };

    const { service, couponsService } = setup([otherOpCoupon, abraFunded, ownFunded]);
    const actor = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'OPERATOR_STAFF' as const,
      operatorId: opA.toHexString(),
    };

    await expect(
      service.setCouponStatus(actor as never, { ip: '127.0.0.1' } as never, otherOpCoupon._id.toHexString(), 'PAUSED'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });

    await expect(
      service.setCouponStatus(actor as never, { ip: '127.0.0.1' } as never, abraFunded._id.toHexString(), 'PAUSED'),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    await service.setCouponStatus(actor as never, { ip: '127.0.0.1' } as never, ownFunded._id.toHexString(), 'PAUSED');
    expect(couponsService.setStatus).toHaveBeenCalledTimes(1);
  });
});
