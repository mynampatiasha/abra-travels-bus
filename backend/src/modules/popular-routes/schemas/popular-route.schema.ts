import { Schema, type Types } from 'mongoose';

export const POPULAR_ROUTE_MODEL = 'PopularRoute';

/**
 * Admin curation of the popular routes list (master plan Appendix A `popular`): which city pairs are
 * shown on the website and customer home, in which order. The numbers shown (distance, time, buses
 * this week, fare from) are never stored here: they are counted from real routes and trips.
 */
export interface PopularRoute {
  /** `<origin-city>-to-<destination-city>`, the same slug the website route page uses. */
  slug: string;
  origin: string;
  destination: string;
  active: boolean;
  priority: number;
  /** Soft delete: hidden everywhere; "Undo" restores it. */
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type StoredPopularRoute = PopularRoute & { _id: Types.ObjectId };

export const popularRouteSchema = new Schema<PopularRoute>(
  {
    slug: { type: String, required: true, trim: true, unique: true },
    origin: { type: String, required: true, trim: true },
    destination: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true, index: true },
    priority: { type: Number, default: 0, index: true },
    deletedAt: { type: Date, default: null },
  },
  { collection: 'popular_routes', timestamps: true, versionKey: false },
);
