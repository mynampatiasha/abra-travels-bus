import {
  changePercent,
  csvCell,
  csvOf,
  indiaDay,
  rangeOf,
  rupees,
  startOfIndiaDay,
} from '../report_ranges';

describe('report ranges (India days)', () => {
  // 19 Nov 2026, 02:00 UTC = 07:30 India time
  const now = new Date('2026-11-19T02:00:00.000Z');

  it('an India day starts at 18:30 UTC the day before', () => {
    expect(indiaDay(new Date('2026-11-18T18:29:59.999Z'))).toBe('2026-11-18');
    expect(indiaDay(new Date('2026-11-18T18:30:00.000Z'))).toBe('2026-11-19');
    expect(startOfIndiaDay(now).toISOString()).toBe('2026-11-18T18:30:00.000Z');
  });

  it('today, 7 days and 30 days end now and start at an India midnight', () => {
    const today = rangeOf('today', now);
    expect(today.from.toISOString()).toBe('2026-11-18T18:30:00.000Z');
    expect(today.days).toEqual(['2026-11-19']);
    expect(today.previousFrom.toISOString()).toBe('2026-11-17T18:30:00.000Z');
    const week = rangeOf('7d', now);
    expect(week.days).toHaveLength(7);
    expect(week.days[0]).toBe('2026-11-13');
    expect(week.days[6]).toBe('2026-11-19');
    expect(week.from.toISOString()).toBe('2026-11-12T18:30:00.000Z');
    expect(rangeOf('90d', now).days).toHaveLength(90);
  });

  it('change against the previous period', () => {
    expect(changePercent(110, 100)).toBe(10);
    expect(changePercent(1, 3)).toBe(-66.7);
    expect(changePercent(5, 0)).toBeNull();
  });

  it('CSV cells are quoted and formula starts are neutralised', () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('+91 98765')).toBe('"\'+91 98765"');
    expect(csvCell(null)).toBe('""');
    expect(csvOf(['A', 'B'], [[1, 'x']])).toBe('"A","B"\r\n"1","x"\r\n');
    expect(rupees(10_001)).toBe('100.01');
  });
});
