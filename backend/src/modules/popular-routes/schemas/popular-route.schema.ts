import { Schema, type Types } from 'mongoose';

export const POPULAR_ROUTE_MODEL = 'PopularRoute';

export interface PopularRoute {
  name: string;
  slug: string;
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  busesThisWeek: number;
  minFarePaise: number;
  active: boolean;
  priority: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export type StoredPopularRoute = PopularRoute & { _id: Types.ObjectId };

export const popularRouteSchema = new Schema<PopularRoute>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, unique: true, index: true },
    origin: { type: String, required: true, trim: true },
    destination: { type: String, required: true, trim: true },
    distanceKm: { type: Number, required: true, min: 0 },
    durationHours: { type: Number, required: true, min: 0 },
    busesThisWeek: { type: Number, default: 20, min: 0 },
    minFarePaise: { type: Number, required: true, min: 0 },
    active: { type: Boolean, default: true, index: true },
    priority: { type: Number, default: 0, index: true },
  },
  { collection: 'popular_routes', timestamps: true, versionKey: false },
);
