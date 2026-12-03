import {
  bookingGross,
  commissionReversalDelta,
  commissionReversalTotal,
  couponFundingOf,
  cycleRange,
  gstOnCommission,
  holdCutoff,
  istDate,
  operatorDiscountShare,
  payoutFloor,
  percentOfPaise,
  refundChargeDelta,
  refundChargeTotal,
  refundFarePart,
  roundDiv,
  settlementTotals,
  type BookingFareInput,
  type LineMoney,
} from '../settlement_maths';

/** A booking with the operator fare 90 000 and 10% commission inside a shown fare of 100 000 paise. */
const booking = (over: Partial<BookingFareInput> = {}): BookingFareInput => ({
  baseFarePaise: 100_000,
  discountPaise: 0,
  commissionPaise: 10_000,
  ...over,
});

const bookingLine = (b: BookingFareInput, funding = 'PLATFORM' as const): LineMoney => ({
  kind: 'BOOKING',
  grossPaise: bookingGross(b, funding),
  commissionPaise: b.commissionPaise,
  refundPaise: 0,
});

describe('settlement maths (integer paise)', () => {
  describe('rounding', () => {
    it('rounds half up to the next paisa and never uses floating money', () => {
      expect(roundDiv(5, 10)).toBe(1); // 0.5 -> 1
      expect(roundDiv(4, 10)).toBe(0);
      expect(roundDiv(15, 10)).toBe(2); // 1.5 -> 2
      expect(roundDiv(14, 10)).toBe(1);
      expect(percentOfPaise(33_333, 10)).toBe(3_333); // 3333.3
      expect(percentOfPaise(33_335, 10)).toBe(3_334); // 3333.5 -> up
      expect(percentOfPaise(10_000, 5.5)).toBe(550); // a rate with decimals
    });
    it('refuses fractions and a zero divisor', () => {
      expect(() => roundDiv(1.5, 2)).toThrow();
      expect(() => roundDiv(1, 0)).toThrow();
    });
  });

  describe('the rule: gross - commission - refunds', () => {
    it('one plain booking: the operator gets fare minus commission', () => {
      const t = settlementTotals({ lines: [bookingLine(booking())], adjustmentsPaise: 0, carriedForwardPaise: 0 });
      expect(t.grossPaise).toBe(100_000);
      expect(t.commissionPaise).toBe(10_000);
      expect(t.refundsPaise).toBe(0);
      expect(t.netPaise).toBe(90_000);
    });

    it('zero commission: the operator gets the whole fare', () => {
      const b = booking({ commissionPaise: 0 });
      const t = settlementTotals({ lines: [bookingLine(b)], adjustmentsPaise: 0, carriedForwardPaise: 0 });
      expect(t.commissionPaise).toBe(0);
      expect(t.netPaise).toBe(100_000);
    });

    it('a partial cancellation: the refunded fare comes off and the commission on it goes back', () => {
      // Two seats of 50 000 each; one cancelled with a 75% slab: 37 500 goes back (operator bears it)
      const b = booking();
      const fareBack = refundFarePart({ amountPaise: 37_500, taxAndFeePaise: 0 });
      const reversal = commissionReversalDelta(b, 0, fareBack); // 10 000 * 37 500 / 100 000 = 3 750
      expect(reversal).toBe(3_750);
      const lines: LineMoney[] = [
        bookingLine(b),
        { kind: 'REFUND', grossPaise: 0, commissionPaise: -reversal, refundPaise: fareBack },
      ];
      const t = settlementTotals({ lines, adjustmentsPaise: 0, carriedForwardPaise: 0 });
      expect(t.commissionGrossPaise).toBe(10_000);
      expect(t.commissionReversedPaise).toBe(3_750);
      expect(t.commissionPaise).toBe(6_250);
      expect(t.refundsPaise).toBe(37_500);
      // gross - commission - refunds = 100 000 - 6 250 - 37 500
      expect(t.netPaise).toBe(56_250);
    });

    it('a whole booking refunded by the operator nets to zero, not to minus the commission', () => {
      const b = booking();
      const reversal = commissionReversalDelta(b, 0, 100_000);
      const t = settlementTotals({
        lines: [bookingLine(b), { kind: 'REFUND', grossPaise: 0, commissionPaise: -reversal, refundPaise: 100_000 }],
        adjustmentsPaise: 0,
        carriedForwardPaise: 0,
      });
      expect(t.netPaise).toBe(0);
    });

    it('a trip cancelled by the operator: the GST and fee that come back with it are not the operator\'s', () => {
      // refund amount 100 000 fare + 5 000 GST + 4 900 fee
      const fare = refundFarePart({ amountPaise: 109_900, taxAndFeePaise: 9_900 });
      expect(fare).toBe(100_000);
    });

    it('a refund that falls on Abra (bearer PLATFORM) is not a line at all: the operator is unchanged', () => {
      const t = settlementTotals({ lines: [bookingLine(booking())], adjustmentsPaise: 0, carriedForwardPaise: 0 });
      expect(t.netPaise).toBe(90_000);
    });

    it('adjustments and the amount carried forward are added with their sign', () => {
      const t = settlementTotals({ lines: [bookingLine(booking())], adjustmentsPaise: -2_500, carriedForwardPaise: 1_000 });
      expect(t.netPaise).toBe(90_000 - 2_500 + 1_000);
    });

    it('a refund after the payout makes a later settlement negative, which then carries on', () => {
      const b = booking();
      const reversal = commissionReversalDelta(b, 0, 50_000);
      const later = settlementTotals({
        lines: [{ kind: 'REFUND', grossPaise: 0, commissionPaise: -reversal, refundPaise: 50_000 }],
        adjustmentsPaise: 0,
        carriedForwardPaise: 0,
      });
      expect(later.netPaise).toBe(-45_000); // 0 - (-5 000) - 50 000
      expect(later.netPaise).toBeLessThan(payoutFloor(0));
    });
  });

  describe('commission given back on refunds', () => {
    it('adds up to exactly the reversal of the total, however the refunds are split', () => {
      const b = booking({ baseFarePaise: 99_999, commissionPaise: 9_999 });
      const parts = [11_111, 22_222, 33_333, 33_333];
      let before = 0;
      let sum = 0;
      for (const part of parts) {
        sum += commissionReversalDelta(b, before, part);
        before += part;
      }
      expect(sum).toBe(commissionReversalTotal(b, 99_999));
      expect(sum).toBe(9_999);
    });

    it('never gives back more than the commission, even when refunds exceed the paid fare', () => {
      expect(commissionReversalTotal(booking(), 500_000)).toBe(10_000);
    });

    it('measures against the fare after the coupon', () => {
      const b = booking({ discountPaise: 20_000 }); // paid fare 80 000
      expect(commissionReversalTotal(b, 40_000)).toBe(5_000);
    });

    it('is zero for no commission, no refund or a free booking', () => {
      expect(commissionReversalTotal(booking({ commissionPaise: 0 }), 10_000)).toBe(0);
      expect(commissionReversalTotal(booking(), 0)).toBe(0);
      expect(commissionReversalTotal(booking({ baseFarePaise: 0, discountPaise: 0, commissionPaise: 0 }), 5)).toBe(0);
    });

    it('rounds the paisa half up: 1 paisa of 3 on a third', () => {
      const b = booking({ baseFarePaise: 3, commissionPaise: 1, discountPaise: 0 });
      expect(commissionReversalTotal(b, 1)).toBe(0); // 1/3 -> 0
      expect(commissionReversalTotal(b, 2)).toBe(1); // 2/3 -> 1
    });
  });

  describe('coupons', () => {
    it('the operator carries none, half or all of the discount', () => {
      expect(operatorDiscountShare(1_001, 'PLATFORM')).toBe(0);
      expect(operatorDiscountShare(1_001, 'SPLIT')).toBe(500); // the odd paisa stays with Abra
      expect(operatorDiscountShare(1_001, 'OPERATOR')).toBe(1_001);
      expect(operatorDiscountShare(0, 'OPERATOR')).toBe(0);
    });
    it('gross follows the funding and never goes below zero', () => {
      const b = booking({ discountPaise: 10_000 });
      expect(bookingGross(b, 'PLATFORM')).toBe(100_000);
      expect(bookingGross(b, 'SPLIT')).toBe(95_000);
      expect(bookingGross(b, 'OPERATOR')).toBe(90_000);
      expect(bookingGross(booking({ baseFarePaise: 100, discountPaise: 500 }), 'OPERATOR')).toBe(0);
    });
    it("an operator's coupon is the operator's; otherwise the setting decides", () => {
      expect(couponFundingOf('OPERATOR', 'PLATFORM')).toBe('OPERATOR');
      expect(couponFundingOf('ABRA', 'SPLIT')).toBe('SPLIT');
      expect(couponFundingOf(undefined, 'SPLIT')).toBe('SPLIT');
      expect(couponFundingOf('SOMETHING', 'PLATFORM')).toBe('PLATFORM');
    });
    it('a full refund of an Abra-funded coupon booking leaves the operator at 0', () => {
      // shown fare 112 000, Abra coupon 5 000, commission 12 000: customer paid 107 000 of fare
      const b = booking({ baseFarePaise: 112_000, discountPaise: 5_000, commissionPaise: 12_000 });
      const charge = refundChargeTotal(b, 'PLATFORM', 107_000);
      const reversal = commissionReversalTotal(b, 107_000);
      expect(charge).toBe(112_000);
      const net = settlementTotals({
        lines: [bookingLine(b), { kind: 'REFUND', grossPaise: 0, commissionPaise: -reversal, refundPaise: charge }],
        adjustmentsPaise: 0,
        carriedForwardPaise: 0,
      }).netPaise;
      expect(net).toBe(0);
    });
    it('with no Abra-funded discount the charge is exactly the fare refunded (old behaviour)', () => {
      const plain = booking();
      expect(refundChargeTotal(plain, 'PLATFORM', 90_000)).toBe(90_000);
      const opCoupon = booking({ discountPaise: 10_000 });
      expect(refundChargeTotal(opCoupon, 'OPERATOR', 45_000)).toBe(45_000);
      expect(refundChargeTotal(opCoupon, 'OPERATOR', 999_999)).toBe(90_000);
    });
    it('partial refunds add up to the full charge, to the paisa', () => {
      const b = booking({ baseFarePaise: 100_001, discountPaise: 3_333, commissionPaise: 10_001 });
      const paid = 100_001 - 3_333;
      const first = refundChargeDelta(b, 'PLATFORM', 0, 33_333);
      const second = refundChargeDelta(b, 'PLATFORM', 33_333, paid - 33_333);
      expect(first + second).toBe(100_001);
      expect(refundChargeTotal(b, 'PLATFORM', 0)).toBe(0);
    });
  });

  describe('GST on commission (statement only, never taken off the net)', () => {
    it('is the GST percent of the commission, to the paisa, with the sign kept', () => {
      expect(gstOnCommission(10_000, 18)).toBe(1_800);
      expect(gstOnCommission(-3_750, 18)).toBe(-675);
      expect(gstOnCommission(0, 18)).toBe(0);
      expect(gstOnCommission(333, 5)).toBe(17); // 16.65 -> 17
    });
  });

  describe('many bookings: the totals are the sums of the parts, to the paisa', () => {
    it('adds 1 000 odd-priced bookings exactly', () => {
      const lines: LineMoney[] = [];
      let expectedGross = 0;
      let expectedCommission = 0;
      for (let i = 1; i <= 1_000; i++) {
        const base = 10_000 + i * 7;
        const commission = percentOfPaise(base, 12.5);
        lines.push({ kind: 'BOOKING', grossPaise: base, commissionPaise: commission, refundPaise: 0 });
        expectedGross += base;
        expectedCommission += commission;
      }
      const t = settlementTotals({ lines, adjustmentsPaise: 0, carriedForwardPaise: 0 });
      expect(t.grossPaise).toBe(expectedGross);
      expect(t.commissionPaise).toBe(expectedCommission);
      expect(t.netPaise).toBe(expectedGross - expectedCommission);
      expect(Number.isInteger(t.netPaise)).toBe(true);
    });
  });

  describe('minimum payout', () => {
    it('is at least one paisa, so zero and negative nets are never paid', () => {
      expect(payoutFloor(0)).toBe(1);
      expect(payoutFloor(50_000)).toBe(50_000);
    });
  });

  describe('dates and hold days', () => {
    it('the hold cutoff is the hold days before now', () => {
      const now = new Date('2026-11-10T12:00:00.000Z');
      expect(holdCutoff(now, 3).toISOString()).toBe('2026-11-07T12:00:00.000Z');
      expect(holdCutoff(now, 0).toISOString()).toBe(now.toISOString());
    });
    it('cycles are India days ending yesterday', () => {
      // 10 Nov 2026 02:00 IST is 9 Nov 20:30 UTC
      const now = new Date('2026-11-09T20:30:00.000Z');
      expect(istDate(now)).toBe('2026-11-10');
      expect(cycleRange({ cycle: 'LAST_7_DAYS' }, now)).toEqual({ key: '2026-11-03..2026-11-09', from: '2026-11-03', to: '2026-11-09' });
      expect(cycleRange({ cycle: 'LAST_14_DAYS' }, now).from).toBe('2026-10-27');
      expect(cycleRange({ cycle: 'CUSTOM', from: '2026-10-01', to: '2026-10-07' }, now).key).toBe('2026-10-01..2026-10-07');
      expect(() => cycleRange({ cycle: 'CUSTOM', from: '2026-10-08', to: '2026-10-07' }, now)).toThrow();
      expect(() => cycleRange({ cycle: 'CUSTOM' }, now)).toThrow();
    });
  });
});
