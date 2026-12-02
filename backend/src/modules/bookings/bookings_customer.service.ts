import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { CouponsService } from '../coupons/coupons.service';
import { CommissionService, shownSeatFare } from '../commissions/commission_admin_manage.service';
import { computeFare, DEFAULT_FEE_RATES, type FeeRates } from './booking_pricing';
import { overTripIds } from '../trips/trip_over';

/*
 * A booking for held seats (documentation/state-machines.md section 3). The customer sends the hold
 * and the passengers; the server reads the seat prices itself, so the amount can never be set by
 * the app. The booking waits in PAYMENT_PENDING for the payment (next step); the seats stay held
 * until the hold runs out.
 */

export const BOOKING_MODEL = 'Booking';
export const BOOKING_STATUSES = [
  'INITIATED',
  'SEAT_LOCKED',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'FAILED',
  'EXPIRED',
  'PARTIALLY_CANCELLED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
  'COMPLETED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface BookingPassenger {
  seatId: string;
  name: string;
  age: number;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  farePaise: number;
  /** Each seat is cancelled on its own, so a booking can be partly cancelled. */
  status: 'ACTIVE' | 'CANCELLED';
  /** When this passenger was cancelled (contract C18). */
  cancelledAt?: Date;
  /** The refund made for this passenger's seat, when money came back. */
  refundId?: Types.ObjectId;
}

/** One step of the cancellation policy: cancelling at least this many hours before departure refunds this percent. */
export interface PolicyStep {
  hoursBefore: number;
  refundPct: number;
}

/** Where a booking came from (database-architecture.md section 5). Missing on older rows: the app. */
export const BOOKING_CHANNELS = ['MOBILE_APP', 'WEBSITE', 'PARTNER_API'] as const;
export type BookingChannel = (typeof BOOKING_CHANNELS)[number];

export interface BookingRow {
  /** The buyer: the customer, or for a partner booking the partner (same value as partnerId). */
  customerId: Types.ObjectId;
  /** Set for bookings made through the partner API. */
  partnerId?: Types.ObjectId;
  channel?: BookingChannel;
  tripId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  lockId: string;
  status: BookingStatus;
  pnr: string;
  passengers: BookingPassenger[];
  contact: { mobile: string; email: string };
  gst?: { gstin: string; company: string };
  boardingPointId?: string;
  droppingPointId?: string;
  couponCode?: string;
  /** What the customer pays for the seats: the operator's fares plus the commission below. */
  baseFarePaise: number;
  /** Abra's commission inside the base fare, and the rule it came from (settlements take it off). */
  commissionPaise?: number;
  commissionRule?: { ruleId: string; version: number | null; mode: string; value: number };
  gstPaise: number;
  convenienceFeePaise: number;
  discountPaise: number;
  amountPaise: number;
  currency: string;
  holdExpiresAt: Date;
  /** Copied from the trip, so the lists can sort and filter without looking the trip up. */
  departureAt?: Date;
  /** The refund slabs as they were when the customer booked: a later change never touches this booking. */
  cancellationPolicy?: PolicyStep[];
  /** Set when every seat is cancelled (refunds module, contract C9). */
  cancelledAt?: Date;
  cancellationReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const passengerSchema = new Schema<BookingPassenger>(
  {
    seatId: { type: String, required: true },
    name: { type: String, required: true },
    age: { type: Number, required: true },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'], required: true },
    farePaise: { type: Number, required: true },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], required: true, default: 'ACTIVE' },
    cancelledAt: { type: Date },
    refundId: { type: Schema.Types.ObjectId },
  },
  { _id: false },
);

