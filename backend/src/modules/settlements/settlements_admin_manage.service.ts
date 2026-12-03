import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { isDuplicateKeyError } from '../../common/errors/duplicate-key';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { ProofFilesService } from '../files/files_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  PAYOUT_ITEM_MODEL,
  type PayoutItemRow,
  SETTLEMENT_ADJUSTMENT_MODEL,
  SETTLEMENT_LINE_MODEL,
  SETTLEMENT_MODEL,
  SETTLEMENT_STATUS_LABELS,
  SETTLEMENT_TRANSITIONS,
  SETTLED_BOOKING_STATUSES,
  type SettlementAdjustmentRow,
  type SettlementLineRow,
  type SettlementMode,
  type SettlementRow,
  type SettlementStatus,
} from './settlements_core';
import {
  type CouponFunding,
  bookingGross,
  commissionReversalDelta,
  couponFundingOf,
  cycleRange,
  gstOnCommission,
  holdCutoff,
  istEndExclusiveOf,
  payoutFloor,
  refundChargeDelta,
  refundFarePart,
  settlementTotals,
  type BookingFareInput,
  type CycleChoice,
  type CycleRange,
  type LineMoney,
} from './settlement_maths';
import { operatorName } from '../operators/operator-name';

/*
 * Settlements: generating them, the state machine, holds, adjustments, queries.
 * Contract C11: owns settlements, adjustments, holds and payouts; only READS bookings, payments,
 * refunds, trips (through the connection, never their services). Contract C24: the totals rule.
 */

export type SettlementDoc = SettlementRow & { _id: Types.ObjectId };
type LineDoc = SettlementLineRow & { _id: Types.ObjectId };
type AdjustmentDoc = SettlementAdjustmentRow & { _id: Types.ObjectId };

interface BookingDoc extends BookingFareInput {
  _id: Types.ObjectId;
  tripId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  pnr: string;
  status: string;
  couponCode?: string;
  gstPaise?: number;
  convenienceFeePaise?: number;
  amountPaise: number;
}
interface TripDoc {
  _id: Types.ObjectId;
  operatorId: Types.ObjectId;
  status: string;
  arrivedAt?: Date;
  route?: string;
}
interface RefundDoc {
  _id: Types.ObjectId;
  refundNo: string;
  bookingId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  bearer: string;
  status: string;
  amountPaise: number;
  taxAndFeePaise?: number;
  completedAt?: Date;
  rejected?: unknown;
}

/** The platform settings this module reads (the Payout and fees page writes them). */
export interface PayoutRules {
  holdDays: number;
  minPayoutPaise: number;
  gstPct: number;
  gstPctIsFallback: boolean;
  couponFunding: CouponFunding;
  cycleDays: number;
}

export const FALLBACK_GST_PCT = 18;

export interface GenerateInput extends CycleChoice {
  operatorId?: string | undefined;
}

export interface GenerateOperatorResult {
  operatorId: string;
  operatorName: string;
  settlementId: string | null;
  settlementNo: string | null;
  outcome: 'CREATED' | 'REFRESHED' | 'UNCHANGED' | 'NOTHING_TO_SETTLE' | 'ALREADY_FINAL';
  addedBookings: number;
  addedRefunds: number;
  /** Bookings left out and why (a payment that does not match, a refund still open). */
  skipped: Array<{ pnr: string; reason: 'PAYMENT_MISMATCH' | 'REFUND_OPEN' }>;
}

export interface GenerateResult {
  cycleKey: string;
  asOf: string;
  holdDays: number;
  operators: GenerateOperatorResult[];
}

export interface SettlementListQuery {
  search?: string | undefined;
  status?: SettlementStatus | undefined;
  operatorId?: string | undefined;
  mode?: SettlementMode | undefined;
  /** A number card's records: still-to-pay, paid, waiting, hold. */
  card?: 'STILL_TO_PAY' | 'PAID' | 'WAITING' | 'ON_HOLD' | undefined;
  page: number;
  pageSize: number;
}

export interface SettlementRowView {
  id: string;
  settlementNo: string;
  operatorId: string;
  operator: string;
  cycleKey: string;
  cycleFrom: string;
  cycleTo: string;
  mode: SettlementMode;
  status: SettlementStatus;
  grossPaise: number;
  commissionPaise: number;
  refundsPaise: number;
  adjustmentsPaise: number;
  carriedForwardPaise: number;
  netPaise: number;
  lineCount: number;
  paidAt: string | null;
  paymentReference: string | null;
  queryOpen: boolean;
  createdAt: string | null;
}

export interface SettlementLineView {
  id: string;
  kind: string;
  pnr: string;
  route: string;
  paymentsPaise: number;
  farePaise: number;
  commissionPaise: number;
  refundPaise: number;
  operatorGetsPaise: number;
  refundNo: string | null;
}

export interface SettlementDetailView extends SettlementRowView {
  commissionGrossPaise: number;
  commissionReversedPaise: number;
  rules: SettlementRow['rules'];
  hold: { reason: string; at: string; by: string; proofs: Array<{ id: string; name: string }> } | null;
  queries: Array<{ queryId: string; text: string; byName: string; at: string; reply: string | null; repliedAt: string | null }>;
  operatorNote: string | null;
  history: Array<{ at: string; status: SettlementStatus; by: string; note: string | null }>;
  adjustments: Array<{ id: string; amountPaise: number; reason: string; createdAt: string | null }>;
  lines: SettlementLineView[];
  /** The reconciliation of the rule, for the screen and for anyone checking by hand. */
  rule: string;
}

export function rowViewOf(row: SettlementDoc): SettlementRowView {
  return {
    id: row._id.toHexString(),
    settlementNo: row.settlementNo,
    operatorId: row.operatorId.toHexString(),
    operator: row.operatorName,
    cycleKey: row.cycleKey,
    cycleFrom: row.cycleFrom,
    cycleTo: row.cycleTo,
    mode: row.mode,
    status: row.status,
    grossPaise: row.grossPaise,
    commissionPaise: row.commissionPaise,
    refundsPaise: row.refundsPaise,
    adjustmentsPaise: row.adjustmentsPaise,
    carriedForwardPaise: row.carriedForwardPaise,
    netPaise: row.netPaise,
    lineCount: row.lineCount,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    paymentReference: row.paymentReference ?? null,
    queryOpen: (row.queries ?? []).some((q) => !q.reply),
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  };
}

