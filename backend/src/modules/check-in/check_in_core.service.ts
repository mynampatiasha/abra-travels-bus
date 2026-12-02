import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type AnyBulkWriteOperation, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { AppConfigService } from '../../config/app-config.service';
import { BOOKING_MODEL, type BookingRow, type BookingStatus } from '../bookings/bookings_customer.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { readQr } from '../tickets/tickets_customer.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { CHECK_IN_MODEL, type CheckInRecord, type CheckInResultStatus } from './schemas/check-in.schema';

export interface ManifestPassengerItem {
  bookingId: string;
  pnr: string;
  seatId: string;
  name: string;
  age: number;
  gender: string;
  boardingPointId?: string;
  boardingPointName?: string;
  status: 'BOOKED' | 'CHECKED_IN' | 'NO_SHOW';
  checkedIn: boolean;
  checkedInAt?: string;
  checkInMethod?: 'QR' | 'MANUAL';
  contactMobile?: string;
}

export interface CheckInInput {
  qrCode?: string;
  bookingId?: string;
  pnr?: string;
  seatId?: string;
}

export interface CheckInResult {
  success: boolean;
  bookingId: string;
  pnr: string;
  seatId: string;
  passengerName: string;
  checkedInAt: string;
  /** A ticket code without a seat checks in everyone on the booking. */
  passengersCheckedIn: number;
}

type BookingDoc = BookingRow & { _id: Types.ObjectId };

const CANCELLED_BOOKING_STATUSES: BookingStatus[] = [
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
  'EXPIRED',
  'FAILED',
];

@Injectable()
export class CheckInCoreService {
  constructor(
    @InjectModel(CHECK_IN_MODEL) private readonly checkIns: Model<CheckInRecord>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    private readonly config: AppConfigService,
    @Optional() private readonly auditedChanges?: AuditedChangeRunner,
  ) {}

  /**
   * Manifest of active passengers for a trip. Excludes cancelled bookings and cancelled passengers.
   */
  async getManifest(tripId: string): Promise<ManifestPassengerItem[]> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(tripId);
    const [trip, bookingRows, existingCheckIns] = await Promise.all([
      this.trips.findById(tripObjectId).lean<Trip>().exec(),
      this.bookings
        .find({
          tripId: tripObjectId,
          status: { $nin: CANCELLED_BOOKING_STATUSES as any },
        })
        .lean<BookingDoc[]>()
        .exec(),
      this.checkIns.find({ tripId: tripObjectId }).lean<CheckInRecord[]>().exec(),
    ]);

    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const checkInMap = new Map<string, CheckInRecord>();
    for (const record of existingCheckIns) {
      checkInMap.set(`${record.bookingId.toHexString()}|${record.seatId}`, record);
    }

    const boardingPointMap = new Map<string, string>();
    for (const point of trip.boardingPoints ?? []) {
      boardingPointMap.set(point.pointId.toHexString(), point.name);
    }

    const manifest: ManifestPassengerItem[] = [];

    for (const booking of bookingRows) {
      const bId = booking._id.toHexString();
      const bPointName = booking.boardingPointId ? boardingPointMap.get(booking.boardingPointId) : undefined;
      // Mask customer phone for field staff / privacy (shows last 4 digits)
      const maskedPhone = booking.contact?.mobile
        ? `******${booking.contact.mobile.slice(-4)}`
        : undefined;

      for (const pax of booking.passengers) {
        if (pax.status === 'CANCELLED') continue; // omit cancelled passenger
        const key = `${bId}|${pax.seatId}`;
        const checkIn = checkInMap.get(key);
        const isCheckedIn = checkIn?.status === 'CHECKED_IN';

        manifest.push({
          bookingId: bId,
          pnr: booking.pnr,
          seatId: pax.seatId,
          name: pax.name,
          age: pax.age,
          gender: pax.gender,
          boardingPointId: booking.boardingPointId,
          boardingPointName: bPointName,
          status: isCheckedIn ? 'CHECKED_IN' : 'BOOKED',
          checkedIn: isCheckedIn,
          checkedInAt: checkIn?.checkedInAt ? checkIn.checkedInAt.toISOString() : undefined,
          checkInMethod: checkIn?.checkInMethod,
          contactMobile: maskedPhone,
        });
      }
    }

