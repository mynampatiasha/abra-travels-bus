import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { CheckInCoreService, type CheckInInput } from '../check-in/check_in_core.service';
import { type DelayTripInput, TripOperationsCoreService } from '../trip-operations/trip_operations_core.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { crewIdsOfUser, crewTripFilter, isUserCrewOfTrip } from './driver_identity';
import { cityNamesOf, routeEnds } from '../trips/route_ends';

export interface DriverTripView {
  id: string;
  tripId?: string;
  tripCode: string;
  route: {
    from: string;
    to: string;
  };
  departureAt: string;
  arrivalAt: string;
  status: string;
  bus: {
    registrationNumber: string;
    busTypeName: string;
    model?: string;
  };
  totalSeats: number;
  bookedSeats: number;
  checkedInCount: number;
  delayMinutes?: number;
  delayReason?: string;
  boardingStartedAt?: string;
  departedAt?: string;
  arrivedAt?: string;
  boardingPoints: Array<{
    pointId: string;
    name: string;
    landmark?: string;
    time: string;
  }>;
  droppingPoints: Array<{
    pointId: string;
    name: string;
    landmark?: string;
    time: string;
  }>;
}

export interface DriverProfileView {
  name: string;
  phone?: string;
  email?: string;
  operatorName?: string;
  licenceNumber?: string;
  licenceExpiry?: string;
}

