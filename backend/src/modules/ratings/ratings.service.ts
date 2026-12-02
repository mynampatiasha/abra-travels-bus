import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { isDuplicateKeyError } from '../../common/errors/duplicate-key';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { dayRange, skipOf } from '../../common/pipes/list-query';
import { hasPlatformScope } from '../../common/request-context/operator-scope';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  BOOKING_MODEL,
  type BookingRow,
} from '../bookings/bookings_customer.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { isTripOver } from '../trips/trip_over';
import {
  type BookingRating,
  RATING_EDIT_WINDOW_MS,
  RATING_MODEL,
  type RatingFollowUpStatus,
  type RatingTag,
} from './rating.schema';

export interface RatingInput {
  stars: number;
  tags: RatingTag[];
  comment?: string | undefined;
}

export interface RatingView {
  id: string;
  bookingId: string;
  pnr: string;
  operatorId: string;
  operatorName: string;
  tripId: string;
  routeId: string | null;
  busId: string | null;
  routeName: string;
  tripDepartureAt: string | null;
  customerName: string;
  customerPhone: string;
  stars: number;
  tags: RatingTag[];
  comment: string | null;
  followUpStatus: RatingFollowUpStatus;
  followUpNote: string | null;
  followUpCompletedAt: string | null;
  editableUntil: string;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerBookingRatingState {
  rating: RatingView | null;
  canRate: boolean;
  canEdit: boolean;
  routeName: string;
  operatorName: string;
  departureAt: string | null;
}

export interface RatingSummary {
  average: number | null;
  total: number;
  breakdown: Record<'5' | '4' | '3' | '2' | '1', number>;
}

export interface RatingsListView {
  summary: RatingSummary;
  items: RatingView[];
  page: number;
  pageSize: number;
  total: number;
}

export interface RatingsListQuery {
  operatorId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  stars?: number | undefined;
  followUpStatus?: RatingFollowUpStatus | undefined;
  page: number;
  pageSize: number;
}

const COMPLETED_ELIGIBLE = ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] as const;

type StoredRating = BookingRating & { _id: Types.ObjectId };

