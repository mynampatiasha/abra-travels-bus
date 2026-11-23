import { Types } from 'mongoose';
import { routeEnds } from '../route_ends';

describe('routeEnds', () => {
  const origin = new Types.ObjectId();
  const destination = new Types.ObjectId();
  const names = new Map([
    [origin.toHexString(), 'Bengaluru'],
    [destination.toHexString(), 'Mysuru'],
  ]);

  it('names the real cities, not words of the route name', () => {
    expect(
      routeEnds({ route: 'Bengaluru to Mysuru Express', originCityId: origin, destinationCityId: destination }, names),
    ).toEqual({ from: 'Bengaluru', to: 'Mysuru' });
  });

  it('falls back to the route name for an old trip without cities', () => {
    expect(routeEnds({ route: 'Vijayawada to Guntur' }, new Map())).toEqual({ from: 'Vijayawada', to: 'Guntur' });
    expect(routeEnds({}, new Map())).toEqual({ from: '', to: '' });
  });
});
