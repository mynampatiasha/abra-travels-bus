import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { RUNNING_TRIP_STATUSES, SOLD_STATUSES } from './dashboard_admin_manage.service';
import { indiaDay, rangeOf } from './report_ranges';

/**
 * Operator dashboard (master plan E.1). The same definitions as the admin dashboard (contract C34),
 * always limited to one operator: the operator id comes from the signed-in user, never from the
 * request. Operator earnings = the operator fare of the sale: baseFarePaise (operator fare plus
 * Abra commission, before GST and fee) minus commissionPaise.
 */
export interface OperatorCard {
  key: string;
  label: string;
  /** null when there is no data for it (the customer rating: no reviews are collected yet). */
  value: number | null;
  unit: 'count' | 'paise' | 'percent';
  note: string;
  goTo: string;
}

export interface OperatorDashboardView {
  cards: OperatorCard[];
  attention: Array<{ key: string; title: string; count: number; goTo: string }>;
  bookingsByDay: Array<{ day: string; bookings: number }>;
  earningsByDay: Array<{ day: string; earningsPaise: number }>;
  bookingStatus: Array<{ status: string; count: number }>;
  occupancyByRoute: Array<{ route: string; occupancyPercent: number; trips: number }>;
}

const TZ = 'Asia/Kolkata';
const notDeleted = { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] };

