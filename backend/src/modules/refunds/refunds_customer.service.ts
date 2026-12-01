import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Connection, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { OutboxService } from '../../events/outbox.service';
import { confirmationPayload } from '../bookings/booking_confirmation';
import {
  BOOKING_MODEL,
  type BookingRow,
  type BookingStatus,
  type PolicyStep,
} from '../bookings/bookings_customer.service';
import { ProofFilesService } from '../files/files_core.service';
import { SeatLocksService } from '../inventory/seat_locks_customer.service';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';

/*
 * Cancellation and refunds (plan Phase 4, Appendix D.19 and F.15 to F.16). One place for the
 * maths (the refund quote from the admin refund slabs), for cancelling seats of a booking (all or
 * some passengers), for putting the seats back on sale at once, and for the refund record that
 * the admin approves and the refund worker sends to the gateway.
 *
 * Contract C9 (handoff/CONTRACTS.md): this file is the only writer of the cancellation fields of a
 * booking (passengers[].status = CANCELLED, cancelledAt, refundId) and of the booking statuses
 * PARTIALLY_CANCELLED, CANCELLED, REFUND_PENDING and REFUNDED.
 */

// ===== 1. SCHEMA =====

export const REFUND_MODEL = 'Refund';
export const REFUND_STATUSES = ['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
/** Who gives up the money: the operator (customer cancellation, trip cancelled) or Abra (admin decision). */
export const REFUND_BEARERS = ['OPERATOR', 'PLATFORM'] as const;
export type RefundBearer = (typeof REFUND_BEARERS)[number];
/**
 * PARTNER: cancelled through the partner API (the refund goes back to the partner wallet).
 * OPERATOR: the operator cancelled one booking in the client portal; full refund, operator pays.
 */
export const CANCELLED_BY = ['CUSTOMER', 'ADMIN', 'TRIP_CANCELLED', 'PARTNER', 'OPERATOR'] as const;
export type CancelledBy = (typeof CANCELLED_BY)[number];

/** How many times the worker tries the gateway before the refund shows as Failed. */
export const MAX_REFUND_ATTEMPTS = 5;
/** Minutes to wait after a failed try, by try number (1st failure waits 1 minute, and so on). */
export const RETRY_AFTER_MINUTES = [1, 5, 15, 60];
/** What the customer is told: the bank takes 5 to 7 working days. */
const EXPECTED_DAYS = 7;

export interface RefundRow {
  refundNo: string;
  bookingId: Types.ObjectId;
  customerId: Types.ObjectId;
  tripId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  pnr: string;
  seatIds: string[];
  cancelledBy: CancelledBy;
  bearer: RefundBearer;
  reason: string;
  refundPercent: number;
  /** What the cancelled seats cost the customer (fare after the coupon share), in paise. */
  farePaise: number;
  /** The part of the fare kept by the slab. */
  chargePaise: number;
  /** GST and convenience fee given back (only when the whole amount comes back: trip cancelled). */
  taxAndFeePaise: number;
  /** The money that goes back to the customer. */
  amountPaise: number;
  currency: string;
  status: RefundStatus;
  paymentId?: Types.ObjectId;
  /** The gateway's refund id, once sent. */
  gatewayRefundId?: string;
  /** The bank reference the customer can quote (UTR), or the reference typed by admin on Mark paid. */
  reference?: string;
  paidManually?: boolean;
  attempts: number;
  nextAttemptAt?: Date | null;
  lastError?: string;
  rejected?: { reason: string; at: Date; by: Types.ObjectId } | null;
  approvedAt?: Date;
  approvedBy?: Types.ObjectId;
  processingAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const refundSchema = new Schema<RefundRow>(
  {
    refundNo: { type: String, required: true },
    bookingId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    tripId: { type: Schema.Types.ObjectId, required: true },
    operatorId: { type: Schema.Types.ObjectId },
    pnr: { type: String, required: true },
    seatIds: { type: [String], required: true },
    cancelledBy: { type: String, enum: CANCELLED_BY, required: true },
    bearer: { type: String, enum: REFUND_BEARERS, required: true },
    reason: { type: String, required: true, maxlength: 500 },
    refundPercent: { type: Number, required: true, min: 0, max: 100 },
    farePaise: { type: Number, required: true, min: 0 },
    chargePaise: { type: Number, required: true, min: 0 },
    taxAndFeePaise: { type: Number, required: true, default: 0, min: 0 },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: 'INR' },
    status: { type: String, enum: REFUND_STATUSES, required: true },
    paymentId: { type: Schema.Types.ObjectId },
    gatewayRefundId: { type: String },
    reference: { type: String },
    paidManually: { type: Boolean },
    attempts: { type: Number, required: true, default: 0 },
    nextAttemptAt: { type: Date, default: null },
    lastError: { type: String },
    rejected: {
      type: { _id: false, reason: String, at: Date, by: Schema.Types.ObjectId },
      default: null,
    },
    approvedAt: { type: Date },
    approvedBy: { type: Schema.Types.ObjectId },
    processingAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId },
  },
  { collection: 'refunds', timestamps: true, versionKey: false },
);
refundSchema.index({ refundNo: 1 }, { unique: true });
refundSchema.index({ bookingId: 1, createdAt: -1 });
refundSchema.index({ status: 1, nextAttemptAt: 1 });
refundSchema.index({ status: 1, createdAt: -1 });
refundSchema.index({ customerId: 1, createdAt: -1 });

