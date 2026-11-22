import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import {
  AssistantToolRegistry,
  indiaDateTime,
  pnrArg,
  rupees,
  textArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { type MyTripView, MyTripsCustomerService } from './my_trips_customer.service';
import { RefundsAdminService } from './refunds_admin_manage.service';
import {
  REFUND_STATUS_LABELS,
  type RefundView,
  RefundsCustomerService,
} from './refunds_customer.service';

/*
 * The customer's assistant tools over their own bookings: My Trips, one booking, refund status,
 * the cancellation quote and the proposal to cancel. Every read goes through the services of the
 * My Trips and Cancel screens, which only ever look at bookings with customerId = the signed-in
 * customer; a PNR of someone else's booking answers exactly like a PNR that does not exist.
 */

const PNR_PARAMETER = {
  type: 'string',
  description:
    'The PNR of the booking (ABR and 7 letters or digits). Leave it out to use the next upcoming trip.',
};

function tripLine(trip: MyTripView): Record<string, unknown> {
  const active = trip.ticket.passengers.filter((p) => p.status !== 'CANCELLED');
  return {
    pnr: trip.ticket.pnr,
    status: trip.status,
    route: `${trip.ticket.originName} to ${trip.ticket.destinationName}`,
    operator: trip.ticket.operatorName,
    departs: indiaDateTime(trip.ticket.departureAt),
    seats: active.map((p) => p.seatId),
    paid: rupees(trip.ticket.paidPaise),
    canCancel: trip.canCancel,
  };
}

function refundLine(refund: RefundView): Record<string, unknown> {
  return {
    refundNo: refund.refundNo,
    pnr: refund.pnr,
    amount: rupees(refund.amountPaise),
    status: refund.rejected ? 'rejected' : REFUND_STATUS_LABELS[refund.status],
    seats: refund.seatIds,
    requested: indiaDateTime(refund.requestedAt),
    expectedBy: indiaDateTime(refund.expectedBy),
    ...(refund.reference ? { bankReference: refund.reference } : {}),
    ...(refund.rejectReason ? { rejectReason: refund.rejectReason } : {}),
  };
}

@Injectable()
export class RefundsAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly myTrips: MyTripsCustomerService,
    private readonly refunds: RefundsCustomerService,
    private readonly adminRefunds: RefundsAdminService,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
  ) {}

  /**
   * The customer's booking by PNR (only their own), or the one upcoming trip when no PNR is
   * given. A message when it cannot be decided.
   */
  private async pick(
    actor: AuthenticatedUserActor,
    pnr: string | undefined,
  ): Promise<{ bookingId: string } | { message: string; choices?: string[] }> {
    if (pnr) {
      const own = await this.bookings
        .findOne({ pnr, customerId: new Types.ObjectId(actor.userId) }, { _id: 1 })
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      return own
        ? { bookingId: own._id.toHexString() }
        : toolMessage(`No booking with PNR ${pnr} was found in your account.`);
    }
    const upcoming = await this.myTrips.list(actor, { tab: 'upcoming', page: 1, pageSize: 5 });
    if (upcoming.items.length === 1) return { bookingId: upcoming.items[0]!.bookingId };
    if (upcoming.items.length === 0)
      return toolMessage('You have no upcoming trips. Tell me the PNR of the booking you mean.');
    return {
      message: 'You have more than one upcoming trip. Which booking do you mean?',
      choices: upcoming.items.map(
        (trip) =>
          `${trip.ticket.pnr} (${trip.ticket.originName} to ${trip.ticket.destinationName}, ${indiaDateTime(trip.ticket.departureAt) ?? ''})`,
      ),
    };
  }

  onModuleInit(): void {
    this.registry.register({
      name: 'refunds_waiting',
      description:
        'Admin: how many refunds wait for approval, are being paid, failed or are done, and the oldest ones waiting (refund number, PNR, amount, requested on).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['ADMIN'],
      permission: 'refunds.read',
      kind: 'READ',
      run: async () => {
        // The same numbers as the Refunds page (GET /admin/refunds/summary and the list)
        const [summary, waiting] = await Promise.all([
          this.adminRefunds.summary(),
          this.adminRefunds.list({ status: 'INITIATED', page: 1, pageSize: 5 }),
        ]);
        const oldest = waiting.items.map((refund) => ({
          refundNo: refund.refundNo,
          pnr: refund.pnr,
          amount: rupees(refund.amountPaise),
          requested: indiaDateTime(refund.requestedAt),
          bearer: refund.bearer,
          proofs: refund.proofCount,
        }));
        return {
          ...summary,
          latestWaiting: oldest,
          summary:
            `${summary.waiting} refund${summary.waiting === 1 ? '' : 's'} wait for approval, ${summary.processing} are being paid, ` +
            `${summary.failed} failed and ${summary.completed} are completed.` +
            (oldest.length > 0
              ? ` Latest waiting: ${oldest.map((r) => `${r.refundNo} (${r.pnr}, ${r.amount})`).join(', ')}.`
              : ''),
        };
      },
    });

    this.registry.register({
      name: 'my_bookings',
      description:
        "The customer's own bookings: upcoming (default), completed or cancelled trips, newest first.",
      parameters: {
        type: 'object',
        properties: { tab: { type: 'string', enum: ['upcoming', 'completed', 'cancelled'] } },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const tab =
          (['upcoming', 'completed', 'cancelled'] as const).find((t) => t === args.tab) ??
          'upcoming';
        const page = await this.myTrips.list(actor, { tab, page: 1, pageSize: 5 });
        const trips = page.items.map(tripLine);
        return {
          tab,
          total: page.total,
          trips,
          summary:
            page.total === 0
              ? `You have no ${tab} trips.`
              : `You have ${page.total} ${tab} trip${page.total === 1 ? '' : 's'}: ${trips
                  .map((t) => `${String(t.pnr)} ${String(t.route)} on ${String(t.departs)}`)
                  .join('; ')}.`,
        };
      },
    });

    this.registry.register({
      name: 'booking_details',
      description:
        "One of the customer's own bookings: route, departure, seats, passengers' seats, boarding and dropping point with time, amount paid, ticket status and refunds.",
      parameters: {
        type: 'object',
        properties: { pnr: PNR_PARAMETER },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const picked = await this.pick(actor, pnrArg(args));
        if (!('bookingId' in picked)) return picked;
        const trip = await this.myTrips.read(actor, picked.bookingId);
        const ticket = trip.ticket;
        return {
          ...tripLine(trip),
          bus: ticket.busTypeName,
          arrives: indiaDateTime(ticket.arrivalAt),
          boardingPoint: {
            name: ticket.boarding.name,
            time: indiaDateTime(ticket.boarding.time),
            ...(ticket.boarding.landmark ? { landmark: ticket.boarding.landmark } : {}),
            ...(ticket.boarding.address ? { address: ticket.boarding.address } : {}),
          },
          droppingPoint: { name: ticket.dropping.name, time: indiaDateTime(ticket.dropping.time) },
          cancelledSeats: trip.cancelledSeatIds,
          refunds: trip.refunds.map(refundLine),
          summary:
            `Booking ${ticket.pnr} (${trip.status}): ${ticket.originName} to ${ticket.destinationName}, ` +
            `departs ${indiaDateTime(ticket.departureAt) ?? 'at the time on your ticket'}. Boarding point: ${ticket.boarding.name}` +
            `${ticket.boarding.time ? ` at ${indiaDateTime(ticket.boarding.time)}` : ''}. Seats: ${
              ticket.passengers
                .filter((p) => p.status !== 'CANCELLED')
                .map((p) => p.seatId)
                .join(', ') || 'none'
            }. Paid ${rupees(ticket.paidPaise)}.`,
        };
      },
    });

    this.registry.register({
      name: 'refund_status',
      description:
        "Refunds of the customer's own cancelled seats: amount, status (initiated, processing, completed, failed or rejected), the date it is expected by and the bank reference.",
      parameters: {
        type: 'object',
        properties: { pnr: PNR_PARAMETER },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const pnr = pnrArg(args);
        let refunds: RefundView[];
        if (pnr) {
          const picked = await this.pick(actor, pnr);
          if (!('bookingId' in picked)) return picked;
          refunds = await this.refunds.refunds(actor, picked.bookingId);
        } else {
          const cancelled = await this.myTrips.list(actor, {
            tab: 'cancelled',
            page: 1,
            pageSize: 5,
          });
          refunds = cancelled.items.flatMap((trip) => trip.refunds).slice(0, 5);
        }
        const lines = refunds.map(refundLine);
        return {
          refunds: lines,
          summary:
            lines.length === 0
              ? pnr
                ? `There is no refund for booking ${pnr}.`
                : 'You have no refunds.'
              : lines
                  .map(
                    (r) =>
                      `Refund ${String(r.refundNo)} of ${String(r.amount)} for ${String(r.pnr)} is ${String(r.status)}` +
                      (r.status === 'completed' ? '' : `, expected by ${String(r.expectedBy)}`),
                  )
                  .join('. ') + '.',
        };
      },
    });

    this.registry.register({
      name: 'cancellation_quote',
      description:
        'What the customer would get back if they cancelled seats of their own booking now (refund slab, charge, refund). Changes nothing. Seats: the seat numbers; leave out for all seats.',
      parameters: {
        type: 'object',
        properties: { pnr: PNR_PARAMETER, seats: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.cancel',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const picked = await this.pick(actor, pnrArg(args));
        if (!('bookingId' in picked)) return picked;
        const quote = await this.refunds.quote(actor, picked.bookingId, seatsArg(args));
        return {
          pnr: quote.pnr,
          seats: quote.selectedSeatIds,
          hoursBeforeDeparture: quote.hoursBefore,
          refundPercent: quote.refundPercent,
          fare: rupees(quote.farePaise),
          charge: rupees(quote.chargePaise),
          refund: rupees(quote.refundPaise),
          note: 'GST and the convenience fee are not refunded. Nothing has been cancelled.',
          summary:
            `If you cancel seat${quote.selectedSeatIds.length === 1 ? '' : 's'} ${quote.selectedSeatIds.join(', ')} of ${quote.pnr} now, ` +
            `you get ${rupees(quote.refundPaise)} back (${quote.refundPercent}% of the fare ${rupees(quote.farePaise)}; charge ${rupees(quote.chargePaise)}). Nothing has been cancelled.`,
        };
      },
    });

    this.registry.register({
      name: 'propose_cancel_booking',
      description:
        "Propose cancelling seats of the customer's own booking (all seats when none are named). Use only when the customer asks to cancel. Shows the refund; the customer must confirm on screen before anything is cancelled.",
      parameters: {
        type: 'object',
        properties: {
          pnr: PNR_PARAMETER,
          seats: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string', description: "Why, in the customer's words (optional)." },
        },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.cancel',
      kind: 'ACTION',
      run: async ({ actor }, args) => {
        const picked = await this.pick(actor, pnrArg(args));
        if (!('bookingId' in picked)) return picked;
        const trip = await this.myTrips.read(actor, picked.bookingId);
        if (!trip.canCancel)
          return toolMessage(`Booking ${trip.ticket.pnr} can no longer be cancelled in the app.`);
        const quote = await this.refunds.quote(actor, picked.bookingId, seatsArg(args));
        if (quote.selectedSeatIds.length === 0)
          return toolMessage(`None of those seats are booked on ${quote.pnr}.`);
        const seats = quote.selectedSeatIds;
        return {
          description:
            `Cancel seat${seats.length === 1 ? '' : 's'} ${seats.join(', ')} of booking ${quote.pnr} ` +
            `(${trip.ticket.originName} to ${trip.ticket.destinationName}, ${indiaDateTime(trip.ticket.departureAt) ?? ''}). ` +
            `Refund about ${rupees(quote.refundPaise)} (${quote.refundPercent}% of ${rupees(quote.farePaise)}).`,
          params: {
            bookingId: picked.bookingId,
            seatIds: seats,
            reason:
              textArg(args, 'reason', 200) ?? 'Cancelled by the customer through the assistant',
          },
        };
      },
      execute: async ({ actor, client }, params) => {
        const seatIds = Array.isArray(params.seatIds) ? params.seatIds.map(String) : [];
        const reason =
          typeof params.reason === 'string' && params.reason.trim().length >= 2
            ? params.reason
            : 'Cancelled through the assistant';
        // The same call as the Cancel button of the app (POST /customer/bookings/:id/cancel)
        const result = await this.refunds.cancel(
          actor,
          client ?? { ip: 'unknown' },
          String(params.bookingId),
          { seatIds, reason },
        );
        return (
          `Cancelled seat${result.cancelledSeatIds.length === 1 ? '' : 's'} ${seatIds.join(', ')}.` +
          (result.refund
            ? ` Refund ${result.refund.refundNo} of ${rupees(result.refund.amountPaise)} is ${REFUND_STATUS_LABELS[result.refund.status]}.`
            : ' There is no refund for these seats.')
        );
      },
    });
  }
}

function seatsArg(args: Record<string, unknown>): string[] | undefined {
  const raw = args.seats;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const seats = list
    .map((seat) => String(seat).trim().toUpperCase().slice(0, 20))
    .filter(Boolean)
    .slice(0, 6);
  return seats.length > 0 ? seats : undefined;
}
