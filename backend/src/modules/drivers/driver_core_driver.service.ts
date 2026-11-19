import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { CheckInCoreService, type CheckInInput } from '../check-in/check_in_core.service';
import { type DelayTripInput, TripOperationsCoreService } from '../trip-operations/trip_operations_core.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';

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

@Injectable()
export class DriverCoreDriverService {
  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    private readonly checkInService: CheckInCoreService,
    private readonly tripOperations: TripOperationsCoreService,
  ) {}

  private mapTripToView(trip: Trip & { _id: Types.ObjectId }): DriverTripView {
    const routeParts = (trip.route ?? '').split(' to ');
    const fromCity = routeParts[0]?.trim() ?? '';
    const toCity = routeParts[1]?.trim() ?? '';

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

  /**
   * Driver's assigned trips (only where driver is driverId or conductorId).
   */
  async getTrips(driverId: string, status?: string): Promise<DriverTripView[]> {
    if (!Types.ObjectId.isValid(driverId)) {
      return [];
    }
    const dOid = new Types.ObjectId(driverId);
    const filter: Record<string, unknown> = {
      $or: [{ driverId: dOid }, { conductorId: dOid }],
    };

    if (status && status.trim() !== '') {
      filter.status = status.trim().toUpperCase();
    }

    const rows = await this.trips
      .find(filter)
      .sort({ departureAt: 1 })
      .lean<(Trip & { _id: Types.ObjectId })[]>()
      .exec();

    return rows.map((r) => this.mapTripToView(r));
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
      const dOid = new Types.ObjectId(driverId);
      const isDriver = trip.driverId && trip.driverId.equals(dOid);
      const isConductor = trip.conductorId && trip.conductorId.equals(dOid);
      if (!isDriver && !isConductor) {
        throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
      }
    }

    return this.mapTripToView(trip);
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
    return this.mapTripToView(updated);
  }

  async departTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.departTrip(tripId, driverId);
    return this.mapTripToView(updated);
  }

  async startTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.startTrip(tripId, driverId);
    return this.mapTripToView(updated);
  }

  async endTrip(tripId: string, driverId: string) {
    const updated = await this.tripOperations.endTrip(tripId, driverId);
    return this.mapTripToView(updated);
  }

  async delayTrip(tripId: string, driverId: string, input: DelayTripInput) {
    const updated = await this.tripOperations.delayTrip(tripId, driverId, input);
    return this.mapTripToView(updated);
  }

  getDueReports(_driverId: string) {
    return {
      dueCount: 0,
      overdueCount: 0,
      dueList: [],
    };
  }
}
