import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { type AuditAction } from '../audit-logs/schemas/audit-log.schema';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { csvOf, rupees } from '../reports/report_ranges';
import {
  POPULAR_ROUTE_MODEL,
  type PopularRoute,
  type StoredPopularRoute,
} from './schemas/popular-route.schema';
import { PopularRoutesService, type PopularRouteView } from './services/popular-routes.service';

/** One popular route as admin sees it (master plan D.28). */
export interface PopularRouteAdminView {
  id: string;
  order: number;
  slug: string;
  route: string;
  shown: boolean;
  /** Bookings made in the last 30 days on trips of this city pair. */
  bookings30d: number;
  /** Not counted: searches are not logged (master plan difference). Always null. */
  searches30d: null;
  live: PopularRouteView | null;
}

const SOLD = [
  'CONFIRMED',
  'PARTIALLY_CANCELLED',
  'COMPLETED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
];

@Injectable()
export class PopularRoutesAdminManageService {
  constructor(
    @InjectModel(POPULAR_ROUTE_MODEL) private readonly routes: Model<PopularRoute>,
    @InjectConnection() private readonly connection: Connection,
    private readonly live: PopularRoutesService,
    private readonly changes: AuditedChangeRunner,
  ) {}

  /** Bookings of the last 30 days per city-pair slug ("Vijayawada to Guntur" -> vijayawada-to-guntur). */
  private async bookingsBySlug(): Promise<Map<string, number>> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.connection
      .collection('bookings')
      .aggregate<{ _id: string; n: number }>([
        { $match: { status: { $in: SOLD }, createdAt: { $gte: since } } },
        {
          $lookup: {
            from: 'trips',
            localField: 'tripId',
            foreignField: '_id',
            as: 'trip',
            pipeline: [{ $project: { route: 1 } }],
          },
        },
        { $group: { _id: { $ifNull: [{ $first: '$trip.route' }, ''] }, n: { $sum: 1 } } },
      ])
      .toArray();
    const slug = (route: string) =>
      route
        .split(' to ')
        .map((part) =>
          part
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, ''),
        )
        .join('-to-');
    return new Map(rows.map((r) => [slug(r._id), r.n]));
  }

  private viewOf(
    row: StoredPopularRoute,
    live: Map<string, PopularRouteView>,
    bookings: Map<string, number>,
  ): PopularRouteAdminView {
    return {
      id: row._id.toHexString(),
      order: row.priority,
      slug: row.slug,
      route: `${row.origin} to ${row.destination}`,
      shown: row.active,
      bookings30d: bookings.get(row.slug) ?? 0,
      searches30d: null,
      live: live.get(row.slug) ?? null,
    };
  }

  async list(): Promise<PopularRouteAdminView[]> {
    const [rows, live, bookings] = await Promise.all([
      this.routes
        .find({ deletedAt: null })
        .sort({ priority: 1, _id: 1 })
        .lean<StoredPopularRoute[]>()
        .exec(),
      this.live.pairs(),
      this.bookingsBySlug(),
    ]);
    return rows.map((row) => this.viewOf(row, live, bookings));
  }

  async get(id: string): Promise<PopularRouteAdminView> {
    const row = await this.find(id);
    const [live, bookings] = await Promise.all([this.live.pairs(), this.bookingsBySlug()]);
    return this.viewOf(row, live, bookings);
  }

  /** City pairs with an active route that are not on the list yet (the "Add route" choices). */
  async candidates(): Promise<Array<{ slug: string; route: string; busesThisWeek: number }>> {
    const [pairs, rows] = await Promise.all([
      this.live.pairs(),
      this.routes.find({ deletedAt: null }, { slug: 1 }).lean<StoredPopularRoute[]>().exec(),
    ]);
    const taken = new Set(rows.map((r) => r.slug));
    return [...pairs.values()]
      .filter((p) => !taken.has(p.slug))
      .map((p) => ({ slug: p.slug, route: p.name, busesThisWeek: p.busesThisWeek }))
      .sort((a, b) => b.busesThisWeek - a.busesThisWeek || a.route.localeCompare(b.route));
  }

  private async find(id: string, includeDeleted = false): Promise<StoredPopularRoute> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Popular route not found.');
    const row = await this.routes
      .findOne({ _id: new Types.ObjectId(id), ...(includeDeleted ? {} : { deletedAt: null }) })
      .lean<StoredPopularRoute>()
      .exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Popular route not found.');
    return row;
  }

  private change(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    action: AuditAction,
    before: StoredPopularRoute | null,
    apply: Parameters<AuditedChangeRunner['run']>[0]['apply'],
  ) {
    return this.changes.run<StoredPopularRoute>({
      actor,
      client,
      action,
      entityType: 'popular-route',
      before: before
        ? {
            slug: before.slug,
            priority: before.priority,
            active: before.active,
            deletedAt: before.deletedAt ?? null,
          }
        : {},
      apply: apply as (session: import('mongoose').ClientSession) => Promise<StoredPopularRoute>,
      describe: (row) => ({
        slug: row.slug,
        priority: row.priority,
        active: row.active,
        deletedAt: row.deletedAt ?? null,
      }),
    });
  }

  async add(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    slug: string,
  ): Promise<PopularRouteAdminView> {
    const pair = (await this.live.pairs()).get(slug);
    if (!pair)
      throw new ApiException(
        'VALIDATION_FAILED',
        'Choose a route that has an active route in the catalogue.',
      );
    if (await this.routes.exists({ slug, deletedAt: null })) {
      throw new ApiException('ALREADY_REGISTERED', 'This route is already on the list.');
    }
    const last = await this.routes
      .findOne({ deletedAt: null })
      .sort({ priority: -1 })
      .lean<StoredPopularRoute>()
      .exec();
    const saved = await this.change(actor, client, 'popular-route.added', null, async (session) => {
      // A deleted entry for the same pair comes back instead of a duplicate (the slug is unique)
      const row = await this.routes
        .findOneAndUpdate(
          { slug },
          {
            $set: {
              origin: pair.origin,
              destination: pair.destination,
              active: true,
              priority: (last?.priority ?? 0) + 1,
              deletedAt: null,
            },
          },
          { upsert: true, new: true, session },
        )
        .lean<StoredPopularRoute>()
        .exec();
      if (!row) throw new Error('Popular route was not saved');
      return row;
    });
    return this.get(saved._id.toHexString());
  }

  async setShown(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
  ): Promise<PopularRouteAdminView> {
    const row = await this.find(id);
    await this.change(
      actor,
      client,
      row.active ? 'popular-route.hidden' : 'popular-route.shown',
      row,
      async (session) => {
        const updated = await this.routes
          .findOneAndUpdate(
            { _id: row._id, active: row.active },
            { $set: { active: !row.active } },
            { new: true, session },
          )
          .lean<StoredPopularRoute>()
          .exec();
        if (!updated)
          throw new ApiException(
            'ALREADY_REGISTERED',
            'Someone changed this route at the same time. Reload and try again.',
          );
        return updated;
      },
    );
    return this.get(id);
  }

  /** New order: the ids in the order to show; every listed route must be given once. */
  async reorder(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    ids: string[],
  ): Promise<PopularRouteAdminView[]> {
    const rows = await this.routes.find({ deletedAt: null }).lean<StoredPopularRoute[]>().exec();
    const current = new Set(rows.map((r) => r._id.toHexString()));
    if (
      ids.length !== current.size ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !current.has(id))
    ) {
      throw new ApiException(
        'VALIDATION_FAILED',
        'Send every route on the list once, in the new order.',
      );
    }
    const first = rows[0];
    if (first) {
      await this.change(actor, client, 'popular-route.reordered', first, async (session) => {
        for (const [index, id] of ids.entries()) {
          await this.routes
            .updateOne(
              { _id: new Types.ObjectId(id) },
              { $set: { priority: index + 1 } },
              { session },
            )
            .exec();
        }
        const updated = await this.routes
          .findById(first._id)
          .session(session)
          .lean<StoredPopularRoute>()
          .exec();
        return updated ?? first;
      });
    }
    return this.list();
  }

  async remove(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
  ): Promise<{ id: string; deleted: true }> {
    const row = await this.find(id);
    await this.change(actor, client, 'popular-route.deleted', row, async (session) => {
      const updated = await this.routes
        .findOneAndUpdate(
          { _id: row._id, deletedAt: null },
          { $set: { deletedAt: new Date(), active: false } },
          { new: true, session },
        )
        .lean<StoredPopularRoute>()
        .exec();
      if (!updated) throw new ApiException('RESOURCE_NOT_FOUND', 'Popular route not found.');
      return updated;
    });
    return { id, deleted: true };
  }

  async restore(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
  ): Promise<PopularRouteAdminView> {
    const row = await this.find(id, true);
    if (!row.deletedAt) throw new ApiException('VALIDATION_FAILED', 'This route is not deleted.');
    await this.change(actor, client, 'popular-route.restored', row, async (session) => {
      const updated = await this.routes
        .findOneAndUpdate(
          { _id: row._id, deletedAt: { $ne: null } },
          { $set: { deletedAt: null, active: true } },
          { new: true, session },
        )
        .lean<StoredPopularRoute>()
        .exec();
      if (!updated) throw new ApiException('RESOURCE_NOT_FOUND', 'Popular route not found.');
      return updated;
    });
    return this.get(id);
  }

  async exportCsv(): Promise<string> {
    const rows = await this.list();
    return csvOf(
      ['Order', 'Route', 'Shown', 'Bookings (30 d)', 'Buses this week', 'Fare from (Rs)'],
      rows.map((r) => [
        r.order,
        r.route,
        r.shown ? 'Yes' : 'No',
        r.bookings30d,
        r.live?.busesThisWeek ?? 0,
        r.live?.minFarePaise == null ? '' : rupees(r.live.minFarePaise),
      ]),
    );
  }
}
