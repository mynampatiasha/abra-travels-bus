import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  BOOKING_MODEL,
  type BookingRow,
  type BookingStatus,
} from '../bookings/bookings_customer.service';
import { type TicketView, TicketsCustomerService } from '../tickets/tickets_customer.service';
import {
  REFUND_MODEL,
  type RefundDoc,
  type RefundRow,
  type RefundView,
  refundView,
  seatMoney,
} from './refunds_customer.service';
import { type EndingTrip, isTripOver, overTripIds } from '../trips/trip_over';

/*
 * My Trips (plan F.13, F.14): the Upcoming, Completed and Cancelled tabs and one booking with its
 * ticket, the fare of each seat, the cancelled seats and the refunds. The tabs follow the demo:
 * a booking with some seats cancelled is upcoming (or completed) and also shows under Cancelled.
 */

export const MY_TRIP_TABS = ['upcoming', 'completed', 'cancelled'] as const;
export type MyTripTab = (typeof MY_TRIP_TABS)[number];

export interface MyTripView {
  bookingId: string;
  status: BookingStatus;
  bookedAt: string;
  ticket: TicketView;
  /** What each seat cost after its share of the coupon (GST and fee not included). */
  seatFares: Array<{ seatId: string; farePaise: number }>;
  cancelledSeatIds: string[];
  refunds: RefundView[];
  /** The customer may still cancel seats (before departure, trip on sale). */
  canCancel: boolean;
  tripStatus: string;
  /** The journey has ended (arrived, cancelled, or long past its arrival time). */
  tripOver: boolean;
}

type BookingDoc = BookingRow & { _id: Types.ObjectId };

const PAID: BookingStatus[] = [
  'CONFIRMED',
  'PARTIALLY_CANCELLED',
  'COMPLETED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
];

@Injectable()
export class MyTripsCustomerService {
  constructor(
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(REFUND_MODEL) private readonly refunds: Model<RefundRow>,
    private readonly tickets: TicketsCustomerService,
  ) {}

  private async filterOf(
    tab: MyTripTab,
    customerId: Types.ObjectId,
    now: Date,
  ): Promise<Record<string, unknown>> {
    if (tab !== 'cancelled') {
      const travelling = { $in: ['CONFIRMED' as const, 'PARTIALLY_CANCELLED' as const] };
      const ids = await this.bookings.distinct('tripId', { customerId, status: travelling });
      const over = await overTripIds(this.bookings.db, ids as Types.ObjectId[], now);
      if (tab === 'upcoming') return { status: travelling, tripId: { $nin: over } };
      return { $or: [{ status: 'COMPLETED' }, { status: travelling, tripId: { $in: over } }] };
    }
    return {
      $or: [
        { status: { $in: ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'] } },
        { 'passengers.status': 'CANCELLED', status: { $in: PAID } },
      ],
    };
  }

  async list(
    actor: AuthenticatedUserActor,
    query: { tab: MyTripTab; page: number; pageSize: number },
    now = new Date(),
  ): Promise<{ items: MyTripView[]; page: number; pageSize: number; total: number }> {
    const customerId = new Types.ObjectId(actor.userId);
    const where = { customerId, ...(await this.filterOf(query.tab, customerId, now)) };
    const total = await this.bookings.countDocuments(where);
    const rows = await this.bookings
      .find(where)
      .sort(query.tab === 'upcoming' ? { departureAt: 1, _id: 1 } : { departureAt: -1, _id: -1 })
      .skip((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .lean<BookingDoc[]>()
      .exec();
    const items: MyTripView[] = [];
    for (const row of rows) items.push(await this.viewOf(row, now));
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async read(
    actor: AuthenticatedUserActor,
    bookingIdText: string,
    now = new Date(),
  ): Promise<MyTripView> {
    if (!Types.ObjectId.isValid(bookingIdText))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    const row = await this.bookings
      .findOne({
        _id: new Types.ObjectId(bookingIdText),
        customerId: new Types.ObjectId(actor.userId),
        status: { $in: PAID },
      })
      .lean<BookingDoc>()
      .exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    return this.viewOf(row, now);
  }

  private async viewOf(row: BookingDoc, now: Date): Promise<MyTripView> {
    const ticket = await this.tickets.viewOf(row, true);
    const refunds = await this.refunds
      .find({ bookingId: row._id })
      .sort({ createdAt: -1 })
      .lean<RefundDoc[]>()
      .exec();
    const tripStatus = await this.bookings.db
      .collection<EndingTrip>('trips')
      .findOne(
        { _id: row.tripId },
        { projection: { status: 1, departureAt: 1, arrivalAt: 1, delayMinutes: 1 } },
      );
    const departure = new Date(ticket.departureAt);
    return {
      bookingId: row._id.toHexString(),
      status: row.status,
      bookedAt: (row.createdAt ?? now).toISOString(),
      ticket,
      seatFares: seatMoney(row).map((seat) => ({
        seatId: seat.seatId,
        farePaise: seat.paidFarePaise,
      })),
      cancelledSeatIds: row.passengers.filter((p) => p.status === 'CANCELLED').map((p) => p.seatId),
      refunds: refunds.map(refundView),
      canCancel:
        ['CONFIRMED', 'PARTIALLY_CANCELLED'].includes(row.status) &&
        departure > now &&
        tripStatus?.status === 'SCHEDULED',
      tripStatus: tripStatus?.status ?? '',
      tripOver: !tripStatus || isTripOver(tripStatus, now),
    };
  }
}
