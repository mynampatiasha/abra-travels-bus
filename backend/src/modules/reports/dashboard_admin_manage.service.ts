import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';

type Filter = Record<string, unknown>;
import { ApiException } from '../../common/errors/api-exception';
import { AUDIT_ACTION_LABELS } from '../audit-logs/audit_log_admin_manage.service';
import { type AuditAction } from '../audit-logs/schemas/audit-log.schema';
import {
  changePercent,
  csvOf,
  type DateRange,
  rangeOf,
  type RangeKey,
  rupees,
} from './report_ranges';

/**
 * Admin dashboard and reports (master plan Appendix D.1 and D.32). Read-only: every number is
 * counted from the real collections at the moment of the call, so a report always matches the
 * transactions. Money is integer paise.
 *
 * "Sold" bookings are the ones a customer paid for: CONFIRMED, PARTIALLY_CANCELLED, COMPLETED,
 * CANCELLED, REFUND_PENDING and REFUNDED (C2). Sales are counted on the day the booking was made
 * (India time). Gross sales = what customers paid (amountPaise); commission = Abra's commission on
 * the booking (commissionPaise) less the part given back when the operator refunded fare (the same
 * rule as the settlements: commission x refunded fare / paid fare, half up, never more than the
 * commission). So "commission earned" is what Abra really keeps.
 */
export const SOLD_STATUSES = [
  'CONFIRMED',
  'PARTIALLY_CANCELLED',
  'COMPLETED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export const CANCELLED_STATUSES = [
  'PARTIALLY_CANCELLED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export const RUNNING_TRIP_STATUSES = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'] as const;
