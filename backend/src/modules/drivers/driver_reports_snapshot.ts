import { type Model, Types } from 'mongoose';
import { type BookingRow } from '../bookings/bookings_customer.service';
import { type Trip } from '../trips/schemas/trip.schema';
import { type TripCheck } from './schemas/trip-check.schema';
import { type DriverReportSnapshot, type DriverReportTotals } from './schemas/driver-report.schema';

export function parsePeriodDates(period: string, isWeekly: boolean): { start: Date; end: Date } {
  let start: Date;
  if (isWeekly) {
    if (period.includes('-W')) {
      const [yearStr, weekStr] = period.split('-W');
      const year = parseInt(yearStr || '2026', 10);
      const week = parseInt(weekStr || '1', 10);
      const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
      const dayOfWeek = simple.getUTCDay();
      const isoWeekStart = new Date(simple);
      isoWeekStart.setUTCDate(simple.getUTCDate() - ((dayOfWeek + 6) % 7));
      start = isoWeekStart;
    } else {
      start = new Date(`${period}T00:00:00.000Z`);
    }
    const end = new Date(start.getTime() + 7 * 86_400_000);
    return { start, end };
  } else {
    start = new Date(`${period}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 86_400_000);
    return { start, end };
  }
}

export async function computeDriverSnapshot(params: {
  operatorId: Types.ObjectId;
  driverId: Types.ObjectId;
  driverName: string;
  isWeekly: boolean;
  period: string;
  tripsModel: Model<Trip>;
  bookingsModel: Model<BookingRow>;
  tripChecksModel: Model<TripCheck>;
}): Promise<DriverReportSnapshot> {
  const { start, end } = parsePeriodDates(params.period, params.isWeekly);

  const trips = await params.tripsModel
    .find({
      $or: [{ driverId: params.driverId }, { driver: params.driverName }],
      status: { $nin: ['CANCELLED', 'DRAFT'] },
      departureAt: { $gte: start, $lt: end },
    })
    .sort({ departureAt: 1 })
    .lean<(Trip & { _id: Types.ObjectId })[]>()
    .exec();

  const tripIds = trips.map((t) => t._id);

  const bookings = tripIds.length
    ? await params.bookingsModel
        .find({
          tripId: { $in: tripIds },
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .lean<BookingRow[]>()
        .exec()
    : [];

  const checks = tripIds.length
    ? await params.tripChecksModel
        .find({
          tripId: { $in: tripIds },
        })
        .lean<TripCheck[]>()
        .exec()
    : [];

  // Real results recorded by Phase 5: no-shows per passenger (C13) and SOS alerts on these trips
  const db = params.tripsModel.db;
  const noShowByTrip = new Map<string, number>();
  let sosTotal = 0;
  if (db && tripIds.length) {
    const noShows = await db
      .collection('check_in_records')
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { tripId: { $in: tripIds }, status: 'NO_SHOW' } },
        { $group: { _id: '$tripId', n: { $sum: 1 } } },
      ])
      .toArray();
    for (const row of noShows) noShowByTrip.set(row._id.toString(), row.n);
    sosTotal = await db.collection('sos_alerts').countDocuments({ tripId: { $in: tripIds } });
  }

  const tripsDetail = trips.map((t) => {
    const tripBk = bookings.filter((b) => b.tripId && b.tripId.toString() === t._id.toString());
    const pre = checks.find((c) => c.tripId && c.tripId.toString() === t._id.toString() && c.kind === 'PRE');
    const endChk = checks.find((c) => c.tripId && c.tripId.toString() === t._id.toString() && c.kind === 'END');

    const o1 = pre?.odometer;
    const o2 = endChk?.odometer;
    const byOdo = o1 !== undefined && o2 !== undefined && o2 >= o1;
    // Only what the odometer says; no guessed distance
    const km = byOdo ? o2 - o1 : 0;

    const noshow = noShowByTrip.get(t._id.toString()) ?? 0;
    const hasWarnings = [pre, endChk].some(
      (c) => c && (c.result === 'WARNINGS' || c.result === 'OVERRIDDEN'),
    );

    return {
      id: t._id.toHexString(),
      tripCode: t.tripCode ?? '',
      route: t.route ?? '',
      depart: t.departureAt ? new Date(t.departureAt).toISOString() : '',
      status: t.status,
      done: t.status === 'ARRIVED',
      running: t.status === 'IN_TRANSIT' || t.status === 'BOARDING',
      pax: tripBk.reduce(
        (acc, b) => acc + ((b.passengers ?? []).filter((p) => (p as { status?: string }).status !== 'CANCELLED').length || 0),
        0,
      ),
      bookings: tripBk.length,
      noshow,
      delay: t.delayMinutes ?? 0,
      reason: t.delayReason ?? '',
      km,
      hours: (t.durationMinutes ?? 0) / 60,
      hasWarnings,
    };
  });

  const doneTrips = tripsDetail.filter((x) => x.done);
  const ranTrips = tripsDetail.filter((x) => x.done || x.running);
  const lateTrips = ranTrips.filter((x) => x.delay > 15);
  const onTime = ranTrips.length
    ? Math.round((100 * (ranTrips.length - lateTrips.length)) / ranTrips.length)
    : null;

  const totals: DriverReportTotals = {
    trips: tripsDetail.length,
    done: doneTrips.length,
    km: tripsDetail.reduce((acc, x) => acc + x.km, 0),
    hours: Math.round(doneTrips.reduce((acc, x) => acc + x.hours, 0)),
    pax: tripsDetail.reduce((acc, x) => acc + x.pax, 0),
    bookings: tripsDetail.reduce((acc, x) => acc + x.bookings, 0),
    noshow: tripsDetail.reduce((acc, x) => acc + x.noshow, 0),
    delays: tripsDetail.filter((x) => x.delay > 0).length,
    delayMin: tripsDetail.reduce((acc, x) => acc + x.delay, 0),
    onTime,
    sos: sosTotal,
    warn: tripsDetail.filter((x) => x.hasWarnings).length,
  };

  let days: any[] | null = null;
  if (params.isWeekly) {
    days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getTime() + i * 86_400_000);
      const ds = d.toISOString().slice(0, 10);
      const dayTrips = tripsDetail.filter((t) => t.depart.slice(0, 10) === ds);
      days.push({
        date: ds,
        trips: dayTrips.length,
        km: dayTrips.reduce((acc, t) => acc + t.km, 0),
        pax: dayTrips.reduce((acc, t) => acc + t.pax, 0),
        delays: dayTrips.filter((t) => t.delay > 0).length,
      });
    }
  }

  return {
    kind: params.isWeekly ? 'WEEKLY' : 'DAILY',
    period: params.period,
    driver: params.driverName,
    at: new Date().toISOString(),
    trips: tripsDetail,
    totals,
    days,
  };
}
