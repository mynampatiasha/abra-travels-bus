import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { escapeRegExp } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  AssistantToolRegistry,
  indiaDate,
  indiaDateTime,
  intArg,
  rupees,
  textArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { CitiesService } from '../cities/services/cities.service';
import { type TripSearchQueryDto } from './dto/trip-search.dto';
import { TripDiscoveryService } from './services/trip-discovery.service';
import { type ClientTripView, TripsClientManageService } from './trips_client_manage.service';

/*
 * Trip tools. For customers: the public trip search (the same search, prices and "on sale only"
 * rule as GET /trips/search). For operator staff: their own trips only, through the service of
 * the client portal's Trips page, which always filters by the operator of the signed-in user, and
 * the proposal to assign a driver, confirmed through the same call as the "Assign crew" button.
 */

const DAY = 86_400_000;

/** "today", "tomorrow" or YYYY-MM-DD, as a travel date in India time. */
function travelDateOf(value: string | undefined, now = new Date()): string | undefined {
  const text = value?.trim().toLowerCase();
  if (!text || text === 'today' || text === 'tonight') return indiaDate(now);
  if (text === 'tomorrow') return indiaDate(new Date(now.getTime() + DAY));
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
}

function occupancy(trip: ClientTripView): number {
  return trip.totalSeats > 0 ? Math.round((trip.bookedSeats / trip.totalSeats) * 100) : 0;
}

