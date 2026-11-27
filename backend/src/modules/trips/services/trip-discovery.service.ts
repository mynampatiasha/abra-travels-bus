import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { PaginatedResult } from '../../../common/interceptors/response-envelope.interceptor';
import { RateLimiterService } from '../../../common/rate-limit/rate-limiter.service';
import { sha256Hex } from '../../../common/crypto/secure-hash';
import { CitiesService } from '../../cities/services/cities.service';
import {
  CommissionService,
  shownSeatFare,
} from '../../commissions/commission_admin_manage.service';
import {
  DEPARTURE_WINDOWS,
  type TripSearchCriteriaDto,
  type TripSearchQueryDto,
} from '../dto/trip-search.dto';
import {
  type CatalogueTrip,
  type TripCriteria,
  TripCatalogueRepository,
} from '../repositories/trip-catalogue.repository';
import {
  operatorName,
  type TripDetailView,
  tripDetailOf,
  type TripSearchFiltersView,
  type TripSummaryView,
  tripSummaryOf,
} from './trip-discovery.views';
import { isCalendarDate, searchableDates } from './travel-date';
import { hasAvailableSingleSeat, type SeatCandidate } from './single-seats';

/** Anonymous search requests allowed per client address (api-architecture.md §1). */
const SEARCHES_PER_MINUTE = 60;
/** Trips of one route on one day read for a search; far more than any real day has. */
const MAX_TRIPS_PER_SEARCH = 1000;

type Criteria = Pick<TripSearchCriteriaDto, 'from' | 'to' | 'date' | 'passengers'>;

/**
 * What customers and guests can find: trips on sale between two cities on a date, the values
 * they can filter by, and the details of one trip. Read-only and public; nothing here depends on
 * who is asking.
 */
