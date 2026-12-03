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
import { ACTIVE_TRIP_STATUSES, isActiveTrip } from './route_progress';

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

  /**
   * The customer's booking on a trip that is on its way now (as the "trip in progress" card of
   * the app shows it), whenever it left: a long or late trip can run past a day.
   */
  private async onRunningTrip(
    customerId: Types.ObjectId,
  ): Promise<(BookingRow & { _id: Types.ObjectId }) | null> {
    const recent = await this.bookings
      .find({
        customerId,
        status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
        departureAt: { $gt: new Date(Date.now() - 7 * 24 * 3_600_000), $lte: new Date() },
      })
      .sort({ departureAt: -1 })
      .limit(10)
      .lean<Array<BookingRow & { _id: Types.ObjectId }>>()
      .exec();
    if (recent.length === 0) return null;
    const running = await this.trips
      .find(
        { _id: { $in: recent.map((b) => b.tripId) }, status: { $in: [...ACTIVE_TRIP_STATUSES] } },
        { _id: 1 },
      )
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    const ids = new Set(running.map((t) => t._id.toHexString()));
    return recent.find((b) => ids.has(b.tripId.toHexString())) ?? null;
  }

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
        const booking = pnr
          ? await this.bookings
              .findOne({ pnr, customerId })
              .lean<BookingRow & { _id: Types.ObjectId }>()
              .exec()
          : ((await this.onRunningTrip(customerId)) ??
            (await this.bookings
              .findOne({
                customerId,
                status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
                departureAt: { $gt: new Date(Date.now() - 24 * 3_600_000) },
              })
              .sort({ departureAt: 1 })
              .lean<BookingRow & { _id: Types.ObjectId }>()
              .exec()));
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
              departedAt: 1,
              delayMinutes: 1,
              delayReason: 1,
            })
            .lean<Pick<Trip, 'status' | 'departureAt' | 'departedAt' | 'delayMinutes' | 'delayReason'>>()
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
        // DELAYED can be reported before departure, so the status alone does not say it has left
        const hasLeft =
          !!trip &&
          isActiveTrip(trip.status) &&
          (!!trip.departedAt || trip.status === 'DEPARTED' || trip.status === 'IN_TRANSIT');
        // No position yet (or none for hours): the service then has nothing real to show
        if (view.lastSeenSecondsAgo >= 9999) {
          return {
            ...base,
            live: false,
            // A trip already on its way has left: "departs" would tell the person to still wait
            summary:
              hasLeft
                ? `The bus for ${booking.pnr} is on its way (it left ${base.departs ?? 'at the time on your ticket'}), but it has not shared its live location yet.${delayText}`
                : `The bus for ${booking.pnr} has not shared its live location yet. ${delay ? 'It was scheduled to leave' : 'It departs'} ${base.departs ?? 'at the time on your ticket'}.${delayText}`,
          };
        }
        const minutesAgo = Math.round(view.lastSeenSecondsAgo / 60);
        const ago =
          minutesAgo === 0 ? 'just now' : `${minutesAgo} minute${minutesAgo === 1 ? '' : 's'} ago`;
        // A time from the timetable reads 0 once the bus is later than the timetable and the
        // reported delay. 0 minutes to a stop the bus has not reached is not true, so it is left
        // out and the answer says the time is not known.
        const known = (minutes: number | undefined) =>
          minutes !== undefined && minutes > 0 ? minutes : undefined;
        const nextStopRaw = view.stops?.find((s) => s.name === view.nextStopName)?.etaMinutes;
        const nextStopMinutes = known(nextStopRaw);
        const mine = view.boardingStop;
        const mineMinutes = mine && !mine.passed ? known(mine.etaMinutes) : undefined;
        const destinationMinutes = known(view.etaMinutes);
        const behindTimetable =
          nextStopRaw === 0 ||
          (mine && !mine.passed && mine.etaMinutes === 0) ||
          view.etaMinutes === 0;
        return {
          ...base,
          live: view.isLive,
          state: view.state,
          lastPositionMinutesAgo: minutesAgo,
          ...(view.address ? { near: view.address } : {}),
          ...(view.nextStopName ? { nextStop: view.nextStopName } : {}),
          ...(nextStopMinutes !== undefined ? { minutesToNextStop: nextStopMinutes } : {}),
          ...(mine && mineMinutes !== undefined
            ? { boardingPoint: mine.name, minutesToBoardingPoint: mineMinutes }
            : {}),
          ...(destinationMinutes !== undefined ? { minutesToDestination: destinationMinutes } : {}),
          ...(view.distanceRemainingKm !== undefined ? { kmLeft: view.distanceRemainingKm } : {}),
          ...(behindTimetable ? { arrivalTimeUnknown: true } : {}),
          summary:
            (view.isLive
              ? `Your bus (${booking.pnr}) is ${view.state.toLowerCase()}${view.address ? ` near ${view.address}` : ''}, position from ${ago}.`
              : `Your bus (${booking.pnr}) last sent its position ${ago}${view.address ? ` near ${view.address}` : ''}.`) +
            (view.nextStopName
              ? ` Next stop: ${view.nextStopName}${nextStopMinutes !== undefined ? ` in about ${nextStopMinutes} minutes` : ''}.`
              : '') +
            (mine && mineMinutes !== undefined
              ? ` It reaches your boarding point ${mine.name} in about ${mineMinutes} minutes.`
              : '') +
            (behindTimetable
              ? ' The bus is running later than its timetable, so the arrival time is not known right now.'
              : '') +
            delayText,
        };
      },
    });
  }
}