// ===== 2. THE MATHS (no database) =====

/** Percent of an amount, to the nearest paisa (half up). */
export function percentOf(paise: number, percent: number): number {
  return Math.floor((paise * Math.round(percent * 100) + 5_000) / 10_000);
}

/** The slab for this many hours before departure: the biggest "at least X hours" the time meets. None: 0 percent. */
export function refundPercentFor(policy: readonly PolicyStep[], hoursBefore: number): number {
  const steps = [...policy].sort((a, b) => b.hoursBefore - a.hoursBefore);
  return steps.find((step) => hoursBefore >= step.hoursBefore)?.refundPct ?? 0;
}

/**
 * Splits an amount over the seats in proportion to their fares, to the paisa, so the parts always
 * add up to the amount (the leftover paise go to the first seats). Used for the coupon discount,
 * the GST and the fee.
 */
export function shareOut(amountPaise: number, fares: readonly number[]): number[] {
  const total = fares.reduce((sum, fare) => sum + fare, 0);
  if (amountPaise <= 0 || total <= 0) return fares.map(() => 0);
  const parts = fares.map((fare) => Math.floor((amountPaise * fare) / total));
  let left = amountPaise - parts.reduce((sum, part) => sum + part, 0);
  for (let i = 0; left > 0 && i < parts.length; i++, left--) parts[i] = (parts[i] ?? 0) + 1;
  return parts;
}

export interface SeatMoney {
  seatId: string;
  /** The fare the customer paid for this seat, after its share of the coupon. */
  paidFarePaise: number;
  /** Its share of the GST and the convenience fee. */
  taxAndFeePaise: number;
}

/** What each seat of a booking cost, in the order of the passengers. */
export function seatMoney(
  booking: Pick<BookingRow, 'passengers' | 'discountPaise' | 'gstPaise' | 'convenienceFeePaise'>,
): SeatMoney[] {
  const fares = booking.passengers.map((p) => p.farePaise);
  const discount = shareOut(booking.discountPaise ?? 0, fares);
  const taxes = shareOut((booking.gstPaise ?? 0) + (booking.convenienceFeePaise ?? 0), fares);
  return booking.passengers.map((p, i) => ({
    seatId: p.seatId,
    paidFarePaise: Math.max(0, p.farePaise - (discount[i] ?? 0)),
    taxAndFeePaise: taxes[i] ?? 0,
  }));
}