const READY_TO_PAY: SettlementStatus[] = ['APPROVED', 'PROCESSING', 'FAILED'];

@Injectable()
export class SettlementsCoreService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(SETTLEMENT_MODEL) readonly settlements: Model<SettlementRow>,
    @InjectModel(SETTLEMENT_LINE_MODEL) readonly lines: Model<SettlementLineRow>,
    @InjectModel(SETTLEMENT_ADJUSTMENT_MODEL) private readonly adjustments: Model<SettlementAdjustmentRow>,
    @InjectModel(PAYOUT_ITEM_MODEL) private readonly payoutItems: Model<PayoutItemRow>,
    private readonly changes: AuditedChangeRunner,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
    private readonly proofFiles: ProofFilesService,
  ) {}

  // ===== reading the other modules (never writing) =====

  async rules(): Promise<PayoutRules> {
    const saved = await this.connection
      .collection<{
        holdDays?: number;
        minPayout?: number;
        gstPct?: number;
        couponFunding?: string;
        cycleDays?: number;
      }>('payout_settings')
      .findOne({ key: 'platform' });
    return {
      holdDays: saved?.holdDays ?? 0,
      minPayoutPaise: saved?.minPayout ?? 0,
      gstPct: saved?.gstPct ?? FALLBACK_GST_PCT,
      gstPctIsFallback: saved?.gstPct === undefined,
      couponFunding: (saved?.couponFunding as CouponFunding | undefined) ?? 'PLATFORM',
      cycleDays: saved?.cycleDays ?? 7,
    };
  }

  /**
   * Who paid for each booking's coupon: the coupon's fundedBy saved on its redemption when the
   * booking was made, else the coupon as it is now, else the Payout and fees fallback.
   */
  private async couponFundingByBooking(
    bookings: ReadonlyArray<{ _id: Types.ObjectId; couponCode?: string; discountPaise?: number }>,
    fallback: CouponFunding,
  ): Promise<Map<string, CouponFunding>> {
    const out = new Map<string, CouponFunding>();
    const withCoupon = bookings.filter((b) => (b.discountPaise ?? 0) > 0 && b.couponCode);
    if (withCoupon.length === 0) return out;
    const saved = await this.connection
      .collection<{ bookingId: Types.ObjectId; fundedBy?: string }>('coupon_redemptions')
      .find({ bookingId: { $in: withCoupon.map((b) => b._id) }, fundedBy: { $exists: true } }, { projection: { bookingId: 1, fundedBy: 1 } })
      .toArray();
    const savedBy = new Map(saved.map((r) => [r.bookingId.toHexString(), r.fundedBy]));
    const codes = [...new Set(withCoupon.filter((b) => !savedBy.has(b._id.toHexString())).map((b) => String(b.couponCode).trim().toUpperCase()))];
    const coupons = codes.length
      ? await this.connection
          .collection<{ code: string; fundedBy?: string }>('coupons')
          .find({ code: { $in: codes } }, { projection: { code: 1, fundedBy: 1 } })
          .toArray()
      : [];
    const couponBy = new Map(coupons.map((c) => [c.code, c.fundedBy]));
    for (const b of withCoupon) {
      const key = b._id.toHexString();
      const fundedBy = savedBy.get(key) ?? couponBy.get(String(b.couponCode).trim().toUpperCase());
      out.set(key, couponFundingOf(fundedBy, fallback));
    }
    return out;
  }

  // ===== generate =====

  async generate(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    input: GenerateInput,
    now = new Date(),
  ): Promise<GenerateResult> {
    let cycle: CycleRange;
    try {
      cycle = cycleRange(input, now);
    } catch (error) {
      throw new ApiException('VALIDATION_FAILED', error instanceof Error ? error.message : 'Bad cycle');
    }
    const rules = await this.rules();
    // Only trips that ended by the cycle end AND by now minus the hold days
    const cutoff = new Date(
      Math.min(holdCutoff(now, rules.holdDays).getTime(), istEndExclusiveOf(cycle.to).getTime() - 1),
    );
    const tripFilter: Record<string, unknown> = { status: 'ARRIVED', arrivedAt: { $lte: cutoff } };
    if (input.operatorId) {
      if (!Types.ObjectId.isValid(input.operatorId)) {
        throw new ApiException('VALIDATION_FAILED', 'Operator id is not valid');
      }
      tripFilter.operatorId = new Types.ObjectId(input.operatorId);
    }
    const operatorIds = new Set<string>();
    const tripOperators = await this.connection
      .collection<TripDoc>('trips')
      .distinct('operatorId', tripFilter);
    for (const id of tripOperators) operatorIds.add(String(id));
    // Operators with a waiting adjustment, refund or carried amount are looked at too
    if (!input.operatorId) {
      for (const id of await this.adjustments.distinct('operatorId', { status: 'PENDING' })) operatorIds.add(String(id));
      for (const id of await this.settlements.distinct('operatorId', { status: 'CARRIED', absorbedIntoId: null })) operatorIds.add(String(id));
      for (const id of await this.settlements.distinct('operatorId', { cycleKey: cycle.key, status: 'DRAFT' })) operatorIds.add(String(id));
    } else {
      operatorIds.add(input.operatorId);
    }

    const operators: GenerateOperatorResult[] = [];
    for (const id of [...operatorIds].sort()) {
      operators.push(await this.generateForOperator(actor, client, new Types.ObjectId(id), cycle, cutoff, rules, now));
    }
    return { cycleKey: cycle.key, asOf: now.toISOString(), holdDays: rules.holdDays, operators };
  }

  private async nextSeq(name: string, session: ClientSession): Promise<number> {
    const counter = await this.connection
      .collection<{ _id: string; seq: number }>('settlement_counters')
      .findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
    return counter?.seq ?? 1;
  }

  private async generateForOperator(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    operatorId: Types.ObjectId,
    cycle: CycleRange,
    cutoff: Date,
    rules: PayoutRules,
    now: Date,
  ): Promise<GenerateOperatorResult> {
    const operator = await this.connection
      .collection<{
        _id: Types.ObjectId;
        companyName?: string;
        displayName?: string;
        payoutMode?: SettlementMode;
      }>('operators')
      .findOne({ _id: operatorId });
    const base = {
      operatorId: operatorId.toHexString(),
      operatorName: operator ? operatorName(operator) || 'Unknown operator' : 'Unknown operator',
      skipped: [] as GenerateOperatorResult['skipped'],
      addedBookings: 0,
      addedRefunds: 0,
    };
    if (!operator) {
      return { ...base, settlementId: null, settlementNo: null, outcome: 'NOTHING_TO_SETTLE' };
    }
    const existing = await this.settlements.findOne({ operatorId, cycleKey: cycle.key }).lean<SettlementDoc>().exec();
    if (existing && existing.status !== 'DRAFT') {
      return { ...base, settlementId: existing._id.toHexString(), settlementNo: existing.settlementNo, outcome: 'ALREADY_FINAL' };
    }

    // ---- the bookings of trips that ended, were held long enough, and are not in a settlement yet
    const trips = await this.connection
      .collection<TripDoc>('trips')
      .find({ operatorId, status: 'ARRIVED', arrivedAt: { $lte: cutoff } })
      .toArray();
    const tripById = new Map(trips.map((t) => [t._id.toHexString(), t]));
    const candidates = trips.length
      ? await this.connection
          .collection<BookingDoc>('bookings')
          .find({ tripId: { $in: trips.map((t) => t._id) }, status: { $in: [...SETTLED_BOOKING_STATUSES] } })
          .toArray()
      : [];
    const claimed = new Set(
      (await this.lines.distinct('bookingId', { kind: 'BOOKING', bookingId: { $in: candidates.map((b) => b._id) } })).map(String),
    );
    const fresh = candidates.filter((b) => !claimed.has(b._id.toHexString()));
    const skipped: GenerateOperatorResult['skipped'] = [];

    // payments: the booking must have been paid, and the money must match to the paisa
    const paid = new Map<string, number>();
    if (fresh.length) {
      const sums = await this.connection
        .collection('payments')
        .aggregate<{ _id: Types.ObjectId; total: number }>([
          { $match: { bookingId: { $in: fresh.map((b) => b._id) }, status: 'SUCCESS' } },
          { $group: { _id: '$bookingId', total: { $sum: '$amountPaise' } } },
        ])
        .toArray();
      for (const row of sums) paid.set(row._id.toHexString(), row.total);
    }
    // refunds still being worked on hold the booking back until they are completed or rejected
    const openRefunds = fresh.length
      ? new Set(
          (
            await this.connection
              .collection<RefundDoc>('refunds')
              .find({
                bookingId: { $in: fresh.map((b) => b._id) },
                bearer: 'OPERATOR',
                $or: [{ status: { $in: ['INITIATED', 'PROCESSING'] } }, { status: 'FAILED', rejected: null }, { status: 'FAILED', rejected: { $exists: false } }],
              })
              .toArray()
          ).map((r) => r.bookingId.toHexString()),
        )
      : new Set<string>();

    const bookingMoney = new Map<string, BookingFareInput>();
    const fundingOf = await this.couponFundingByBooking(fresh, rules.couponFunding);
    const newLines: Array<Omit<SettlementLineRow, 'settlementId' | 'createdAt'>> = [];
    for (const booking of fresh) {
      const key = booking._id.toHexString();
      if ((paid.get(key) ?? 0) !== booking.amountPaise || booking.amountPaise <= 0) {
        skipped.push({ pnr: booking.pnr, reason: 'PAYMENT_MISMATCH' });
        continue;
      }
      if (openRefunds.has(key)) {
        skipped.push({ pnr: booking.pnr, reason: 'REFUND_OPEN' });
        continue;
      }
      const fare: BookingFareInput = {
        baseFarePaise: booking.baseFarePaise,
        discountPaise: booking.discountPaise ?? 0,
        commissionPaise: booking.commissionPaise ?? 0,
      };
      bookingMoney.set(key, fare);
      const gross = bookingGross(fare, fundingOf.get(key) ?? rules.couponFunding);
      newLines.push({
        operatorId,
        kind: 'BOOKING',
        bookingId: booking._id,
        tripId: booking.tripId,
        pnr: booking.pnr,
        routeText: tripById.get(booking.tripId.toHexString())?.route ?? '',
        paymentsPaise: booking.amountPaise,
        grossPaise: gross,
        commissionPaise: fare.commissionPaise,
        refundPaise: 0,
        operatorGetsPaise: gross - fare.commissionPaise,
        gstCollectedPaise: booking.gstPaise ?? 0,
        convenienceFeePaise: booking.convenienceFeePaise ?? 0,
        gstOnCommissionPaise: gstOnCommission(fare.commissionPaise, rules.gstPct),
      });
    }

    // ---- refunds that fell on the operator, completed, not yet taken, of a booking that is (or is now) in a settlement
    const inThisRun = new Set(newLines.map((l) => l.bookingId.toHexString()));
    const refundCandidates = await this.connection
      .collection<RefundDoc>('refunds')
      .find({ operatorId, bearer: 'OPERATOR', status: 'COMPLETED', amountPaise: { $gt: 0 }, completedAt: { $lte: now } })
      .sort({ completedAt: 1, _id: 1 })
      .toArray();
    const takenRefunds = new Set(
      (await this.lines.distinct('refundId', { kind: 'REFUND', refundId: { $in: refundCandidates.map((r) => r._id) } })).map(String),
    );
    const refundsToTake = refundCandidates.filter((r) => !takenRefunds.has(r._id.toHexString()));
    const bookingIdsOfRefunds = [...new Set(refundsToTake.map((r) => r.bookingId.toHexString()))].map((id) => new Types.ObjectId(id));
    const settledAlready = new Set(
      (await this.lines.distinct('bookingId', { kind: 'BOOKING', bookingId: { $in: bookingIdsOfRefunds } })).map(String),
    );
    const refundBookings = bookingIdsOfRefunds.length
      ? await this.connection.collection<BookingDoc>('bookings').find({ _id: { $in: bookingIdsOfRefunds } }).toArray()
      : [];
    for (const b of refundBookings) {
      if (!bookingMoney.has(b._id.toHexString())) {
        bookingMoney.set(b._id.toHexString(), {
          baseFarePaise: b.baseFarePaise,
          discountPaise: b.discountPaise ?? 0,
          commissionPaise: b.commissionPaise ?? 0,
        });
      }
    }
    const bookingById = new Map(refundBookings.map((b) => [b._id.toHexString(), b]));
    const refundFunding = await this.couponFundingByBooking(refundBookings, rules.couponFunding);
    // The fare already refunded to this booking in earlier settlements, then in this run. Counted
    // from the refunds themselves: a REFUND line's refundPaise is a share of the gross, not the fare.
    const refundedSoFar = new Map<string, number>();
    if (bookingIdsOfRefunds.length) {
      const earlierIds = await this.lines.distinct('refundId', { kind: 'REFUND', bookingId: { $in: bookingIdsOfRefunds } });
      const earlier = earlierIds.length
        ? await this.connection
            .collection<RefundDoc>('refunds')
            .find({ _id: { $in: earlierIds } }, { projection: { bookingId: 1, amountPaise: 1, taxAndFeePaise: 1 } })
            .toArray()
        : [];
      for (const r of earlier) {
        const k = r.bookingId.toHexString();
        const fare = refundFarePart({ amountPaise: r.amountPaise, taxAndFeePaise: r.taxAndFeePaise ?? 0 });
        refundedSoFar.set(k, (refundedSoFar.get(k) ?? 0) + fare);
      }
    }
    for (const refund of refundsToTake) {
      const key = refund.bookingId.toHexString();
      if (!settledAlready.has(key) && !inThisRun.has(key)) continue; // its booking is not paid out yet: it waits with it
      const fare = bookingMoney.get(key);
      const booking = bookingById.get(key);
      if (!fare || !booking) continue;
      const fareBack = refundFarePart({ amountPaise: refund.amountPaise, taxAndFeePaise: refund.taxAndFeePaise ?? 0 });
      if (fareBack <= 0) continue;
      const before = refundedSoFar.get(key) ?? 0;
      const reversal = commissionReversalDelta(fare, before, fareBack);
      const charge = refundChargeDelta(fare, refundFunding.get(key) ?? rules.couponFunding, before, fareBack);
      refundedSoFar.set(key, before + fareBack);
      newLines.push({
        operatorId,
        kind: 'REFUND',
        bookingId: refund.bookingId,
        refundId: refund._id,
        tripId: booking.tripId,
        pnr: booking.pnr,
        routeText: tripById.get(booking.tripId.toHexString())?.route ?? '',
        paymentsPaise: 0,
        grossPaise: 0,
        commissionPaise: -reversal,
        refundPaise: charge,
        operatorGetsPaise: reversal - charge,
        gstCollectedPaise: 0,
        convenienceFeePaise: 0,
        gstOnCommissionPaise: gstOnCommission(-reversal, rules.gstPct),
        refundNo: refund.refundNo,
      });
    }

    const pendingAdjustments = await this.adjustments.find({ operatorId, status: 'PENDING' }).lean<AdjustmentDoc[]>().exec();
    const carried = await this.settlements
      .find({ operatorId, status: 'CARRIED', absorbedIntoId: null })
      .lean<SettlementDoc[]>()
      .exec();

    const nothingNew = newLines.length === 0 && pendingAdjustments.length === 0 && carried.length === 0;
    if (nothingNew) {
      return existing
        ? { ...base, skipped, settlementId: existing._id.toHexString(), settlementNo: existing.settlementNo, outcome: 'UNCHANGED' }
        : { ...base, skipped, settlementId: null, settlementNo: null, outcome: 'NOTHING_TO_SETTLE' };
    }

    try {
      const saved = await this.changes.run<SettlementDoc>({
        actor,
        client,
        action: 'settlement.generated',
        entityType: 'settlement',
        before: existing ? { status: existing.status, netPaise: existing.netPaise } : {},
        apply: async (session) => {
          let settlement = existing
            ? await this.settlements.findOne({ _id: existing._id, status: 'DRAFT' }, null, { session }).lean<SettlementDoc>().exec()
            : null;
          if (existing && !settlement) {
            throw new ApiException('INVALID_STATE_TRANSITION', 'This settlement was just changed. Please try again.');
          }
          if (!settlement) {
            const seq = await this.nextSeq('settlement', session);
            const [created] = await this.settlements.create(
              [
                {
                  settlementNo: `ST-${6000 + seq}`,
                  seq,
                  operatorId,
                  operatorName: operatorName(operator) || 'Operator',
                  cycleKey: cycle.key,
                  cycleFrom: cycle.from,
                  cycleTo: cycle.to,
                  mode: operator.payoutMode ?? 'MANUAL',
                  status: 'DRAFT',
                  rules: {
                    holdDays: rules.holdDays,
                    minPayoutPaise: rules.minPayoutPaise,
                    gstPct: rules.gstPct,
                    gstPctIsFallback: rules.gstPctIsFallback,
                    couponFunding: rules.couponFunding,
                  },
                  history: [{ at: now, status: 'DRAFT', by: actor.userId, note: 'Generated' }],
                  createdBy: new Types.ObjectId(actor.userId),
                },
              ],
              { session },
            );
            if (!created) throw new Error('The settlement was not created');
            settlement = created.toObject();
          }
          if (newLines.length) {
            await this.lines.insertMany(
              newLines.map((l) => ({ ...l, settlementId: settlement._id })),
              { session, ordered: true },
            );
          }
          if (pendingAdjustments.length) {
            const res = await this.adjustments.updateMany(
              { _id: { $in: pendingAdjustments.map((a) => a._id) }, status: 'PENDING' },
              { $set: { status: 'APPLIED', settlementId: settlement._id } },
              { session },
            );
            if (res.modifiedCount !== pendingAdjustments.length) {
              throw new ApiException('INVALID_STATE_TRANSITION', 'An adjustment was just taken by another settlement. Please try again.');
            }
          }
          if (carried.length) {
            const res = await this.settlements.updateMany(
              { _id: { $in: carried.map((c) => c._id) }, status: 'CARRIED', absorbedIntoId: null },
              { $set: { absorbedIntoId: settlement._id } },
              { session },
            );
            if (res.modifiedCount !== carried.length) {
              throw new ApiException('INVALID_STATE_TRANSITION', 'A carried amount was just taken by another settlement. Please try again.');
            }
          }
          return this.recompute(settlement._id, session);
        },
        describe: (record) => ({
          status: record.status,
          cycle: record.cycleKey,
          grossPaise: record.grossPaise,
          commissionPaise: record.commissionPaise,
          refundsPaise: record.refundsPaise,
          adjustmentsPaise: record.adjustmentsPaise,
          carriedForwardPaise: record.carriedForwardPaise,
          netPaise: record.netPaise,
          lines: record.lineCount,
        }),
        operatorIdOf: (record) => record.operatorId,
      });
      return {
        ...base,
        skipped,
        settlementId: saved._id.toHexString(),
        settlementNo: saved.settlementNo,
        outcome: existing ? 'REFRESHED' : 'CREATED',
        addedBookings: newLines.filter((l) => l.kind === 'BOOKING').length,
        addedRefunds: newLines.filter((l) => l.kind === 'REFUND').length,
      };
    } catch (error) {
      // Another run claimed the same booking or refund (or created the same settlement) first: nothing is lost or doubled
      if (isDuplicateKeyError(error)) {
        const now2 = await this.settlements.findOne({ operatorId, cycleKey: cycle.key }).lean<SettlementDoc>().exec();
        return {
          ...base,
          skipped,
          settlementId: now2 ? now2._id.toHexString() : null,
          settlementNo: now2?.settlementNo ?? null,
          outcome: 'UNCHANGED',
        };
      }
      throw error;
    }
  }

  /** Adds the lines of a settlement up and stores the totals (inside the caller's transaction). */
  async recompute(settlementId: Types.ObjectId, session: ClientSession): Promise<SettlementDoc> {
    const lines = await this.lines.find({ settlementId }, null, { session }).lean<LineDoc[]>().exec();
    const adjustments = await this.adjustments.find({ settlementId }, null, { session }).lean<AdjustmentDoc[]>().exec();
    const carried = await this.settlements
      .find({ absorbedIntoId: settlementId }, null, { session })
      .lean<SettlementDoc[]>()
      .exec();
    const money: LineMoney[] = lines.map((l) => ({
      kind: l.kind,
      grossPaise: l.grossPaise,
      commissionPaise: l.commissionPaise,
      refundPaise: l.refundPaise,
    }));
    const totals = settlementTotals({
      lines: money,
      adjustmentsPaise: adjustments.reduce((sum, a) => sum + a.amountPaise, 0),
      carriedForwardPaise: carried.reduce((sum, c) => sum + c.netPaise, 0),
    });
    const saved = await this.settlements
      .findByIdAndUpdate(
        settlementId,
        {
          $set: {
            ...totals,
            gstCollectedPaise: lines.reduce((s, l) => s + l.gstCollectedPaise, 0),
            convenienceFeePaise: lines.reduce((s, l) => s + l.convenienceFeePaise, 0),
            gstOnCommissionPaise: lines.reduce((s, l) => s + l.gstOnCommissionPaise, 0),
            lineCount: lines.length,
            bookingCount: lines.filter((l) => l.kind === 'BOOKING').length,
            refundCount: lines.filter((l) => l.kind === 'REFUND').length,
          },
        },
        { returnDocument: 'after', session },
      )
      .lean<SettlementDoc>()
      .exec();
    if (!saved) throw new ApiException('RESOURCE_NOT_FOUND', 'Settlement not found');
    return saved;
  }

  // ===== reading =====

  async find(id: string, onlyOperator?: Types.ObjectId): Promise<SettlementDoc> {
    const row = Types.ObjectId.isValid(id) ? await this.settlements.findById(id).lean<SettlementDoc>().exec() : null;
    // Another operator's settlement reads as "not found", not "forbidden"
    if (!row || (onlyOperator && !row.operatorId.equals(onlyOperator))) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'That settlement was not found.');
    }
    return row;
  }

  private where(query: Omit<SettlementListQuery, 'page' | 'pageSize'>, onlyOperator?: Types.ObjectId): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (onlyOperator) where.operatorId = onlyOperator;
    else if (query.operatorId && Types.ObjectId.isValid(query.operatorId)) where.operatorId = new Types.ObjectId(query.operatorId);
    if (query.mode) where.mode = query.mode;
    if (query.status) where.status = query.status;
    if (query.card === 'STILL_TO_PAY') where.status = { $in: READY_TO_PAY };
    if (query.card === 'PAID') where.status = 'PAID';
    if (query.card === 'WAITING') where.status = 'DRAFT';
    if (query.card === 'ON_HOLD') where.status = 'ON_HOLD';
    if (query.search) {
      const like = new RegExp(escapeRegExp(query.search), 'i');
      where.$or = [{ settlementNo: like }, { operatorName: like }, { paymentReference: like }, { cycleKey: like }];
    }
    return where;
  }

  async list(query: SettlementListQuery, onlyOperator?: Types.ObjectId): Promise<PaginatedResult<SettlementRowView>> {
    const where = this.where(query, onlyOperator);
    const [total, rows] = await Promise.all([
      this.settlements.countDocuments(where),
      this.settlements.find(where).sort({ createdAt: -1, _id: -1 }).skip(skipOf(query)).limit(query.pageSize).lean<SettlementDoc[]>().exec(),
    ]);
    return new PaginatedResult(rows.map(rowViewOf), query.page, query.pageSize, total);
  }

  async summary(): Promise<{
    stillToPay: { count: number; paise: number };
    paidThisCycle: { count: number; paise: number };
    waitingForApproval: { count: number; paise: number };
    onHold: { count: number; paise: number };
  }> {
    const rules = await this.rules();
    const since = new Date(Date.now() - rules.cycleDays * 86_400_000);
    const sum = async (filter: Record<string, unknown>) => {
      const [r] = await this.settlements.aggregate<{ count: number; paise: number }>([
        { $match: filter },
        { $group: { _id: null, count: { $sum: 1 }, paise: { $sum: '$netPaise' } } },
      ]);
      return { count: r?.count ?? 0, paise: r?.paise ?? 0 };
    };
    return {
      stillToPay: await sum({ status: { $in: READY_TO_PAY } }),
      paidThisCycle: await sum({ status: 'PAID', paidAt: { $gte: since } }),
      waitingForApproval: await sum({ status: 'DRAFT' }),
      onHold: await sum({ status: 'ON_HOLD' }),
    };
  }

  async summaryForOperator(operatorId: Types.ObjectId): Promise<{
    grossPaise: number;
    commissionPaise: number;
    refundsBorePaise: number;
    netPaise: number;
  }> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [r] = await this.settlements.aggregate<{ g: number; c: number; r: number; n: number }>([
      { $match: { operatorId, createdAt: { $gte: since }, status: { $ne: 'CARRIED' } } },
      { $group: { _id: null, g: { $sum: '$grossPaise' }, c: { $sum: '$commissionPaise' }, r: { $sum: '$refundsPaise' }, n: { $sum: '$netPaise' } } },
    ]);
    return { grossPaise: r?.g ?? 0, commissionPaise: r?.c ?? 0, refundsBorePaise: r?.r ?? 0, netPaise: r?.n ?? 0 };
  }

  async detail(id: string, onlyOperator?: Types.ObjectId): Promise<SettlementDetailView> {
    const row = await this.find(id, onlyOperator);
    const [lines, adjustments, proofs] = await Promise.all([
      this.lines.find({ settlementId: row._id }).sort({ kind: 1, pnr: 1, _id: 1 }).lean<LineDoc[]>().exec(),
      this.adjustments.find({ settlementId: row._id }).sort({ createdAt: 1 }).lean<AdjustmentDoc[]>().exec(),
      row.hold?.proofFileIds?.length
        ? this.connection
            .collection<{ _id: Types.ObjectId; originalName: string }>('proof_files')
            .find({ _id: { $in: row.hold.proofFileIds } })
            .toArray()
        : Promise.resolve([] as Array<{ _id: Types.ObjectId; originalName: string }>),
    ]);
    const holdBy = row.hold ? row.hold.by.toHexString() : '';
    return {
      ...rowViewOf(row),
      commissionGrossPaise: row.commissionGrossPaise,
      commissionReversedPaise: row.commissionReversedPaise,
      rules: row.rules,
      hold: row.hold
        ? {
            reason: row.hold.reason,
            at: row.hold.at.toISOString(),
            by: holdBy,
            // An operator reads that its money is on hold and why, not who inside Abra did it
            proofs: onlyOperator ? [] : proofs.map((p) => ({ id: p._id.toHexString(), name: p.originalName })),
          }
        : null,
      queries: (row.queries ?? []).map((q) => ({
        queryId: q.queryId,
        text: q.text,
        byName: q.byName,
        at: q.at.toISOString(),
        reply: q.reply ?? null,
        repliedAt: q.repliedAt ? q.repliedAt.toISOString() : null,
      })),
      operatorNote: row.operatorNote ?? null,
      history: (row.history ?? []).map((h) => ({ at: h.at.toISOString(), status: h.status, by: onlyOperator ? '' : h.by, note: h.note ?? null })),
      adjustments: adjustments.map((a) => ({
        id: a._id.toHexString(),
        amountPaise: a.amountPaise,
        reason: a.reason,
        createdAt: a.createdAt ? a.createdAt.toISOString() : null,
      })),
      lines: lines.map((l) => ({
        id: l._id.toHexString(),
        kind: l.kind,
        pnr: l.pnr,
        route: l.routeText,
        paymentsPaise: l.paymentsPaise,
        farePaise: l.kind === 'BOOKING' ? l.grossPaise : 0,
        commissionPaise: l.commissionPaise,
        refundPaise: l.refundPaise,
        operatorGetsPaise: l.operatorGetsPaise,
        refundNo: l.refundNo ?? null,
      })),
      rule: 'net = gross - commission - refunds + adjustments + carried forward',
    };
  }

  /** Every settlement row for an export, with the list's own filters. */
  async rows(query: Omit<SettlementListQuery, 'page' | 'pageSize'>, onlyOperator?: Types.ObjectId): Promise<PaginatedResult<SettlementRowView>> {
    const rows = await this.settlements.find(this.where(query, onlyOperator)).sort({ createdAt: -1, _id: -1 }).limit(20_000).lean<SettlementDoc[]>().exec();
    return new PaginatedResult(rows.map(rowViewOf), 1, rows.length, rows.length);
  }

  // ===== the state machine =====

  /**
   * One move of one settlement: allowed by the table, made with a conditional update (so two
   * people or two runs can never both win), written to the history and to the audit trail, and the
   * operator is told by an outbox event when it matters.
   */
  async move(args: {
    actor: AuthenticatedUserActor | null;
    client?: ClientRequestInfo;
    id: string;
    to: SettlementStatus;
    action: Parameters<AuditedChangeRunner['run']>[0]['action'];
    set?: (before: SettlementDoc) => Record<string, unknown>;
    reason?: string | undefined;
    note?: string;
    proofFileIds?: string[] | undefined;
    proofType?: string;
    notify?: boolean;
    session?: ClientSession;
    allowFrom?: SettlementStatus[];
  }): Promise<SettlementDoc> {
    const before = await this.find(args.id);
    const allowed = args.allowFrom ? args.allowFrom.includes(before.status) : SETTLEMENT_TRANSITIONS[before.status].includes(args.to);
    if (!allowed) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        `A settlement that is ${before.status.toLowerCase().replace('_', ' ')} cannot become ${args.to.toLowerCase().replace('_', ' ')}.`,
      );
    }
    const by = args.actor ? args.actor.userId : 'system';
    const apply = async (session: ClientSession): Promise<SettlementDoc> => {
      const res = await this.settlements.updateOne(
        { _id: before._id, status: before.status, updatedAt: before.updatedAt },
        {
          $set: { status: args.to, ...(args.set ? args.set(before) : {}) },
          $push: { history: { at: new Date(), status: args.to, by, ...(args.note ? { note: args.note } : {}) } },
        },
        { session },
      );
      if (res.modifiedCount !== 1) {
        throw new ApiException('INVALID_STATE_TRANSITION', 'This settlement was just changed. Please open it again.');
      }
      if (args.proofFileIds && args.proofFileIds.length > 0) {
        await this.proofFiles.attach(
          args.proofFileIds,
          { type: args.proofType ?? 'settlement-hold', id: before._id, operatorId: before.operatorId },
          session,
        );
      }
      const after = await this.settlements.findById(before._id, null, { session }).lean<SettlementDoc>().exec();
      if (!after) throw new Error('Settlement disappeared');
      if (args.notify !== false) await this.recordStatusEvent(after, session);
      return after;
    };
    if (!args.actor || !args.client) return this.transactions.run(apply, args.session ? { session: args.session } : undefined);
    return this.changes.run<SettlementDoc>({
      actor: args.actor,
      client: args.client,
      action: args.action,
      entityType: 'settlement',
      before: { status: before.status, netPaise: before.netPaise },
      reason: args.reason,
      apply,
      describe: (record) => ({
        status: record.status,
        netPaise: record.netPaise,
        paymentReference: record.paymentReference ?? null,
        holdReason: record.hold?.reason ?? null,
      }),
      operatorIdOf: (record) => record.operatorId,
    });
  }

  async recordStatusEvent(row: SettlementDoc, session: ClientSession): Promise<void> {
    // Drafting and "being paid" are internal: the operator hears about the moves that matter to it
    if (row.status === 'DRAFT' || row.status === 'PROCESSING') return;
    await this.outbox.record(
      {
        type: 'settlement.status-changed',
        aggregateType: 'settlement',
        aggregateId: row._id.toHexString(),
        payload: {
          settlementId: row._id.toHexString(),
          operatorId: row.operatorId.toHexString(),
          settlementRef: row.settlementNo,
          cycle: `${row.cycleFrom} to ${row.cycleTo}`,
          status: row.status,
          statusLabel: SETTLEMENT_STATUS_LABELS[row.status],
        },
      },
      session,
    );
  }

  /** DRAFT to APPROVED (totals frozen). A net below the minimum payout is carried to the next cycle instead. */
  approve(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string): Promise<SettlementDoc> {
    return this.settlements
      .findById(id)
      .lean<SettlementDoc>()
      .exec()
      .then((row) => {
        if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'That settlement was not found.');
        const carry = row.netPaise < payoutFloor(row.rules.minPayoutPaise);
        return this.move({
          actor,
          client,
          id,
          to: carry ? 'CARRIED' : 'APPROVED',
          action: carry ? 'settlement.carried-forward' : 'settlement.approved',
          allowFrom: ['DRAFT'],
          set: () => ({ approvedAt: new Date(), approvedBy: new Types.ObjectId(actor.userId) }),
          note: carry ? 'Net below the minimum payout: carried to the next cycle' : 'Approved',
        });
      });
  }

  /** Stops a settlement before it is paid. A reason is required; a proof file may be attached. */
  hold(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    input: { reason: string; proofFileIds?: string[] | undefined },
  ): Promise<SettlementDoc> {
    return this.move({
      actor,
      client,
      id,
      to: 'ON_HOLD',
      action: 'settlement.held',
      allowFrom: ['DRAFT', 'APPROVED', 'FAILED'],
      reason: input.reason,
      note: `Hold: ${input.reason}`,
      proofFileIds: input.proofFileIds,
      proofType: 'settlement-hold',
      set: (before) => ({
        statusBeforeHold: before.status === 'FAILED' ? 'APPROVED' : before.status,
        hold: {
          reason: input.reason,
          at: new Date(),
          by: new Types.ObjectId(actor.userId),
          proofFileIds: (input.proofFileIds ?? []).map((p) => new Types.ObjectId(p)),
        },
      }),
    });
  }

  async releaseHold(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string): Promise<SettlementDoc> {
    const row = await this.find(id);
    if (row.status !== 'ON_HOLD') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'Only a settlement on hold can be released.');
    }
    return this.move({
      actor,
      client,
      id,
      to: row.statusBeforeHold === 'DRAFT' ? 'DRAFT' : 'APPROVED',
      action: 'settlement.hold-released',
      note: 'Hold released',
      set: () => ({ hold: null, statusBeforeHold: null }),
    });
  }

  /**
   * A signed adjustment (plus pays the operator more). With a settlement id it goes into that DRAFT
   * settlement at once; without one it waits as PENDING and the operator's next generated settlement takes it.
   */
  async addAdjustment(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    input: { operatorId?: string | undefined; settlementId?: string | undefined; amountPaise: number; reason: string },
  ): Promise<{ adjustmentId: string; settlementId: string | null; operatorId: string; applied: boolean }> {
    let settlement: SettlementDoc | null = null;
    let operatorId: Types.ObjectId;
    if (input.settlementId) {
      settlement = await this.find(input.settlementId);
      if (settlement.status !== 'DRAFT') {
        throw new ApiException('INVALID_STATE_TRANSITION', 'Adjustments can only be added to a settlement that is still a draft. Leave the settlement out to add it to the next one.');
      }
      operatorId = settlement.operatorId;
    } else if (input.operatorId && Types.ObjectId.isValid(input.operatorId)) {
      operatorId = new Types.ObjectId(input.operatorId);
      if (!(await this.connection.collection('operators').findOne({ _id: operatorId }, { projection: { _id: 1 } }))) {
        throw new ApiException('RESOURCE_NOT_FOUND', 'Operator not found');
      }
    } else {
      throw new ApiException('VALIDATION_FAILED', 'Give a settlement or an operator.');
    }
    const settlementId = settlement?._id;
    const created = await this.changes.run<AdjustmentDoc & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'settlement.adjusted',
      entityType: 'settlement_adjustment',
      before: {},
      reason: input.reason,
      apply: async (session) => {
        const [row] = await this.adjustments.create(
          [
            {
              operatorId,
              amountPaise: input.amountPaise,
              reason: input.reason,
              status: settlementId ? 'APPLIED' : 'PENDING',
              settlementId: settlementId ?? null,
              createdBy: new Types.ObjectId(actor.userId),
            },
          ],
          { session },
        );
        if (!row) throw new Error('The adjustment was not created');
        if (settlementId) {
          const res = await this.settlements.updateOne({ _id: settlementId, status: 'DRAFT' }, { $push: { history: { at: new Date(), status: 'DRAFT', by: actor.userId, note: `Adjustment ${input.amountPaise} paise: ${input.reason}` } } }, { session });
          if (res.modifiedCount !== 1) throw new ApiException('INVALID_STATE_TRANSITION', 'This settlement was just changed. Please open it again.');
          await this.recompute(settlementId, session);
        }
        return row.toObject();
      },
      describe: (record) => ({ amountPaise: record.amountPaise, reason: record.reason, status: record.status, settlementId: record.settlementId?.toHexString() ?? null }),
      operatorIdOf: (record) => record.operatorId,
    });
    return { adjustmentId: created._id.toHexString(), settlementId: settlementId?.toHexString() ?? null, operatorId: operatorId.toHexString(), applied: !!settlementId };
  }

  /**
   * Manual payout done outside (bank file, UPI): APPROVED or FAILED to PAID with the bank reference.
   * Doing it twice with the same reference answers the same paid settlement; with another one, refused.
   */
  async markPaid(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    input: { reference: string; proofFileIds?: string[] | undefined },
  ): Promise<SettlementDoc> {
    const row = await this.find(id);
    if (row.status === 'PAID') {
      if (row.paymentReference === input.reference) return row;
      throw new ApiException('INVALID_STATE_TRANSITION', 'This settlement is already paid with another reference.');
    }
    if (row.netPaise <= 0) {
      throw new ApiException('INVALID_STATE_TRANSITION', 'There is nothing to pay on this settlement.');
    }
    // A live payout item (waiting or being sent by the worker) must be cancelled first: it would pay it again
    const live = await this.payoutItems.exists({ settlementId: row._id, status: { $in: ['PENDING', 'SENDING', 'PAID'] } }).exec();
    if (live) {
      throw new ApiException('INVALID_STATE_TRANSITION', 'This settlement is in a payout batch. Cancel the batch first, or wait for it to finish.');
    }
    return this.move({
      actor,
      client,
      id,
      to: 'PAID',
      action: 'settlement.marked-paid',
      allowFrom: ['APPROVED', 'FAILED'],
      note: `Paid, reference ${input.reference}`,
      proofFileIds: input.proofFileIds,
      proofType: 'settlement-paid',
      set: () => ({ paidAt: new Date(), paidBy: actor.userId, paymentReference: input.reference }),
    });
  }

  // ===== queries (operator side) and replies (admin side) =====

  async raiseQuery(
    operatorId: Types.ObjectId,
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    text: string,
  ): Promise<SettlementDoc> {
    const before = await this.find(id, operatorId);
    const user = await this.connection.collection<{ name?: string }>('users').findOne({ _id: new Types.ObjectId(actor.userId) });
    const queryId = randomUUID();
    return this.changes.run<SettlementDoc>({
      actor,
      client,
      action: 'settlement.query-raised',
      entityType: 'settlement',
      before: { openQueries: (before.queries ?? []).filter((q) => !q.reply).length },
      reason: text,
      apply: async (session) => {
        const res = await this.settlements.updateOne(
          { _id: before._id },
          { $push: { queries: { queryId, text, by: new Types.ObjectId(actor.userId), byName: user?.name ?? 'Operator staff', at: new Date() } } },
          { session },
        );
        if (res.modifiedCount !== 1) throw new ApiException('RESOURCE_NOT_FOUND', 'That settlement was not found.');
        const after = await this.settlements.findById(before._id, null, { session }).lean<SettlementDoc>().exec();
        if (!after) throw new Error('Settlement disappeared');
        await this.outbox.record(
          {
            type: 'settlement.query-raised',
            aggregateType: 'settlement',
            aggregateId: after._id.toHexString(),
            payload: {
              settlementId: after._id.toHexString(),
              operatorId: after.operatorId.toHexString(),
              operatorName: after.operatorName,
              settlementRef: after.settlementNo,
              status: after.status,
              query: text,
            },
          },
          session,
        );
        return after;
      },
      describe: (record) => ({ openQueries: (record.queries ?? []).filter((q) => !q.reply).length }),
      operatorIdOf: (record) => record.operatorId,
    });
  }

  async answerQuery(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    queryId: string,
    reply: string,
  ): Promise<SettlementDoc> {
    const before = await this.find(id);
    return this.changes.run<SettlementDoc>({
      actor,
      client,
      action: 'settlement.query-answered',
      entityType: 'settlement',
      before: { openQueries: (before.queries ?? []).filter((q) => !q.reply).length },
      reason: reply,
      apply: async (session) => {
        const res = await this.settlements.updateOne(
          { _id: before._id, queries: { $elemMatch: { queryId, reply: { $exists: false } } } },
          { $set: { 'queries.$.reply': reply, 'queries.$.repliedAt': new Date(), 'queries.$.repliedBy': new Types.ObjectId(actor.userId) } },
          { session },
        );
        if (res.modifiedCount !== 1) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'That query was not found or is already answered.');
        }
        const after = await this.settlements.findById(before._id, null, { session }).lean<SettlementDoc>().exec();
        if (!after) throw new Error('Settlement disappeared');
        await this.outbox.record(
          {
            type: 'settlement.query-answered',
            aggregateType: 'settlement',
            aggregateId: after._id.toHexString(),
            payload: {
              settlementId: after._id.toHexString(),
              operatorId: after.operatorId.toHexString(),
              settlementRef: after.settlementNo,
              status: after.status,
            },
          },
          session,
        );
        return after;
      },
      describe: (record) => ({ openQueries: (record.queries ?? []).filter((q) => !q.reply).length }),
      operatorIdOf: (record) => record.operatorId,
    });
  }

  /** The operator's own remark on a settlement. It can never change an amount or a status. */
  async saveOperatorNote(
    operatorId: Types.ObjectId,
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    note: string,
  ): Promise<SettlementDoc> {
    const before = await this.find(id, operatorId);
    return this.changes.run<SettlementDoc>({
      actor,
      client,
      action: 'settlement.noted',
      entityType: 'settlement',
      before: { operatorNote: before.operatorNote ?? null },
      apply: async (session) => {
        const after = await this.settlements
          .findByIdAndUpdate(before._id, { $set: { operatorNote: note } }, { returnDocument: 'after', session })
          .lean<SettlementDoc>()
          .exec();
        if (!after) throw new ApiException('RESOURCE_NOT_FOUND', 'That settlement was not found.');
        return after;
      },
      describe: (record) => ({ operatorNote: record.operatorNote ?? null }),
      operatorIdOf: (record) => record.operatorId,
    });
  }
}
