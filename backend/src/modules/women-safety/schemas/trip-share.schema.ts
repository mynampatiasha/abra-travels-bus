import { Schema, type Types } from 'mongoose';

export const TRIP_SHARE_MODEL = 'TripShare';

export interface TripShare {
  _id?: Types.ObjectId;
  token: string;
  tripId: Types.ObjectId;
  bookingId?: Types.ObjectId;
  customerId: Types.ObjectId;
  sharedWithName: string;
  sharedWithPhone: string;
  relationship?: string;
  message?: string;
  expiresAt: Date;
  isRevoked: boolean;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const tripShareSchema = new Schema<TripShare>(
  {
    token: { type: String, required: true, unique: true, index: true },
    tripId: { type: Schema.Types.ObjectId, required: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, index: true },
    customerId: { type: Schema.Types.ObjectId, required: true, index: true },
    sharedWithName: { type: String, required: true },
    sharedWithPhone: { type: String, required: true },
    relationship: { type: String },
    message: { type: String },
    expiresAt: { type: Date, required: true, index: true },
    isRevoked: { type: Boolean, default: false },
    revokedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId },
  },
  { collection: 'trip_shares', timestamps: true, versionKey: false },
);
