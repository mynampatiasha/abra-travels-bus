import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type AnyBulkWriteOperation, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { AppConfigService } from '../../config/app-config.service';
import { BOOKING_MODEL, type BookingRow, type BookingStatus } from '../bookings/bookings_customer.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { readQr } from '../tickets/tickets_customer.service';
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
   * Rejects cancelled bookings and cancelled passengers.
   */
  async checkInPassenger(
    tripId: string,
    driverId: string,
    input: CheckInInput,
  ): Promise<CheckInResult> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    let bookingId = input.bookingId;
    let pnr = input.pnr;

    if (input.qrCode) {
      const qrParsed = readQr(this.config.get('OTP_HASH_SECRET'), input.qrCode.trim());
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
    const activePassengers = booking.passengers.filter((p) => p.status !== 'CANCELLED');
    if (activePassengers.length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'This booking was cancelled.');
    }

    const targetPassenger = input.seatId
      ? activePassengers.find((p) => p.seatId === input.seatId)
      : activePassengers[0];

    if (!targetPassenger) {
      throw new ApiException('VALIDATION_FAILED', `Seat ${input.seatId} was not found or is cancelled.`);
    }

    const now = new Date();
    await this.checkIns.findOneAndUpdate(
      {
        tripId: new Types.ObjectId(tripId),
        bookingId: booking._id,
        seatId: targetPassenger.seatId,
      },
      {
        $set: {
          pnr: booking.pnr,
          passengerName: targetPassenger.name,
          status: 'CHECKED_IN',
          checkedInAt: now,
          checkInMethod: input.qrCode ? 'QR' : 'MANUAL',
          checkedInByDriverId: Types.ObjectId.isValid(driverId) ? new Types.ObjectId(driverId) : undefined,
        },
      },
      { upsert: true, new: true },
    );

    // Update checkedInCount on trip
    const checkedCount = await this.checkIns.countDocuments({
      tripId: new Types.ObjectId(tripId),
      status: 'CHECKED_IN',
    });
    await this.trips.updateOne(
      { _id: new Types.ObjectId(tripId) },
      { $set: { checkedInCount: checkedCount } },
    );

    return {
      success: true,
      bookingId: bId,
      pnr: booking.pnr,
      seatId: targetPassenger.seatId,
      passengerName: targetPassenger.name,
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