export interface RefundSums {
  refundPercent: number;
  farePaise: number;
  chargePaise: number;
  taxAndFeePaise: number;
  amountPaise: number;
}

/**
 * The refund for some seats. The slab percent applies to the fare; the GST and the convenience fee
 * are not refunded (the demo's rule), except when everything comes back (`withTaxAndFee`, a trip
 * cancelled by the operator).
 */
export function refundFor(
  seats: readonly SeatMoney[],
  refundPercent: number,
  withTaxAndFee = false,
): RefundSums {
  const farePaise = seats.reduce((sum, seat) => sum + seat.paidFarePaise, 0);
  const fareBack = percentOf(farePaise, refundPercent);
  const taxAndFeePaise = withTaxAndFee
    ? seats.reduce((sum, seat) => sum + seat.taxAndFeePaise, 0)
    : 0;
  return {
    refundPercent,
    farePaise,
    chargePaise: farePaise - fareBack,
    taxAndFeePaise,
    amountPaise: fareBack + taxAndFeePaise,
  };
}

const REF_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** "RF-" and 7 letters or digits, without the easily mixed ones. */
export function newRefundNo(): string {
  let out = 'RF-';
  for (const byte of randomBytes(7)) out += REF_LETTERS[byte % REF_LETTERS.length];
  return out;
}

