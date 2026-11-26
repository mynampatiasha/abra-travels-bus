import { Types } from 'mongoose';
import { formatWelcomeOfferText, isCouponCurrentlyActive, WelcomeOfferService } from '../welcome_offer.service';
import { type CouponRow } from '../coupons.service';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);

function makeCoupon(overrides: Partial<CouponRow> = {}): CouponRow & { _id: Types.ObjectId } {
  return {
    _id: new Types.ObjectId(),
    code: 'WELCOME100',
    title: 'Welcome offer',
    description: 'First ride special',
    discountType: 'FLAT',
    value: 10_000,
    minBookingPaise: 0,
    usageLimit: 0,
    perCustomerLimit: 1,
    usedCount: 0,
    fundedBy: 'ABRA',
    restrictions: { operatorIds: [], routeIds: [], newUsersOnly: true },
    startsAt: day(-1),
    endsAt: day(30),
    status: 'ACTIVE',
    ...overrides,
  };
}

describe('WelcomeOfferService', () => {
  it('formats flat and capped percent offers clearly', () => {
    expect(formatWelcomeOfferText(makeCoupon({ discountType: 'FLAT', value: 15_000 }))).toBe(
      'Flat ₹150 off',
    );
    expect(
      formatWelcomeOfferText(
        makeCoupon({ discountType: 'PERCENT', value: 20, maxDiscountPaise: 20_000 }),
      ),
    ).toBe('20% off (up to ₹200)');
    expect(formatWelcomeOfferText(makeCoupon({ discountType: 'PERCENT', value: 10 }))).toBe(
      '10% off',
    );
  });

  it('checks coupon active status, dates and usage limit', () => {
    expect(isCouponCurrentlyActive(makeCoupon())).toBe(true);
    expect(isCouponCurrentlyActive(makeCoupon({ status: 'PAUSED' }))).toBe(false);
    expect(isCouponCurrentlyActive(makeCoupon({ endsAt: day(-1) }))).toBe(false);
    expect(isCouponCurrentlyActive(makeCoupon({ startsAt: day(1) }))).toBe(false);
    expect(isCouponCurrentlyActive(makeCoupon({ usageLimit: 5, usedCount: 5 }))).toBe(false);
  });

  it('sets, audits, and clears the welcome offer coupon', async () => {
    const coupon = makeCoupon();
    let stored: { _id: Types.ObjectId; key: string; couponId: Types.ObjectId | null } | null = null;
    const execOf = (v: unknown) => ({ lean: () => ({ exec: () => Promise.resolve(v) }) });
    const settings = {
      findOne: jest.fn(() => execOf(stored)),
      findOneAndUpdate: jest.fn((_q: unknown, u: { $set: { key: string; couponId: Types.ObjectId | null } }) => {
        stored = { _id: stored?._id ?? new Types.ObjectId(), ...u.$set };
        return execOf(stored);
      }),
    };
    const coupons = {
      findById: jest.fn((id: Types.ObjectId) =>
        execOf(coupon._id.equals(id) ? coupon : null),
      ),
    };
    const auditActions: string[] = [];
    const changes = {
      run: jest.fn(async (opts: { action: string; apply: (s: unknown) => Promise<unknown> }) => {
        auditActions.push(opts.action);
        return opts.apply({});
      }),
    };

    const service = new WelcomeOfferService(
      settings as never,
      coupons as never,
      {} as never,
      changes as never,
    );

    expect(await service.activeOffer()).toBeNull();
    expect(await service.signupPayloadFor('c1', 'Asha', '+919876543210')).toBeNull();

    const actor = { userId: new Types.ObjectId().toHexString(), userType: 'STAFF' as const };
    const updated = await service.setAdmin(
      actor as never,
      { ip: '127.0.0.1' } as never,
      coupon._id.toHexString(),
    );
    expect(updated.couponId).toBe(coupon._id.toHexString());
    expect(updated.isActive).toBe(true);
    expect(auditActions).toEqual(['welcome-offer.changed']);

    const publicOffer = await service.activeOffer();
    expect(publicOffer?.code).toBe('WELCOME100');
    expect(publicOffer?.offerText).toBe('Flat ₹100 off');

    const payload = await service.signupPayloadFor(
      new Types.ObjectId().toHexString(),
      'Asha',
      '+919876543210',
    );
    expect(payload).toMatchObject({
      code: 'WELCOME100',
      offer: 'Flat ₹100 off',
      contactName: 'Asha',
      contactPhone: '+919876543210',
    });

    const cleared = await service.setAdmin(actor as never, { ip: '127.0.0.1' } as never, null);
    expect(cleared.couponId).toBeNull();
    expect(await service.activeOffer()).toBeNull();
  });
});