@Injectable()
export class RatingsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(RATING_MODEL) private readonly ratings: Model<BookingRating>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    private readonly changes: AuditedChangeRunner,
  ) {}

  private isBookingCompleted(
    booking: Pick<BookingRow, 'status' | 'departureAt'>,
    trip: Pick<Trip, 'status' | 'arrivalAt' | 'departureAt' | 'delayMinutes'> | null,
    now = new Date(),
  ): boolean {
    if (booking.status === 'COMPLETED') return true;
    if (!COMPLETED_ELIGIBLE.includes(booking.status as (typeof COMPLETED_ELIGIBLE)[number])) {
      return false;
    }
    // A bus still on the road cannot be rated, however late it is
    if (trip) return trip.status !== 'CANCELLED' && isTripOver(trip, now);
    return Boolean(booking.departureAt && booking.departureAt <= now);
  }

  private async namesFor(rows: readonly StoredRating[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.map((r) => r.operatorId.toHexString()))].map(
      (id) => new Types.ObjectId(id),
    );
    if (ids.length === 0) return new Map();
    const operators = await this.connection
      .collection<{ _id: Types.ObjectId; displayName?: string; companyName?: string }>('operators')
      .find({ _id: { $in: ids } }, { projection: { displayName: 1, companyName: 1 } })
      .toArray();
    return new Map(
      operators.map((op) => [op._id.toHexString(), op.displayName || op.companyName || '']),
    );
  }

  private async presentMany(rows: readonly StoredRating[], now = new Date()): Promise<RatingView[]> {
    const opNames = await this.namesFor(rows);
    return rows.map((row) => ({
      id: row._id.toHexString(),
      bookingId: row.bookingId.toHexString(),
      pnr: row.pnr,
      operatorId: row.operatorId.toHexString(),
      operatorName: opNames.get(row.operatorId.toHexString()) ?? '',
      tripId: row.tripId.toHexString(),
      routeId: row.routeId?.toHexString() ?? null,
      busId: row.busId?.toHexString() ?? null,
      routeName: row.routeName,
      tripDepartureAt: row.tripDepartureAt?.toISOString() ?? null,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      stars: row.stars,
      tags: [...row.tags],
      comment: row.comment ?? null,
      followUpStatus: row.followUpStatus,
      followUpNote: row.followUpNote ?? null,
      followUpCompletedAt: row.followUpCompletedAt?.toISOString() ?? null,
      editableUntil: row.editableUntil.toISOString(),
      canEdit: now <= row.editableUntil,
      createdAt: (row.createdAt ?? now).toISOString(),
      updatedAt: (row.updatedAt ?? now).toISOString(),
    }));
  }

  private async resolveRouteAndOperator(
    trip: (Trip & { _id: Types.ObjectId }) | null,
    operatorId?: Types.ObjectId,
  ): Promise<{ routeName: string; operatorName: string }> {
    let routeName = trip?.route?.trim() ?? '';
    if (!routeName && trip?.originCityId && trip?.destinationCityId) {
      const cities = await this.connection
        .collection<{ _id: Types.ObjectId; name: string }>('cities')
        .find({ _id: { $in: [trip.originCityId, trip.destinationCityId] } })
        .toArray();
      const from = cities.find((c) => c._id.equals(trip.originCityId))?.name ?? '';
      const to = cities.find((c) => c._id.equals(trip.destinationCityId))?.name ?? '';
      if (from && to) routeName = `${from} to ${to}`;
    }
    const opId = trip?.operatorId ?? operatorId;
    const operator = opId
      ? await this.connection
          .collection<{ _id: Types.ObjectId; displayName?: string; companyName?: string }>('operators')
          .findOne({ _id: opId }, { projection: { displayName: 1, companyName: 1 } })
      : null;
    return {
      routeName: routeName || 'Bus trip',
      operatorName: operator?.displayName || operator?.companyName || '',
    };
  }

  private async ownedCompletedBooking(
    actor: AuthenticatedUserActor,
    bookingIdText: string,
    now: Date,
  ) {
    if (actor.userType !== 'CUSTOMER') {
      throw new ApiException('PERMISSION_DENIED', 'Only customers can rate bookings.');
    }
    if (!Types.ObjectId.isValid(bookingIdText)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    }
    const booking = await this.bookings
      .findOne({
        _id: new Types.ObjectId(bookingIdText),
        customerId: new Types.ObjectId(actor.userId),
      })
      .lean<BookingRow & { _id: Types.ObjectId }>()
      .exec();
    if (!booking) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');

    const trip = await this.trips
      .findById(booking.tripId)
      .lean<Trip & { _id: Types.ObjectId }>()
      .exec();
    const completed = this.isBookingCompleted(booking, trip, now);
    return { booking, trip, completed };
  }

  // ----- Customer -----

  async getForBooking(
    actor: AuthenticatedUserActor,
    bookingId: string,
    now = new Date(),
  ): Promise<CustomerBookingRatingState> {
    const { booking, trip, completed } = await this.ownedCompletedBooking(actor, bookingId, now);
    const existing = await this.ratings
      .findOne({ bookingId: booking._id })
      .lean<StoredRating>()
      .exec();
    const { routeName, operatorName } = await this.resolveRouteAndOperator(
      trip,
      booking.operatorId,
    );
    const view = existing ? (await this.presentMany([existing], now))[0] ?? null : null;
    return {
      rating: view,
      canRate: completed && !existing,
      canEdit: Boolean(view && view.canEdit),
      routeName,
      operatorName,
      departureAt: (trip?.departureAt ?? booking.departureAt)?.toISOString() ?? null,
    };
  }

  async submit(
    actor: AuthenticatedUserActor,
    bookingId: string,
    input: RatingInput,
    now = new Date(),
  ): Promise<RatingView> {
    const { booking, trip, completed } = await this.ownedCompletedBooking(actor, bookingId, now);
    if (!completed) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'You can rate this trip once the journey is completed.',
      );
    }
    const existing = await this.ratings.findOne({ bookingId: booking._id }).lean().exec();
    if (existing) {
      throw new ApiException('ALREADY_REGISTERED', 'You have already rated this booking.');
    }
    const operatorId = booking.operatorId ?? trip?.operatorId;
    if (!operatorId) {
      throw new ApiException('VALIDATION_FAILED', 'Operator information for this booking is missing.');
    }
    const { routeName } = await this.resolveRouteAndOperator(trip, operatorId);
    const editableUntil = new Date(now.getTime() + RATING_EDIT_WINDOW_MS);
    try {
      const created = await this.ratings.create({
        bookingId: booking._id,
        customerId: booking.customerId,
        operatorId,
        tripId: booking.tripId,
        ...(trip?.routeId ? { routeId: trip.routeId } : {}),
        ...(trip?.busId ? { busId: trip.busId } : {}),
        pnr: booking.pnr,
        routeName,
        ...(trip?.departureAt || booking.departureAt
          ? { tripDepartureAt: trip?.departureAt ?? booking.departureAt }
          : {}),
        customerName: booking.passengers[0]?.name ?? 'Customer',
        customerPhone: booking.contact.mobile ?? '',
        stars: input.stars,
        tags: [...new Set(input.tags)],
        ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
        followUpStatus: 'PENDING',
        editableUntil,
      });
      return (await this.presentMany([created.toObject() as StoredRating], now))[0] as RatingView;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ApiException('ALREADY_REGISTERED', 'You have already rated this booking.');
      }
      throw error;
    }
  }

  async update(
    actor: AuthenticatedUserActor,
    bookingId: string,
    input: RatingInput,
    now = new Date(),
  ): Promise<RatingView> {
    const { booking } = await this.ownedCompletedBooking(actor, bookingId, now);
    const existing = await this.ratings
      .findOne({ bookingId: booking._id, customerId: booking.customerId })
      .lean<StoredRating>()
      .exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'No rating exists for this booking yet.');
    }
    if (now > existing.editableUntil) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'The edit window for this rating has closed.',
      );
    }
    const updated = await this.ratings
      .findByIdAndUpdate(
        existing._id,
        {
          $set: {
            stars: input.stars,
            tags: [...new Set(input.tags)],
            ...(input.comment?.trim()
              ? { comment: input.comment.trim() }
              : { comment: undefined }),
          },
        },
        { returnDocument: 'after' },
      )
      .lean<StoredRating>()
      .exec();
    if (!updated) throw new ApiException('RESOURCE_NOT_FOUND', 'Rating not found.');
    return (await this.presentMany([updated], now))[0] as RatingView;
  }

  // ----- Operator & Admin list + follow-up -----

  private filterFor(query: RatingsListQuery, forcedOperatorId?: Types.ObjectId): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (forcedOperatorId) {
      where.operatorId = forcedOperatorId;
    } else if (query.operatorId) {
      where.operatorId = Types.ObjectId.isValid(query.operatorId)
        ? new Types.ObjectId(query.operatorId)
        : { $in: [] };
    }
    if (query.stars !== undefined) where.stars = query.stars;
    if (query.followUpStatus) where.followUpStatus = query.followUpStatus;
    const range = dayRange({ from: query.from, to: query.to });
    if (range) where.createdAt = range;
    return where;
  }

  private async listWithSummary(where: Record<string, unknown>, page: number, pageSize: number): Promise<RatingsListView> {
    const [rows, total, agg] = await Promise.all([
      this.ratings
        .find(where)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf({ page, pageSize }))
        .limit(pageSize)
        .lean<StoredRating[]>()
        .exec(),
      this.ratings.countDocuments(where),
      this.ratings
        .aggregate<{ _id: number; count: number }>([
          { $match: where },
          { $group: { _id: '$stars', count: { $sum: 1 } } },
        ])
        .exec(),
    ]);

    const breakdown: RatingSummary['breakdown'] = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
    let weighted = 0;
    let totalCount = 0;
    for (const bucket of agg) {
      const key = String(bucket._id) as keyof RatingSummary['breakdown'];
      if (key in breakdown) breakdown[key] = bucket.count;
      weighted += bucket._id * bucket.count;
      totalCount += bucket.count;
    }
    const average = totalCount > 0 ? Math.round((weighted / totalCount) * 10) / 10 : null;

    return {
      summary: { average, total: totalCount, breakdown },
      items: await this.presentMany(rows),
      page,
      pageSize,
      total,
    };
  }

  async listForOperator(
    actor: AuthenticatedUserActor,
    query: RatingsListQuery,
  ): Promise<RatingsListView> {
    if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
      throw new ApiException('PERMISSION_DENIED', 'Operator account required.');
    }
    const where = this.filterFor(query, new Types.ObjectId(actor.operatorId));
    return this.listWithSummary(where, query.page, query.pageSize);
  }

  async listForAdmin(
    actor: AuthenticatedUserActor,
    query: RatingsListQuery,
  ): Promise<RatingsListView> {
    if (actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Only platform staff can view all ratings.');
    }
    const where = this.filterFor(query);
    const limit = staffOperatorLimit(actor);
    if (limit) {
      // Staff limited to selected operators see only those operators' ratings
      const asked = where.operatorId;
      where.operatorId =
        asked instanceof Types.ObjectId
          ? limit.some((id) => id.equals(asked))
            ? asked
            : { $in: [] }
          : asked === undefined
            ? { $in: limit }
            : { $in: [] };
    }
    return this.listWithSummary(where, query.page, query.pageSize);
  }

  async getOne(
    actor: AuthenticatedUserActor,
    id: string,
    scope: 'operator' | 'admin',
  ): Promise<RatingView> {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rating not found.');
    }
    const filter: Record<string, unknown> = { _id: new Types.ObjectId(id) };
    if (scope === 'operator') {
      if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
        throw new ApiException('PERMISSION_DENIED', 'Operator account required.');
      }
      filter.operatorId = new Types.ObjectId(actor.operatorId);
    } else if (actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Staff account required.');
    } else {
      const limit = staffOperatorLimit(actor);
      if (limit) filter.operatorId = { $in: limit };
    }
    const row = await this.ratings.findOne(filter).lean<StoredRating>().exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Rating not found.');
    return (await this.presentMany([row]))[0] as RatingView;
  }

  async markComplete(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    note: string | undefined,
    scope: 'operator' | 'admin',
  ): Promise<RatingView> {
    const existing = await this.getOne(actor, id, scope);
    if (existing.followUpStatus === 'COMPLETED') {
      return existing;
    }
    const now = new Date();
    const updated = await this.changes.run<StoredRating>({
      actor,
      client,
      action: 'rating.follow-up-completed',
      entityType: 'rating',
      before: { followUpStatus: existing.followUpStatus },
      ...(note?.trim() ? { reason: note.trim() } : {}),
      operatorIdOf: (record) => record.operatorId,
      apply: async (session) => {
        const row = await this.ratings
          .findOneAndUpdate(
            { _id: new Types.ObjectId(id) },
            {
              $set: {
                followUpStatus: 'COMPLETED',
                followUpCompletedAt: now,
                followUpCompletedBy: new Types.ObjectId(actor.userId),
                ...(note?.trim() ? { followUpNote: note.trim() } : {}),
              },
            },
            { returnDocument: 'after', session },
          )
          .lean<StoredRating>()
          .exec();
        if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Rating not found.');
        return row;
      },
      describe: (record) => ({
        followUpStatus: record.followUpStatus,
        stars: record.stars,
        pnr: record.pnr,
      }),
    });
    return (await this.presentMany([updated], now))[0] as RatingView;
  }
}

/**
 * The operators a platform staff member may see: undefined for staff who work across all
 * operators, otherwise the operators of their SELECTED_OPERATORS data scope.
 */
function staffOperatorLimit(actor: AuthenticatedUserActor): Types.ObjectId[] | undefined {
  if (hasPlatformScope(actor)) return undefined;
  return actor.dataScope.operatorIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
}