@Injectable()
export class TripDiscoveryService {
  constructor(
    private readonly catalogue: TripCatalogueRepository,
    private readonly cities: CitiesService,
    private readonly rateLimiter: RateLimiterService,
    private readonly commission: CommissionService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /** The price a customer sees for a seat: the operator's fare plus Abra's commission on it. */
  private async shownFares(trip: CatalogueTrip) {
    const rate = await this.commission.seatRate({
      operatorId: trip.operatorId.toHexString(),
      routeId: trip.routeId.toHexString(),
      busTypeKey: trip.bus.busTypeKey,
    });
    return (operatorFarePaise: number) => shownSeatFare(rate, operatorFarePaise).farePaise;
  }

  async search(
    query: TripSearchQueryDto,
    language: string | undefined,
    clientIp: string,
  ): Promise<PaginatedResult<TripSummaryView>> {
    await this.enforceRate(clientIp);
    if (
      query.minFare !== undefined &&
      query.maxFare !== undefined &&
      query.minFare > query.maxFare
    ) {
      throw new ApiException('VALIDATION_FAILED', 'minFare must not be greater than maxFare.');
    }
    const { criteria, cityNames } = await this.resolve(query, language);

    // The fare filter and the fare sort use the price the customer pays (operator fare plus
    // commission), which the database does not hold: every trip of the day is read, priced here,
    // then filtered, sorted and paged. One route on one day is a short list.
    const now = new Date();
    const { items: all } = await this.catalogue.search(
      criteria,
      {
        departureWindows: query.departureWindows,
        arrivalWindows: query.arrivalWindows,
        busTypeKeys: query.busTypes,
        seatTypes: query.seatTypes,
        isAc: query.ac === undefined ? undefined : query.ac === 'true',
        operatorIds: query.operatorIds?.map((id) => new Types.ObjectId(id)),
        boardingPointIds: query.boardingPointIds?.map((id) => new Types.ObjectId(id)),
        droppingPointIds: query.droppingPointIds?.map((id) => new Types.ObjectId(id)),
        amenities: query.amenities,
      },
      query.sort,
      { skip: 0, limit: MAX_TRIPS_PER_SEARCH },
      now,
    );
    let candidates = all;
    if (query.singleSeats === 'true' && all.length > 0) {
      const seatRows = await this.connection
        .collection<SeatCandidate>('seat_inventory')
        .find({ tripId: { $in: all.map((t) => t._id) } })
        .toArray();
      const byTrip = new Map<string, SeatCandidate[]>();
      for (const seat of seatRows) {
        const key = seat.tripId.toHexString();
        const list = byTrip.get(key) ?? [];
        list.push(seat);
        byTrip.set(key, list);
      }
      candidates = all.filter((trip) =>
        hasAvailableSingleSeat(byTrip.get(trip._id.toHexString()) ?? [], trip.bus.berthType, now),
      );
    }
    const priced = await Promise.all(
      candidates.map(async (trip) => ({
        trip,
        startingPaise: (await this.shownFares(trip))(trip.startingFarePaise),
      })),
    );
    const kept = priced.filter(
      ({ startingPaise }) =>
        (query.minFare === undefined || startingPaise >= query.minFare) &&
        (query.maxFare === undefined || startingPaise <= query.maxFare),
    );
    if (query.sort === 'FARE_LOWEST' || query.sort === 'FARE_HIGHEST') {
      const direction = query.sort === 'FARE_LOWEST' ? 1 : -1;
      // Same fare: earliest departure first, then the id, so paging never repeats a trip
      kept.sort(
        (a, b) =>
          direction * (a.startingPaise - b.startingPaise) ||
          a.trip.departureAt.getTime() - b.trip.departureAt.getTime() ||
          a.trip._id.toHexString().localeCompare(b.trip._id.toHexString()),
      );
    }
    const start = (query.page - 1) * query.pageSize;
    const summaries = kept.slice(start, start + query.pageSize).map(({ trip, startingPaise }) => {
      const summary = tripSummaryOf(trip, cityNames);
      return { ...summary, fare: { ...summary.fare, startingPaise } };
    });
    return new PaginatedResult(summaries, query.page, query.pageSize, kept.length);
  }

  /** The lowest and highest customer price of the day's trips, for the fare slider. */
  private async shownFareRange(
    criteria: TripCriteria,
  ): Promise<{ minPaise: number; maxPaise: number } | null> {
    const { items } = await this.catalogue.search(
      criteria,
      {},
      'DEPARTURE_EARLIEST',
      { skip: 0, limit: MAX_TRIPS_PER_SEARCH },
      new Date(),
    );
    if (items.length === 0) return null;
    const fares = await Promise.all(
      items.map(async (trip) => (await this.shownFares(trip))(trip.startingFarePaise)),
    );
    return { minPaise: Math.min(...fares), maxPaise: Math.max(...fares) };
  }

  async filters(
    query: Criteria,
    language: string | undefined,
    clientIp: string,
  ): Promise<TripSearchFiltersView> {
    await this.enforceRate(clientIp);
    const { criteria } = await this.resolve(query, language);
    const facets = await this.catalogue.facets(criteria, new Date());
    return {
      total: facets.total,
      busTypes: facets.busTypes,
      seatTypes: facets.seatTypes,
      operators: facets.operators.map((operator) => ({
        id: operator.id.toHexString(),
        name: operatorName({ _id: operator.id, ...operator }),
        count: operator.count,
      })),
      boardingPoints: facets.boardingPoints.map((point) => ({
        id: point.id.toHexString(),
        name: point.name,
        count: point.count,
      })),
      droppingPoints: facets.droppingPoints.map((point) => ({
        id: point.id.toHexString(),
        name: point.name,
        count: point.count,
      })),
      amenities: facets.amenities,
      departureWindows: facets.departureWindows.map(({ key, count }) => ({
        key,
        ...DEPARTURE_WINDOWS[key],
        count,
      })),
      arrivalWindows: facets.arrivalWindows.map(({ key, count }) => ({
        key,
        ...DEPARTURE_WINDOWS[key],
        count,
      })),
      fare: facets.fare
        ? { ...((await this.shownFareRange(criteria)) ?? facets.fare), currency: 'INR' }
        : null,
    };
  }

  async describe(tripId: string, language: string | undefined): Promise<TripDetailView> {
    const trip = await this.catalogue.findOnSale(new Types.ObjectId(tripId), new Date());
    // Draft, cancelled, departed and unknown trips all look the same from outside
    if (!trip) throw new ApiException('RESOURCE_NOT_FOUND', 'This trip is not available.');
    const cityIds = [
      trip.originCityId,
      trip.destinationCityId,
      ...trip.stopCityIds,
      ...trip.boardingPoints.map((point) => point.cityId),
      ...trip.droppingPoints.map((point) => point.cityId),
    ];
    const detail = tripDetailOf(trip, await this.cities.byId(cityIds, language));
    const shown = await this.shownFares(trip);
    // The lowest fare of each kind of seat (seater, lower and upper sleeper, ...)
    const kinds = await this.connection
      .collection('seat_inventory')
      .aggregate<{ _id: string; minPaise: number }>([
        { $match: { tripId: trip._id } },
        { $group: { _id: '$seatType', minPaise: { $min: '$pricePaise' } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    return {
      ...detail,
      fare: {
        ...detail.fare,
        startingPaise: shown(detail.fare.startingPaise),
        bySeatType: kinds.map((kind) => ({ seatType: kind._id, farePaise: shown(kind.minPaise) })),
      },
    };
  }

  /** Validates what a DTO cannot (cross-field rules, the date range, that the cities exist). */
  private async resolve(query: Criteria, language: string | undefined) {
    if (query.from.toLowerCase() === query.to.toLowerCase()) {
      throw new ApiException('VALIDATION_FAILED', 'Origin and destination must be different.');
    }
    const { first, last } = searchableDates(new Date());
    if (!isCalendarDate(query.date) || query.date < first || query.date > last) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `The travel date must be between ${first} and ${last}.`,
        { firstDate: first, lastDate: last },
      );
    }
    const originCityId = new Types.ObjectId(query.from);
    const destinationCityId = new Types.ObjectId(query.to);
    const cityNames = await this.cities.activeById([originCityId, destinationCityId], language);
    if (cityNames.size !== 2) {
      throw new ApiException('VALIDATION_FAILED', 'Origin or destination is not a known city.');
    }
    const criteria: TripCriteria = {
      originCityId,
      destinationCityId,
      travelDate: query.date,
      passengers: query.passengers,
    };
    return { criteria, cityNames };
  }

  private async enforceRate(clientIp: string): Promise<void> {
    const decision = await this.rateLimiter.hit(
      this.rateLimiter.key('trips', 'search', 'ip', sha256Hex(clientIp).slice(0, 32)),
      SEARCHES_PER_MINUTE,
      60,
    );
    if (!decision.allowed) {
      throw new ApiException('RATE_LIMITED', 'Too many searches. Please wait a moment.', {
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
  }
}
