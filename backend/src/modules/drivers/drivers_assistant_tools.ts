import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  AssistantToolRegistry,
  indiaDateTime,
  indiaDayRange,
  intArg,
  shortName,
  textArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { type DriverTripView, DriverCoreDriverService } from './driver_core_driver.service';

/*
 * The driver's assistant tools: today's trips, the next stop, who boards there, who has not
 * checked in, and the proposal to report a delay. Everything goes through the service of the
 * driver app (GET /driver/trips, /driver/trips/:id/manifest, POST /driver/trips/:id/delay), which
 * only ever shows trips the driver or conductor is assigned to. Passenger names are shortened
 * ("Priya N.") and no phone number reaches the AI service.
 */

const RUNNING = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];
const ON_THE_ROAD = ['DEPARTED', 'IN_TRANSIT', 'DELAYED'];
const CAN_DELAY = ['SCHEDULED', 'BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];

interface Stop {
  kind: 'boarding' | 'dropping';
  pointId: string;
  name: string;
  landmark?: string | undefined;
  time: string;
}

function stopsOf(trip: DriverTripView): Stop[] {
  return [
    ...trip.boardingPoints.map((p) => ({ kind: 'boarding' as const, ...p })),
    ...trip.droppingPoints.map((p) => ({ kind: 'dropping' as const, ...p })),
  ]
    .filter((stop) => stop.time)
    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}

/**
 * The next stop of a trip. Before the bus leaves it is the first boarding point; on the road it is
 * the first stop whose time (plus the reported delay) is still ahead, else the last stop.
 */
export function nextStopOf(trip: DriverTripView, now = new Date()): Stop | undefined {
  const stops = stopsOf(trip);
  if (stops.length === 0) return undefined;
  if (!ON_THE_ROAD.includes(trip.status)) return stops[0];
  const delayMs = (trip.delayMinutes ?? 0) * 60_000;
  return (
    stops.find((stop) => new Date(stop.time).getTime() + delayMs > now.getTime()) ??
    stops[stops.length - 1]
  );
}

function tripLine(trip: DriverTripView): Record<string, unknown> {
  return {
    code: trip.tripCode,
    route: `${trip.route.from} to ${trip.route.to}`,
    departs: indiaDateTime(trip.departureAt),
    status: trip.status,
    bus: trip.bus.registrationNumber,
    booked: trip.bookedSeats,
    checkedIn: trip.checkedInCount,
    ...(trip.delayMinutes ? { delayMinutes: trip.delayMinutes } : {}),
  };
}

@Injectable()
export class DriversAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly driver: DriverCoreDriverService,
  ) {}

  /** The trip the driver is on now, else the next one today (or the one named by its code). */
  private async currentTrip(
    actor: AuthenticatedUserActor,
    code?: string,
  ): Promise<DriverTripView | undefined> {
    const trips = await this.driver.getTrips(actor.userId);
    if (code) return trips.find((trip) => trip.tripCode.toUpperCase() === code.toUpperCase());
    const running = trips.find((trip) => RUNNING.includes(trip.status));
    if (running) return running;
    const now = Date.now();
    const { to } = indiaDayRange();
    return trips.find(
      (trip) =>
        trip.status === 'SCHEDULED' &&
        new Date(trip.departureAt).getTime() > now - 3 * 3_600_000 &&
        new Date(trip.departureAt).getTime() < to.getTime() + 6 * 3_600_000,
    );
  }

  onModuleInit(): void {
    const tripCode = {
      type: 'object',
      properties: {
        trip: {
          type: 'string',
          description: 'Trip code like TRP-1042; leave out for the current trip.',
        },
      },
      additionalProperties: false,
    };
    const noTrip = toolMessage('You have no trip running or due today.');

    this.registry.register({
      name: 'my_trips_today',
      description:
        "Driver: the driver's own trips today (and any trip running now): code, route, departure, status, bus, booked seats, checked in, delay.",
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['DRIVER'],
      permission: 'trips.read',
      kind: 'READ',
      run: async ({ actor }) => {
        const { from, to } = indiaDayRange();
        const trips = (await this.driver.getTrips(actor.userId)).filter((trip) => {
          const at = new Date(trip.departureAt).getTime();
          return RUNNING.includes(trip.status) || (at >= from.getTime() && at < to.getTime());
        });
        // A trip that left before today and is still running (an overnight bus) is "running
        // now", not one of today's departures
        const startedEarlier = (trip: DriverTripView) =>
          new Date(trip.departureAt).getTime() < from.getTime();
        const lines: Array<Record<string, unknown>> = trips.map((trip) => ({
          ...tripLine(trip),
          ...(startedEarlier(trip) ? { runningSinceEarlierDay: true } : {}),
        }));
        return {
          trips: lines,
          summary:
            lines.length === 0
              ? 'You have no trips today.'
              : `You have ${lines.length} trip${lines.length === 1 ? '' : 's'} today: ` +
                lines
                  .map(
                    (t) =>
                      `${String(t.code)} ${String(t.route)}, ${t.runningSinceEarlierDay ? `running now (left ${String(t.departs)})` : `departs ${String(t.departs)}`} (${String(t.status)}), ${String(t.booked)} booked, ${String(t.checkedIn)} checked in`,
                  )
                  .join('; ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'next_stop',
      description:
        'Driver: the next stop of the current trip with its scheduled time (India time) and the reported delay.',
      parameters: tripCode,
      audiences: ['DRIVER'],
      permission: 'trips.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const trip = await this.currentTrip(actor, textArg(args, 'trip', 20));
        if (!trip) return noTrip;
        const stop = nextStopOf(trip);
        if (!stop) return toolMessage(`Trip ${trip.tripCode} has no stops with times.`);
        const delay = trip.delayMinutes ?? 0;
        return {
          trip: trip.tripCode,
          stop: stop.name,
          kind: stop.kind,
          ...(stop.landmark ? { landmark: stop.landmark } : {}),
          scheduled: indiaDateTime(stop.time),
          ...(delay > 0 ? { delayMinutes: delay } : {}),
          summary:
            `Next stop: ${stop.name} (${stop.kind === 'boarding' ? 'boarding' : 'dropping'} point), scheduled ${indiaDateTime(stop.time)}` +
            (delay > 0 ? `; the trip is reported ${delay} minutes late` : '') +
            '.',
        };
      },
    });

    this.registry.register({
      name: 'boarding_at_next_stop',
      description:
        'Driver: the passengers who board at the next stop of the current trip (seat, short name, checked in or not).',
      parameters: tripCode,
      audiences: ['DRIVER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const trip = await this.currentTrip(actor, textArg(args, 'trip', 20));
        if (!trip) return noTrip;
        const stop = nextStopOf(trip);
        if (!stop) return toolMessage(`Trip ${trip.tripCode} has no stops with times.`);
        if (stop.kind !== 'boarding')
          return {
            stop: stop.name,
            passengers: [],
            summary: `Nobody boards at ${stop.name}: it is a dropping point.`,
          };
        const manifest = await this.driver.getManifest(trip.id, actor.userId);
        const boarding = manifest
          .filter((p) => p.boardingPointId === stop.pointId)
          .map((p) => ({ seat: p.seatId, name: shortName(p.name), checkedIn: p.checkedIn }));
        const waiting = boarding.filter((p) => !p.checkedIn);
        return {
          trip: trip.tripCode,
          stop: stop.name,
          scheduled: indiaDateTime(stop.time),
          total: boarding.length,
          notCheckedIn: waiting.length,
          passengers: boarding,
          summary:
            boarding.length === 0
              ? `Nobody is booked to board at ${stop.name}.`
              : `${boarding.length} passenger${boarding.length === 1 ? '' : 's'} board${boarding.length === 1 ? 's' : ''} at ${stop.name}` +
                ` (${waiting.length} not checked in yet): ` +
                boarding
                  .map((p) => `seat ${p.seat} ${p.name}${p.checkedIn ? ' (checked in)' : ''}`)
                  .join(', ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'not_checked_in',
      description:
        'Driver: the passengers of the current trip who have not checked in yet (seat, short name, boarding point).',
      parameters: tripCode,
      audiences: ['DRIVER'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const trip = await this.currentTrip(actor, textArg(args, 'trip', 20));
        if (!trip) return noTrip;
        const manifest = await this.driver.getManifest(trip.id, actor.userId);
        const missing = manifest
          .filter((p) => !p.checkedIn)
          .map((p) => ({
            seat: p.seatId,
            name: shortName(p.name),
            boardingPoint: p.boardingPointName ?? null,
          }));
        return {
          trip: trip.tripCode,
          passengers: manifest.length,
          notCheckedIn: missing.length,
          missing,
          summary:
            missing.length === 0
              ? `Everyone on ${trip.tripCode} has checked in (${manifest.length} passengers).`
              : `${missing.length} of ${manifest.length} passengers on ${trip.tripCode} have not checked in: ` +
                missing
                  .map(
                    (p) =>
                      `seat ${p.seat} ${p.name}${p.boardingPoint ? ` (${p.boardingPoint})` : ''}`,
                  )
                  .join(', ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'propose_report_delay',
      description:
        "Driver: propose reporting that the current trip runs late (minutes, and the reason in the driver's words). Passengers and the operator are told after the driver confirms on screen.",
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'integer', minimum: 1, maximum: 600 },
          reason: {
            type: 'string',
            description: 'Why, in a few words (e.g. traffic jam near the toll gate).',
          },
          proofNote: {
            type: 'string',
            description:
              "What happened, in the driver's words; kept as the proof note. Defaults to the reason.",
          },
          trip: { type: 'string', description: 'Trip code; leave out for the current trip.' },
        },
        required: ['minutes', 'reason'],
        additionalProperties: false,
      },
      audiences: ['DRIVER'],
      permission: 'trips.operate',
      kind: 'ACTION',
      run: async ({ actor }, args) => {
        const minutes = intArg(args, 'minutes', 1, 600);
        const reason = textArg(args, 'reason', 200);
        if (!minutes) return toolMessage('How many minutes late (1 to 600)?');
        if (!reason || reason.length < 3) return toolMessage('What is the reason for the delay?');
        const trip = await this.currentTrip(actor, textArg(args, 'trip', 20));
        if (!trip) return noTrip;
        if (!CAN_DELAY.includes(trip.status))
          return toolMessage(
            `Trip ${trip.tripCode} is ${trip.status.toLowerCase()}; a delay cannot be reported.`,
          );
        const proofNote = textArg(args, 'proofNote', 500) ?? reason;
        return {
          description: `Report a ${minutes}-minute delay on trip ${trip.tripCode} (${trip.route.from} to ${trip.route.to}): ${reason}`,
          params: {
            tripId: trip.id,
            minutes,
            reason,
            proofNote: `Told to the assistant by the driver: ${proofNote}`,
          },
        };
      },
      execute: async ({ actor }, params) => {
        // The same call as the "Report delay" button (POST /driver/trips/:id/delay)
        const updated = await this.driver.delayTrip(String(params.tripId), actor.userId, {
          delayMinutes: Number(params.minutes),
          reason: String(params.reason),
          proofNote: String(params.proofNote),
        });
        return `The ${Number(params.minutes)}-minute delay on ${updated.tripCode} is reported. Passengers and your operator are told.`;
      },
    });
  }
}
