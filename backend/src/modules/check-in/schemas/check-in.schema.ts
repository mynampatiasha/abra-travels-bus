import { Schema, type Types } from 'mongoose';

export const CHECK_IN_MODEL = 'CheckInRecord';

export type CheckInResultStatus = 'CHECKED_IN' | 'NO_SHOW';

export interface CheckInRecord {
  tripId: Types.ObjectId;
  bookingId: Types.ObjectId;
  pnr: string;
  seatId: string;
  passengerName: string;
  status: CheckInResultStatus;
  checkedInAt?: Date;
  checkInMethod?: 'QR' | 'MANUAL';
  checkedInByDriverId?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const checkInRecordSchema = new Schema<CheckInRecord>(
  {
    tripId: { type: Schema.Types.ObjectId, required: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, required: true, index: true },
    pnr: { type: String, required: true },
    seatId: { type: String, required: true },
    passengerName: { type: String, required: true },
    status: { type: String, enum: ['CHECKED_IN', 'NO_SHOW'], required: true },
    checkedInAt: { type: Date },
    checkInMethod: { type: String, enum: ['QR', 'MANUAL'] },
    checkedInByDriverId: { type: Schema.Types.ObjectId },
  },
  { collection: 'check_in_records', timestamps: true, versionKey: false },
);

checkInRecordSchema.index({ tripId: 1, bookingId: 1, seatId: 1 }, { unique: true });