/** `bookings`: one row per booking. One booking per hold (unique lockId) makes creating it idempotent. */
export const bookingSchema = new Schema<BookingRow>(
  {
    customerId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId },
    channel: { type: String, enum: BOOKING_CHANNELS },
    tripId: { type: Schema.Types.ObjectId, required: true },
    operatorId: { type: Schema.Types.ObjectId },
    lockId: { type: String, required: true },
    status: { type: String, enum: BOOKING_STATUSES, required: true },
    pnr: { type: String, required: true },
    passengers: { type: [passengerSchema], required: true },
    contact: { mobile: { type: String, required: true }, email: { type: String, required: true } },
    gst: { gstin: { type: String }, company: { type: String } },
    boardingPointId: { type: String },
    droppingPointId: { type: String },
    couponCode: { type: String },
    baseFarePaise: { type: Number, required: true },
    commissionPaise: { type: Number, default: 0 },
    commissionRule: { type: Schema.Types.Mixed },
    gstPaise: { type: Number, required: true, default: 0 },
    convenienceFeePaise: { type: Number, required: true, default: 0 },
    discountPaise: { type: Number, required: true, default: 0 },
    amountPaise: { type: Number, required: true },
    currency: { type: String, required: true, default: 'INR' },
    holdExpiresAt: { type: Date, required: true },
    departureAt: { type: Date },
    cancellationPolicy: {
      type: [{ _id: false, hoursBefore: { type: Number, required: true }, refundPct: { type: Number, required: true } }],
      default: [],
    },
    cancelledAt: { type: Date },
    cancellationReason: { type: String, maxlength: 500 },
  },
  { collection: 'bookings', timestamps: true, versionKey: false },
);
bookingSchema.index({ lockId: 1 }, { unique: true });
bookingSchema.index({ pnr: 1 }, { unique: true });
bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ customerId: 1, status: 1, departureAt: 1 });
bookingSchema.index({ tripId: 1, status: 1 });
bookingSchema.index({ partnerId: 1, createdAt: -1 }, { partialFilterExpression: { partnerId: { $exists: true } } });

export interface CreateBookingInput {
  lockId: string;
  passengers: Array<{ seatId: string; name: string; age: number; gender: 'MALE' | 'FEMALE' | 'OTHER' }>;
  contact: { mobile: string; email: string };
  gst?: { gstin: string; company: string } | undefined;
  couponCode?: string | undefined;
  expectedAmountPaise?: number | undefined;
}

export interface BookingListItem {
  bookingId: string;
  pnr: string;
  status: BookingStatus;
  tripId: string;
  originName: string;
  destinationName: string;
  operatorName: string;
  departureAt: string;
  seatIds: string[];
  amountPaise: number;
  currency: string;
}

export interface BookingView {
  bookingId: string;
  pnr: string;
  status: BookingStatus;
  tripId: string;
  seatIds: string[];
  baseFarePaise: number;
  gstPaise: number;
  convenienceFeePaise: number;
  discountPaise: number;
  amountPaise: number;
  currency: string;
  holdExpiresAt: string;
}

interface LockGroupRow {
  lockId: string;
  tripId: Types.ObjectId;
  holderId: Types.ObjectId;
  seatNumbers: string[];
  boardingPointId?: string;
  droppingPointId?: string;
  status: string;
  expiresAt: Date;
}

interface SeatRow {
  seatNumber: string;
  status: string;
  pricePaise: number;
  operatorId?: Types.ObjectId;
  lock?: { lockId: string; holderId: Types.ObjectId; expiresAt: Date } | null;
}

const PNR_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** "ABR" and 7 letters or digits, without the easily mixed ones (0 O 1 I). */
export function newPnr(): string {
  const bytes = randomBytes(7);
  let out = 'ABR';
  for (const byte of bytes) out += PNR_LETTERS[byte % PNR_LETTERS.length];
  return out;
}

