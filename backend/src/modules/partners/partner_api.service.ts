import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { type PartnerClientContext } from '../api-clients/api_clients_core.service';
import { confirmationPayload } from '../bookings/booking_confirmation';
import {
  type BookingRow,
  BookingsCustomerService,
  type BookingView,
  type CreateBookingInput,
} from '../bookings/bookings_customer.service';
import {
  SeatLocksService,
  type SeatLockView,
  type SeatMapView,
} from '../inventory/seat_locks_customer.service';
import { PaymentsCustomerService, SeatsLost } from '../payments/payments_customer.service';
import {
  type CancelResultView,
  RefundsCoreService,
  type RefundView,
} from '../refunds/refunds_customer.service';
import { type TripSearchQueryDto } from '../trips/dto/trip-search.dto';
import { TripDiscoveryService } from '../trips/services/trip-discovery.service';
import { type TripSummaryView } from '../trips/services/trip-discovery.views';
import { debitWallet, PARTNER_WALLET_GATEWAY, type WalletEntryRow } from './partner_wallet';
import { viewOfWalletEntry, type WalletEntryView } from './partners_admin_manage.service';

/*
 * The partner API (api-architecture.md "Partner API"). A partner books through the very same seat
 * hold, booking and seat-taking code as a customer, so a partner and a customer can never hold or
 * book the same seat (seat-locking.md section 7: one conditional update per seat, the unique
 * hold id per booking). A partner booking is paid from the partner's prepaid wallet; the debit,
 * the payment record, the seats becoming BOOKED and the booking.confirmed event happen in one
 * transaction, so either all of them happen or none.
 */

type BookingDoc = BookingRow & { _id: Types.ObjectId };

export interface PartnerBookingView {
  bookingId: string;
  pnr: string;
  status: string;
  tripId: string;
  departureAt: string | null;
  passengers: Array<{
    seatId: string;
    name: string;
    age: number;
    gender: string;
    farePaise: number;
    status: string;
  }>;
  contact: { mobile: string; email: string };
  baseFarePaise: number;
  gstPaise: number;
  convenienceFeePaise: number;
  amountPaise: number;
  currency: string;
  holdExpiresAt: string;
  createdAt: string | null;
}

function viewOf(row: BookingDoc): PartnerBookingView {
  return {
    bookingId: row._id.toHexString(),
    pnr: row.pnr,
    status: row.status,
    tripId: row.tripId.toHexString(),
    departureAt: row.departureAt ? row.departureAt.toISOString() : null,
    passengers: row.passengers.map((p) => ({
      seatId: p.seatId,
      name: p.name,
      age: p.age,
      gender: p.gender,
      farePaise: p.farePaise,
      status: p.status,
    })),
    contact: row.contact,
    baseFarePaise: row.baseFarePaise,
    gstPaise: row.gstPaise ?? 0,
    convenienceFeePaise: row.convenienceFeePaise ?? 0,
    amountPaise: row.amountPaise,
    currency: row.currency,
    holdExpiresAt: row.holdExpiresAt.toISOString(),
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  };
}

