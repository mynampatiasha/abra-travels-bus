import { describe, expect, it, jest } from '@jest/globals';
import { Types } from 'mongoose';
import { TrackingAssistantTools } from '../tracking_assistant_tools';

const query = (value: unknown) => ({ lean: () => ({ exec: async () => value }) });

/** The answer of "where is my bus?" for a trip with no live position yet. */
async function summaryFor(trip: Record<string, unknown>): Promise<string> {
  let tool: { run: (context: unknown, args: unknown) => Promise<{ summary: string }> } | undefined;
  const booking = { pnr: 'ABRQBGU22M', status: 'CONFIRMED', tripId: new Types.ObjectId() };
  const tools = new TrackingAssistantTools(
    { register: jest.fn((t: never) => (tool = t)) } as never,
    {
      getPassengerTracking: async () => ({
        route: { from: 'A', to: 'B' },
        lastSeenSecondsAgo: 9999,
      }),
    } as never,
    { isOn: async () => true } as never,
    { findOne: () => query(booking) } as never,
    { findById: () => query({ departureAt: new Date(), ...trip }) } as never,
  );
  tools.onModuleInit();
  const answer = await tool!.run(
    { actor: { userId: new Types.ObjectId().toHexString() } },
    { pnr: 'ABRQBGU22M' },
  );
  return answer.summary;
}

describe('where_is_my_bus without a live position', () => {
  it('does not say a bus delayed before departure is on its way', async () => {
    const summary = await summaryFor({ status: 'DELAYED', delayMinutes: 30 });
    expect(summary).not.toContain('on its way');
    expect(summary).toContain('scheduled to leave');
    expect(summary).toContain('delayed by 30 minutes');
  });

  it('says a bus delayed after departure is on its way', async () => {
    const summary = await summaryFor({
      status: 'DELAYED',
      delayMinutes: 30,
      departedAt: new Date(),
    });
    expect(summary).toContain('on its way');
  });

  it('keeps "departs" for a trip that has not started', async () => {
    expect(await summaryFor({ status: 'BOARDING' })).toContain('It departs');
  });
});