@Injectable()
export class BookingsCustomerService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    private readonly transactions: TransactionRunner,
    private readonly coupons: CouponsService,
    private readonly commission: CommissionService,
  ) {}

  /** The GST and the fee a booking is charged: the saved Payout and fees settings, or the standard ones before they exist. */
  async feeRates(): Promise<FeeRates> {
    const saved = await this.commission.feeRates();
    return saved ? { gstPercent: saved.gstPct, convenienceFeePaise: saved.convenienceFeePaise } : DEFAULT_FEE_RATES;
  }

  private view(row: BookingRow & { _id: Types.ObjectId }): BookingView {
    return {
      bookingId: row._id.toHexString(),
      pnr: row.pnr,
      status: row.status,
      tripId: row.tripId.toHexString(),
      seatIds: row.passengers.map((p) => p.seatId),
      baseFarePaise: row.baseFarePaise,
      gstPaise: row.gstPaise ?? 0,
      convenienceFeePaise: row.convenienceFeePaise ?? 0,
      discountPaise: row.discountPaise,
      amountPaise: row.amountPaise,
      currency: row.currency,
      holdExpiresAt: row.holdExpiresAt.toISOString(),
    };
  }

  async create(actor: AuthenticatedUserActor, input: CreateBookingInput): Promise<BookingView> {
    if (actor.userType !== 'CUSTOMER') {
      throw new ApiException('PERMISSION_DENIED', 'Only a customer account can book seats.');
    }
    return this.createFor({ buyerId: new Types.ObjectId(actor.userId), channel: 'MOBILE_APP' }, input);
  }

  /**
   * The one way a booking is made, for a customer or a partner (seat-locking.md section 7). A
   * partner booking keeps the partner as the buyer (customerId = partnerId, plus partnerId and
   * channel PARTNER_API), so every list, refund and report that follows the buyer keeps working.
   * Coupons are for customers only.
   */
  async createFor(
    buyer: { buyerId: Types.ObjectId; channel: BookingChannel; partnerId?: Types.ObjectId },
    input: CreateBookingInput,
  ): Promise<BookingView> {
    const customerId = buyer.buyerId;
    if (buyer.partnerId && input.couponCode) {
      throw new ApiException('COUPON_INVALID', 'Coupons cannot be used on partner bookings.');
    }

    // The same hold gives the same booking, so a repeated tap or a retry never books twice
    const earlier = await this.bookings.findOne({ lockId: input.lockId, customerId }).lean<BookingRow & { _id: Types.ObjectId }>().exec();
    if (earlier) return this.view(earlier);

    const group = await this.connection
      .collection<LockGroupRow>('seat_lock_groups')
      .findOne({ lockId: input.lockId, holderId: customerId });
    if (!group) throw new ApiException('RESOURCE_NOT_FOUND', 'Seat hold not found.');
    if (group.status !== 'ACTIVE' || group.expiresAt <= new Date()) {
      throw new ApiException('SEAT_LOCK_EXPIRED', 'Your seat hold ran out. Please choose your seats again.');
    }

    // One passenger for each held seat, no more and no fewer
    const seatIds = input.passengers.map((p) => p.seatId);
    const held = [...group.seatNumbers].sort();
    if (new Set(seatIds).size !== seatIds.length || [...seatIds].sort().join('|') !== held.join('|')) {
      throw new ApiException('VALIDATION_FAILED', 'Give one passenger for each held seat.', { seats: held });
    }

    // The prices come from the seats the customer still holds
    const seatRows = await this.connection
      .collection<SeatRow>('seat_inventory')
      .find({ tripId: group.tripId, 'lock.lockId': group.lockId })
      .toArray();
    const priceOf = new Map(seatRows.map((row) => [row.seatNumber, row.pricePaise]));
    if (held.some((seat) => !priceOf.has(seat))) {
      throw new ApiException('SEAT_LOCK_EXPIRED', 'Your seat hold ran out. Please choose your seats again.');
    }
    const trip = await this.connection
      .collection<{ departureAt?: Date; operatorId?: Types.ObjectId; routeId?: Types.ObjectId; bus?: { busTypeKey?: string } }>('trips')
      .findOne({ _id: group.tripId }, { projection: { departureAt: 1, operatorId: 1, routeId: 1, 'bus.busTypeKey': 1 } });
    // Each seat costs the operator's fare plus Abra's commission, the same figure the seat map shows
    const rate = await this.commission.seatRate({
      operatorId: trip?.operatorId?.toHexString(),
      routeId: trip?.routeId?.toHexString(),
      busTypeKey: trip?.bus?.busTypeKey,
    });
    const shown = new Map(held.map((seat) => [seat, shownSeatFare(rate, priceOf.get(seat) ?? 0)]));
    const passengers: BookingPassenger[] = input.passengers.map((p) => ({
      seatId: p.seatId,
      name: p.name,
      age: p.age,
      gender: p.gender,
      farePaise: shown.get(p.seatId)?.farePaise ?? 0,
      status: 'ACTIVE' as const,
    }));
    const baseFarePaise = passengers.reduce((sum, p) => sum + p.farePaise, 0);
    const commissionPaise = [...shown.values()].reduce((sum, seat) => sum + seat.commissionPaise, 0);
    // The discount is worked out here from the coupon, never taken from the app
    let discountPaise = 0;
    if (input.couponCode) {
      const check = await this.coupons.check(customerId, group.tripId.toHexString(), input.couponCode, baseFarePaise);
      if (!check.valid) throw new ApiException('COUPON_INVALID', check.reason ?? 'This code is not valid.');
      discountPaise = check.discountPaise;
    }
    const fare = computeFare(baseFarePaise, discountPaise, await this.feeRates());
    const amountPaise = fare.amountPaise;
    if (input.expectedAmountPaise !== undefined && input.expectedAmountPaise !== amountPaise) {
      throw new ApiException('PAYMENT_AMOUNT_MISMATCH', 'The price changed. Please check the new amount.', {
        amountPaise,
      });
    }

    const operatorId = seatRows.find((row) => row.operatorId)?.operatorId;
    const cancellationPolicy = await this.currentPolicy();
    let created: BookingRow & { _id: Types.ObjectId };
    try {
      created = await this.transactions.run(async (session) => {
        const [row] = await this.bookings.create(
          [
            {
              customerId,
              ...(buyer.partnerId ? { partnerId: buyer.partnerId } : {}),
              channel: buyer.channel,
              tripId: group.tripId,
              ...(operatorId ? { operatorId } : {}),
              lockId: group.lockId,
              status: 'PAYMENT_PENDING',
              pnr: newPnr(),
              passengers,
              contact: input.contact,
              ...(input.gst ? { gst: input.gst } : {}),
              ...(group.boardingPointId ? { boardingPointId: group.boardingPointId } : {}),
              ...(group.droppingPointId ? { droppingPointId: group.droppingPointId } : {}),
              ...(input.couponCode ? { couponCode: input.couponCode } : {}),
              baseFarePaise,
              commissionPaise,
              ...(rate ? { commissionRule: { ruleId: rate.ruleId, version: rate.version, mode: rate.mode, value: rate.value } } : {}),
              gstPaise: fare.gstPaise,
              convenienceFeePaise: fare.convenienceFeePaise,
              discountPaise: fare.discountPaise,
              amountPaise,
              currency: 'INR',
              holdExpiresAt: group.expiresAt,
              ...(trip?.departureAt ? { departureAt: trip.departureAt } : {}),
              cancellationPolicy,
            },
          ],
          { session },
        );
        if (!row) throw new Error('The booking could not be saved');
        if (input.couponCode) await this.coupons.reserve(customerId, row._id, input.couponCode, session);
        return row.toObject() as BookingRow & { _id: Types.ObjectId };
      });
    } catch (error) {
      // The same hold booked by two requests at the same moment: the one that lost gets the
      // booking the other made (one booking per hold, unique lockId)
      const made = await this.bookings.findOne({ lockId: group.lockId, customerId }).lean<BookingRow & { _id: Types.ObjectId }>().exec();
      if (made) return this.view(made);
      throw error;
    }
    return this.view(created);
  }

  /** The refund slabs that apply today, biggest hours first. Removed slabs do not count. */
  async currentPolicy(): Promise<PolicyStep[]> {
    const slabs = await this.connection
      .collection<{ hoursBefore: number; refundPct: number; deletedAt?: Date | null }>('refund_slabs')
      .find({ $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] })
      .toArray();
    return slabs
      .map((slab) => ({ hoursBefore: slab.hoursBefore, refundPct: slab.refundPct }))
      .sort((a, b) => b.hoursBefore - a.hoursBefore);
  }

  /** The policy as windows for the app: at least X hours before gives Y percent; the last window runs to departure. */
  async policyWindows(): Promise<Array<{ fromHoursBefore: number | null; toHoursBefore: number; refundPercent: number }>> {
    const steps = await this.currentPolicy();
    return steps.map((step, index) => ({
      fromHoursBefore: index === 0 ? null : (steps[index - 1]?.hoursBefore ?? null),
      toHoursBefore: step.hoursBefore,
      refundPercent: step.refundPct,
    }));
  }

  /** My bookings, newest trips first. A booking still waiting for payment is not a trip yet. */
  async list(
    actor: AuthenticatedUserActor,
    query: { bucket: 'upcoming' | 'completed' | 'cancelled'; page: number; pageSize: number },
  ): Promise<{ items: BookingListItem[]; page: number; pageSize: number; total: number }> {
    const customerId = new Types.ObjectId(actor.userId);
    const now = new Date();
    const travelling = { $in: ['CONFIRMED' as const, 'PARTIALLY_CANCELLED' as const] };
    const over =
      query.bucket === 'cancelled'
        ? []
        : await overTripIds(
            this.connection,
            (await this.bookings.distinct('tripId', { customerId, status: travelling })) as Types.ObjectId[],
            now,
          );
    const filter: Record<string, unknown> =
      query.bucket === 'upcoming'
        ? { status: travelling, tripId: { $nin: over } }
        : query.bucket === 'completed'
          ? { $or: [{ status: 'COMPLETED' }, { status: travelling, tripId: { $in: over } }] }
          : { status: { $in: ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'] } };
    const where = { customerId, ...filter };
    const total = await this.bookings.countDocuments(where);
    const rows = await this.bookings
      .find(where)
      .sort(query.bucket === 'upcoming' ? { departureAt: 1 } : { departureAt: -1 })
      .skip((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .lean<Array<BookingRow & { _id: Types.ObjectId }>>()
      .exec();
    const tripIds = [...new Set(rows.map((r) => r.tripId.toHexString()))].map((id) => new Types.ObjectId(id));
    const trips = await this.connection
      .collection<{ _id: Types.ObjectId; originCityId?: Types.ObjectId; destinationCityId?: Types.ObjectId; operatorId?: Types.ObjectId }>('trips')
      .find({ _id: { $in: tripIds } })
      .toArray();
    const cityIds = trips.flatMap((t) => [t.originCityId, t.destinationCityId]).filter((id): id is Types.ObjectId => !!id);
    const cities = await this.connection
      .collection<{ _id: Types.ObjectId; name: string }>('cities')
      .find({ _id: { $in: cityIds } })
      .toArray();
    const operatorIds = trips.map((t) => t.operatorId).filter((id): id is Types.ObjectId => !!id);
    const operators = await this.connection
      .collection<{ _id: Types.ObjectId; displayName?: string; companyName?: string }>('operators')
      .find({ _id: { $in: operatorIds } })
      .toArray();
    const cityName = (id?: Types.ObjectId) => cities.find((c) => id && c._id.equals(id))?.name ?? '';
    const items = rows.map((row): BookingListItem => {
      const trip = trips.find((t) => t._id.equals(row.tripId));
      const operator = operators.find((o) => trip?.operatorId && o._id.equals(trip.operatorId));
      return {
        bookingId: row._id.toHexString(),
        pnr: row.pnr,
        status: row.status,
        tripId: row.tripId.toHexString(),
        originName: cityName(trip?.originCityId),
        destinationName: cityName(trip?.destinationCityId),
        operatorName: operator?.displayName ?? operator?.companyName ?? '',
        departureAt: (row.departureAt ?? row.createdAt ?? now).toISOString(),
        seatIds: row.passengers.filter((p) => p.status !== 'CANCELLED').map((p) => p.seatId),
        amountPaise: row.amountPaise,
        currency: row.currency,
      };
    });
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async read(actor: AuthenticatedUserActor, bookingId: string): Promise<BookingView> {
    if (!Types.ObjectId.isValid(bookingId)) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    const row = await this.bookings
      .findOne({ _id: new Types.ObjectId(bookingId), customerId: new Types.ObjectId(actor.userId) })
      .lean<BookingRow & { _id: Types.ObjectId }>()
      .exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    return this.view(row);
  }
}
