/**
 * Settlement maths (Phase 6, contract C24). Pure functions, no database, integer paise only.
 *
 * THE RULE (what an operator is paid for a settlement):
 *
 *   net = gross - commission - refunds + adjustments + carried forward
 *
 *   gross        what the customers paid toward the fare of the operator's seats: the booking's
 *                base fare (operator fare + Abra commission), less the part of a coupon discount the
 *                operator funds (the coupon's own fundedBy; Payout and fees couponFunding only as a
 *                fallback). GST and the convenience fee are
 *                NOT part of it: Abra collects them for itself and the tax authority.
 *   commission   the commission stored on each booking when it was sold (never re-worked), less the
 *                share of it given back on fare that the operator refunded (see below).
 *   refunds      only refunds that fall on the operator (bearer OPERATOR) and have really left
 *                (status COMPLETED), counted as the FARE that went back to the customer, as a share
 *                of the operator's gross (refundChargeTotal: equal to the fare when Abra paid no
 *                part of a coupon). The GST and the fee that come back with a cancelled trip are
 *                Abra's, not the operator's.
 *
 * ROUNDING: the one rounding function is `roundDiv` below (the same "half up to the next paisa" used
 * by percentOf in the refunds module and gstOf in booking pricing). It is applied once per booking
 * for the commission share and once per refund for the reversal, always to a whole paisa. The
 * reversal of a refund is the difference of two cumulative values, so however many refunds a
 * booking gets, the reversals add up to exactly the reversal of the total (no drift of paise).
 * Nothing is ever worked in floating point money: all products are integers of paise x basis points.
 */

export type CouponFunding = 'PLATFORM' | 'OPERATOR' | 'SPLIT';

/** Integer division of a product, rounded half up. All arguments are whole numbers, divisor > 0. */
export function roundDiv(numerator: number, divisor: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(divisor) || divisor <= 0) {
    throw new Error('roundDiv needs whole numbers and a divisor above zero');
  }
  return Math.floor((2 * numerator + divisor) / (2 * divisor));
}

/** Percent (may have two decimals, for example 5.5) of an amount in paise, half up. */
export function percentOfPaise(paise: number, percent: number): number {
  return roundDiv(paise * Math.round(percent * 100), 10_000);
}

/** The part of a coupon discount the operator pays for. SPLIT: half, the odd paisa stays with Abra. */
export function operatorDiscountShare(discountPaise: number, funding: CouponFunding): number {
  if (discountPaise <= 0) return 0;
  if (funding === 'OPERATOR') return discountPaise;
  if (funding === 'SPLIT') return Math.floor(discountPaise / 2);
  return 0;
}

export interface BookingFareInput {
  baseFarePaise: number;
  discountPaise: number;
  commissionPaise: number;
}

/**
 * An operator's own coupon is always charged to the operator. For every other coupon the Payout and
 * fees "who funds coupon discounts" setting decides, as before.
 */
export function couponFundingOf(fundedBy: unknown, fallback: CouponFunding): CouponFunding {
  if (fundedBy === 'OPERATOR') return 'OPERATOR';
  return fallback;
}

/** The operator side gross of one booking (never below 0). */
export function bookingGross(booking: BookingFareInput, funding: CouponFunding): number {
  return Math.max(0, booking.baseFarePaise - operatorDiscountShare(booking.discountPaise, funding));
}

/** What the customer paid toward the fare after the whole coupon (the base refunds are measured on). */
export function paidFare(booking: BookingFareInput): number {
  return Math.max(0, booking.baseFarePaise - Math.max(0, booking.discountPaise));
}

/**
 * Commission given back for fare the operator refunded: the commission share of the refunded part of
 * the paid fare, to the paisa, never more than the commission. `refundedPaise` is the fare refunded
 * so far in total (cap: the paid fare).
 */
export function commissionReversalTotal(
  booking: BookingFareInput,
  refundedFareTotalPaise: number,
): number {
  const paid = paidFare(booking);
  if (paid <= 0 || booking.commissionPaise <= 0 || refundedFareTotalPaise <= 0) return 0;
  const refunded = Math.min(refundedFareTotalPaise, paid);
  return Math.min(booking.commissionPaise, roundDiv(booking.commissionPaise * refunded, paid));
}

/** The reversal that belongs to ONE more refund, given the fare already refunded before it. */
export function commissionReversalDelta(
  booking: BookingFareInput,
  refundedBeforePaise: number,
  thisRefundFarePaise: number,
): number {
  return (
    commissionReversalTotal(booking, refundedBeforePaise + thisRefundFarePaise) -
    commissionReversalTotal(booking, refundedBeforePaise)
  );
}

/**
 * What the operator gives back for fare refunded so far, measured on the operator's gross: the same
 * share of the gross as the share of the paid fare that went back. When Abra paid for the coupon the
 * gross is above the paid fare, so a full refund takes back the whole gross (Abra's coupon money
 * included) and the operator ends at 0 for that booking. When there is no Abra-funded discount the
 * gross equals the paid fare and this is exactly the fare refunded. Never more than the gross.
 */