export const REPORT_TYPES = [
  'sales',
  'operators',
  'routes',
  'cancellations',
  'refunds',
  'occupancy',
  'commission',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

const TZ = 'Asia/Kolkata';
const MAX_ROWS = 500;

export interface NumberCard {
  key: string;
  label: string;
  value: number | null;
  /** 'count', 'paise', 'percent' or 'rating', so the page formats it. */
  unit: 'count' | 'paise' | 'percent' | 'rating';
  /** Change against the previous period in percent, null when there is nothing to compare. */
  changePercent: number | null;
  note: string;
  /** Admin page that lists the records behind the number. */
  goTo: string;
}

export interface AttentionItem {
  key: string;
  title: string;
  count: number;
  goTo: string;
}

export interface DashboardView {
  range: RangeKey;
  from: string;
  cards: NumberCard[];
  attention: AttentionItem[];
  bookingsByDay: Array<{
    day: string;
    bookings: number;
    grossPaise: number;
    commissionPaise: number;
  }>;
  bookingStatus: Array<{ status: string; count: number }>;
  topRoutes: Array<{ route: string; bookings: number; grossPaise: number }>;
  topOperators: Array<{
    operatorId: string;
    operator: string;
    bookings: number;
    grossPaise: number;
  }>;
  latestActivity: Array<{
    at: string;
    action: string;
    label: string;
    actor: string;
    entityType: string;
  }>;
}

export interface ReportView {
  type: ReportType;
  range: RangeKey;
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  /** Only for the sales report: gross sales by India day. */
  byDay?: Array<{ day: string; bookings: number; grossPaise: number; commissionPaise: number }>;
  totals: Record<string, number>;
}

/**
 * Adds commissionKeptPaise to each booking: its commission less the share given back for fare the
 * operator refunded (completed refunds borne by the operator). Same maths as settlement_maths.ts
 * commissionReversalTotal, so the reports agree with the settlements.
 */
const commissionKeptStages = (): Array<Record<string, unknown>> => [
  {
    $lookup: {
      from: 'refunds',
      localField: '_id',
      foreignField: 'bookingId',
      pipeline: [
        { $match: { bearer: 'OPERATOR', status: 'COMPLETED' } },
        {
          $project: {
            _id: 0,
            fare: {
              $max: [
                0,
                {
                  $subtract: [
                    { $ifNull: ['$amountPaise', 0] },
                    { $max: [0, { $ifNull: ['$taxAndFeePaise', 0] }] },
                  ],
                },
              ],
            },
          },
        },
      ],
      as: '_operatorRefunds',
    },
  },
  {
    $addFields: {
      _commission: { $ifNull: ['$commissionPaise', 0] },
      _paidFare: {
        $max: [
          0,
          {
            $subtract: [
              { $ifNull: ['$baseFarePaise', 0] },
              { $max: [0, { $ifNull: ['$discountPaise', 0] }] },
            ],
          },
        ],
      },
      _refundedFare: { $sum: '$_operatorRefunds.fare' },
    },
  },
  {
    $addFields: {
      commissionKeptPaise: {
        $cond: [
          {
            $or: [
              { $lte: ['$_paidFare', 0] },
              { $lte: ['$_commission', 0] },
              { $lte: ['$_refundedFare', 0] },
            ],
          },
          '$_commission',
          {
            $subtract: [
              '$_commission',
              {
                $min: [
                  '$_commission',
                  {
                    $floor: {
                      $divide: [
                        {
                          $add: [
                            {
                              $multiply: [
                                2,
                                '$_commission',
                                { $min: ['$_refundedFare', '$_paidFare'] },
                              ],
                            },
                            '$_paidFare',
                          ],
                        },
                        { $multiply: [2, '$_paidFare'] },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  },
  { $project: { _operatorRefunds: 0, _commission: 0, _paidFare: 0, _refundedFare: 0 } },
];

const soldIn = (range: DateRange, from = range.from) => ({
  status: { $in: [...SOLD_STATUSES] },
  createdAt: { $gte: from, $lt: from === range.from ? range.to : range.from },
});

function idOf(value: unknown): string {
  if (value instanceof Types.ObjectId) return value.toHexString();
  return typeof value === 'string' ? value : '';
}

@Injectable()
export class DashboardAdminManageService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private col(name: string) {
    return this.connection.collection(name);
  }

  private async operatorNames(ids: unknown[]): Promise<Map<string, string>> {
    const objectIds = [...new Set(ids.map(idOf).filter((id) => Types.ObjectId.isValid(id)))].map(
      (id) => new Types.ObjectId(id),
    );
    if (objectIds.length === 0) return new Map();
    const rows = await this.col('operators')
      .find({ _id: { $in: objectIds } }, { projection: { displayName: 1, companyName: 1 } })
      .toArray();
    return new Map(rows.map((r) => [idOf(r._id), String(r.displayName || r.companyName || '')]));
  }

  private async salesTotals(
    match: Filter,
  ): Promise<{ bookings: number; grossPaise: number; commissionPaise: number }> {
    const [row] = await this.col('bookings')
      .aggregate<{ bookings: number; grossPaise: number; commissionPaise: number }>([
        { $match: match },
        ...commissionKeptStages(),
        {
          $group: {
            _id: null,
            bookings: { $sum: 1 },
            grossPaise: { $sum: '$amountPaise' },
            commissionPaise: { $sum: '$commissionKeptPaise' },
          },
        },
      ])
      .toArray();
    return {
      bookings: row?.bookings ?? 0,
      grossPaise: row?.grossPaise ?? 0,
      commissionPaise: row?.commissionPaise ?? 0,
    };
  }

  private async salesByDay(range: DateRange): Promise<DashboardView['bookingsByDay']> {
    const rows = await this.col('bookings')
      .aggregate<{ _id: string; bookings: number; grossPaise: number; commissionPaise: number }>([
        { $match: soldIn(range) },
        ...commissionKeptStages(),
        {
          $group: {
            _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: TZ } },
            bookings: { $sum: 1 },
            grossPaise: { $sum: '$amountPaise' },
            commissionPaise: { $sum: '$commissionKeptPaise' },
          },
        },
      ])
      .toArray();
    const byDay = new Map(rows.map((r) => [r._id, r]));
    return range.days.map((day) => ({
      day,
      bookings: byDay.get(day)?.bookings ?? 0,
      grossPaise: byDay.get(day)?.grossPaise ?? 0,
      commissionPaise: byDay.get(day)?.commissionPaise ?? 0,
    }));
  }

  /** Booked seats over total seats of the trips that left in the range, in whole percent. */
  private async occupancy(from: Date, to: Date): Promise<number> {
    const [row] = await this.col('trips')
      .aggregate<{ booked: number; total: number }>([
        {
          $match: {
            departureAt: { $gte: from, $lt: to },
            status: { $ne: 'CANCELLED' },
            'seatCounts.total': { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            booked: { $sum: '$seatCounts.booked' },
            total: { $sum: '$seatCounts.total' },
          },
        },
      ])
      .toArray();
    return row && row.total > 0 ? Math.round((row.booked / row.total) * 100) : 0;
  }

  async dashboard(key: RangeKey, now = new Date()): Promise<DashboardView> {
    const range = rangeOf(key, now);
    const notDeleted = { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] };
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const in14Days = new Date(now.getTime() + 14 * 86_400_000);

    const [
      current,
      previous,
      activeOperators,
      joinedThisMonth,
      activeTrips,
      liveBuses,
      refundsPending,
      occupancy,
      previousOccupancy,
      ratingAgg,
    ] = await Promise.all([
      this.salesTotals(soldIn(range)),
      this.salesTotals(soldIn(range, range.previousFrom)),
      this.col('operators').countDocuments({ status: 'ACTIVE', ...notDeleted }),
      this.col('operators').countDocuments({
        status: 'ACTIVE',
        ...notDeleted,
        createdAt: { $gte: monthStart },
      }),
      this.col('trips').countDocuments({ status: { $in: [...RUNNING_TRIP_STATUSES] } }),
      this.col('live_tracking').countDocuments({
        recordedAt: { $gte: new Date(now.getTime() - 5 * 60_000) },
      }),
      this.col('refunds').countDocuments({ status: { $in: ['INITIATED', 'PROCESSING'] } }),
      this.occupancy(range.from, range.to),
      this.occupancy(range.previousFrom, range.from),
      this.col('booking_ratings')
        .aggregate<{ avg: number; count: number }>([
          { $group: { _id: null, avg: { $avg: '$stars' }, count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const ratingStat = ratingAgg[0];
    const ratingAvg = ratingStat && ratingStat.count > 0 ? Math.round(ratingStat.avg * 10) / 10 : null;
    const ratingCount = ratingStat?.count ?? 0;

    const cards: NumberCard[] = [
      {
        key: 'bookings',
        label: 'Bookings',
        value: current.bookings,
        unit: 'count',
        changePercent: changePercent(current.bookings, previous.bookings),
        note: 'Paid bookings made in this period',
        goTo: '/bookings',
      },
      {
        key: 'gross',
        label: 'Gross sales',
        value: current.grossPaise,
        unit: 'paise',
        changePercent: changePercent(current.grossPaise, previous.grossPaise),
        note: 'What customers paid',
        goTo: '/reports?type=sales',
      },
      {
        key: 'commission',
        label: 'Commission earned',
        value: current.commissionPaise,
        unit: 'paise',
        changePercent: changePercent(current.commissionPaise, previous.commissionPaise),
        note: 'Abra commission on these bookings',
        goTo: '/reports?type=commission',
      },
      {
        key: 'operators',
        label: 'Active operators',
        value: activeOperators,
        unit: 'count',
        changePercent: null,
        note: `${joinedThisMonth} joined this month`,
        goTo: '/operators',
      },
      {
        key: 'trips',
        label: 'Active trips',
        value: activeTrips,
        unit: 'count',
        changePercent: null,
        note: 'Boarding, on the way or delayed',
        goTo: '/trips',
      },
      {
        key: 'live',
        label: 'Buses live now',
        value: liveBuses,
        unit: 'count',
        changePercent: null,
        note: 'Sent a position in the last 5 minutes',
        goTo: '/tracking',
      },
      {
        key: 'refunds',
        label: 'Refunds pending',
        value: refundsPending,
        unit: 'count',
        changePercent: null,
        note: 'Waiting for approval or payment',
        goTo: '/refunds',
      },
      {
        key: 'occupancy',
        label: 'Average occupancy',
        value: occupancy,
        unit: 'percent',
        changePercent: previousOccupancy === 0 ? null : occupancy - previousOccupancy,
        note: 'Booked seats of trips that left',
        goTo: '/reports?type=occupancy',
      },
      {
        key: 'rating',
        label: 'Customer rating',
        value: ratingAvg,
        unit: 'rating',
        changePercent: null,
        note:
          ratingAvg != null
            ? `${ratingAvg} / 5 from ${ratingCount} ${ratingCount === 1 ? 'review' : 'reviews'}`
            : 'No customer reviews yet',
        goTo: '/ratings',
      },
    ];

    const [kyc, sos, failedPayments, settlementsToApprove, expiringPapers, placeRequests] =
      await Promise.all([
        this.col('onboarding_submissions').countDocuments({ status: 'PENDING' }),
        this.col('sos_alerts').countDocuments({
          status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED'] },
        }),
        this.col('payments').countDocuments({
          status: 'FAILED',
          createdAt: { $gte: range.from, $lt: range.to },
        }),
        this.col('settlements').countDocuments({ status: 'DRAFT' }),
        this.col('bus_documents').countDocuments({
          validTill: { $gte: now, $lt: in14Days },
          ...notDeleted,
        }),
        this.col('place_requests').countDocuments({ status: 'PENDING' }),
      ]);
    const attention: AttentionItem[] = [
      { key: 'kyc', title: 'KYC waiting for review', count: kyc, goTo: '/reviews' },
      { key: 'sos', title: 'Open SOS alerts', count: sos, goTo: '/sos' },
      { key: 'payments', title: 'Failed payments', count: failedPayments, goTo: '/payments' },
      {
        key: 'settlements',
        title: 'Settlements to approve',
        count: settlementsToApprove,
        goTo: '/settlements',
      },
      {
        key: 'papers',
        title: 'Bus documents expiring in 14 days',
        count: expiringPapers,
        goTo: '/buses',
      },
      { key: 'places', title: 'Place requests', count: placeRequests, goTo: '/places' },
    ];

    const [bookingsByDay, statusRows, routeRows, operatorRows, activity] = await Promise.all([
      this.salesByDay(range),
      this.col('bookings')
        .aggregate<{ _id: string; count: number }>([
          { $match: { createdAt: { $gte: range.from, $lt: range.to } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ])
        .toArray(),
      this.byRoute(range, 5),
      this.byOperator(range, 5),
      this.col('audit_logs')
        .find({}, { projection: { at: 1, action: 1, actor: 1, entityType: 1 } })
        .sort({ at: -1 })
        .limit(8)
        .toArray(),
    ]);
    const names = await this.operatorNames(operatorRows.map((r) => r._id));
    const actorIds = activity
      .map((a) => (a.actor as { userId?: Types.ObjectId } | undefined)?.userId)
      .filter((id): id is Types.ObjectId => id instanceof Types.ObjectId);
    const people = actorIds.length
      ? await this.col('users')
          .find({ _id: { $in: actorIds } }, { projection: { name: 1, email: 1 } })
          .toArray()
      : [];
    const personName = new Map(people.map((p) => [idOf(p._id), String(p.name || p.email || '')]));

    return {
      range: key,
      from: range.from.toISOString(),
      cards,
      attention,
      bookingsByDay,
      bookingStatus: statusRows.map((r) => ({ status: r._id, count: r.count })),
      topRoutes: routeRows.map((r) => ({
        route: r._id || 'Unknown route',
        bookings: r.bookings,
        grossPaise: r.grossPaise,
      })),
      topOperators: operatorRows.map((r) => ({
        operatorId: idOf(r._id),
        operator: names.get(idOf(r._id)) ?? '',
        bookings: r.bookings,
        grossPaise: r.grossPaise,
      })),
      latestActivity: activity.map((a) => ({
        at: (a.at as Date | undefined)?.toISOString() ?? '',
        action: String(a.action ?? ''),
        label: AUDIT_ACTION_LABELS[a.action as AuditAction] ?? String(a.action ?? ''),
        actor: personName.get(idOf((a.actor as { userId?: unknown } | undefined)?.userId)) ?? '',
        entityType: String(a.entityType ?? ''),
      })),
    };
  }

  private byRoute(range: DateRange, limit = MAX_ROWS) {
    return this.col('bookings')
      .aggregate<{
        _id: string;
        bookings: number;
        grossPaise: number;
        commissionPaise: number;
        seatsBooked: number;
      }>([
        { $match: soldIn(range) },
        ...commissionKeptStages(),
        {
          $lookup: {
            from: 'trips',
            localField: 'tripId',
            foreignField: '_id',
            as: 'trip',
            pipeline: [{ $project: { route: 1 } }],
          },
        },
        {
          $group: {
            _id: { $ifNull: [{ $first: '$trip.route' }, ''] },
            bookings: { $sum: 1 },
            grossPaise: { $sum: '$amountPaise' },
            commissionPaise: { $sum: '$commissionKeptPaise' },
            seatsBooked: { $sum: { $size: { $ifNull: ['$passengers', []] } } },
          },
        },
        { $sort: { bookings: -1, _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
  }

  private byOperator(range: DateRange, limit = MAX_ROWS) {
    return this.col('bookings')
      .aggregate<{
        _id: unknown;
        bookings: number;
        grossPaise: number;
        commissionPaise: number;
        cancelled: number;
      }>([
        { $match: soldIn(range) },
        ...commissionKeptStages(),
        {
          $group: {
            _id: '$operatorId',
            bookings: { $sum: 1 },
            grossPaise: { $sum: '$amountPaise' },
            commissionPaise: { $sum: '$commissionKeptPaise' },
            cancelled: { $sum: { $cond: [{ $in: ['$status', [...CANCELLED_STATUSES]] }, 1, 0] } },
          },
        },
        { $sort: { grossPaise: -1 } },
        { $limit: limit },
      ])
      .toArray();
  }

  /** Bookings of the range with their trip and operator, newest first (the sales rows). */
  private async bookingRows(match: Filter): Promise<Array<Record<string, string | number | null>>> {
    const rows = await this.col('bookings')
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: MAX_ROWS },
        ...commissionKeptStages(),
        {
          $lookup: {
            from: 'trips',
            localField: 'tripId',
            foreignField: '_id',
            as: 'trip',
            pipeline: [{ $project: { route: 1, tripCode: 1 } }],
          },
        },
      ])
      .toArray();
    const names = await this.operatorNames(rows.map((r): unknown => r.operatorId));
    return rows.map((r) => {
      const trip = (r.trip as Array<{ route?: string; tripCode?: string }>)[0];
      const passengers = (r.passengers as Array<{ name?: string }> | undefined) ?? [];
      return {
        bookingId: idOf(r._id),
        pnr: String(r.pnr ?? ''),
        passenger: String(passengers[0]?.name ?? ''),
        route: trip?.route ?? '',
        trip: trip?.tripCode ?? '',
        operator: names.get(idOf(r.operatorId)) ?? '',
        amountPaise: Number(r.amountPaise ?? 0),
        commissionPaise: Number(r.commissionKeptPaise ?? r.commissionPaise ?? 0),
        status: String(r.status ?? ''),
        bookedAt: (r.createdAt as Date | undefined)?.toISOString() ?? '',
      };
    });
  }

  private searchFilter<T extends Record<string, string | number | null>>(
    rows: T[],
    search?: string,
  ): T[] {
    const q = search?.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      Object.values(row).some((v) => typeof v === 'string' && v.toLowerCase().includes(q)),
    );
  }

  async report(
    type: ReportType,
    key: RangeKey,
    search?: string,
    now = new Date(),
  ): Promise<ReportView> {
    const range = rangeOf(key, now);
    switch (type) {
      case 'sales': {
        const rows = this.searchFilter(await this.bookingRows(soldIn(range)), search);
        const byDay = await this.salesByDay(range);
        const totals = await this.salesTotals(soldIn(range));
        return {
          type,
          range: key,
          columns: ['PNR', 'Passenger', 'Route', 'Operator', 'Amount', 'Commission', 'Status'],
          rows,
          byDay,
          totals,
        };
      }
      case 'operators':
      case 'commission': {
        const grouped = await this.byOperator(range);
        const names = await this.operatorNames(grouped.map((r) => r._id));
        const rows = this.searchFilter(
          grouped.map((r) => ({
            key: idOf(r._id),
            operator: names.get(idOf(r._id)) ?? '',
            bookings: r.bookings,
            salesPaise: r.grossPaise,
            cancelled: r.cancelled,
            commissionPaise: r.commissionPaise,
          })),
          search,
        );
        const columns =
          type === 'operators'
            ? ['Operator', 'Bookings', 'Sales', 'Cancelled']
            : ['Operator', 'Bookings', 'Commission earned'];
        return {
          type,
          range: key,
          columns,
          rows,
          totals: {
            bookings: sum(rows, 'bookings'),
            salesPaise: sum(rows, 'salesPaise'),
            commissionPaise: sum(rows, 'commissionPaise'),
          },
        };
      }
      case 'routes': {
        const grouped = await this.byRoute(range);
        const seats = await this.col('trips')
          .aggregate<{ _id: string; booked: number; total: number }>([
            {
              $match: {
                departureAt: { $gte: range.from, $lt: range.to },
                status: { $ne: 'CANCELLED' },
                'seatCounts.total': { $gt: 0 },
              },
            },
            {
              $group: {
                _id: '$route',
                booked: { $sum: '$seatCounts.booked' },
                total: { $sum: '$seatCounts.total' },
              },
            },
          ])
          .toArray();
        const occ = new Map(
          seats.map((s) => [s._id, s.total > 0 ? Math.round((s.booked / s.total) * 100) : null]),
        );
        const rows = this.searchFilter(
          grouped.map((r) => ({
            key: r._id,
            route: r._id || 'Unknown route',
            bookings: r.bookings,
            salesPaise: r.grossPaise,
            occupancyPercent: occ.get(r._id) ?? null,
          })),
          search,
        );
        return {
          type,
          range: key,
          columns: ['Route', 'Bookings', 'Sales', 'Occupancy'],
          rows,
          totals: { bookings: sum(rows, 'bookings'), salesPaise: sum(rows, 'salesPaise') },
        };
      }
      case 'cancellations': {
        const rows = this.searchFilter(
          await this.bookingRows({
            status: { $in: [...CANCELLED_STATUSES] },
            $or: [
              { cancelledAt: { $gte: range.from, $lt: range.to } },
              { 'passengers.cancelledAt': { $gte: range.from, $lt: range.to } },
            ],
          }),
          search,
        );
        return {
          type,
          range: key,
          columns: ['PNR', 'Route', 'Operator', 'Amount', 'Booked'],
          rows,
          totals: { bookings: rows.length, amountPaise: sum(rows, 'amountPaise') },
        };
      }
      case 'refunds': {
        const refunds = await this.col('refunds')
          .find({ createdAt: { $gte: range.from, $lt: range.to } })
          .sort({ createdAt: -1 })
          .limit(MAX_ROWS)
          .toArray();
        const names = await this.operatorNames(refunds.map((r): unknown => r.operatorId));
        const rows = this.searchFilter(
          refunds.map((r) => ({
            key: idOf(r._id),
            refundNo: String(r.refundNo ?? ''),
            pnr: String(r.pnr ?? ''),
            operator: names.get(idOf(r.operatorId)) ?? '',
            amountPaise: Number(r.amountPaise ?? 0),
            paidBy:
              r.bearer === 'PLATFORM'
                ? 'Abra'
                : r.bearer === 'OPERATOR'
                  ? 'Operator'
                  : String(r.bearer ?? ''),
            status: String(r.status ?? ''),
            createdAt: (r.createdAt as Date | undefined)?.toISOString() ?? '',
          })),
          search,
        );
        return {
          type,
          range: key,
          columns: ['Refund', 'PNR', 'Amount', 'Paid by', 'Status'],
          rows,
          totals: { refunds: rows.length, amountPaise: sum(rows, 'amountPaise') },
        };
      }
      case 'occupancy': {
        const trips = await this.col('trips')
          .find(
            {
              departureAt: { $gte: range.from, $lt: range.to },
              status: { $ne: 'CANCELLED' },
              'seatCounts.total': { $gt: 0 },
            },
            { projection: { tripCode: 1, route: 1, operatorId: 1, seatCounts: 1, departureAt: 1 } },
          )
          .sort({ departureAt: -1 })
          .limit(MAX_ROWS)
          .toArray();
        const names = await this.operatorNames(trips.map((t): unknown => t.operatorId));
        const rows = this.searchFilter(
          trips.map((t) => {
            const seats = t.seatCounts as { booked?: number; total?: number } | undefined;
            return {
              key: idOf(t._id),
              trip: String(t.tripCode ?? ''),
              route: String(t.route ?? ''),
              operator: names.get(idOf(t.operatorId)) ?? '',
              booked: seats?.booked ?? 0,
              total: seats?.total ?? 0,
              occupancyPercent: seats?.total
                ? Math.round(((seats.booked ?? 0) / seats.total) * 100)
                : 0,
            };
          }),
          search,
        );
        return {
          type,
          range: key,
          columns: ['Trip', 'Route', 'Operator', 'Occupancy'],
          rows,
          totals: { trips: rows.length, booked: sum(rows, 'booked'), total: sum(rows, 'total') },
        };
      }
    }
  }

  /** The records behind one row (the inline detail panel): the bookings of that operator, route or trip. */
  async reportRows(
    type: ReportType,
    key: RangeKey,
    rowKey: string,
    now = new Date(),
  ): Promise<Array<Record<string, string | number | null>>> {
    const range = rangeOf(key, now);
    switch (type) {
      case 'operators':
      case 'commission':
        if (!Types.ObjectId.isValid(rowKey))
          throw new ApiException('RESOURCE_NOT_FOUND', 'Operator not found.');
        return this.bookingRows({ ...soldIn(range), operatorId: new Types.ObjectId(rowKey) });
      case 'routes': {
        const trips = await this.col('trips')
          .find({ route: rowKey }, { projection: { _id: 1 } })
          .toArray();
        return this.bookingRows({ ...soldIn(range), tripId: { $in: trips.map((t) => t._id) } });
      }
      case 'occupancy':
        if (!Types.ObjectId.isValid(rowKey))
          throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
        return this.bookingRows({
          status: { $in: [...SOLD_STATUSES] },
          tripId: new Types.ObjectId(rowKey),
        });
      case 'sales':
      case 'cancellations':
      case 'refunds': {
        const rows = await this.bookingRows({ pnr: rowKey.toUpperCase() });
        if (rows.length === 0) throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
        return rows;
      }
    }
  }

  async reportCsv(type: ReportType, key: RangeKey, search?: string): Promise<string> {
    const report = await this.report(type, key, search);
    return csvOf(...csvShape(report.type, report.rows));
  }

  async reportRowsCsv(type: ReportType, key: RangeKey, rowKey: string): Promise<string> {
    return csvOf(...csvShape('sales', await this.reportRows(type, key, rowKey)));
  }

  async dashboardCsv(key: RangeKey): Promise<string> {
    const view = await this.dashboard(key);
    const rows: unknown[][] = [
      ...view.cards.map((c) => [
        c.label,
        c.unit === 'paise' ? rupees(c.value ?? 0) : (c.value ?? '—'),
        c.unit === 'paise' ? 'Rs' : c.unit === 'percent' ? '%' : c.unit === 'rating' ? '/ 5' : '',
        c.note,
      ]),
      ...view.attention.map((a) => [a.title, a.count, '', 'Needs your attention']),
      ...view.bookingsByDay.map((d) => [
        `Bookings on ${d.day}`,
        d.bookings,
        '',
        `Gross Rs ${rupees(d.grossPaise)}, commission Rs ${rupees(d.commissionPaise)}`,
      ]),
    ];
    return csvOf(['Item', 'Value', 'Unit', 'Note'], rows);
  }
}

function sum(rows: ReadonlyArray<Record<string, string | number | null>>, field: string): number {
  return rows.reduce((total, row) => total + (typeof row[field] === 'number' ? row[field] : 0), 0);
}

/** Header and rows of a CSV file for one report type (money in rupees with two decimals). */
export function csvShape(
  type: ReportType,
  rows: ReadonlyArray<Record<string, string | number | null>>,
): [string[], unknown[][]] {
  const money = (v: string | number | null | undefined) => rupees(Number(v ?? 0));
  switch (type) {
    case 'sales':
    case 'cancellations':
      return [
        [
          'PNR',
          'Passenger',
          'Route',
          'Trip',
          'Operator',
          'Amount (Rs)',
          'Commission (Rs)',
          'Status',
          'Booked at',
        ],
        rows.map((r) => [
          r.pnr,
          r.passenger,
          r.route,
          r.trip,
          r.operator,
          money(r.amountPaise),
          money(r.commissionPaise),
          r.status,
          r.bookedAt,
        ]),
      ];
    case 'operators':
      return [
        ['Operator', 'Bookings', 'Sales (Rs)', 'Cancelled'],
        rows.map((r) => [r.operator, r.bookings, money(r.salesPaise), r.cancelled]),
      ];
    case 'commission':
      return [
        ['Operator', 'Bookings', 'Commission earned (Rs)'],
        rows.map((r) => [r.operator, r.bookings, money(r.commissionPaise)]),
      ];
    case 'routes':
      return [
        ['Route', 'Bookings', 'Sales (Rs)', 'Occupancy (%)'],
        rows.map((r) => [r.route, r.bookings, money(r.salesPaise), r.occupancyPercent ?? '']),
      ];
    case 'refunds':
      return [
        ['Refund', 'PNR', 'Operator', 'Amount (Rs)', 'Paid by', 'Status', 'Created at'],
        rows.map((r) => [
          r.refundNo,
          r.pnr,
          r.operator,
          money(r.amountPaise),
          r.paidBy,
          r.status,
          r.createdAt,
        ]),
      ];
    case 'occupancy':
      return [
        ['Trip', 'Route', 'Operator', 'Booked seats', 'Seats', 'Occupancy (%)'],
        rows.map((r) => [r.trip, r.route, r.operator, r.booked, r.total, r.occupancyPercent]),
      ];
  }
}
