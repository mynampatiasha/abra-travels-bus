import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, type PipelineStage, Types } from 'mongoose';
import { OPERATOR_MODEL, type Operator } from '../../operators/schemas/operator.schema';
import {
  DEPARTURE_WINDOWS,
  type DepartureWindow,
  type SeatTypeFilter,
  type TripSort,
} from '../dto/trip-search.dto';
import { BOOKABLE_TRIP_STATUSES, TRIP_MODEL, type Trip } from '../schemas/trip.schema';

/** A trip on sale, with the name of its (active) operator. */
export type CatalogueTrip = Trip & {
  _id: Types.ObjectId;
  operator: { _id: Types.ObjectId; companyName: string; displayName?: string };
};

export interface TripCriteria {
  originCityId: Types.ObjectId;
  destinationCityId: Types.ObjectId;
  travelDate: string;
  passengers?: number | undefined;
}

export interface TripFilters {
  departureWindows?: DepartureWindow[] | undefined;
  arrivalWindows?: DepartureWindow[] | undefined;
  busTypeKeys?: string[] | undefined;
  seatTypes?: SeatTypeFilter[] | undefined;
  isAc?: boolean | undefined;
  operatorIds?: Types.ObjectId[] | undefined;
  boardingPointIds?: Types.ObjectId[] | undefined;
  droppingPointIds?: Types.ObjectId[] | undefined;
  amenities?: string[] | undefined;
  minFarePaise?: number | undefined;
  maxFarePaise?: number | undefined;
}

export interface TripFacets {
  total: number;
  busTypes: { key: string; name: string; isAc: boolean; berthType: string; count: number }[];
  seatTypes: { key: SeatTypeFilter; count: number }[];
  operators: { id: Types.ObjectId; companyName: string; displayName?: string; count: number }[];
  boardingPoints: { id: Types.ObjectId; name: string; count: number }[];
  droppingPoints: { id: Types.ObjectId; name: string; count: number }[];
  amenities: { key: string; count: number }[];
  departureWindows: { key: DepartureWindow; count: number }[];
  arrivalWindows: { key: DepartureWindow; count: number }[];
  fare: { minPaise: number; maxPaise: number } | null;
}

const SORT_STAGES: Record<TripSort, Record<string, 1 | -1>> = {
  // _id makes the order total, so paging never repeats or skips a trip
  DEPARTURE_EARLIEST: { departureAt: 1, _id: 1 },
  DEPARTURE_LATEST: { departureAt: -1, _id: 1 },
  FARE_LOWEST: { startingFarePaise: 1, departureAt: 1, _id: 1 },
  FARE_HIGHEST: { startingFarePaise: -1, departureAt: 1, _id: 1 },
  DURATION_SHORTEST: { durationMinutes: 1, departureAt: 1, _id: 1 },
};

/**
 * Read-only view of `trips` for customers: the catalogue of trips on sale.
 *
 * It is deliberately not a ScopedRepository. The catalogue is public, so there is no actor scope
 * to apply; instead every query here is restricted to what may be shown to anyone: trips that
 * are published and bookable, have not departed, and belong to an ACTIVE operator. Operator
 * staff manage their own trips through a scoped repository (operator portal), never through
 * this class.
 */