@Injectable()
export class DriverCoreDriverService {
  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    private readonly checkInService: CheckInCoreService,
    private readonly tripOperations: TripOperationsCoreService,
  ) {}

  private mapTripToView(
    trip: Trip & { _id: Types.ObjectId },
    cityNames: ReadonlyMap<string, string> = new Map(),
  ): DriverTripView {
    const { from: fromCity, to: toCity } = routeEnds(trip, cityNames);

    return {
      id: trip._id.toHexString(),
      tripId: trip._id.toHexString(),
      tripCode: trip.tripCode ?? '',
      route: {
        from: fromCity,
        to: toCity,
      },
      departureAt: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
      arrivalAt: trip.arrivalAt ? new Date(trip.arrivalAt).toISOString() : '',
      status: trip.status,
      bus: {
        registrationNumber: trip.bus?.registrationNumber ?? 'Bus',
        busTypeName: trip.bus?.busTypeName ?? trip.bus?.busTypeKey ?? 'Bus',
      },
      totalSeats: trip.seatCounts?.total ?? 0,
      bookedSeats: trip.seatCounts?.booked ?? 0,
      checkedInCount: trip.checkedInCount ?? 0,
      delayMinutes: trip.delayMinutes,
      delayReason: trip.delayReason,
      boardingStartedAt: trip.boardingStartedAt ? new Date(trip.boardingStartedAt).toISOString() : undefined,
      departedAt: trip.departedAt ? new Date(trip.departedAt).toISOString() : undefined,
      arrivedAt: trip.arrivedAt ? new Date(trip.arrivedAt).toISOString() : undefined,
      boardingPoints: (trip.boardingPoints ?? []).map((bp) => ({
        pointId: bp.pointId ? bp.pointId.toHexString() : '',
        name: bp.name,
        landmark: bp.landmark,
        time: bp.time ? new Date(bp.time).toISOString() : '',
      })),
      droppingPoints: (trip.droppingPoints ?? []).map((dp) => ({
        pointId: dp.pointId ? dp.pointId.toHexString() : '',
        name: dp.name,
        landmark: dp.landmark,
        time: dp.time ? new Date(dp.time).toISOString() : '',
      })),
    };
  }

  /** What the driver's Profile screen shows: their own account, company and driving licence. */
  async getProfile(userId: string): Promise<DriverProfileView> {
    if (!Types.ObjectId.isValid(userId)) throw new ApiException('RESOURCE_NOT_FOUND', 'Driver not found.');
    const db = this.trips.db;
    const user = await db
      .collection<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string; operatorId?: Types.ObjectId }>('users')
      .findOne({ _id: new Types.ObjectId(userId) });
    if (!user) throw new ApiException('RESOURCE_NOT_FOUND', 'Driver not found.');
    const crew = await db
      .collection<{
        _id: Types.ObjectId;
        operatorId?: Types.ObjectId;
        licenseNumber?: string;
        licenseExpiryDate?: Date;
      }>('operator_crew')
      .findOne({ userId: user._id, isDeleted: { $ne: true } });
    const operatorId = crew?.operatorId ?? user.operatorId;
    const operator = operatorId
      ? await db
          .collection<{ displayName?: string; companyName?: string }>('operators')
          .findOne({ _id: operatorId })
      : null;
    // The latest end date wins, as in the check made before a trip starts
    const documents = crew
      ? await db
          .collection<{ validTill?: Date; documentNumber?: string }>('crew_documents')
          .find({ crewId: crew._id, docType: 'DRIVING_LICENCE', isDeleted: { $ne: true } })
          .toArray()
      : [];
    const dates = [...documents.map((d) => d.validTill), crew?.licenseExpiryDate]
      .filter((d): d is Date => !!d)
      .map((d) => new Date(d).getTime());
    const number = crew?.licenseNumber ?? documents.find((d) => d.documentNumber)?.documentNumber;
    const company = operator?.displayName ?? operator?.companyName;
    return {
      name: user.name ?? '',
      ...(user.phone ? { phone: user.phone } : {}),
      ...(user.email ? { email: user.email } : {}),
      ...(company ? { operatorName: company } : {}),
      ...(number ? { licenceNumber: number } : {}),
      ...(dates.length
        ? {
            licenceExpiry: new Date(Math.max(...dates)).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            }),
          }
        : {}),
    };
  }

  /**
   * Driver's assigned trips (only where driver is driverId or conductorId).
   */
  async getTrips(driverId: string, status?: string): Promise<DriverTripView[]> {
    if (!Types.ObjectId.isValid(driverId)) {
      return [];
    }
    const filter: Record<string, unknown> = crewTripFilter(await crewIdsOfUser(this.trips.db, driverId));

    if (status && status.trim() !== '') {
      filter.status = status.trim().toUpperCase();
    }

    const rows = await this.trips
      .find(filter)
      .sort({ departureAt: 1 })
      .lean<(Trip & { _id: Types.ObjectId })[]>()
      .exec();

    const names = await cityNamesOf(this.trips.db, rows);
    return rows.map((r) => this.mapTripToView(r, names));
  }

  async getTripById(tripId: string, driverId: string): Promise<DriverTripView> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<(Trip & { _id: Types.ObjectId })>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    if (driverId && Types.ObjectId.isValid(driverId)) {
      if (!(await isUserCrewOfTrip(this.trips.db, trip, driverId))) {
        throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
      }
    }

    return this.mapTripToView(trip, await cityNamesOf(this.trips.db, [trip]));
  }

  async getManifest(tripId: string, driverId: string) {
    await this.getTripById(tripId, driverId);
    return this.checkInService.getManifest(tripId);
  }

  async checkInPassenger(tripId: string, driverId: string, input: CheckInInput) {
    await this.getTripById(tripId, driverId);
    return this.checkInService.checkInPassenger(tripId, driverId, input);
  }

  async boardTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.boardTrip(tripId, driverId);
    return this.mapTripToView(updated, await cityNamesOf(this.trips.db, [updated]));
  }

  async departTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.departTrip(tripId, driverId);
    return this.mapTripToView(updated, await cityNamesOf(this.trips.db, [updated]));
  }

  async startTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.startTrip(tripId, driverId);
    return this.mapTripToView(updated, await cityNamesOf(this.trips.db, [updated]));
  }

  async endTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.endTrip(tripId, driverId);
    return this.mapTripToView(updated, await cityNamesOf(this.trips.db, [updated]));
  }

  async delayTrip(tripId: string, driverId: string, input: DelayTripInput) {
    const updated = await this.tripOperations.delayTrip(tripId, driverId, input);
    return this.mapTripToView(updated, await cityNamesOf(this.trips.db, [updated]));
  }

  getDueReports(_driverId: string) {
    return {
      dueCount: 0,
      overdueCount: 0,
      dueList: [],
    };
  }
}