@Injectable()
export class DashboardClientManageService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private col(name: string) {
    return this.connection.collection(name);
  }

  async dashboard(operatorId: Types.ObjectId, now = new Date()): Promise<OperatorDashboardView> {
    const today = rangeOf('today', now);
    const week = rangeOf('7d', now);
    const fortnight = { ...rangeOf('30d', now), days: [] as string[] };
    const twoWeeksFrom = new Date(today.from.getTime() - 13 * 86_400_000);
    for (let i = 0; i < 14; i += 1)
      fortnight.days.push(indiaDay(new Date(twoWeeksFrom.getTime() + i * 86_400_000 + 1)));
    const sold = { operatorId, status: { $in: [...SOLD_STATUSES] } };
    const in48h = new Date(now.getTime() + 48 * 3_600_000);
    const in7d = new Date(now.getTime() + 7 * 86_400_000);

    const [
      bookingsToday,
      earnings7d,
      occ7d,
      upcomingTrips,
      activeBuses,
      running,
      unassigned,
      expiringPapers,
      reportsWaiting,
      refundsOpen,
      ratingAgg,
    ] = await Promise.all([
      this.col('bookings').countDocuments({ ...sold, createdAt: { $gte: today.from, $lt: now } }),
      this.col('bookings')
        .aggregate<{ paise: number }>([
          { $match: { ...sold, createdAt: { $gte: week.from, $lt: now } } },
          {
            $group: {
              _id: null,
              paise: {
                $sum: { $subtract: ['$baseFarePaise', { $ifNull: ['$commissionPaise', 0] }] },
              },
            },
          },
        ])
        .toArray(),
      this.col('trips')
        .aggregate<{ booked: number; total: number }>([
          {
            $match: {
              operatorId,
              departureAt: { $gte: week.from, $lt: now },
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
        .toArray(),
      this.col('trips').countDocuments({
        operatorId,
        status: 'SCHEDULED',
        departureAt: { $gte: now, $lt: in7d },
      }),
      this.col('buses').countDocuments({ operatorId, status: 'ACTIVE', ...notDeleted }),
      this.col('trips')
        .find(
          { operatorId, status: { $in: [...RUNNING_TRIP_STATUSES] } },
          { projection: { _id: 1, driverId: 1 } },
        )
        .toArray(),
      this.col('trips').countDocuments({
        operatorId,
        status: 'SCHEDULED',
        departureAt: { $gte: now, $lt: in48h },
        $or: [{ driverId: null }, { driverId: { $exists: false } }],
      }),
      this.col('bus_documents').countDocuments({
        operatorId,
        validTill: { $gte: now, $lt: new Date(now.getTime() + 14 * 86_400_000) },
      }),
      this.col('driverReports').countDocuments({ operatorId, status: 'SUBMITTED' }),
      this.col('refunds').countDocuments({
        operatorId,
        status: { $in: ['INITIATED', 'PROCESSING'] },
      }),
      this.col('booking_ratings')
        .aggregate<{ avg: number; count: number }>([
          { $match: { operatorId } },
          { $group: { _id: null, avg: { $avg: '$stars' }, count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const liveNow = running.length
      ? await this.col('live_tracking').countDocuments({
          tripId: { $in: running.map((t) => t._id) },
          recordedAt: { $gte: new Date(now.getTime() - 5 * 60_000) },
        })
      : 0;
    const driversOnDuty = new Set(
      running.map((t) => (t.driverId ? String(t.driverId) : '')).filter(Boolean),
    ).size;
    const occ = occ7d[0];
    const ratingStat = ratingAgg[0];
    const ratingAvg = ratingStat && ratingStat.count > 0 ? Math.round(ratingStat.avg * 10) / 10 : null;
    const ratingCount = ratingStat?.count ?? 0;

    const cards: OperatorCard[] = [
      {
        key: 'bookingsToday',
        label: 'Bookings today',
        value: bookingsToday,
        unit: 'count',
        note: 'Paid bookings made today',
        goTo: '/bookings',
      },
      {
        key: 'earnings7d',
        label: 'Your earnings, 7 days',
        value: earnings7d[0]?.paise ?? 0,
        unit: 'paise',
        note: 'Your fare after Abra commission, before refunds',
        goTo: '/earnings',
      },
      {
        key: 'occupancy',
        label: 'Average occupancy',
        value: occ && occ.total > 0 ? Math.round((occ.booked / occ.total) * 100) : 0,
        unit: 'percent',
        note: 'Trips that left in the last 7 days',
        goTo: '/trips',
      },
      {
        key: 'upcomingTrips',
        label: 'Upcoming trips',
        value: upcomingTrips,
        unit: 'count',
        note: 'Open for booking in the next 7 days',
        goTo: '/trips',
      },
      {
        key: 'activeBuses',
        label: 'Active buses',
        value: activeBuses,
        unit: 'count',
        note: 'Buses ready to run',
        goTo: '/buses',
      },
      {
        key: 'liveNow',
        label: 'Buses live now',
        value: liveNow,
        unit: 'count',
        note: 'Sent a position in the last 5 minutes',
        goTo: '/live-tracking',
      },
      {
        key: 'driversOnDuty',
        label: 'Drivers on duty',
        value: driversOnDuty,
        unit: 'count',
        note: 'Driving a trip that is running',
        goTo: '/crew',
      },
      {
        key: 'rating',
        label: 'Customer rating',
        value: ratingAvg,
        unit: 'count',
        note:
          ratingAvg != null
            ? `${ratingAvg} / 5 from ${ratingCount} ${ratingCount === 1 ? 'review' : 'reviews'}`
            : 'No customer reviews yet',
        goTo: '/ratings',
      },
    ];
    const attention = [
      {
        key: 'noDriver',
        title: 'Trips in the next 48 hours without a driver',
        count: unassigned,
        goTo: '/trips',
      },
      {
        key: 'papers',
        title: 'Bus documents expiring in 14 days',
        count: expiringPapers,
        goTo: '/buses',
      },
      {
        key: 'reports',
        title: 'Driver reports waiting for your review',
        count: reportsWaiting,
        goTo: '/driver-reports',
      },
      { key: 'refunds', title: 'Refunds not paid yet', count: refundsOpen, goTo: '/bookings' },
    ];

    const [byDay, status, routes] = await Promise.all([
      this.col('bookings')
        .aggregate<{ _id: string; bookings: number; earnings: number }>([
          { $match: { ...sold, createdAt: { $gte: twoWeeksFrom, $lt: now } } },
          {
            $group: {
              _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: TZ } },
              bookings: { $sum: 1 },
              earnings: {
                $sum: { $subtract: ['$baseFarePaise', { $ifNull: ['$commissionPaise', 0] }] },
              },
            },
          },
        ])
        .toArray(),
      this.col('bookings')
        .aggregate<{ _id: string; count: number }>([
          { $match: { operatorId, createdAt: { $gte: week.from, $lt: now } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ])
        .toArray(),
      this.col('trips')
        .aggregate<{ _id: string; booked: number; total: number; trips: number }>([
          {
            $match: {
              operatorId,
              departureAt: { $gte: week.from, $lt: now },
              status: { $ne: 'CANCELLED' },
              'seatCounts.total': { $gt: 0 },
            },
          },
          {
            $group: {
              _id: '$route',
              booked: { $sum: '$seatCounts.booked' },
              total: { $sum: '$seatCounts.total' },
              trips: { $sum: 1 },
            },
          },
          { $sort: { trips: -1 } },
          { $limit: 10 },
        ])
        .toArray(),
    ]);
    const day = new Map(byDay.map((d) => [d._id, d]));
    return {
      cards,
      attention,
      bookingsByDay: fortnight.days.map((d) => ({ day: d, bookings: day.get(d)?.bookings ?? 0 })),
      earningsByDay: fortnight.days.map((d) => ({
        day: d,
        earningsPaise: day.get(d)?.earnings ?? 0,
      })),
      bookingStatus: status.map((s) => ({ status: s._id, count: s.count })),
      occupancyByRoute: routes.map((r) => ({
        route: r._id || 'Unknown route',
        trips: r.trips,
        occupancyPercent: r.total > 0 ? Math.round((r.booked / r.total) * 100) : 0,
      })),
    };
  }
}
