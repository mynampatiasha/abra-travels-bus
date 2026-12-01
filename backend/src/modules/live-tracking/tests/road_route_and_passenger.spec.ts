import { Types } from 'mongoose';
import { LiveTrackingCoreService } from '../live_tracking_core.service';
import { RoadRouteService, samplePoints } from '../road_route.service';

const config = (provider: string, key?: string) =>
  ({ get: (name: string) => (name === 'MAPS_PROVIDER' ? provider : key) }) as never;
const path = [
  { latitude: 17.4, longitude: 78.5 },
  { latitude: 16.5, longitude: 80.6 },
];

describe('RoadRouteService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('never calls Google without MAPS_PROVIDER=google and a key', async () => {
    global.fetch = jest.fn() as never;
    expect(await new RoadRouteService(config('development', 'k')).roadLine(path)).toBeUndefined();
    expect(await new RoadRouteService(config('google')).trafficMinutes('a', path)).toBeUndefined();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('rounds the traffic time to minutes and asks Google once within the cache time', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ routes: [{ duration: '5430s' }] }) });
    global.fetch = fetchMock as never;
    const service = new RoadRouteService(config('google', 'k'));
    expect(await service.trafficMinutes('trip:stop', path)).toBe(91);
    expect(await service.trafficMinutes('trip:stop', path)).toBe(91);
    expect(service.peekMinutes('trip:stop')).toBe(91);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers undefined, not an error, when Google refuses or is unreachable', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 403 }).mockRejectedValueOnce(new Error('offline')) as never;
    const service = new RoadRouteService(config('google', 'k'));
    expect(await service.roadLine(path)).toBeUndefined();
    expect(await service.trafficMinutes('x', path)).toBeUndefined();
  });

  it('keeps both ends when it thins out the stops', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ latitude: i, longitude: i }));
    const sampled = samplePoints(many, 10);
    expect(sampled).toHaveLength(10);
    expect(sampled[0]).toBe(many[0]);
    expect(sampled[9]).toBe(many[29]);
  });
});

describe('LiveTrackingCoreService.getPassengerTracking', () => {
  const tripId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const boardingPointId = new Types.ObjectId();
  const droppingPointId = new Types.ObjectId();
  const query = (value: unknown) => ({ lean: () => ({ exec: async () => value }) });

  const service = (status: string) => {
    const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);
    const trip = {
      _id: tripId,
      operatorId,
      driverId,
      status,
      arrivalAt: inMinutes(300),
      boardingPoints: [
        { pointId: boardingPointId, name: 'Miyapur', address: 'Metro pillar 600', time: inMinutes(30), location: { coordinates: [78.36, 17.49] } },
      ],
      droppingPoints: [
        { pointId: droppingPointId, name: 'Benz Circle', address: 'Main road', time: inMinutes(300), location: { coordinates: [80.65, 16.49] } },
      ],
    };
    const rows: Record<string, unknown[]> = {
      operators: [{ _id: operatorId, companyName: 'Delta Tours', contact: { supportPhone: '04000000000' } }],
      operator_crew: [{ _id: driverId, phone: '9000000001' }],
      cities: [],
    };
    const trips = {
      findById: () => query(trip),
      db: { collection: (name: string) => ({ find: () => ({ toArray: async () => rows[name] ?? [] }) }) },
    };
    const tracking = { findOne: () => query(null) };
    return new LiveTrackingCoreService(tracking as never, {} as never, trips as never, {} as never, {} as never, {} as never);
  };
  const points = { boardingPointId: String(boardingPointId), droppingPointId: String(droppingPointId) };

  it('gives the time to the passenger’s own boarding point, the operator and the driver phone', async () => {
    const view = await service('IN_TRANSIT').getPassengerTracking(String(tripId), points);
    expect(view.operatorName).toBe('Delta Tours');
    expect(view.driverPhone).toBe('9000000001');
    expect(view.boardingStop).toMatchObject({ name: 'Miyapur', passed: false, etaSource: 'SCHEDULE' });
    expect(view.boardingStop?.etaMinutes).toBeGreaterThanOrEqual(29);
    expect(view.boardingStop?.etaMinutes).toBeLessThanOrEqual(30);
    expect(view.droppingStop?.etaMinutes).toBeGreaterThanOrEqual(299);
  });

  it('gives no driver phone and no countdown when the trip is not running', async () => {
    const view = await service('SCHEDULED').getPassengerTracking(String(tripId), points);
    expect(view.driverPhone).toBeUndefined();
    expect(view.boardingStop?.etaMinutes).toBeUndefined();
    expect(view.boardingStop?.passed).toBe(false);
  });
});
