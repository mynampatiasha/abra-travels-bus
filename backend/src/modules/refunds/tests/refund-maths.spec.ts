import {
  percentOf,
  refundFor,
  refundPercentFor,
  seatMoney,
  shareOut,
} from '../refunds_customer.service';

describe('refund maths', () => {
  const policy = [
    { hoursBefore: 48, refundPct: 90 },
    { hoursBefore: 24, refundPct: 75 },
    { hoursBefore: 6, refundPct: 50 },
    { hoursBefore: 0, refundPct: 0 },
  ];

  it('picks the slab by hours before departure', () => {
    expect(refundPercentFor(policy, 72)).toBe(90);
    expect(refundPercentFor(policy, 48)).toBe(90);
    expect(refundPercentFor(policy, 47.9)).toBe(75);
    expect(refundPercentFor(policy, 6)).toBe(50);
    expect(refundPercentFor(policy, 2)).toBe(0);
    expect(refundPercentFor([], 100)).toBe(0);
    // The order of the slabs does not matter
    expect(refundPercentFor([...policy].reverse(), 30)).toBe(75);
  });

  it('rounds a percent to the nearest paisa, half up', () => {
    expect(percentOf(85_001, 50)).toBe(42_501);
    expect(percentOf(100_000, 75)).toBe(75_000);
    expect(percentOf(999, 33)).toBe(330);
  });

  it('shares an amount over seats without losing a paisa', () => {
    expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(shareOut(10_000, [90_000, 85_000])).toEqual([5_143, 4_857]);
    expect(shareOut(0, [5, 5])).toEqual([0, 0]);
    const parts = shareOut(12_345, [1_000, 2_000, 3_000, 4_001]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(12_345);
  });

  it('refunds the slab of the fare after the coupon, never GST or the fee', () => {
    const booking = {
      passengers: [
        {
          seatId: '1',
          name: 'A',
          age: 30,
          gender: 'FEMALE' as const,
          farePaise: 90_000,
          status: 'ACTIVE' as const,
        },
        {
          seatId: '2',
          name: 'B',
          age: 31,
          gender: 'MALE' as const,
          farePaise: 85_000,
          status: 'ACTIVE' as const,
        },
      ],
      discountPaise: 10_000,
      gstPaise: 8_750,
      convenienceFeePaise: 4_900,
    };
    const money = seatMoney(booking);
    expect(money.map((m) => m.paidFarePaise)).toEqual([84_857, 80_143]);
    const one = refundFor(
      money.filter((m) => m.seatId === '2'),
      75,
    );
    expect(one).toEqual({
      refundPercent: 75,
      farePaise: 80_143,
      chargePaise: 20_036,
      taxAndFeePaise: 0,
      amountPaise: 60_107,
    });
    // A trip cancelled by the operator gives everything back, GST and fee included
    const all = refundFor(money, 100, true);
    expect(all.amountPaise).toBe(175_000 - 10_000 + 8_750 + 4_900);
  });
});