@Injectable()
export class PartnerApiService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly discovery: TripDiscoveryService,
    private readonly seatLocks: SeatLocksService,
    private readonly bookings: BookingsCustomerService,
    private readonly payments: PaymentsCustomerService,
    private readonly refunds: RefundsCoreService,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
  ) {}

  private bookingRows() {
    return this.connection.collection<BookingDoc>('bookings');
  }

  search(
    partner: PartnerClientContext,
    query: TripSearchQueryDto,
    language: string | undefined,
  ): Promise<PaginatedResult<TripSummaryView>> {
    // The search limit counts per API key, not per server address
    return this.discovery.search(query, language, `partner:${partner.apiClientId.toHexString()}`);
  }

  seats(tripId: string): Promise<SeatMapView> {
    return this.seatLocks.seatMap(tripId);
  }

  hold(
    partner: PartnerClientContext,
    input: {
      tripId: string;
      seatIds: string[];
      boardingPointId?: string | undefined;
      droppingPointId?: string | undefined;
    },
    idempotencyKey?: string,
  ): Promise<SeatLockView> {
    return this.seatLocks.lockFor(
      { holderId: partner.partnerId, holderType: 'PARTNER' },
      input.tripId,
      {
        seatIds: input.seatIds,
        boardingPointId: input.boardingPointId,
        droppingPointId: input.droppingPointId,
      },
      idempotencyKey,
    );
  }

  release(partner: PartnerClientContext, lockId: string): Promise<{ released: boolean }> {
    return this.seatLocks.releaseFor(partner.partnerId, lockId);
  }

  async create(partner: PartnerClientContext, input: CreateBookingInput): Promise<BookingView> {
    return this.bookings.createFor(
      { buyerId: partner.partnerId, partnerId: partner.partnerId, channel: 'PARTNER_API' },
      input,
    );
  }

  private async own(partner: PartnerClientContext, bookingId: string): Promise<BookingDoc> {
    if (!Types.ObjectId.isValid(bookingId))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    const row = await this.bookingRows().findOne({
      _id: new Types.ObjectId(bookingId),
      partnerId: partner.partnerId,
    });
    // Another partner's booking, or a customer's, looks exactly like one that does not exist
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    return row;
  }

  async read(partner: PartnerClientContext, bookingId: string): Promise<PartnerBookingView> {
    return viewOf(await this.own(partner, bookingId));
  }

  async list(
    partner: PartnerClientContext,
    query: { status?: string | undefined; page: number; pageSize: number },
  ): Promise<PaginatedResult<PartnerBookingView>> {
    const filter = {
      partnerId: partner.partnerId,
      ...(query.status ? { status: query.status as BookingRow['status'] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.bookingRows()
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .toArray(),
      this.bookingRows().countDocuments(filter),
    ]);
    return new PaginatedResult(rows.map(viewOf), query.page, query.pageSize, total);
  }

  /**
   * Pays a booking from the wallet and confirms it. Calling it again for a confirmed booking just
   * returns it. Too little money, or seats someone else took meanwhile, change nothing.
   */
  async confirm(partner: PartnerClientContext, bookingId: string): Promise<PartnerBookingView> {
    const booking = await this.own(partner, bookingId);
    if (booking.status === 'CONFIRMED') return viewOf(booking);
    if (!['PAYMENT_PENDING', 'EXPIRED'].includes(booking.status)) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        `A ${booking.status} booking cannot be confirmed.`,
      );
    }
    const confirmation = await confirmationPayload(this.connection, booking);
    const reference = `wallet-${booking._id.toHexString()}`;
    try {
      await this.transactions.run(async (session) => {
        await this.payments.takeSeats(booking, session);
        await debitWallet(this.connection, session, {
          partnerId: partner.partnerId,
          amountPaise: booking.amountPaise,
          bookingId: booking._id,
          reference,
        });
        const moved = await this.bookingRows().updateOne(
          { _id: booking._id, status: { $in: ['PAYMENT_PENDING', 'EXPIRED'] } },
          { $set: { status: 'CONFIRMED', updatedAt: new Date() } },
          { session },
        );
        if (moved.modifiedCount !== 1)
          throw new ApiException('INVALID_STATE_TRANSITION', 'This booking was just changed.');
        const now = new Date();
        await this.connection.collection('payments').insertOne(
          {
            _id: new Types.ObjectId(),
            bookingId: booking._id,
            customerId: partner.partnerId,
            gateway: PARTNER_WALLET_GATEWAY,
            gatewayOrderId: reference,
            keyId: partner.keyId,
            gatewayPaymentId: reference,
            amountPaise: booking.amountPaise,
            currency: booking.currency,
            status: 'SUCCESS',
            refundedPaise: 0,
            paidAt: now,
            createdAt: now,
            updatedAt: now,
          },
          { session },
        );
        await this.connection
          .collection('seat_lock_groups')
          .updateOne(
            { lockId: booking.lockId },
            { $set: { status: 'CONSUMED' }, $unset: { idempotencyKey: '' } },
            { session },
          );
        await this.seatLocks.recount(booking.tripId, session);
        const aggregateId = booking._id.toHexString();
        const payload = {
          ...confirmation,
          partnerId: partner.partnerId.toHexString(),
          channel: 'PARTNER_API',
        };
        await this.outbox.record(
          { type: 'booking.confirmed', aggregateType: 'booking', aggregateId, payload },
          session,
        );
        await this.outbox.record(
          { type: 'booking.created', aggregateType: 'booking', aggregateId, payload },
          session,
        );
      });
    } catch (error) {
      if (error instanceof SeatsLost) {
        // The hold ran out and someone else booked a seat: nothing was charged
        await this.payments.release(booking._id, 'EXPIRED');
        throw new ApiException(
          'SEAT_NOT_AVAILABLE',
          'A held seat was taken after the hold ran out. Hold seats again.',
        );
      }
      const now = await this.bookingRows().findOne({ _id: booking._id });
      if (now?.status === 'CONFIRMED') return viewOf(now);
      throw error;
    }
    return viewOf(await this.own(partner, bookingId));
  }

  async cancel(
    partner: PartnerClientContext,
    bookingId: string,
    input: { seatIds?: string[] | undefined; reason: string },
    client: ClientRequestInfo,
  ): Promise<CancelResultView> {
    const booking = await this.own(partner, bookingId);
    return this.refunds.cancel(null, client, booking._id.toHexString(), {
      seatIds: input.seatIds,
      reason: input.reason,
      cancelledBy: 'PARTNER',
    });
  }

  async refundsOf(partner: PartnerClientContext, bookingId: string): Promise<RefundView[]> {
    const booking = await this.own(partner, bookingId);
    return this.refunds.refundsOfBooking(booking._id);
  }

  async wallet(
    partner: PartnerClientContext,
  ): Promise<{ balancePaise: number; currency: string; entries: WalletEntryView[] }> {
    const row = await this.connection
      .collection<{ _id: Types.ObjectId; walletBalancePaise?: number }>('partners')
      .findOne({ _id: partner.partnerId });
    const entries = await this.connection
      .collection<WalletEntryRow>('partner_wallet_entries')
      .find({ partnerId: partner.partnerId })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return {
      balancePaise: row?.walletBalancePaise ?? 0,
      currency: 'INR',
      entries: entries.map(viewOfWalletEntry),
    };
  }
}