@Injectable()
export class TripsAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly discovery: TripDiscoveryService,
    private readonly cities: CitiesService,
    private readonly clientTrips: TripsClientManageService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private async city(name: string, language: string | undefined) {
    const found = await this.cities.search(name, language, 5);
    const exact = found.find((city) => city.name.toLowerCase() === name.toLowerCase());
    return exact ?? found[0];
  }

  /** One of the operator's own trips by its code (TRP-1042), through the Trips page list. */
  private async ownTripByCode(
    actor: AuthenticatedUserActor,
    code: string,
  ): Promise<ClientTripView | undefined> {
    const list = await this.clientTrips.list(actor, {
      search: code,
      when: 'all',
      page: 1,
      pageSize: 10,
    });
    return list.items.find((trip) => trip.code.toUpperCase() === code.toUpperCase());
  }

  onModuleInit(): void {
    this.registry.register({
      name: 'search_trips',
      description:
        'Search buses on sale between two cities on a date (today, tomorrow or YYYY-MM-DD, up to 90 days ahead): departure, arrival, operator, bus type, starting fare (what the customer pays) and seats left. The earliest five.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'City the trip starts from, e.g. Hyderabad' },
          to: { type: 'string', description: 'City the trip goes to, e.g. Bengaluru' },
          date: { type: 'string', description: 'today, tomorrow or YYYY-MM-DD' },
          passengers: { type: 'integer', minimum: 1, maximum: 6 },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
      audiences: ['CUSTOMER'],
      permission: 'trips.read',
      kind: 'READ',
      run: async ({ actor, language }, args) => {
        const fromName = textArg(args, 'from', 60);
        const toName = textArg(args, 'to', 60);
        if (!fromName || !toName)
          return toolMessage('Tell me the city you leave from and the city you go to.');
        const date = travelDateOf(textArg(args, 'date', 20));
        if (!date) return toolMessage('Tell me the travel date as today, tomorrow or YYYY-MM-DD.');
        const [from, to] = await Promise.all([
          this.city(fromName, language),
          this.city(toName, language),
        ]);
        if (!from) return toolMessage(`I do not know a city called ${fromName}.`);
        if (!to) return toolMessage(`I do not know a city called ${toName}.`);
        const passengers = intArg(args, 'passengers', 1, 6);
        const query = {
          from: from.id,
          to: to.id,
          date,
          sort: 'DEPARTURE_EARLIEST',
          page: 1,
          pageSize: 5,
          ...(passengers ? { passengers } : {}),
        } as unknown as TripSearchQueryDto;
        // The public search limits by client address; the assistant counts as one per person
        const page = await this.discovery.search(query, language, `assistant:${actor.userId}`);
        const trips = page.items.map((trip) => ({
          code: trip.code,
          operator: trip.operator.name,
          bus: trip.bus.typeName,
          departs: indiaDateTime(trip.departureAt),
          arrives: indiaDateTime(trip.arrivalAt),
          hours: Math.round((trip.durationMinutes / 60) * 10) / 10,
          from: rupees(trip.fare.startingPaise),
          seatsLeft: trip.seats.available,
          soldOut: trip.seats.isSoldOut,
        }));
        const total = page.total;
        return {
          from: from.name,
          to: to.name,
          date,
          total,
          trips,
          note: 'Book in the app: open Search, pick the trip and choose seats.',
          summary:
            trips.length === 0
              ? `There are no buses on sale from ${from.name} to ${to.name} on ${date}.`
              : `${total} bus${total === 1 ? '' : 'es'} from ${from.name} to ${to.name} on ${date}. ` +
                trips
                  .map(
                    (t) =>
                      `${t.operator} ${t.bus}, departs ${t.departs}, from ${t.from}, ${t.seatsLeft} seats left`,
                  )
                  .join('; ') +
                '.',
        };
      },
    });

    // ----- operator staff (client portal) ------------------------------------------------

    this.registry.register({
      name: 'occupancy_by_trip',
      description:
        "Operator: the operator's own trips of one travel date (default today) with booked seats, total seats and occupancy in percent (booked / total, as on the dashboard).",
      parameters: {
        type: 'object',
        properties: { date: { type: 'string', description: 'today, tomorrow or YYYY-MM-DD' } },
        additionalProperties: false,
      },
      audiences: ['OPERATOR'],
      permission: 'trips.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const date = travelDateOf(textArg(args, 'date', 20));
        if (!date) return toolMessage('Tell me the travel date as today, tomorrow or YYYY-MM-DD.');
        const list = await this.clientTrips.list(actor, {
          travelDate: date,
          when: 'all',
          page: 1,
          pageSize: 50,
        });
        const trips = list.items
          .filter((trip) => trip.status !== 'CANCELLED' && trip.status !== 'DRAFT')
          .map((trip) => ({
            code: trip.code,
            route: trip.route,
            departs: indiaDateTime(trip.departureAt),
            status: trip.status,
            booked: trip.bookedSeats,
            seats: trip.totalSeats,
            occupancyPercent: occupancy(trip),
          }));
        const booked = trips.reduce((sum, trip) => sum + trip.booked, 0);
        const seats = trips.reduce((sum, trip) => sum + trip.seats, 0);
        return {
          date,
          trips,
          totalBooked: booked,
          totalSeats: seats,
          occupancyPercent: seats > 0 ? Math.round((booked / seats) * 100) : 0,
          summary:
            trips.length === 0
              ? `You have no trips on ${date}.`
              : `${trips.length} trip${trips.length === 1 ? '' : 's'} on ${date}, ${booked} of ${seats} seats booked (${seats > 0 ? Math.round((booked / seats) * 100) : 0}%). ` +
                trips.map((t) => `${t.code} ${t.route} ${t.occupancyPercent}%`).join('; ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'trips_without_driver',
      description:
        "Operator: the operator's own trips on sale that depart in the next 48 hours and have no driver yet.",
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['OPERATOR'],
      permission: 'trips.read',
      kind: 'READ',
      run: async ({ actor }) => {
        const now = Date.now();
        const list = await this.clientTrips.list(actor, {
          status: 'SCHEDULED',
          when: 'up',
          page: 1,
          pageSize: 100,
        });
        const trips = list.items
          .filter((trip) => !trip.driver && new Date(trip.departureAt).getTime() < now + 2 * DAY)
          .map((trip) => ({
            code: trip.code,
            route: trip.route,
            departs: indiaDateTime(trip.departureAt),
            bus: trip.bus,
            booked: trip.bookedSeats,
          }));
        return {
          trips,
          summary:
            trips.length === 0
              ? 'Every trip in the next 48 hours has a driver.'
              : `${trips.length} trip${trips.length === 1 ? '' : 's'} in the next 48 hours ha${trips.length === 1 ? 's' : 've'} no driver: ` +
                trips.map((t) => `${t.code} ${t.route} at ${t.departs}`).join('; ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'propose_assign_driver',
      description:
        "Operator: propose assigning one of the operator's own active drivers to one of its trips. trip = the trip code (TRP-1042), driver = the driver's name as in the crew list. The person confirms on screen before anything changes.",
      parameters: {
        type: 'object',
        properties: { trip: { type: 'string' }, driver: { type: 'string' } },
        required: ['trip', 'driver'],
        additionalProperties: false,
      },
      audiences: ['OPERATOR'],
      permission: 'trips.update',
      kind: 'ACTION',
      run: async ({ actor }, args) => {
        const code = textArg(args, 'trip', 20)?.toUpperCase();
        const driverName = textArg(args, 'driver', 80);
        if (!code || !driverName)
          return toolMessage("Tell me the trip code (like TRP-1042) and the driver's name.");
        const trip = await this.ownTripByCode(actor, code);
        if (!trip) return toolMessage(`You have no trip ${code}.`);
        if (!['SCHEDULED', 'DRAFT'].includes(trip.status))
          return toolMessage(
            `Trip ${trip.code} is ${trip.status.toLowerCase()}; its driver cannot be changed here.`,
          );
        // The operator's own active drivers, as the "Assign crew" button lists them
        const matches = await this.connection
          .collection<{ _id: Types.ObjectId; name: string; licenseExpiryDate?: Date }>(
            'operator_crew',
          )
          .find({
            operatorId: new Types.ObjectId(actor.operatorId),
            role: 'DRIVER',
            status: 'ACTIVE',
            isDeleted: { $ne: true },
            name: { $regex: escapeRegExp(driverName), $options: 'i' },
          })
          .limit(5)
          .toArray();
        const exact = matches.filter(
          (crew) => crew.name.toLowerCase() === driverName.toLowerCase(),
        );
        const chosen =
          exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : undefined;
        if (!chosen) {
          return matches.length === 0
            ? toolMessage(`No active driver called ${driverName} was found in your crew.`)
            : {
                message: 'More than one driver matches. Which one?',
                choices: matches.map((crew) => crew.name),
              };
        }
        if (
          chosen.licenseExpiryDate &&
          new Date(chosen.licenseExpiryDate) < new Date(trip.departureAt)
        )
          return toolMessage(
            `${chosen.name}'s licence expires before this trip, so they cannot drive it.`,
          );
        return {
          description:
            `Assign driver ${chosen.name} to trip ${trip.code} (${trip.route}, ${indiaDateTime(trip.departureAt) ?? ''})` +
            (trip.driver ? `, instead of ${trip.driver}` : ''),
          params: { tripId: trip.id, driverId: chosen._id.toHexString() },
        };
      },
      execute: async ({ actor, client }, params) => {
        // The same call as the "Assign crew" button (POST /client/trips/:id/crew); audited there
        const updated = await this.clientTrips.assignCrew(
          actor,
          String(params.tripId),
          { driverId: String(params.driverId) },
          client ?? { ip: 'unknown' },
        );
        return `${updated.driver ?? 'The driver'} is now the driver of trip ${updated.code}.`;
      },
    });
  }
}