    return manifest;
  }

  /**
   * Check in a passenger by scanned QR code or manual booking selection.
   * Cryptographically verifies QR signature via readQr.
   * Rejects cancelled bookings and cancelled passengers (C18).
   * Manual check-in requires selecting from driver manifest (bookingId + seatId).
   * Check-in only allowed while trip is BOARDING, DEPARTED, IN_TRANSIT or DELAYED.
   */
  async checkInPassenger(
    tripId: string,
    driverId: string,
    input: CheckInInput,
  ): Promise<CheckInResult> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(tripId);
    const trip = await this.trips.findById(tripObjectId).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const allowedStatuses = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];
    if (!allowedStatuses.includes(trip.status)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `Check-in is only allowed while the trip is active (boarding, departed, in transit or delayed). Current status is ${trip.status}.`,
      );
    }

    const rawQr = input.qrCode ?? (input as any).qrData;
    if (!rawQr) {
      if (!input.bookingId || !input.seatId) {
        throw new ApiException(
          'VALIDATION_FAILED',
          'Manual check-in requires selecting a passenger row with both bookingId and seatId from the manifest.',
        );
      }
    }

    let bookingId = input.bookingId;
    let pnr = input.pnr;

    if (rawQr) {
      const qrParsed = readQr(this.config.get('OTP_HASH_SECRET'), rawQr.trim());
      if (!qrParsed) {
        throw new ApiException('VALIDATION_FAILED', 'Invalid or tampered ticket QR code.');
      }
      bookingId = qrParsed.bookingId;
      pnr = qrParsed.pnr;
    }

    if (!bookingId && !pnr) {
      throw new ApiException('VALIDATION_FAILED', 'Provide a ticket QR code or booking details.');
    }

    const query: Record<string, unknown> = {};
    if (bookingId && Types.ObjectId.isValid(bookingId)) {
      query._id = new Types.ObjectId(bookingId);
    } else if (pnr) {
      query.pnr = pnr;
    } else {
      throw new ApiException('VALIDATION_FAILED', 'Invalid booking identifier.');
    }

    const booking = await this.bookings.findOne(query).lean<BookingDoc>().exec();
    if (!booking) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    }

    if (booking.tripId.toHexString() !== tripId) {
      throw new ApiException('VALIDATION_FAILED', 'This ticket is for a different trip.');
    }

    if (CANCELLED_BOOKING_STATUSES.includes(booking.status)) {
      throw new ApiException('VALIDATION_FAILED', 'This booking was cancelled.');
    }

    const bId = booking._id.toHexString();

    if (input.seatId) {
      const passenger = booking.passengers.find((p) => p.seatId === input.seatId);
      if (!passenger) {
        throw new ApiException('VALIDATION_FAILED', `Seat ${input.seatId} was not found on this booking.`);
      }
      if (passenger.status === 'CANCELLED') {
        throw new ApiException('VALIDATION_FAILED', 'This passenger ticket was cancelled and cannot be checked in.');
      }
    }

    const activePassengers = booking.passengers.filter((p) => p.status !== 'CANCELLED');
    if (activePassengers.length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'All passengers on this ticket have been cancelled.');
    }

    const passengersToCheckIn = input.seatId
      ? activePassengers.filter((p) => p.seatId === input.seatId)
      : activePassengers;

    const now = new Date();
    // rawQr covers both field names a ticket code can arrive in
    const method = rawQr ? 'QR' : 'MANUAL';
    const driverObjectId = Types.ObjectId.isValid(driverId) ? new Types.ObjectId(driverId) : undefined;

    for (const pax of passengersToCheckIn) {
      await this.checkIns.findOneAndUpdate(
        {
          tripId: tripObjectId,
          bookingId: booking._id,
          seatId: pax.seatId,
        },
        {
          $set: {
            pnr: booking.pnr,
            passengerName: pax.name,
            status: 'CHECKED_IN',
            checkedInAt: now,
            checkInMethod: method,
            checkedInByDriverId: driverObjectId,
          },
        },
        { upsert: true, new: true },
      );

      if (this.auditedChanges) {
        void this.auditedChanges
          .recordAudit({
            actor: {
              userId: (driverObjectId ?? booking.customerId).toHexString(),
              userType: 'DRIVER',
              dataScope: { type: 'ASSIGNED_RECORDS', operatorIds: [] },
            } as unknown as AuthenticatedUserActor,
            action: 'passenger.checked-in',
            entityType: 'check_in',
            entityId: booking._id,
            operatorId: trip.operatorId,
            before: { seatId: pax.seatId, status: 'BOOKED' },
            after: {
              tripId,
              bookingId: bId,
              pnr: booking.pnr,
              seatId: pax.seatId,
              passengerName: pax.name,
              checkInMethod: method,
              checkedInAt: now.toISOString(),
            },
          })
          .catch(() => {});
      }
    }

    const checkedCount = await this.checkIns.countDocuments({
      tripId: tripObjectId,
      status: 'CHECKED_IN',
    });
    await this.trips.updateOne({ _id: tripObjectId }, { $set: { checkedInCount: checkedCount } });

    const primaryPax = passengersToCheckIn[0];
    return {
      success: true,
      bookingId: bId,
      pnr: booking.pnr,
      seatId: primaryPax?.seatId ?? '',
      passengerName: primaryPax?.name ?? '',
      passengersCheckedIn: passengersToCheckIn.length,
      checkedInAt: now.toISOString(),
    };
  }

  /**
   * Finalizes passenger manifest results when a trip ends:
   * Sets any passenger who was not CHECKED_IN to NO_SHOW.
   */
  async finalizeManifestResults(tripId: string): Promise<{ checkedIn: number; noShows: number }> {
    const tripObjectId = new Types.ObjectId(tripId);
    const [bookingRows, existingCheckIns] = await Promise.all([
      this.bookings
        .find({
          tripId: tripObjectId,
          status: { $nin: CANCELLED_BOOKING_STATUSES as any },
        })
        .lean<BookingDoc[]>()
        .exec(),
      this.checkIns.find({ tripId: tripObjectId }).lean<CheckInRecord[]>().exec(),
    ]);

    const checkedInKeys = new Set(
      existingCheckIns
        .filter((r) => r.status === 'CHECKED_IN')
        .map((r) => `${r.bookingId.toHexString()}|${r.seatId}`),
    );

    let noShows = 0;
    const bulkOps: AnyBulkWriteOperation<CheckInRecord>[] = [];

    for (const booking of bookingRows) {
      const bId = booking._id.toHexString();
      for (const pax of booking.passengers) {
        if (pax.status === 'CANCELLED') continue;
        const key = `${bId}|${pax.seatId}`;
        if (!checkedInKeys.has(key)) {
          noShows++;
          bulkOps.push({
            updateOne: {
              filter: {
                tripId: tripObjectId,
                bookingId: booking._id,
                seatId: pax.seatId,
              },
              update: {
                $setOnInsert: {
                  tripId: tripObjectId,
                  bookingId: booking._id,
                  seatId: pax.seatId,
                  pnr: booking.pnr,
                  passengerName: pax.name,
                  status: 'NO_SHOW' as CheckInResultStatus,
                },
              },
              upsert: true,
            },
          });
        }
      }
    }

    if (bulkOps.length > 0) {
      await this.checkIns.bulkWrite(bulkOps as any);
    }

    return {
      checkedIn: checkedInKeys.size,
      noShows,
    };
  }

  /**
   * C13 contract: Read a single passenger's check-in result for payouts and reports.
   */
  async getPassengerResult(
    tripId: string,
    bookingId: string,
    seatId: string,
  ): Promise<'CHECKED_IN' | 'NO_SHOW' | undefined> {
    const record = await this.checkIns
      .findOne({
        tripId: new Types.ObjectId(tripId),
        bookingId: new Types.ObjectId(bookingId),
        seatId,
      })
      .lean<CheckInRecord>()
      .exec();

    return record?.status;
  }
}
