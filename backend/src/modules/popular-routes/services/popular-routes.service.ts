import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, type Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import {
  CommissionService,
  shownSeatFare,
} from '../../commissions/commission_admin_manage.service';
import {
  POPULAR_ROUTE_MODEL,
  type PopularRoute,
  type StoredPopularRoute,
} from '../schemas/popular-route.schema';

/** One city pair as the website and the customer home show it. Every number is counted live. */
export interface PopularRouteView {
  slug: string;
  name: string;
  origin: string;
  destination: string;
  /** City ids, so an app can start a search for this pair. */
  originCityId: string;
  destinationCityId: string;
  /** Shortest active route of the pair; null when no route has a distance. */
  distanceKm: number | null;
  /** Fastest active route of the pair, in hours (one decimal). */
  durationHours: number | null;
  /** Bookable trips leaving in the next 7 days. */
  busesThisWeek: number;
  /** Lowest seat price a customer pays (commission included) on those trips; null when none. */
  minFarePaise: number | null;
}

const WEEK_MS = 7 * 86_400_000;
const MAX_LISTED = 12;

interface RouteRow {
  _id: Types.ObjectId;
  operatorId: Types.ObjectId;
  originCityId: Types.ObjectId;
  destinationCityId: Types.ObjectId;
  distanceKm?: number;
  estimatedDurationMinutes?: number;
}

interface TripRow {
  _id: Types.ObjectId;
  routeId: Types.ObjectId;
  operatorId: Types.ObjectId;
  startingFarePaise: number;
  bus?: { busTypeKey?: string };
}

export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const notDeleted = { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] };

@Injectable()
export class PopularRoutesService {
  constructor(
    @InjectModel(POPULAR_ROUTE_MODEL) private readonly curated: Model<PopularRoute>,
    @InjectConnection() private readonly connection: Connection,
    private readonly commission: CommissionService,
  ) {}

  /** Every active city pair with its live numbers, keyed by slug. */
  async pairs(): Promise<Map<string, PopularRouteView>> {
    const routes = await this.connection
      .collection<RouteRow>('routes')
      .find({ status: 'ACTIVE', isDeleted: { $ne: true }, ...notDeleted })
      .toArray();
    if (routes.length === 0) return new Map();
    const cities = await this.connection
      .collection<{ _id: Types.ObjectId; name: string }>('cities')
      .find(
        { _id: { $in: routes.flatMap((r) => [r.originCityId, r.destinationCityId]) } },
        { projection: { name: 1 } },
      )
      .toArray();
    const cityName = new Map(cities.map((c) => [String(c._id), c.name]));

    const now = new Date();
    const trips = await this.connection
      .collection<TripRow>('trips')
      .find(
        {
          routeId: { $in: routes.map((r) => r._id) },
          status: 'SCHEDULED',
          departureAt: { $gte: now, $lt: new Date(now.getTime() + WEEK_MS) },
        },
        { projection: { routeId: 1, operatorId: 1, startingFarePaise: 1, 'bus.busTypeKey': 1 } },
      )
      .toArray();

    const byRoute = new Map<string, TripRow[]>();
    for (const t of trips)
      byRoute.set(String(t.routeId), [...(byRoute.get(String(t.routeId)) ?? []), t]);

    const out = new Map<string, PopularRouteView>();
    for (const r of routes) {
      const origin = cityName.get(String(r.originCityId));
      const destination = cityName.get(String(r.destinationCityId));
      if (!origin || !destination) continue;
      const slug = `${slugOf(origin)}-to-${slugOf(destination)}`;
      const view = out.get(slug) ?? {
        slug,
        name: `${origin} to ${destination}`,
        origin,
        destination,
        originCityId: String(r.originCityId),
        destinationCityId: String(r.destinationCityId),
        distanceKm: null,
        durationHours: null,
        busesThisWeek: 0,
        minFarePaise: null,
      };
      if (typeof r.distanceKm === 'number' && r.distanceKm > 0) {
        view.distanceKm =
          view.distanceKm === null ? r.distanceKm : Math.min(view.distanceKm, r.distanceKm);
      }
      if (typeof r.estimatedDurationMinutes === 'number' && r.estimatedDurationMinutes > 0) {
        const hours = Math.round((r.estimatedDurationMinutes / 60) * 10) / 10;
        view.durationHours =
          view.durationHours === null ? hours : Math.min(view.durationHours, hours);
      }
      for (const t of byRoute.get(String(r._id)) ?? []) {
        view.busesThisWeek += 1;
        const rate = await this.commission.seatRate({
          operatorId: String(t.operatorId),
          routeId: String(t.routeId),
          busTypeKey: t.bus?.busTypeKey,
        });
        const fare = shownSeatFare(rate, t.startingFarePaise).farePaise;
        view.minFarePaise = view.minFarePaise === null ? fare : Math.min(view.minFarePaise, fare);
      }
      out.set(slug, view);
    }
    return out;
  }

  /**
   * The list for the website and the customer home. When admin has picked routes, those (in admin
   * order, only the ones that still have an active route); otherwise the busiest pairs of the week.
   * An empty list is a real answer: the page then says there is nothing to show yet.
   */
  async list(): Promise<PopularRouteView[]> {
    const pairs = await this.pairs();
    const picked = await this.curated
      .find({ active: true, deletedAt: null })
      .sort({ priority: 1, _id: 1 })
      .lean<StoredPopularRoute[]>()
      .exec();
    if (picked.length > 0) {
      return picked.map((p) => pairs.get(p.slug)).filter((v): v is PopularRouteView => Boolean(v));
    }
    return [...pairs.values()]
      .filter((v) => v.busesThisWeek > 0)
      .sort((a, b) => b.busesThisWeek - a.busesThisWeek || a.name.localeCompare(b.name))
      .slice(0, MAX_LISTED);
  }

  async bySlug(slugText: string): Promise<PopularRouteView> {
    const slug = slugOf(slugText);
    const view = (await this.pairs()).get(slug);
    if (!view) throw new ApiException('RESOURCE_NOT_FOUND', 'No buses run on this route yet.');
    return view;
  }
}
