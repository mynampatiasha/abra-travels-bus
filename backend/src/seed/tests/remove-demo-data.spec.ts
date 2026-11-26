import { changedField, neverUpdated } from '../remove-demo-data.service';
import { Types } from 'mongoose';
import { planText } from '../../remove-demo-data';

describe('demo removal rules (no database)', () => {
  it('a field the seed wrote that now differs is reported; extra fields are ignored', () => {
    const id = new Types.ObjectId();
    const seeded = { companyName: 'Sample Lines', status: 'ACTIVE', cityId: id, note: undefined };
    expect(
      changedField({ companyName: 'Sample Lines', status: 'ACTIVE', cityId: id, x: 1 }, seeded),
    ).toBeNull();
    expect(
      changedField({ companyName: 'Sample Lines', status: 'SUSPENDED', cityId: id }, seeded),
    ).toBe('status');
    expect(
      changedField(
        { companyName: 'Sample Lines', status: 'ACTIVE', cityId: id.toHexString() },
        seeded,
      ),
    ).toBeNull();
  });

  it('only a record saved once and never again counts as untouched', () => {
    const at = new Date('2026-11-01T10:00:00.000Z');
    expect(neverUpdated({ createdAt: at, updatedAt: new Date(at.getTime() + 1000) })).toBe(true);
    expect(neverUpdated({ createdAt: at, updatedAt: new Date(at.getTime() + 60_000) })).toBe(false);
    expect(neverUpdated({ createdAt: at })).toBe(false);
  });

  it('the dry run text lists what it would remove, what it keeps and why, and how to apply', () => {
    const text = planText(
      {
        decisions: [
          {
            collection: 'operators',
            id: 'a'.repeat(24),
            label: 'Sample Lines',
            remove: true,
            reason: '',
          },
          {
            collection: 'cities',
            id: 'b'.repeat(24),
            label: 'Sample City',
            remove: false,
            reason: 'used by a record in "routes"',
          },
        ],
        counts: { buses: 0, operators: 1, locations: 0, bus_types: 0, cities: 0 },
      },
      false,
    );
    expect(text).toContain('Dry run: nothing was changed');
    expect(text).toContain('operators  Sample Lines');
    expect(text).toContain('Sample City');
    expect(text).toContain('used by a record in "routes"');
    expect(text).toContain('--apply');
  });
});
