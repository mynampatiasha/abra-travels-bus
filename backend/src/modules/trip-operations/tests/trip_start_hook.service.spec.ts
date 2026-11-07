import { Types } from 'mongoose';
import { TripStartHookService } from '../trip_start_hook.service';

describe('TripStartHookService', () => {
  let service: TripStartHookService;
  let mockTripChecksModel: any;

  beforeEach(() => {
    mockTripChecksModel = {
      findOne: jest.fn(),
    };
    service = new TripStartHookService(mockTripChecksModel);
  });

  it('allows trip start when no tripId or invalid tripId is given', async () => {
    const res = await service.canStartTrip('', 'driver-1');
    expect(res.allowed).toBe(true);
  });

  it('allows trip start when no pre-trip check exists yet (Phase 5 backward compatibility)', async () => {
    mockTripChecksModel.findOne.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
    });

    const res = await service.canStartTrip(new Types.ObjectId().toHexString(), 'driver-1');
    expect(res.allowed).toBe(true);
  });

  it('blocks trip start when a blocking check item failed without override reason', async () => {
    mockTripChecksModel.findOne.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            kind: 'PRE',
            result: 'FAILED',
            items: [
              { id: 'tyres', label: 'Tyres & Pressure Condition', level: 'BLOCK', state: 'FAIL' },
            ],
            override: null,
          }),
        }),
      }),
    });

    const res = await service.canStartTrip(new Types.ObjectId().toHexString(), 'driver-1');
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Blocking check failed: Tyres & Pressure Condition');
  });

  it('allows trip start when a blocking check has an override reason', async () => {
    mockTripChecksModel.findOne.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            kind: 'PRE',
            result: 'OVERRIDDEN',
            items: [
              { id: 'tyres', label: 'Tyres & Pressure Condition', level: 'BLOCK', state: 'FAIL' },
            ],
            override: { reason: 'Tyre pressure checked manually and topped up', author: 'Driver' },
          }),
        }),
      }),
    });

    const res = await service.canStartTrip(new Types.ObjectId().toHexString(), 'driver-1');
    expect(res.allowed).toBe(true);
  });

  it('allows trip start when only warning items failed', async () => {
    mockTripChecksModel.findOne.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            kind: 'PRE',
            result: 'WARNINGS',
            items: [
              { id: 'clean', label: 'Bus Cleanliness & Sanitization', level: 'WARN', state: 'FAIL' },
            ],
            override: null,
          }),
        }),
      }),
    });

    const res = await service.canStartTrip(new Types.ObjectId().toHexString(), 'driver-1');
    expect(res.allowed).toBe(true);
  });
});
