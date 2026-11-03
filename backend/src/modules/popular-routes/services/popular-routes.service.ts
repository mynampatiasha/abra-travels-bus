import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import {
  POPULAR_ROUTE_MODEL,
  type PopularRoute,
  type StoredPopularRoute,
} from '../schemas/popular-route.schema';

export interface PopularRouteView {
  id: string;
  name: string;
  slug: string;
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  busesThisWeek: number;
  minFarePaise: number;
  active: boolean;
}

export function popularRouteViewOf(route: StoredPopularRoute): PopularRouteView {
  return {
    id: route._id.toHexString(),
    name: route.name,
    slug: route.slug,
    origin: route.origin,
    destination: route.destination,
    distanceKm: route.distanceKm,
    durationHours: route.durationHours,
    busesThisWeek: route.busesThisWeek,
    minFarePaise: route.minFarePaise,
    active: route.active,
  };
}

const DEFAULT_POPULAR_ROUTES: Omit<PopularRoute, 'createdAt' | 'updatedAt'>[] = [
  {
    name: 'Bengaluru to Hyderabad',
    slug: 'bengaluru-to-hyderabad',
    origin: 'Bengaluru',
    destination: 'Hyderabad',
    distanceKm: 570,
    durationHours: 9.5,
    busesThisWeek: 28,
    minFarePaise: 95000,
    active: true,
    priority: 1,
  },
  {
    name: 'Hyderabad to Bengaluru',
    slug: 'hyderabad-to-bengaluru',
    origin: 'Hyderabad',
    destination: 'Bengaluru',
    distanceKm: 570,
    durationHours: 9.5,
    busesThisWeek: 28,
    minFarePaise: 95000,
    active: true,
    priority: 2,
  },
  {
    name: 'Bengaluru to Chennai',
    slug: 'bengaluru-to-chennai',
    origin: 'Bengaluru',
    destination: 'Chennai',
    distanceKm: 345,
    durationHours: 6.5,
    busesThisWeek: 34,
    minFarePaise: 65000,
    active: true,
    priority: 3,
  },
  {
    name: 'Chennai to Bengaluru',
    slug: 'chennai-to-bengaluru',
    origin: 'Chennai',
    destination: 'Bengaluru',
    distanceKm: 345,
    durationHours: 6.5,
    busesThisWeek: 34,
    minFarePaise: 65000,
    active: true,
    priority: 4,
  },
  {
    name: 'Hyderabad to Vijayawada',
    slug: 'hyderabad-to-vijayawada',
    origin: 'Hyderabad',
    destination: 'Vijayawada',
    distanceKm: 275,
    durationHours: 5.0,
    busesThisWeek: 22,
    minFarePaise: 55000,
    active: true,
    priority: 5,
  },
  {
    name: 'Bengaluru to Tirupati',
    slug: 'bengaluru-to-tirupati',
    origin: 'Bengaluru',
    destination: 'Tirupati',
    distanceKm: 250,
    durationHours: 4.5,
    busesThisWeek: 18,
    minFarePaise: 45000,
    active: true,
    priority: 6,
  },
];

@Injectable()
export class PopularRoutesService implements OnModuleInit {
  constructor(
    @InjectModel(POPULAR_ROUTE_MODEL)
    private readonly routes: Model<PopularRoute>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const count = await this.routes.countDocuments().exec();
      if (count === 0) {
        await this.routes.insertMany(DEFAULT_POPULAR_ROUTES);
      }
    } catch {
      // Ignore during migrations or read-only connects
    }
  }

  async list(): Promise<PopularRouteView[]> {
    let items = await this.routes
      .find({ active: true })
      .sort({ priority: 1, name: 1 })
      .lean<StoredPopularRoute[]>()
      .exec();

    if (!items || items.length === 0) {
      // Return defaults if database has none seeded
      return DEFAULT_POPULAR_ROUTES.map((r, idx) => ({
        id: `mock-pr-${idx + 1}`,
        ...r,
      }));
    }

    return items.map(popularRouteViewOf);
  }

  async bySlug(slug: string): Promise<PopularRouteView> {
    const item = await this.routes
      .findOne({ slug: slug.toLowerCase().trim(), active: true })
      .lean<StoredPopularRoute>()
      .exec();

    if (item) {
      return popularRouteViewOf(item);
    }

    const defaultRoute = DEFAULT_POPULAR_ROUTES.find((r) => r.slug === slug.toLowerCase().trim());
    if (defaultRoute) {
      return {
        id: 'default-pr-1',
        ...defaultRoute,
      };
    }

    throw new ApiException('RESOURCE_NOT_FOUND', `Route ${slug} not found`);
  }
}
