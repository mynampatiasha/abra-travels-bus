import {
  commissionReversalDelta,
  commissionReversalTotal,
  cycleRange,
  gstOnCommission,
  istDate,
  percentOfPaise,
  roundDiv,
  settlementTotals,
  bookingGross,
  operatorDiscountShare,
  refundFarePart,
} from '../settlement_maths';

/** Tester's own edge cases beyond the builder's 22 (Phase 6 round 1). */
describe('settlement maths: tester edge cases', () => {
  it('roundDiv rounds half up and rejects non-integers, zero divisors', () => {
    expect(roundDiv(1, 2)).toBe(1);
    expect(roundDiv(3, 2)).toBe(2);
    expect(roundDiv(0, 7)).toBe(0);
    expect(() => roundDiv(1.5, 2)).toThrow();
    expect(() => roundDiv(1, 0)).toThrow();
    expect(() => roundDiv(1, -3)).toThrow();
  });

  it('percentOfPaise handles float-prone percents (5.55, 18, 0.1)', () => {
    expect(percentOfPaise(10000, 5.55)).toBe(555);
    expect(percentOfPaise(10000, 18)).toBe(1800);
    expect(percentOfPaise(1000, 0.1)).toBe(1);
    expect(percentOfPaise(0, 18)).toBe(0);
  });

  it('SPLIT with odd paisa leaves the odd paisa with Abra; negative or zero discount is 0', () => {
    expect(operatorDiscountShare(101, 'SPLIT')).toBe(50);
    expect(operatorDiscountShare(-5, 'OPERATOR')).toBe(0);
    expect(operatorDiscountShare(0, 'SPLIT')).toBe(0);
  });

  it('gross never goes below zero when the operator funds more than the fare', () => {
    expect(bookingGross({ baseFarePaise: 100, discountPaise: 500, commissionPaise: 10 }, 'OPERATOR')).toBe(0);
  });

  it('reversal never exceeds commission, even when refunded fare exceeds the paid fare', () => {
    const b = { baseFarePaise: 10000, discountPaise: 2000, commissionPaise: 1000 };
    expect(commissionReversalTotal(b, 999999)).toBe(1000);
    expect(commissionReversalTotal(b, 0)).toBe(0);
    expect(commissionReversalTotal(b, -50)).toBe(0);
  });

  it('fully discounted booking (paid fare 0) reverses nothing and does not divide by zero', () => {
    const b = { baseFarePaise: 1000, discountPaise: 1000, commissionPaise: 100 };
    expect(commissionReversalTotal(b, 500)).toBe(0);
  });

  it('every split of refunds into parts sums to the reversal of the total (no drift), 2000 random cases', () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 2000; i++) {
      const base = 100 + rnd(500000);
      const disc = rnd(Math.floor(base / 3));
      const commission = rnd(Math.floor(base / 4));
      const b = { baseFarePaise: base, discountPaise: disc, commissionPaise: commission };
      const paid = base - disc;
      let before = 0;
      let sum = 0;
      const parts = 1 + rnd(6);
      for (let p = 0; p < parts && before < paid; p++) {
        const part = Math.min(paid - before, 1 + rnd(paid));
        const d = commissionReversalDelta(b, before, part);
        expect(d).toBeGreaterThanOrEqual(0);
        sum += d;
        before += part;
      }
      expect(sum).toBe(commissionReversalTotal(b, before));
      expect(sum).toBeLessThanOrEqual(commission);
    }
  });

  it('refundFarePart never goes negative if fee exceeds the amount', () => {
    expect(refundFarePart({ amountPaise: 100, taxAndFeePaise: 500 })).toBe(0);
    expect(refundFarePart({ amountPaise: 100, taxAndFeePaise: -5 })).toBe(100);
  });

  it('totals: empty settlement with only carry-forward; negative net; GST not subtracted', () => {
    expect(settlementTotals({ lines: [], adjustmentsPaise: 0, carriedForwardPaise: 700 }).netPaise).toBe(700);
    const t = settlementTotals({
      lines: [
        { kind: 'BOOKING', grossPaise: 1000, commissionPaise: 100, refundPaise: 0 },
        { kind: 'REFUND', grossPaise: 0, commissionPaise: -100, refundPaise: 1000 },
        { kind: 'REFUND', grossPaise: 0, commissionPaise: 0, refundPaise: 500 },
      ],
      adjustmentsPaise: -200,
      carriedForwardPaise: 0,
    });
    expect(t.commissionPaise).toBe(0);
    expect(t.commissionReversedPaise).toBe(100);
    expect(t.netPaise).toBe(1000 - 0 - 1500 - 200);
  });

  it('gstOnCommission keeps the sign for reversals', () => {
    expect(gstOnCommission(-1000, 18)).toBe(-180);
    expect(gstOnCommission(0, 18)).toBe(0);
  });

  it('India day boundary: 18:29 UTC is still the same IST day, 18:30 UTC is the next', () => {
    expect(istDate(new Date('2026-11-05T18:29:59Z'))).toBe('2026-11-05');
    expect(istDate(new Date('2026-11-05T18:30:00Z'))).toBe('2026-11-06');
  });

  it('cycleRange: last 7 days ends yesterday (IST) and spans 7 days; custom reversed is refused', () => {
    const r = cycleRange({ cycle: 'LAST_7_DAYS' }, new Date('2026-11-10T20:00:00Z')); // 11 Nov 01:30 IST
    expect(r.to).toBe('2026-11-10');
    expect(r.from).toBe('2026-11-04');
    expect(() => cycleRange({ cycle: 'CUSTOM', from: '2026-11-05', to: '2026-11-01' }, new Date())).toThrow();
    expect(() => cycleRange({ cycle: 'CUSTOM' }, new Date())).toThrow();
  });
});
