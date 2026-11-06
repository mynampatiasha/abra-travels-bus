import { Schema, type Types } from 'mongoose';
import { softDeletePlugin } from '../../../database/soft-delete.plugin';

export const ANNOUNCEMENT_MODEL = 'Announcement';

export const ANNOUNCEMENT_STATUSES = ['DRAFT', 'SCHEDULED', 'SENT'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export const ANNOUNCEMENT_CHANNELS = ['PUSH', 'PUSH_WHATSAPP', 'WHATSAPP'] as const;
export type AnnouncementChannel = (typeof ANNOUNCEMENT_CHANNELS)[number];

export const ANNOUNCEMENT_AUDIENCES = [
  'ALL_CUSTOMERS',
  'ROUTE_CUSTOMERS',
  'TRIP_CUSTOMERS',
  'NEW_USERS',
  'WOMEN_TRAVELLERS',
  'OPERATORS',
  'DRIVERS',
] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

export interface AnnouncementDeliveryStats {
  push: { delivered: number; failed: number };
  whatsapp: { delivered: number; failed: number };
}

export interface Announcement {
  title: string;
  body: string;
  audience: string;
  targetRouteId?: string;
  targetTripId?: string;
  channel: string;
  status: AnnouncementStatus;
  scheduledAt?: Date | null;
  sentAt?: Date | null;
  createdBy: Types.ObjectId;
  createdByName: string;
  reach: number;
  deliveryStats: AnnouncementDeliveryStats;
  deletedAt?: Date | null;
  deletedBy?: Types.ObjectId | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export const announcementSchema = new Schema<Announcement>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 240 },
    audience: { type: String, required: true, trim: true },
    targetRouteId: { type: String, trim: true },
    targetTripId: { type: String, trim: true },
    channel: { type: String, required: true, trim: true },
    status: { type: String, enum: ANNOUNCEMENT_STATUSES, required: true, default: 'DRAFT' },
    scheduledAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    createdByName: { type: String, required: true, trim: true },
    reach: { type: Number, default: 0 },
    deliveryStats: {
      type: new Schema(
        {
          push: {
            delivered: { type: Number, default: 0 },
            failed: { type: Number, default: 0 },
          },
          whatsapp: {
            delivered: { type: Number, default: 0 },
            failed: { type: Number, default: 0 },
          },
        },
        { _id: false },
      ),
      default: () => ({
        push: { delivered: 0, failed: 0 },
        whatsapp: { delivered: 0, failed: 0 },
      }),
    },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { collection: 'announcements', timestamps: true, versionKey: false },
);

announcementSchema.plugin(softDeletePlugin);
announcementSchema.index({ status: 1, createdAt: -1 });
announcementSchema.index({ deletedAt: 1 });
announcementSchema.index({ scheduledAt: 1 });