/** "Rs 1,250" or "Rs 1,250.50". */
export function rupeesText(paise: number): string {
  const rupees = paise / 100;
  return `Rs ${Number.isInteger(rupees) ? rupees.toLocaleString('en-IN') : rupees.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
}

export const REFUND_STATUS_LABELS: Readonly<Record<RefundStatus, string>> = {
  INITIATED: 'initiated',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
};

/** Why seats can no longer be cancelled in the app, once the trip is past "scheduled". */
export function appCancelClosed(tripStatus: string): string {
  return tripStatus === 'BOARDING'
    ? 'Boarding has started for this trip, so seats cannot be cancelled in the app.'
    : 'This trip has started, so seats cannot be cancelled in the app.';
}

// ===== 3. VIEWS =====

export interface CancelQuoteView {
  bookingId: string;
  pnr: string;
  departureAt: string | null;
  hoursBefore: number;
  refundPercent: number;
  policy: Array<{ hoursBefore: number; refundPercent: number }>;
  /** Every seat still booked, with what it cost. */
  seats: Array<{ seatId: string; name: string; farePaise: number }>;
  /** The seats asked about (all active seats when none were named). */
  selectedSeatIds: string[];
  farePaise: number;
  chargePaise: number;
  refundPaise: number;
  currency: string;
}

export interface RefundView {
  id: string;
  refundNo: string;
  bookingId: string;
  pnr: string;
  seatIds: string[];
  amountPaise: number;
  refundPercent: number;
  farePaise: number;
  chargePaise: number;
  taxAndFeePaise: number;
  currency: string;
  status: RefundStatus;
  rejected: boolean;
  rejectReason: string | null;
  reason: string;
  cancelledBy: CancelledBy;
  bearer: RefundBearer;
  reference: string | null;
  requestedAt: string;
  processingAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  expectedBy: string;
}

export interface CancelResultView {
  bookingId: string;
  status: BookingStatus;
  cancelledSeatIds: string[];
  activeSeatIds: string[];
  refund: RefundView | null;
}

type BookingDoc = BookingRow & {
  _id: Types.ObjectId;
  cancelledAt?: Date;
  cancellationReason?: string;
  passengers: Array<
    BookingRow['passengers'][number] & { cancelledAt?: Date; refundId?: Types.ObjectId }
  >;
};
export type RefundDoc = RefundRow & { _id: Types.ObjectId };

export function refundView(row: RefundDoc): RefundView {
  const requested = row.createdAt ?? new Date();
  return {
    id: row._id.toHexString(),
    refundNo: row.refundNo,
    bookingId: row.bookingId.toHexString(),
    pnr: row.pnr,
    seatIds: row.seatIds,
    amountPaise: row.amountPaise,
    refundPercent: row.refundPercent,
    farePaise: row.farePaise,
    chargePaise: row.chargePaise,
    taxAndFeePaise: row.taxAndFeePaise ?? 0,
    currency: row.currency,
    status: row.status,
    rejected: !!row.rejected,
    rejectReason: row.rejected?.reason ?? null,
    reason: row.reason,
    cancelledBy: row.cancelledBy,
    bearer: row.bearer,
    reference: row.reference ?? null,
    requestedAt: requested.toISOString(),
    processingAt: row.processingAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    failedAt: row.failedAt?.toISOString() ?? null,
    expectedBy: new Date(requested.getTime() + EXPECTED_DAYS * 24 * 3_600_000).toISOString(),
  };
}

// ===== 4. THE SERVICE =====

export interface CancelInput {
  seatIds?: string[] | undefined;
  reason: string;
  cancelledBy: CancelledBy;
  /** Admin override of the slab (0 to 100). */
  refundPercent?: number | undefined;
  proofFileIds?: string[] | undefined;
}

/** Booking statuses whose seats can still be cancelled. */
const CANCELLABLE: BookingStatus[] = ['CONFIRMED', 'PARTIALLY_CANCELLED'];

@Injectable()
export class RefundsCoreService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(REFUND_MODEL) private readonly refunds: Model<RefundRow>,
    private readonly seatLocks: SeatLocksService,
    private readonly outbox: OutboxService,
    private readonly changes: AuditedChangeRunner,
    private readonly proofFiles: ProofFilesService,
    private readonly transactions: TransactionRunner,
  ) {}

  private trips() {
    return this.connection.collection<{
      _id: Types.ObjectId;
      status: string;
      departureAt?: Date;
      operatorId?: Types.ObjectId;
    }>('trips');
  }

  /** The refund slabs the booking was sold under; a booking from before snapshots uses today's slabs. */
  private async policyOf(booking: BookingDoc): Promise<PolicyStep[]> {
    if (booking.cancellationPolicy && booking.cancellationPolicy.length > 0)
      return booking.cancellationPolicy;
    const slabs = await this.connection
      .collection<{ hoursBefore: number; refundPct: number; deletedAt?: Date | null }>(
        'refund_slabs',
      )
      .find({ $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] })
      .toArray();
    return slabs
      .map((s) => ({ hoursBefore: s.hoursBefore, refundPct: s.refundPct }))
      .sort((a, b) => b.hoursBefore - a.hoursBefore);
  }

  async ownBooking(actor: AuthenticatedUserActor, bookingIdText: string): Promise<BookingDoc> {
    if (!Types.ObjectId.isValid(bookingIdText))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    const row = await this.bookings
      .findOne({
        _id: new Types.ObjectId(bookingIdText),
        customerId: new Types.ObjectId(actor.userId),
      })
      .lean<BookingDoc>()
      .exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    return row;
  }

  async bookingById(bookingIdText: string): Promise<BookingDoc> {
    if (!Types.ObjectId.isValid(bookingIdText))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    const row = await this.bookings.findById(bookingIdText).lean<BookingDoc>().exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    return row;
  }

  /** The seats to cancel: the ones named (each must still be booked), or every booked seat. */
  private pickSeats(booking: BookingDoc, seatIds: readonly string[] | undefined): string[] {
    const active = booking.passengers.filter((p) => p.status !== 'CANCELLED').map((p) => p.seatId);
    if (!seatIds || seatIds.length === 0) return active;
    const unique = [...new Set(seatIds.map((s) => s.trim()))];
    const wrong = unique.filter((seat) => !active.includes(seat));
    if (wrong.length > 0) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `Seat ${wrong.join(', ')} is not booked on this ticket.`,
        { seats: wrong },
      );
    }
    return unique;
  }

  /** The quote the customer sees before cancelling (F.15). Nothing is changed. */
  async quote(
    booking: BookingDoc,
    seatIds: readonly string[] | undefined,
    now = new Date(),
    /** The operator cancelling: everything comes back (fare, GST and fee), whatever the slab. */
    full = false,
  ): Promise<CancelQuoteView> {
    const policy = await this.policyOf(booking);
    const departure =
      booking.departureAt ?? (await this.trips().findOne({ _id: booking.tripId }))?.departureAt;
    const hoursBefore = departure
      ? Math.max(0, (departure.getTime() - now.getTime()) / 3_600_000)
      : 0;
    const percent = full ? 100 : refundPercentFor(policy, hoursBefore);
    const money = seatMoney(booking);
    const active = booking.passengers.filter((p) => p.status !== 'CANCELLED');
    const selected = CANCELLABLE.includes(booking.status) ? this.pickSeats(booking, seatIds) : [];
    const sums = refundFor(
      money.filter((m) => selected.includes(m.seatId)),
      percent,
      full,
    );
    return {
      bookingId: booking._id.toHexString(),
      pnr: booking.pnr,
      departureAt: departure?.toISOString() ?? null,
      hoursBefore: Math.floor(hoursBefore),
      refundPercent: percent,
      policy: policy.map((step) => ({
        hoursBefore: step.hoursBefore,
        refundPercent: step.refundPct,
      })),
      seats: active.map((p) => ({
        seatId: p.seatId,
        name: p.name,
        farePaise: money.find((m) => m.seatId === p.seatId)?.paidFarePaise ?? 0,
      })),
      selectedSeatIds: selected,
      farePaise: sums.farePaise,
      chargePaise: sums.chargePaise,
      refundPaise: sums.amountPaise,
      currency: booking.currency,
    };
  }

  /**
   * Cancels seats of a booking in one transaction: the passengers are marked CANCELLED, the seats
   * are back on sale at once, the trip counts are recounted from the seats, a refund is recorded
   * (INITIATED, waiting for approval) when money comes back, and booking.cancelled is sent.
   */
  async assertAppCancelOpen(booking: BookingDoc): Promise<void> {
    const trip = await this.trips().findOne({ _id: booking.tripId });
    if (trip && trip.status !== 'SCHEDULED') {
      throw new ApiException('INVALID_STATE_TRANSITION', appCancelClosed(trip.status));
    }
  }

  async cancel(
    actor: AuthenticatedUserActor | null,
    client: ClientRequestInfo,
    bookingIdText: string,
    input: CancelInput,
    now = new Date(),
  ): Promise<CancelResultView> {
    const before = await this.bookingById(bookingIdText);
    if (!CANCELLABLE.includes(before.status)) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This booking can no longer be cancelled.',
      );
    }
    const trip = await this.trips().findOne({ _id: before.tripId });
    const departure = before.departureAt ?? trip?.departureAt;
    const tripCancelled = input.cancelledBy === 'TRIP_CANCELLED';
    // The operator cancelling one booking gives everything back, like a cancelled trip (owner decision)
    const fullRefund = tripCancelled || input.cancelledBy === 'OPERATOR';
    if (!tripCancelled) {
      if (!departure || departure <= now) {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          'The bus has already left, so this booking cannot be cancelled.',
        );
      }
      if (
        trip &&
        trip.status !== 'SCHEDULED' &&
        (input.cancelledBy === 'CUSTOMER' ||
          input.cancelledBy === 'PARTNER' ||
          input.cancelledBy === 'OPERATOR')
      ) {
        throw new ApiException('INVALID_STATE_TRANSITION', appCancelClosed(trip.status));
      }
    }
    const seats = this.pickSeats(before, input.seatIds);
    if (seats.length === 0)
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'Every seat of this booking is already cancelled.',
      );

    const policy = await this.policyOf(before);
    const hoursBefore = departure
      ? Math.max(0, (departure.getTime() - now.getTime()) / 3_600_000)
      : 0;
    const percent = fullRefund
      ? 100
      : (input.refundPercent ?? refundPercentFor(policy, hoursBefore));
    const sums = refundFor(
      seatMoney(before).filter((m) => seats.includes(m.seatId)),
      percent,
      fullRefund,
    );
    const payment = await this.connection
      .collection<{ _id: Types.ObjectId; amountPaise: number; refundedPaise?: number }>('payments')
      .findOne({ bookingId: before._id, status: 'SUCCESS' });
    // Never more than what is left of the payment
    const owed = await this.refundedSoFar(before._id);
    const amountPaise = payment
      ? Math.max(0, Math.min(sums.amountPaise, payment.amountPaise - owed))
      : 0;

    const allCancelled = before.passengers.every(
      (p) => p.status === 'CANCELLED' || seats.includes(p.seatId),
    );
    const reason = input.reason.trim();
    const isAdmin = input.cancelledBy === 'ADMIN';

    const apply = async (session: ClientSession): Promise<BookingDoc> => {
      let refundId: Types.ObjectId | undefined;
      const refundReason =
        input.cancelledBy === 'CUSTOMER'
          ? `Cancelled by customer: ${reason || (percent === 0 ? '0% refund policy applied' : 'Requested cancellation')}`
          : input.cancelledBy === 'PARTNER'
            ? `Cancelled by partner: ${reason}`
            : input.cancelledBy === 'OPERATOR'
              ? `Cancelled by operator: ${reason}`
              : reason;

      if (amountPaise > 0) {
        const [refund] = await this.refunds.create(
          [
            {
              refundNo: newRefundNo(),
              bookingId: before._id,
              customerId: before.customerId,
              tripId: before.tripId,
              ...(before.operatorId ? { operatorId: before.operatorId } : {}),
              pnr: before.pnr,
              seatIds: seats,
              cancelledBy: input.cancelledBy,
              bearer: isAdmin ? 'PLATFORM' : 'OPERATOR',
              reason: refundReason,
              refundPercent: percent,
              farePaise: sums.farePaise,
              chargePaise: sums.chargePaise,
              taxAndFeePaise: sums.taxAndFeePaise,
              amountPaise,
              currency: before.currency,
              status: 'INITIATED',
              ...(payment ? { paymentId: payment._id } : {}),
              attempts: 0,
              ...(actor ? { createdBy: new Types.ObjectId(actor.userId) } : {}),
            },
          ],
          { session },
        );
        refundId = refund?._id;
      }
      if (refundId && input.proofFileIds && input.proofFileIds.length > 0) {
        await this.proofFiles.attach(
          input.proofFileIds,
          {
            type: 'booking-cancel',
            id: refundId,
            ...(before.operatorId ? { operatorId: before.operatorId } : {}),
          },
          session,
        );
      }
      const passengers = before.passengers.map((p) =>
        seats.includes(p.seatId)
          ? {
              ...p,
              status: 'CANCELLED' as const,
              cancelledAt: now,
              ...(refundId ? { refundId } : {}),
            }
          : p,
      );
      const status: BookingStatus = !allCancelled
        ? 'PARTIALLY_CANCELLED'
        : amountPaise > 0
          ? 'REFUND_PENDING'
          : await this.closedStatus(before._id, session);
      // Only the version we read is changed: two cancels at the same moment cannot both pass
      const result = await this.bookings.updateOne(
        { _id: before._id, status: before.status, updatedAt: before.updatedAt },
        {
          $set: {
            passengers,
            status,
            ...(allCancelled ? { cancelledAt: now, cancellationReason: reason } : {}),
          },
        },
        { session },
      );
      if (result.modifiedCount !== 1) {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          'This booking was just changed. Please open it again.',
        );
      }
      // The seats are back on sale at once
      await this.connection.collection('seat_inventory').updateMany(
        {
          tripId: before.tripId,
          seatNumber: { $in: seats },
          status: 'BOOKED',
          bookingId: before._id,
        },
        {
          $set: { status: 'AVAILABLE', updatedAt: now },
          $unset: { bookingId: '', lock: '' },
          $inc: { version: 1 },
        },
        { session },
      );
      await this.seatLocks.recount(before.tripId, session);

      const words = await confirmationPayload(this.connection, before);
      await this.outbox.record(
        {
          type: 'booking.cancelled',
          aggregateType: 'booking',
          aggregateId: before._id.toHexString(),
          payload: {
            ...words,
            seatsText: seats.join(', '),
            cancelledSeatIds: seats,
            allCancelled,
            cancelledBy: input.cancelledBy,
            // The partner tells its own travellers (C37); the router skips them for a cancelled trip
            ...(before.partnerId || before.channel === 'PARTNER_API' ? { partnerBooking: true } : {}),
            reason,
            refundAmountText: rupeesText(amountPaise),
            ...(refundId ? { refundId: refundId.toHexString() } : {}),
          },
        },
        session,
      );
      if (refundId) await this.recordRefundEvent(refundId, session);
      const after = await this.bookings
        .findById(before._id, null, { session })
        .lean<BookingDoc>()
        .exec();
      if (!after) throw new Error('The booking disappeared during cancellation');
      return after;
    };
    // A person cancelling is audited here; the worker cancelling for a cancelled trip is covered by the trip's own audit entry
    const saved = actor
      ? await this.changes.run<BookingDoc>({
          actor,
          client,
          action:
            input.cancelledBy === 'OPERATOR'
              ? 'booking.operator-cancelled'
              : allCancelled
                ? 'booking.cancelled'
                : 'booking.seats-cancelled',
          entityType: 'booking',
          before: {
            status: before.status,
            activeSeats: before.passengers
              .filter((p) => p.status !== 'CANCELLED')
              .map((p) => p.seatId),
          },
          reason,
          apply,
          describe: (record) => ({
            status: record.status,
            cancelledSeats: seats,
            refundPaise: amountPaise,
            refundPercent: percent,
            cancelledBy: input.cancelledBy,
            bearer: isAdmin ? 'PLATFORM' : 'OPERATOR',
          }),
          operatorIdOf: (record) => record.operatorId,
        })
      : await this.transactions.run(apply);

    const refund =
      amountPaise > 0
        ? await this.refunds
            .findOne({ bookingId: before._id })
            .sort({ createdAt: -1 })
            .lean<RefundDoc>()
            .exec()
        : null;
    return {
      bookingId: saved._id.toHexString(),
      status: saved.status,
      cancelledSeatIds: saved.passengers
        .filter((p) => p.status === 'CANCELLED')
        .map((p) => p.seatId),
      activeSeatIds: saved.passengers.filter((p) => p.status !== 'CANCELLED').map((p) => p.seatId),
      refund: refund ? refundView(refund) : null,
    };
  }

  /** Money already promised back for this booking (rejected refunds do not count). */
  private async refundedSoFar(bookingId: Types.ObjectId): Promise<number> {
    const rows = await this.refunds.find({ bookingId, rejected: null }).lean<RefundDoc[]>().exec();
    return rows.reduce((sum, row) => sum + row.amountPaise, 0);
  }

  /**
   * The status of a booking whose seats are all cancelled, from its refunds: one still open is
   * REFUND_PENDING, all paid is REFUNDED, none (or all rejected) is CANCELLED.
   */
  private async closedStatus(
    bookingId: Types.ObjectId,
    session?: ClientSession,
  ): Promise<BookingStatus> {
    const rows = await this.refunds
      .find({ bookingId }, null, session ? { session } : {})
      .lean<RefundDoc[]>()
      .exec();
    const live = rows.filter((row) => !row.rejected);
    if (live.some((row) => row.status !== 'COMPLETED')) return 'REFUND_PENDING';
    if (live.length > 0 && live.some((row) => row.amountPaise > 0)) return 'REFUNDED';
    return 'CANCELLED';
  }

  /** After a refund changes: a fully cancelled booking follows its refunds. A partly cancelled one keeps its status. */
  async settleBooking(bookingId: Types.ObjectId, session?: ClientSession): Promise<void> {
    const booking = await this.bookings
      .findById(bookingId, null, session ? { session } : {})
      .lean<BookingDoc>()
      .exec();
    if (!booking || !['CANCELLED', 'REFUND_PENDING', 'REFUNDED'].includes(booking.status)) return;
    const status = await this.closedStatus(bookingId, session);
    if (status !== booking.status) {
      await this.bookings.updateOne(
        { _id: bookingId, status: booking.status },
        { $set: { status } },
        session ? { session } : {},
      );
    }
  }

  /** `refund.updated` for the router: the customer notice, the live update and, when paid, the message. */
  async recordRefundEvent(refundId: Types.ObjectId, session: ClientSession): Promise<void> {
    const refund = await this.refunds
      .findById(refundId, null, { session })
      .lean<RefundDoc>()
      .exec();
    if (!refund) return;
    const booking = await this.bookings
      .findById(refund.bookingId, null, { session })
      .lean<BookingDoc>()
      .exec();
    const words = booking ? await confirmationPayload(this.connection, booking) : {};
    await this.outbox.record(
      {
        type: 'refund.updated',
        aggregateType: 'refund',
        aggregateId: refund._id.toHexString(),
        payload: {
          ...words,
          refundId: refund._id.toHexString(),
          refundNo: refund.refundNo,
          bookingId: refund.bookingId.toHexString(),
          customerId: refund.customerId.toHexString(),
          status: refund.status,
          statusLabel: refund.rejected ? 'rejected' : REFUND_STATUS_LABELS[refund.status],
          amountText: rupeesText(refund.amountPaise),
          refundAmountText: rupeesText(refund.amountPaise),
          seatsText: refund.seatIds.join(', '),
          reference: refund.reference ?? '',
          ...(refund.rejected ? { reason: refund.rejected.reason } : {}),
        },
      },
      session,
    );
  }

  async refundsOfBooking(bookingId: Types.ObjectId): Promise<RefundView[]> {
    const rows = await this.refunds
      .find({ bookingId })
      .sort({ createdAt: -1 })
      .lean<RefundDoc[]>()
      .exec();
    return rows.map(refundView);
  }
}

/** The customer screens: Cancel booking and Refund status (F.15, F.16). */
@Injectable()
export class RefundsCustomerService {
  constructor(private readonly core: RefundsCoreService) {}

  async quote(
    actor: AuthenticatedUserActor,
    bookingId: string,
    seatIds: string[] | undefined,
  ): Promise<CancelQuoteView> {
    const booking = await this.core.ownBooking(actor, bookingId);
    if (!CANCELLABLE.includes(booking.status)) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This booking can no longer be cancelled.',
      );
    }
    // No refund is offered for a cancellation that would then be refused
    await this.core.assertAppCancelOpen(booking);
    return this.core.quote(booking, seatIds);
  }

  async cancel(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    bookingId: string,
    input: { seatIds: string[]; reason: string },
  ): Promise<CancelResultView> {
    if (actor.userType !== 'CUSTOMER')
      throw new ApiException('PERMISSION_DENIED', 'Only the customer can cancel here.');
    await this.core.ownBooking(actor, bookingId);
    return this.core.cancel(actor, client, bookingId, {
      seatIds: input.seatIds,
      reason: input.reason,
      cancelledBy: 'CUSTOMER',
    });
  }

  async refunds(actor: AuthenticatedUserActor, bookingId: string): Promise<RefundView[]> {
    const booking = await this.core.ownBooking(actor, bookingId);
    return this.core.refundsOfBooking(booking._id);
  }
}
