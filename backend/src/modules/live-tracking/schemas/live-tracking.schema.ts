import { Schema, type Types } from 'mongoose';

export const LIVE_TRACKING_MODEL = 'LiveTracking';
export const LIVE_BREADCRUMB_MODEL = 'LiveTrackingBreadcrumb';

export type TrackingState = 'MOVING' | 'IDLE' | 'STOPPED' | 'OFFLINE';

export interface TrackingStop {
  name: string;
  arrived: boolean;
  etaMinutes?: number;
  arrivedAt?: Date;
}

export interface LiveTracking {
  tripId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  busId?: Types.ObjectId;
  busRegistration?: string;
  route?: { from: string; to: string };
  driverId?: Types.ObjectId;
  driverName?: string;
  latitude: number;
  longitude: number;
  address?: string;
  speed: number;
  heading: number;
  state: TrackingState;
  recordedAt: Date;
  distanceCoveredKm?: number;
  distanceRemainingKm?: number;
  nextStopName?: string;
  etaMinutes?: number;
  batteryLevel?: number;
  networkStrength?: string;
  stops?: TrackingStop[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface LiveTrackingBreadcrumb {
  tripId: Types.ObjectId;
  latitude: number;
  longitude: number;
  speed: number;
  heading: number;
  recordedAt: Date;
}

export const liveTrackingSchema = new Schema<LiveTracking>(
  {
    tripId: { type: Schema.Types.ObjectId, required: true, unique: true, index: true },
    operatorId: { type: Schema.Types.ObjectId, index: true },
    busId: { type: Schema.Types.ObjectId },
    busRegistration: { type: String },
    route: {
      from: { type: String },
      to: { type: String },
    },
    driverId: { type: Schema.Types.ObjectId },
    driverName: { type: String },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    address: { type: String },
    speed: { type: Number, default: 0 },
    heading: { type: Number, default: 0 },
    state: {
      type: String,
      enum: ['MOVING', 'IDLE', 'STOPPED', 'OFFLINE'],
      default: 'STOPPED',
    },
    recordedAt: { type: Date, required: true },
    distanceCoveredKm: { type: Number },
    distanceRemainingKm: { type: Number },
    nextStopName: { type: String },
    etaMinutes: { type: Number },
    batteryLevel: { type: Number },
    networkStrength: { type: String },
    stops: [
      {
        name: { type: String },
        arrived: { type: Boolean, default: false },
        etaMinutes: { type: Number },
        arrivedAt: { type: Date },
      },
    ],
  },
  { collection: 'live_tracking', timestamps: true, versionKey: false },
);

export const liveTrackingBreadcrumbSchema = new Schema<LiveTrackingBreadcrumb>(
  {
    tripId: { type: Schema.Types.ObjectId, required: true, index: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    speed: { type: Number, default: 0 },
    heading: { type: Number, default: 0 },
    recordedAt: { type: Date, required: true, index: true },
  },
  { collection: 'live_tracking_breadcrumbs', timestamps: false, versionKey: false },
);

liveTrackingBreadcrumbSchema.index({ tripId: 1, recordedAt: 1 });
