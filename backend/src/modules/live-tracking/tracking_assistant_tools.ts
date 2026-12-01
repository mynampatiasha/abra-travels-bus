import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import {
  AssistantToolRegistry,
  indiaDateTime,
  pnrArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { AvailabilityState } from '../feature-flags/flags_admin_manage.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { LiveTrackingCoreService } from './live_tracking_core.service';

/** Bookings that can be tracked, as on GET /customer/bookings/:id/tracking. */
const TRACKABLE = ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'];

/*
 * "Where is my bus?" for the customer: the same checks as GET /customer/bookings/:id/tracking
 * (own booking, confirmed, the live tracking switch on) and the same tracking service. The tool
 * gives the state, when the bus last sent its position, the next stop and the time to it; never
 * coordinates, the driver's name or anything about other passengers.
 */
@Injectable()
export class TrackingAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly tracking: LiveTrackingCoreService,
    private readonly availability: AvailabilityState,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'where_is_my_bus',
      description:
        "Live status of the bus of the customer's own booking: running or not, when it last sent its position, the next stop and minutes to it, distance left, and any delay.",
      parameters: {
        type: 'object',
        properties: {
          pnr: {
            type: 'string',
            description: 'PNR of the booking; leave out for the trip that departs next.',
          },
        },
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        if (!(await this.availability.isOn('live_tracking')))
          return toolMessage('Live tracking is switched off right now.');
        const customerId = new Types.ObjectId(actor.userId);
        const pnr = pnrArg(args);
        const booking = await this.bookings
          .findOne(
            pnr
              ? { pnr, customerId }
              : {
                  customerId,
                  status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
                  departureAt: { $gt: new Date(Date.now() - 24 * 3_600_000) },
                },
          )
          .sort({ departureAt: 1 })
          .lean<BookingRow & { _id: Types.ObjectId }>()
          .exec();
        if (!booking)
          return toolMessage(
            pnr
              ? `No booking with PNR ${pnr} was found in your account.`
              : 'You have no trip to track right now.',
          );
        if (!TRACKABLE.includes(booking.status))
          return toolMessage(
            `Booking ${booking.pnr} cannot be tracked (it is ${booking.status.toLowerCase()}).`,
          );
        const [view, trip] = await Promise.all([
          this.tracking.getPassengerTracking(booking.tripId.toHexString(), {
            boardingPointId: booking.boardingPointId,
          }),
          this.trips
            .findById(booking.tripId, {
              status: 1,
              departureAt: 1,
              delayMinutes: 1,
              delayReason: 1,
            })
            .lean<Pick<Trip, 'status' | 'departureAt' | 'delayMinutes' | 'delayReason'>>()
            .exec(),
        ]);
        const delay = trip?.status === 'DELAYED' && trip.delayMinutes ? trip.delayMinutes : null;
        const base = {
          pnr: booking.pnr,
          route: `${view.route.from} to ${view.route.to}`,
          tripStatus: trip?.status ?? null,
          departs: indiaDateTime(trip?.departureAt ?? booking.departureAt ?? null),
          ...(delay ? { delayMinutes: delay, delayReason: trip?.delayReason ?? null } : {}),
        };
        const delayText = delay ? ` The trip is delayed by ${delay} minutes.` : '';
        // No position yet (or none for hours): the service then has nothing real to show
        if (view.lastSeenSecondsAgo >= 9999) {
          return {
            ...base,
            live: false,
            summary: `The bus for ${booking.pnr} has not shared its live location yet. It departs ${base.departs ?? 'at the time on your ticket'}.${delayText}`,
          };
        }
        const minutesAgo = Math.round(view.lastSeenSecondsAgo / 60);
        const nextStopMinutes = view.stops?.find((s) => s.name === view.nextStopName)?.etaMinutes;
        const mine = view.boardingStop;
        return {
          ...base,
          live: view.isLive,
          state: view.state,
          lastPositionMinutesAgo: minutesAgo,
          ...(view.address ? { near: view.address } : {}),
          ...(view.nextStopName ? { nextStop: view.nextStopName } : {}),
          ...(nextStopMinutes !== undefined ? { minutesToNextStop: nextStopMinutes } : {}),
          ...(mine && !mine.passed && mine.etaMinutes !== undefined
            ? { boardingPoint: mine.name, minutesToBoardingPoint: mine.etaMinutes }
            : {}),
          ...(view.etaMinutes !== undefined ? { minutesToDestination: view.etaMinutes } : {}),
          ...(view.distanceRemainingKm !== undefined ? { kmLeft: view.distanceRemainingKm } : {}),
          summary:
            (view.isLive
              ? `Your bus (${booking.pnr}) is ${view.state.toLowerCase()}${view.address ? ` near ${view.address}` : ''}, position from ${minutesAgo} minute${minutesAgo === 1 ? '' : 's'} ago.`
              : `Your bus (${booking.pnr}) last sent its position ${minutesAgo} minutes ago${view.address ? ` near ${view.address}` : ''}.`) +
            (view.nextStopName
              ? ` Next stop: ${view.nextStopName}${nextStopMinutes !== undefined ? ` in about ${nextStopMinutes} minutes` : ''}.`
              : '') +
            (mine && !mine.passed && mine.etaMinutes !== undefined
              ? ` It reaches your boarding point ${mine.name} in about ${mine.etaMinutes} minutes.`
              : '') +
            delayText,
        };
      },
    });
  }
}
