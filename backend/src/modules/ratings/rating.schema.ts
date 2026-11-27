import { Schema, type Types } from 'mongoose';

export const RATING_MODEL = 'BookingRating';

export const RATING_TAGS = [
  'CLEANLINESS',
  'PUNCTUALITY',
  'STAFF_BEHAVIOUR',
  'OVERALL_EXPERIENCE',
] as const;
export type RatingTag = (typeof RATING_TAGS)[number];

export const RATING_FOLLOW_UP_STATUSES = ['PENDING', 'COMPLETED'] as const;
export type RatingFollowUpStatus = (typeof RATING_FOLLOW_UP_STATUSES)[number];

/** Customers can edit their rating for 24 hours after submitting it. */
export const RATING_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface BookingRating {
  bookingId: Types.ObjectId;
  customerId: Types.ObjectId;
  operatorId: Types.ObjectId;
  tripId: Types.ObjectId;
  routeId?: Types.ObjectId;
  busId?: Types.ObjectId;
  pnr: string;
  routeName: string;
  tripDepartureAt?: Date;
  customerName: string;
  customerPhone: string;
  stars: number;
  tags: RatingTag[];
  comment?: string;
  followUpStatus: RatingFollowUpStatus;
  followUpNote?: string;
  followUpCompletedAt?: Date;
  followUpCompletedBy?: Types.ObjectId;
  editableUntil: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export const bookingRatingSchema = new Schema<BookingRating>(
  {
    bookingId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    operatorId: { type: Schema.Types.ObjectId, required: true },
    tripId: { type: Schema.Types.ObjectId, required: true },
    routeId: { type: Schema.Types.ObjectId },
    busId: { type: Schema.Types.ObjectId },
    pnr: { type: String, required: true, trim: true, maxlength: 24 },
    routeName: { type: String, required: true, trim: true, maxlength: 160 },
    tripDepartureAt: { type: Date },
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    customerPhone: { type: String, required: true, trim: true, maxlength: 30 },
    stars: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    tags: { type: [String], enum: RATING_TAGS, default: [] },
    comment: { type: String, trim: true, maxlength: 1000 },
    followUpStatus: {
      type: String,
      enum: RATING_FOLLOW_UP_STATUSES,
      required: true,
      default: 'PENDING',
    },
    followUpNote: { type: String, trim: true, maxlength: 500 },
    followUpCompletedAt: { type: Date },
    followUpCompletedBy: { type: Schema.Types.ObjectId },
    editableUntil: { type: Date, required: true },
  },
  { collection: 'booking_ratings', timestamps: true, versionKey: false },
);

bookingRatingSchema.index({ bookingId: 1 }, { unique: true });
bookingRatingSchema.index({ operatorId: 1, createdAt: -1 });
bookingRatingSchema.index({ createdAt: -1 });
bookingRatingSchema.index({ customerId: 1, createdAt: -1 });
