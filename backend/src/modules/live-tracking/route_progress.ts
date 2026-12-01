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

type Place = { latitude: number; longitude: number };

/** The points of a Google encoded polyline (precision 5); none when the text is broken. */
export function decodeRoadLine(encoded: string | undefined): Place[] {
  if (!encoded) return [];
  const points: Place[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const next = (): number | undefined => {
    let shift = 0;
    let result = 0;
    while (index < encoded.length && shift < 35) {
      const chunk = encoded.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return undefined;
      result += (chunk % 32) * 2 ** shift;
      shift += 5;
      if (chunk < 32) return result % 2 === 1 ? -((result + 1) / 2) : result / 2;
    }
    return undefined;
  };
  while (index < encoded.length) {
    const dLat = next();
    const dLng = next();
    if (dLat === undefined || dLng === undefined) return [];
    latitude += dLat;
    longitude += dLng;
    points.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
  }
  return points;
}

/**
 * The nearest place on a line, from segment `from` on: how far off it is and how far along the
 * line it lies (both in km).
 */
function nearestOnLine(line: XY[], along: number[], here: XY, from = 0): { offRoute: number; at: number; segment: number } {
  let best = { offRoute: Number.POSITIVE_INFINITY, at: 0, segment: from };
  for (let i = from + 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((here.x - a.x) * dx + (here.y - a.y) * dy) / (length * length)));
    const offRoute = Math.hypot(here.x - (a.x + t * dx), here.y - (a.y + t * dy));
    if (offRoute < best.offRoute) best = { offRoute, at: along[i - 1]! + t * length, segment: i - 1 };
  }
  return best;
}

function lengthsAlong(line: XY[]): number[] {
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    along.push(along[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y));
  }
  return along;
}

/** How far a position is from the road line, in metres. */
export function metresFromLine(road: Place[], position: Place): number {
  const ref = position.latitude;
  const line = road.map((p) => toXY(p.latitude, p.longitude, ref));
  return nearestOnLine(line, lengthsAlong(line), toXY(position.latitude, position.longitude, ref)).offRoute * 1000;
}

/** Further than this from the planned road, with weak GPS allowed for, is off the route. */
export const OFF_ROUTE_METRES = 750;

/** Off route only when each of the latest positions is far from the road: one bad GPS fix is not enough. */
export function isOffRoute(road: Place[], latest: Place[], needed = 3): boolean {
  if (road.length < 2 || latest.length < needed) return false;
  return latest.slice(0, needed).every((p) => metresFromLine(road, p) > OFF_ROUTE_METRES);
}

/**
 * Progress along the road line when there is one, else along straight lines joining the stops
 * that have coordinates, in time order (approximate). Returns no progress rather than a guess
 * when there are fewer than two located stops or the bus is more than 50 km from the line.
 */
export function routeProgress(
  trip: RouteTrip,
  position: Place | undefined,
  now: Date,
  road: Place[] = [],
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
  const onRoad = road.length > 1;
  const line = (onRoad ? road : stops).map((p) => toXY(p.latitude, p.longitude, ref));
  const lengths = lengthsAlong(line);
  const best = nearestOnLine(line, lengths, toXY(position.latitude, position.longitude, ref));

  // Where each stop lies on that line, searched forwards so a road that doubles back stays in order
  let segment = 0;
  const along = stops.map((stop, i) => {
    if (!onRoad) return lengths[i]!;
    const found = nearestOnLine(line, lengths, toXY(stop.latitude, stop.longitude, ref), segment);
    segment = found.segment;
    return found.at;
  });

  const total = lengths[lengths.length - 1]!;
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
