import { Types } from 'mongoose';
import { LivePublisher } from '../../realtime/live_updates_channel.service';
import { SeatLocksService } from '../seat_locks_customer.service';

function build(toTopic: jest.Mock): SeatLocksService {
  const live = { toTopic } as unknown as LivePublisher;
  return new SeatLocksService({} as never, {} as never, {} as never, live);
}

describe('SeatLocksService seat-change announcements at shutdown', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('still announces a change once, after the short delay', () => {
    const toTopic = jest.fn();
    const service = build(toTopic);
    const tripId = new Types.ObjectId();
    service.announce(tripId);
    service.announce(tripId);
    jest.advanceTimersByTime(300);
    expect(toTopic).toHaveBeenCalledTimes(1);
    expect(toTopic).toHaveBeenCalledWith('trip', tripId.toHexString(), 'seat.changed', {
      tripId: tripId.toHexString(),
    });
  });

  it('clears pending announcements on module destroy, so nothing publishes after Redis closes', () => {
    const toTopic = jest.fn();
    const service = build(toTopic);
    service.announce(new Types.ObjectId());
    expect(jest.getTimerCount()).toBe(1);
    service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(1000);
    expect(toTopic).not.toHaveBeenCalled();
  });

  it('ignores announcements requested after module destroy', () => {
    const toTopic = jest.fn();
    const service = build(toTopic);
    service.onModuleDestroy();
    service.announce(new Types.ObjectId());
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(1000);
    expect(toTopic).not.toHaveBeenCalled();
  });
});