export function refundChargeTotal(
  booking: BookingFareInput,
  funding: CouponFunding,
  refundedFareTotalPaise: number,
): number {
  const paid = paidFare(booking);
  if (paid <= 0 || refundedFareTotalPaise <= 0) return 0;
  const gross = bookingGross(booking, funding);
  const refunded = Math.min(refundedFareTotalPaise, paid);
  return Math.min(gross, roundDiv(gross * refunded, paid));
}

/** The charge that belongs to ONE more refund, given the fare already refunded before it. */
export function refundChargeDelta(
  booking: BookingFareInput,
  funding: CouponFunding,
  refundedBeforePaise: number,
  thisRefundFarePaise: number,
): number {
  return (
    refundChargeTotal(booking, funding, refundedBeforePaise + thisRefundFarePaise) -
    refundChargeTotal(booking, funding, refundedBeforePaise)
  );
}

/** The fare that went back in a refund: what was paid back minus the GST and fee that came with it. */
export function refundFarePart(refund: { amountPaise: number; taxAndFeePaise: number }): number {
  return Math.max(0, refund.amountPaise - Math.max(0, refund.taxAndFeePaise));
}

/** GST (percent of the commission) that sits inside the customer's GST. For the statement only. */
export function gstOnCommission(commissionPaise: number, gstPct: number): number {
  if (commissionPaise === 0) return 0;
  const sign = commissionPaise < 0 ? -1 : 1;
  return sign * percentOfPaise(Math.abs(commissionPaise), gstPct);
}

export interface LineMoney {
  kind: 'BOOKING' | 'REFUND';
  /** Operator side gross (BOOKING lines). */
  grossPaise: number;
  /** BOOKING: the booking's commission. REFUND: minus the commission reversed. */
  commissionPaise: number;
  /** REFUND lines: the fare refunded by the operator. */
  refundPaise: number;
}

export interface SettlementTotalsInput {
  lines: readonly LineMoney[];
  adjustmentsPaise: number;
  carriedForwardPaise: number;
}

export interface SettlementTotals {
  grossPaise: number;
  /** Commission after the share given back on operator-borne refunds. */
  commissionPaise: number;
  commissionGrossPaise: number;
  commissionReversedPaise: number;
  refundsPaise: number;
  adjustmentsPaise: number;
  carriedForwardPaise: number;
  netPaise: number;
}

/** Adds the lines up and applies the rule. Net may be negative (the operator owes Abra; it carries on). */
export function settlementTotals(input: SettlementTotalsInput): SettlementTotals {
  let grossPaise = 0;
  let commissionGrossPaise = 0;
  let commissionReversedPaise = 0;
  let refundsPaise = 0;
  for (const line of input.lines) {
    grossPaise += line.grossPaise;
    refundsPaise += line.refundPaise;
    if (line.commissionPaise >= 0) commissionGrossPaise += line.commissionPaise;
    else commissionReversedPaise += -line.commissionPaise;
  }
  const commissionPaise = commissionGrossPaise - commissionReversedPaise;
  const netPaise =
    grossPaise -
    commissionPaise -
    refundsPaise +
    input.adjustmentsPaise +
    input.carriedForwardPaise;
  return {
    grossPaise,
    commissionPaise,
    commissionGrossPaise,
    commissionReversedPaise,
    refundsPaise,
    adjustmentsPaise: input.adjustmentsPaise,
    carriedForwardPaise: input.carriedForwardPaise,
    netPaise,
  };
}

/** Smallest net that is paid out. Below it (or zero, or negative) the amount carries to the next cycle. */
export function payoutFloor(minPayoutPaise: number): number {
  return Math.max(1, minPayoutPaise);
}

// ----- dates -----

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of an instant on the India calendar (cycles are India days). */
export function istDate(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight (India) at the start of `YYYY-MM-DD`, as a UTC instant. */
export function istStartOf(date: string): Date {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

/** The first instant AFTER the India day `YYYY-MM-DD`. */
export function istEndExclusiveOf(date: string): Date {
  return new Date(istStartOf(date).getTime() + DAY_MS);
}

/** Trips whose arrival is at or before this instant have served their hold days. */
export function holdCutoff(now: Date, holdDays: number): Date {
  return new Date(now.getTime() - Math.max(0, holdDays) * DAY_MS);
}

export interface CycleChoice {
  cycle: 'LAST_7_DAYS' | 'LAST_14_DAYS' | 'CUSTOM';
  from?: string | undefined;
  to?: string | undefined;
}

export interface CycleRange {
  /** `YYYY-MM-DD..YYYY-MM-DD`: the identity of the cycle (one settlement per operator per cycle). */
  key: string;
  from: string;
  to: string;
}

/** The cycle ends yesterday (India time) for the "last N days" choices. */
export function cycleRange(choice: CycleChoice, now: Date): CycleRange {
  if (choice.cycle === 'CUSTOM') {
    if (!choice.from || !choice.to || choice.from > choice.to) {
      throw new Error('A custom cycle needs a from date that is not after the to date');
    }
    return { key: `${choice.from}..${choice.to}`, from: choice.from, to: choice.to };
  }
  const days = choice.cycle === 'LAST_14_DAYS' ? 14 : 7;
  const yesterday = istDate(new Date(now.getTime() - DAY_MS));
  const from = istDate(new Date(istStartOf(yesterday).getTime() - (days - 1) * DAY_MS));
  return { key: `${from}..${yesterday}`, from, to: yesterday };
}