@Injectable()
export class TripCatalogueRepository {
  private readonly operatorCollection: string;

  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(OPERATOR_MODEL) operators: Model<Operator>,
  ) {
    this.operatorCollection = operators.collection.name;
  }

  async search(
    criteria: TripCriteria,
    filters: TripFilters,
    sort: TripSort,
    page: { skip: number; limit: number },
    now: Date,
  ): Promise<{ items: CatalogueTrip[]; total: number }> {
    const [result] = await this.trips
      .aggregate<{ items: CatalogueTrip[]; total: { count: number }[] }>([
        ...this.onSale(this.criteriaMatch(criteria), now),
        this.addArrivalMinuteStage(),
        { $match: this.filterMatch(filters) },
        {
          $facet: {
            items: [{ $sort: SORT_STAGES[sort] }, { $skip: page.skip }, { $limit: page.limit }],
            total: [{ $count: 'count' }],
          },
        },
      ])
      .exec();
    return { items: result?.items ?? [], total: result?.total[0]?.count ?? 0 };
  }

  /** What the unfiltered search contains: the values a customer can filter by, with counts. */
  async facets(criteria: TripCriteria, now: Date): Promise<TripFacets> {
    const windows = Object.entries(DEPARTURE_WINDOWS) as [
      DepartureWindow,
      { fromMinute: number; toMinute: number },
    ][];
    const [result] = await this.trips
      .aggregate<{
        total: { count: number }[];
        busTypes: { _id: string; name: string; isAc: boolean; berthType: string; count: number }[];
        operators: {
          _id: Types.ObjectId;
          companyName: string;
          displayName?: string;
          count: number;
        }[];
        boardingPoints: { _id: Types.ObjectId; name: string; count: number }[];
        droppingPoints: { _id: Types.ObjectId; name: string; count: number }[];
        amenities: { _id: string; count: number }[];
        departureWindows: { _id: number; count: number }[];
        arrivalWindows: { _id: number; count: number }[];
        fare: { minPaise: number; maxPaise: number }[];
      }>([
        ...this.onSale(this.criteriaMatch(criteria), now),
        this.addArrivalMinuteStage(),
        {
          $facet: {
            total: [{ $count: 'count' }],
            busTypes: [
              {
                $group: {
                  _id: '$bus.busTypeKey',
                  name: { $first: '$bus.busTypeName' },
                  isAc: { $first: '$bus.isAc' },
                  berthType: { $first: '$bus.berthType' },
                  count: { $sum: 1 },
                },
              },
              { $sort: { _id: 1 } },
            ],
            operators: [
              {
                $group: {
                  _id: '$operator._id',
                  companyName: { $first: '$operator.companyName' },
                  displayName: { $first: '$operator.displayName' },
                  count: { $sum: 1 },
                },
              },
              { $sort: { companyName: 1 } },
            ],
            boardingPoints: [
              { $unwind: '$boardingPoints' },
              {
                $group: {
                  _id: { $ifNull: ['$boardingPoints.locationId', '$boardingPoints.pointId'] },
                  name: { $first: '$boardingPoints.name' },
                  tripIds: { $addToSet: '$_id' },
                },
              },
              { $project: { _id: 1, name: 1, count: { $size: '$tripIds' } } },
              { $sort: { count: -1, name: 1 } },
            ],
            droppingPoints: [
              { $unwind: '$droppingPoints' },
              {
                $group: {
                  _id: { $ifNull: ['$droppingPoints.locationId', '$droppingPoints.pointId'] },
                  name: { $first: '$droppingPoints.name' },
                  tripIds: { $addToSet: '$_id' },
                },
              },
              { $project: { _id: 1, name: 1, count: { $size: '$tripIds' } } },
              { $sort: { count: -1, name: 1 } },
            ],
            amenities: [
              { $unwind: '$bus.amenities' },
              { $group: { _id: '$bus.amenities', count: { $sum: 1 } } },
              { $sort: { _id: 1 } },
            ],
            departureWindows: [
              {
                $bucket: {
                  groupBy: '$departureMinuteOfDay',
                  boundaries: [...windows.map(([, window]) => window.fromMinute), 1440],
                  output: { count: { $sum: 1 } },
                },
              },
            ],
            arrivalWindows: [
              {
                $bucket: {
                  groupBy: '$arrivalMinuteOfDay',
                  boundaries: [...windows.map(([, window]) => window.fromMinute), 1440],
                  output: { count: { $sum: 1 } },
                },
              },
            ],
            fare: [
              {
                $group: {
                  _id: null,
                  minPaise: { $min: '$startingFarePaise' },
                  maxPaise: { $max: '$startingFarePaise' },
                },
              },
            ],
          },
        },
      ])
      .exec();

    const countByStart = new Map(
      (result?.departureWindows ?? []).map((bucket) => [bucket._id, bucket.count]),
    );
    const arrivalCountByStart = new Map(
      (result?.arrivalWindows ?? []).map((bucket) => [bucket._id, bucket.count]),
    );
    const busTypes = (result?.busTypes ?? []).map(({ _id, ...rest }) => ({ key: _id, ...rest }));
    const seaterCount = busTypes
      .filter((b) => ['SEATER', 'SEMI_SLEEPER', 'MIXED'].includes(b.berthType))
      .reduce((sum, b) => sum + b.count, 0);
    const sleeperCount = busTypes
      .filter((b) => ['SLEEPER', 'MIXED'].includes(b.berthType))
      .reduce((sum, b) => sum + b.count, 0);
    const seatTypes: { key: SeatTypeFilter; count: number }[] = [
      ...(seaterCount > 0 ? [{ key: 'SEATER' as const, count: seaterCount }] : []),
      ...(sleeperCount > 0 ? [{ key: 'SLEEPER' as const, count: sleeperCount }] : []),
    ];
    const fare = result?.fare[0];
    return {
      total: result?.total[0]?.count ?? 0,
      busTypes,
      seatTypes,
      operators: (result?.operators ?? []).map(({ _id, ...rest }) => ({ id: _id, ...rest })),
      boardingPoints: (result?.boardingPoints ?? []).map(({ _id, ...rest }) => ({
        id: _id,
        ...rest,
      })),
      droppingPoints: (result?.droppingPoints ?? []).map(({ _id, ...rest }) => ({
        id: _id,
        ...rest,
      })),
      amenities: (result?.amenities ?? []).map(({ _id, count }) => ({ key: _id, count })),
      departureWindows: windows.map(([key, window]) => ({
        key,
        count: countByStart.get(window.fromMinute) ?? 0,
      })),
      arrivalWindows: windows.map(([key, window]) => ({
        key,
        count: arrivalCountByStart.get(window.fromMinute) ?? 0,
      })),
      fare: fare ? { minPaise: fare.minPaise, maxPaise: fare.maxPaise } : null,
    };
  }

  /** The trip, if it is on sale. Null otherwise (draft, cancelled, departed, operator inactive). */
  async findOnSale(tripId: Types.ObjectId, now: Date): Promise<CatalogueTrip | null> {
    const [trip] = await this.trips
      .aggregate<CatalogueTrip>(this.onSale({ _id: tripId }, now))
      .exec();
    return trip ?? null;
  }

  /** `match`, narrowed to trips that may be shown to anyone. */
  private onSale(match: Record<string, unknown>, now: Date): PipelineStage[] {
    return [
      {
        $match: {
          ...match,
          status: { $in: [...BOOKABLE_TRIP_STATUSES] },
          departureAt: { $gt: now },
        },
      },
      {
        $lookup: {
          from: this.operatorCollection,
          let: { operatorId: '$operatorId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$_id', '$$operatorId'] }, { $eq: ['$status', 'ACTIVE'] }],
                },
              },
            },
            { $project: { companyName: 1, displayName: 1 } },
          ],
          as: 'operator',
        },
      },
      // Drops trips whose operator is not active
      { $unwind: '$operator' },
    ];
  }

  /** Computes arrival minute-of-day (0–1439) in India time from `arrivalAt`. */
  private addArrivalMinuteStage(): PipelineStage {
    return {
      $addFields: {
        arrivalMinuteOfDay: {
          $let: {
            vars: {
              parts: { $dateToParts: { date: '$arrivalAt', timezone: 'Asia/Kolkata' } },
            },
            in: { $add: [{ $multiply: ['$$parts.hour', 60] }, '$$parts.minute'] },
          },
        },
      },
    };
  }

  private criteriaMatch(criteria: TripCriteria): Record<string, unknown> {
    return {
      originCityId: criteria.originCityId,
      destinationCityId: criteria.destinationCityId,
      travelDate: criteria.travelDate,
      ...(criteria.passengers ? { 'seatCounts.available': { $gte: criteria.passengers } } : {}),
    };
  }

  private filterMatch(filters: TripFilters): Record<string, unknown> {
    const ands: Record<string, unknown>[] = [];
    if (filters.departureWindows?.length) {
      ands.push({
        $or: filters.departureWindows.map((key) => ({
          departureMinuteOfDay: {
            $gte: DEPARTURE_WINDOWS[key].fromMinute,
            $lt: DEPARTURE_WINDOWS[key].toMinute,
          },
        })),
      });
    }
    if (filters.arrivalWindows?.length) {
      ands.push({
        $or: filters.arrivalWindows.map((key) => ({
          arrivalMinuteOfDay: {
            $gte: DEPARTURE_WINDOWS[key].fromMinute,
            $lt: DEPARTURE_WINDOWS[key].toMinute,
          },
        })),
      });
    }
    if (filters.busTypeKeys?.length) ands.push({ 'bus.busTypeKey': { $in: filters.busTypeKeys } });
    if (filters.seatTypes?.length) {
      const berths = new Set<string>();
      for (const seatType of filters.seatTypes) {
        if (seatType === 'SEATER') {
          berths.add('SEATER');
          berths.add('SEMI_SLEEPER');
          berths.add('MIXED');
        }
        if (seatType === 'SLEEPER') {
          berths.add('SLEEPER');
          berths.add('MIXED');
        }
      }
      ands.push({ 'bus.berthType': { $in: [...berths] } });
    }
    if (filters.isAc !== undefined) ands.push({ 'bus.isAc': filters.isAc });
    if (filters.operatorIds?.length) ands.push({ operatorId: { $in: filters.operatorIds } });
    if (filters.boardingPointIds?.length) {
      ands.push({
        $or: [
          { 'boardingPoints.pointId': { $in: filters.boardingPointIds } },
          { 'boardingPoints.locationId': { $in: filters.boardingPointIds } },
        ],
      });
    }
    if (filters.droppingPointIds?.length) {
      ands.push({
        $or: [
          { 'droppingPoints.pointId': { $in: filters.droppingPointIds } },
          { 'droppingPoints.locationId': { $in: filters.droppingPointIds } },
        ],
      });
    }
    if (filters.amenities?.length) ands.push({ 'bus.amenities': { $all: filters.amenities } });
    if (filters.minFarePaise !== undefined || filters.maxFarePaise !== undefined) {
      ands.push({
        startingFarePaise: {
          ...(filters.minFarePaise !== undefined ? { $gte: filters.minFarePaise } : {}),
          ...(filters.maxFarePaise !== undefined ? { $lte: filters.maxFarePaise } : {}),
        },
      });
    }
    if (ands.length === 0) return {};
    return ands.length === 1 ? (ands[0] as Record<string, unknown>) : { $and: ands };
  }
}
