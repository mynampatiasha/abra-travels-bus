/** Pure helpers: bus status, progress along the stops and schedule-based ETA. */

export const ACTIVE_TRIP_STATUSES = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'] as const;
/** No position for this long means "signal lost" (the customer app uses the same 3 minutes). */
export const STALE_AFTER_SECONDS = 180;

export type BusStatus = 'NOT_STARTED' | 'LIVE' | 'DELAYED' | 'SIGNAL_LOST' | 'ARRIVED' | 'CANCELLED';

export interface PointLike {
  pointId?: unknown;
  name: string;
  time: Date;
  location?: { coordinates?: number[] };
}

export interface RouteTrip {
  status: string;
  arrivalAt?: Date;
  delayMinutes?: number;
  boardingPoints?: PointLike[];
  droppingPoints?: PointLike[];
}

export interface StopView {
  /** The trip's boarding or dropping point id. */
  pointId?: string;
  name: string;
  arrived: boolean;
  latitude: number;
  longitude: number;
  etaMinutes?: number;
}

export function isActiveTrip(status: string): boolean {
  return (ACTIVE_TRIP_STATUSES as readonly string[]).includes(status);
}

export function busStatus(tripStatus: string, secondsSinceFix: number | undefined): BusStatus {
  if (tripStatus === 'ARRIVED') return 'ARRIVED';
  if (tripStatus === 'CANCELLED') return 'CANCELLED';
  if (!isActiveTrip(tripStatus)) return 'NOT_STARTED';
  if (secondsSinceFix === undefined || secondsSinceFix >= STALE_AFTER_SECONDS) return 'SIGNAL_LOST';
  return tripStatus === 'DELAYED' ? 'DELAYED' : 'LIVE';
}

/** Minutes from now until a scheduled time plus the reported delay; never negative. */
export function minutesUntil(scheduled: Date | undefined, delayMinutes: number, now: Date): number | undefined {
  if (!scheduled) return undefined;
  const target = new Date(scheduled).getTime() + delayMinutes * 60_000;
  return Math.max(0, Math.round((target - now.getTime()) / 60_000));
}

interface XY {
  x: number;
  y: number;
}

/** Flat kilometre coordinates around a reference latitude; good enough to compare along a route. */
function toXY(latitude: number, longitude: number, refLatitude: number): XY {
  return {
    x: longitude * 111.32 * Math.cos((refLatitude * Math.PI) / 180),
    y: latitude * 110.57,
  };
}

/**
 * Progress along straight lines joining the stops that have coordinates, in time order.
 * It is approximate (not road distance). Returns no progress rather than a guess when
 * there are fewer than two located stops or the bus is more than 50 km from that line.
 */
export function routeProgress(
  trip: RouteTrip,
  position: { latitude: number; longitude: number } | undefined,
  now: Date,
): { progressPercent?: number; nextStopName?: string; stops: StopView[] } {
  const located = [...(trip.boardingPoints ?? []), ...(trip.droppingPoints ?? [])]
    .filter((p) => p.location?.coordinates?.length === 2)
    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

  const delay = trip.delayMinutes ?? 0;
  const active = isActiveTrip(trip.status);
  const stops: StopView[] = located.map((p) => ({
    ...(p.pointId ? { pointId: String(p.pointId) } : {}),
    name: p.name,
    arrived: trip.status === 'ARRIVED',
    longitude: p.location!.coordinates![0]!,
    latitude: p.location!.coordinates![1]!,
    etaMinutes: active ? minutesUntil(p.time, delay, now) : undefined,
  }));

  if (trip.status === 'ARRIVED') return { progressPercent: 100, stops };
  if (!active || !position || stops.length < 2) return { stops };

  const ref = stops[0]!.latitude;
  const line = stops.map((s) => toXY(s.latitude, s.longitude, ref));
  const here = toXY(position.latitude, position.longitude, ref);

  const along: number[] = [0];
  let best = { offRoute: Number.POSITIVE_INFINITY, at: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((here.x - a.x) * dx + (here.y - a.y) * dy) / (length * length)));
    const offRoute = Math.hypot(here.x - (a.x + t * dx), here.y - (a.y + t * dy));
    if (offRoute < best.offRoute) best = { offRoute, at: along[i - 1]! + t * length };
    along.push(along[i - 1]! + length);
  }

  const total = along[along.length - 1]!;
  if (total === 0 || best.offRoute > 50) return { stops };

  stops.forEach((stop, i) => {
    stop.arrived = best.at >= along[i]! - 0.3;
    if (stop.arrived) stop.etaMinutes = undefined;
  });

  return {
    progressPercent: Math.round((best.at / total) * 100),
    nextStopName: stops.find((s) => !s.arrived)?.name,
    stops,
  };
}
