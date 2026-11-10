import { type Redis } from 'ioredis';
import { LivePublisher } from '../live_updates_channel.service';

describe('LivePublisher when Redis is closed', () => {
  it('does not leave an unhandled rejection when the publish fails', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const publish = jest.fn().mockRejectedValue(new Error('Connection is closed.'));
      const publisher = new LivePublisher({ publish } as unknown as Redis);
      expect(() => publisher.toTopic('trip', 'abc', 'seat.changed', { tripId: 'abc' })).not.toThrow();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(publish).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
