import { type Connection, Types } from 'mongoose';
import { cityNamesOf, routeEnds } from '../trips/route_ends';
import { type SosAlert } from './schemas/sos.schema';

export interface SosDetails {
  id: string;
  route?: string;
  operatorName?: string;
  operatorPhone?: string;
  driverName?: string;
  driverPhone?: string;
  /** Where the bus last was; the alert's own position is `latitude` / `longitude`. */
  busLatitude?: number;
  busLongitude?: number;
  busSeenAt?: string;
}

type Row = Record<string, any> & { _id: Types.ObjectId };

async function rowsById(db: Connection, name: string, key: string, ids: Types.ObjectId[]): Promise<Map<string, Row>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .collection<Row>(name)
    .find({ [key]: { $in: ids } } as never)
    .toArray();
  return new Map(rows.map((row) => [String(row[key]), row]));
}

/**
 * Adds what a safety officer needs to act: route, operator, driver and where the bus is.
 * If any of it cannot be read, the alerts are still returned.
 */
export async function withSosDetails(db: Connection | undefined, alerts: SosAlert[]): Promise<(SosAlert & SosDetails)[]> {
  const base = alerts.map((alert) => ({ ...alert, id: String(alert._id) }));
  if (!db || alerts.length === 0) return base;
  try {
    const ids = (list: (Types.ObjectId | undefined | null)[]) => list.filter((id): id is Types.ObjectId => Boolean(id));
    const trips = await rowsById(db, 'trips', '_id', ids(alerts.map((a) => a.tripId)));
    const tripList = [...trips.values()];
    const [operators, crew, positions, cities] = await Promise.all([
      rowsById(db, 'operators', '_id', ids(alerts.map((a) => a.operatorId))),
      rowsById(db, 'operator_crew', '_id', ids(tripList.map((t) => t.driverId))),
      rowsById(db, 'live_tracking', 'tripId', ids(alerts.map((a) => a.tripId))),
      cityNamesOf(db, tripList as unknown as Parameters<typeof cityNamesOf>[1]),
    ]);
    // Older trips hold the driver's user id instead of the crew record's id
    const users = await rowsById(
      db,
      'users',
      '_id',
      ids(tripList.map((t) => t.driverId)).filter((id) => !crew.has(String(id))),
    );
    return base.map((alert) => {
      const trip = trips.get(String(alert.tripId));
      const operator = operators.get(String(alert.operatorId));
      const driver = crew.get(String(trip?.driverId)) ?? users.get(String(trip?.driverId));
      const position = positions.get(String(alert.tripId));
      const ends = trip ? routeEnds(trip as unknown as Parameters<typeof routeEnds>[0], cities) : undefined;
      return {
        ...alert,
        route: ends?.from && ends.to ? `${ends.from} to ${ends.to}` : undefined,
        operatorName: operator?.displayName || operator?.companyName,
        operatorPhone: operator?.contact?.supportPhone,
        driverName: trip?.driverName || driver?.name,
        driverPhone: driver?.phone,
        busLatitude: position?.latitude,
        busLongitude: position?.longitude,
        busSeenAt: position?.recordedAt ? new Date(position.recordedAt).toISOString() : undefined,
      };
    });
  } catch {
    return base;
  }
}
