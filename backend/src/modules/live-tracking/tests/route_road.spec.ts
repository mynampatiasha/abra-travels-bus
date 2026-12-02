import { decodeRoadLine, isOffRoute, metresFromLine, routeProgress } from '../route_progress';

describe('the road line', () => {
  it('decodes a Google polyline', () => {
    expect(decodeRoadLine('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ]);
    expect(decodeRoadLine('_p~iF~ps|U_ulL')).toEqual([]);
    expect(decodeRoadLine(undefined)).toEqual([]);
  });

  // A road that goes east, then north
  const road = [
    { latitude: 17, longitude: 78 },
    { latitude: 17, longitude: 79 },
    { latitude: 18, longitude: 79 },
  ];

  it('measures progress along the road, not along a straight line between the stops', () => {
    const point = (name: string, latitude: number, longitude: number, hour: number) => ({
      pointId: name,
      name,
      time: new Date(Date.UTC(2026, 0, 1, hour)),
      location: { coordinates: [longitude, latitude] },
    });
    const trip = {
      status: 'IN_TRANSIT',
      boardingPoints: [point('Start', 17, 78, 1)],
      droppingPoints: [point('End', 18, 79, 5)],
    };
    // At the corner: about half the road, although it is far from the straight line
    const progress = routeProgress(trip, { latitude: 17, longitude: 79 }, new Date(), road);
    expect(progress.progressPercent).toBeGreaterThan(45);
    expect(progress.progressPercent).toBeLessThan(55);
    expect(progress.nextStopName).toBe('End');
  });

  it('calls a bus off route only when several positions in a row are far from the road', () => {
    expect(metresFromLine(road, { latitude: 17.001, longitude: 78.5 })).toBeCloseTo(111, -1);
    const far = { latitude: 17.05, longitude: 78.5 };
    const near = { latitude: 17.001, longitude: 78.5 };
    expect(isOffRoute(road, [far, far, far])).toBe(true);
    expect(isOffRoute(road, [far, near, far])).toBe(false);
    expect(isOffRoute(road, [far, far])).toBe(false);
    expect(isOffRoute([], [far, far, far])).toBe(false);
  });
});
