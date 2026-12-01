import { Injectable, Logger, Optional } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';

export interface LatLng {
  latitude: number;
  longitude: number;
}

const ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
/** More than 10 intermediate points is billed at a higher Google rate. */
const MAX_INTERMEDIATES = 10;
const LINE_TTL_MS = 24 * 60 * 60 * 1000;
const ETA_FRESH_MS = 2 * 60 * 1000;
const ETA_USABLE_MS = 10 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE = 2000;

interface Cached<T> {
  value: T | undefined;
  at: number;
}

/** Keeps the first and last point and spreads the rest evenly. */
export function samplePoints(points: LatLng[], max: number): LatLng[] {
  if (points.length <= max) return points;
  if (max <= 1) return points.slice(0, max);
  return Array.from({ length: max }, (_, i) => points[Math.round((i * (points.length - 1)) / (max - 1))]!);
}

/**
 * Road line and traffic-based travel time from the Google Routes API. Used only when
 * MAPS_PROVIDER=google and MAPS_API_KEY is set. Every failure returns `undefined`, so the
 * caller falls back to straight lines and the timetable. Answers are cached in memory to keep
 * the number of paid requests low.
 */
@Injectable()
export class RoadRouteService {
  private readonly logger = new Logger(RoadRouteService.name);
  private readonly lines = new Map<string, Cached<string>>();
  private readonly etas = new Map<string, Cached<number>>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(@Optional() private readonly config?: AppConfigService) {}

  private get apiKey(): string | undefined {
    if (this.config?.get('MAPS_PROVIDER') !== 'google') return undefined;
    return this.config.get('MAPS_API_KEY') || undefined;
  }

  /** Encoded polyline of the road through these stops. */
  async roadLine(stops: LatLng[]): Promise<string | undefined> {
    if (!this.apiKey || stops.length < 2) return undefined;
    const key = stops.map((s) => `${s.latitude.toFixed(4)},${s.longitude.toFixed(4)}`).join('|');
    const hit = this.lines.get(key);
    if (hit && Date.now() - hit.at < (hit.value ? LINE_TTL_MS : FAILURE_TTL_MS)) return hit.value;
    return this.once(`line:${key}`, async () => {
      const route = await this.compute(stops, 'TRAFFIC_UNAWARE', 'routes.polyline.encodedPolyline');
      const value = route?.polyline?.encodedPolyline;
      this.remember(this.lines, key, value);
      return value;
    });
  }

  /** Minutes by road, with current traffic, from the first point through to the last. */
  async trafficMinutes(key: string, path: LatLng[]): Promise<number | undefined> {
    if (!this.apiKey || path.length < 2) return undefined;
    const hit = this.etas.get(key);
    if (hit && Date.now() - hit.at < (hit.value === undefined ? FAILURE_TTL_MS : ETA_FRESH_MS)) {
      return this.peekMinutes(key);
    }
    return this.once(`eta:${key}`, async () => {
      const route = await this.compute(path, 'TRAFFIC_AWARE', 'routes.duration');
      const seconds = Number.parseFloat(route?.duration ?? '');
      const value = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds / 60)) : undefined;
      this.remember(this.etas, key, value);
      return value;
    });
  }

  /** The last traffic answer, counted down by the time passed. Never calls Google. */
  peekMinutes(key: string): number | undefined {
    const hit = this.etas.get(key);
    if (!hit || hit.value === undefined) return undefined;
    const age = Date.now() - hit.at;
    if (age > ETA_USABLE_MS) return undefined;
    return Math.max(0, hit.value - Math.round(age / 60_000));
  }

  private async once<T>(key: string, work: () => Promise<T>): Promise<T> {
    const running = this.pending.get(key) as Promise<T> | undefined;
    if (running) return running;
    const promise = work().finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }

  private remember<T>(cache: Map<string, Cached<T>>, key: string, value: T | undefined): void {
    cache.delete(key);
    cache.set(key, { value, at: Date.now() });
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  }

  private async compute(
    path: LatLng[],
    routingPreference: 'TRAFFIC_AWARE' | 'TRAFFIC_UNAWARE',
    fieldMask: string,
  ): Promise<{ duration?: string; polyline?: { encodedPolyline?: string } } | undefined> {
    const waypoint = (p: LatLng) => ({ location: { latLng: { latitude: p.latitude, longitude: p.longitude } } });
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.apiKey!,
          'X-Goog-FieldMask': fieldMask,
        },
        body: JSON.stringify({
          origin: waypoint(path[0]!),
          destination: waypoint(path[path.length - 1]!),
          intermediates: samplePoints(path.slice(1, -1), MAX_INTERMEDIATES).map(waypoint),
          travelMode: 'DRIVE',
          routingPreference,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) {
        // The status is enough to find the cause; the key is never logged
        this.logger.warn(`Google Routes answered ${response.status}`);
        return undefined;
      }
      const body = (await response.json()) as {
        routes?: Array<{ duration?: string; polyline?: { encodedPolyline?: string } }>;
      };
      return body.routes?.[0];
    } catch (error) {
      this.logger.warn(`Google Routes could not be reached: ${error instanceof Error ? error.name : 'error'}`);
      return undefined;
    }
  }
}
