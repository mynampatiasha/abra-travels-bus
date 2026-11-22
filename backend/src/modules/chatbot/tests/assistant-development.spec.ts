import { nextStopOf } from '../../drivers/drivers_assistant_tools';
import { type DriverTripView } from '../../drivers/driver_core_driver.service';
import { developmentAnswer } from '../assistant_development';
import { indiaDayRange, pnrArg, rupees, shortName } from '../assistant_registry';

describe('the development assistant', () => {
  // A customer's tools (no person has the admin and the customer tools together)
  const customer = (name: string) =>
    !['find_booking', 'refunds_waiting', 'kyc_waiting', 'sales_today'].includes(name);
  const run = async (
    text: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
    has: (name: string) => boolean = customer,
  ) => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const answer = await developmentAnswer({
      text,
      history,
      has,
      call: (name, args = {}) => {
        calls.push({ name, args });
        return Promise.resolve(
          name.startsWith('propose_') ? { proposed: 'the change' } : { summary: `from ${name}` },
        );
      },
    });
    return { answer, calls };
  };

  it('reads cities, the date, seats and PNRs from the question', async () => {
    expect((await run('buses from Hyderabad to Bengaluru tomorrow')).calls[0]).toEqual({
      name: 'search_trips',
      args: { from: 'Hyderabad', to: 'Bengaluru', date: 'tomorrow' },
    });
    expect((await run('cancel seats 2A and 2B of abr1234567')).calls[0]!.args).toMatchObject({
      pnr: 'ABR1234567',
      seats: ['2A', '2B'],
    });
  });

  it('takes the PNR from earlier in the chat when the question says "it"', async () => {
    const { calls } = await run('cancel it', [
      { role: 'user', content: 'booking details ABR7654321' },
      { role: 'assistant', content: 'Booking ABR7654321 ...' },
    ]);
    expect(calls[0]).toMatchObject({ name: 'propose_cancel_booking', args: { pnr: 'ABR7654321' } });
  });

  it('asks for a delay reason, then proposes with the minutes it remembers', async () => {
    const first = await run('Report 30 min delay');
    expect(first.calls).toEqual([]);
    expect(first.answer).toContain('Tell me the reason for the delay');
    const second = await run('flat tyre', [
      { role: 'user', content: 'Report 30 min delay' },
      { role: 'assistant', content: first.answer! },
    ]);
    expect(second.calls[0]).toEqual({
      name: 'propose_report_delay',
      args: { minutes: 30, reason: 'flat tyre', proofNote: 'flat tyre' },
    });
    expect(second.answer).toContain('Nothing changes until you confirm');
  });

  it('puts safety first', async () => {
    expect((await run('someone is harassing me, cancel my booking')).calls[0]!.name).toBe(
      'safety_help',
    );
  });

  it('only uses tools the person has', async () => {
    const answer = await developmentAnswer({
      text: 'refunds waiting',
      history: [],
      has: (name) => name === 'refund_status',
      call: (name) => Promise.resolve({ summary: name }),
    });
    expect(answer).toBe('refund_status');
  });
});

describe('driver next stop', () => {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const trip = (status: string, delayMinutes?: number): DriverTripView =>
    ({
      id: 't',
      tripCode: 'TRP-1',
      route: { from: 'A', to: 'B' },
      status,
      departureAt: at(-30),
      arrivalAt: at(300),
      ...(delayMinutes ? { delayMinutes } : {}),
      boardingPoints: [
        { pointId: 'p2', name: 'Second', time: at(-10) },
        { pointId: 'p1', name: 'First', time: at(-30) },
      ],
      droppingPoints: [{ pointId: 'd1', name: 'Last', time: at(300) }],
    }) as unknown as DriverTripView;

  it('is the first boarding point before the bus leaves', () => {
    expect(nextStopOf(trip('BOARDING'))?.name).toBe('First');
  });

  it('is the first stop still ahead on the road, counting the reported delay', () => {
    expect(nextStopOf(trip('IN_TRANSIT'))?.name).toBe('Last');
    expect(nextStopOf(trip('DELAYED', 20))?.name).toBe('Second');
  });
});

describe('tool helpers', () => {
  it('formats rupees, short names, PNRs and the India day', () => {
    expect(rupees(125_000)).toBe('₹1,250');
    expect(rupees(125_050)).toBe('₹1,250.50');
    expect(shortName('Priya Lakshmi Nair')).toBe('Priya N.');
    expect(shortName('Ravi')).toBe('Ravi');
    expect(pnrArg({ pnr: ' abr1234567 ' })).toBe('ABR1234567');
    expect(pnrArg({ pnr: 'DROP TABLE' })).toBeUndefined();
    const day = indiaDayRange(new Date('2026-11-21T20:00:00Z'));
    expect(day.day).toBe('2026-11-22');
    expect(day.from.toISOString()).toBe('2026-11-21T18:30:00.000Z');
  });
});
