import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { DriverRulesDriverService } from '../driver_rules_driver.service';

describe('DriverRulesDriverService', () => {
  let service: DriverRulesDriverService;

  let mockTripsModel: any;
  let mockDriverRulesModel: any;
  let mockRuleDefaultsModel: any;
  let mockTripChecksModel: any;
  let mockBookingsModel: any;
  let mockConnection: any;
  let mockOutbox: any;
  let mockAudit: any;
  let mockPermissions: any;
  let mockTripOperations: any;
  let mockTransactions: any;
  let storedChecks: any[];
  let tripDoc: any;

  const tripId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  const actor: any = {
    userId: driverId.toHexString(),
    userType: 'DRIVER',
    name: 'Driver Alex',
  };

  beforeEach(() => {
    tripDoc = {
      _id: tripId,
      driverId,
      operatorId,
      bus: { registrationNumber: 'KL-01-AB-1234' },
      route: 'Route 1',
      status: 'SCHEDULED',
    };
    mockTripsModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(tripDoc),
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(tripDoc),
        }),
      }),
    };
    mockDriverRulesModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
    };
    mockRuleDefaultsModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            pre: [
              { id: 'tyres', label: 'Tyres condition', level: 'BLOCK', active: true, scope: 'ALL', type: 'yesno', bad: 'No' },
              { id: 'clean', label: 'Bus cleanliness', level: 'WARN', active: true, scope: 'ALL', type: 'yesno', bad: 'No' },
            ],
            end: [
              { id: 'fuel', label: 'Fuel level', level: 'WARN', active: true, scope: 'ALL', type: 'choice', opts: ['Full','Low'], bad: 'Low' },
            ],
          }),
        }),
      }),
    };
    // Small in-memory tripChecks collection so history and "already saved" are really exercised
    storedChecks = [];
    const matches = (doc: any, filter: any) =>
      Object.entries(filter).every(([k, v]: [string, any]) =>
        v instanceof Types.ObjectId || v instanceof Date ? String(doc[k]) === String(v) : doc[k] === v,
      );
    const wrap = (value: any) => ({ exec: async () => value, lean: () => ({ exec: async () => value }) });
    mockTripChecksModel = {
      findOneAndUpdate: jest.fn().mockImplementation((filter: any, update: any, opts: any) => {
        let doc = storedChecks.find((d) => matches(d, filter));
        if (!doc) {
          if (!opts?.upsert) return wrap(null);
          doc = { _id: new Types.ObjectId(), ...filter, history: [], toObject() { return this; } };
          storedChecks.push(doc);
        }
        Object.assign(doc, update.$set ?? update);
        if (update.$push?.history) doc.history = [...doc.history, update.$push.history];
        return wrap(doc);
      }),
      findOne: jest.fn().mockImplementation((filter: any) => wrap(storedChecks.find((d) => matches(d, filter)) ?? null)),
      exists: jest.fn().mockImplementation((filter: any) => wrap(storedChecks.some((d) => matches(d, filter)) ? { _id: 1 } : null)),
      create: jest.fn().mockImplementation(async (docs: any[]) =>
        docs.map((d) => {
          const doc = { _id: new Types.ObjectId(), history: [], ...d, toObject() { return this; } };
          storedChecks.push(doc);
          return doc;
        }),
      ),
    };
    mockBookingsModel = {};
    const emptyCollection = () => ({
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) }),
    });
    mockConnection = { collection: jest.fn().mockImplementation(() => emptyCollection()) };
    mockOutbox = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockAudit = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockPermissions = {
      forActor: jest.fn().mockResolvedValue({ roleKeys: ['DRIVER'] }),
    };
    mockTripOperations = {
      startTrip: jest.fn().mockResolvedValue({ status: 'IN_TRANSIT' }),
      endTrip: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
    };
    mockTransactions = {
      run: jest.fn().mockImplementation(async (fn: any) => fn({})),
    };

    service = new DriverRulesDriverService(
      mockTripsModel,
      mockDriverRulesModel,
      mockRuleDefaultsModel,
      mockTripChecksModel,
      mockBookingsModel,
      mockConnection,
      mockOutbox,
      mockAudit,
      mockPermissions,
      mockTripOperations,
      mockTransactions,
    );
  });

  describe('submitPreTripChecklist', () => {
    it('throws VALIDATION_FAILED when blocking item failed without override', async () => {
      await expect(
        service.submitPreTripChecklist(
          tripId.toHexString(),
          driverId.toHexString(),
          actor,
          {
            odometer: 12000,
            items: [
              { id: 'tyres', label: 'Tyres condition', value: 'No' },
              { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
            ],
          },
        ),
      ).rejects.toThrow(ApiException);
    });

    it('allows start with override when blocking check failed but reason provided', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'No' },
            { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
          ],
          override: { reason: 'Tyre pressure topped up at garage before starting.' },
        },
      );

      expect(res.result).toBe('OVERRIDDEN');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });

    it('succeeds and records warning event when only warning check failed', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'Yes' },
            { id: 'clean', label: 'Bus cleanliness', value: 'No' },
          ],
        },
      );

      expect(res.result).toBe('WARNINGS');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });

    it('counts an unanswered blocking item as failed', async () => {
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
          items: [{ id: 'clean', label: 'Bus cleanliness', value: 'Yes' }],
        }),
      ).rejects.toThrow(/Tyres condition/);
      // the failed check is saved so the start hook can refuse the start
      expect(mockTripChecksModel.findOneAndUpdate).toHaveBeenCalled();
      const saved = mockTripChecksModel.findOneAndUpdate.mock.calls[0][1].$set;
      expect(saved.items.find((i: any) => i.id === 'tyres')).toMatchObject({ state: 'FAIL', level: 'BLOCK' });
    });

    it('ignores item ids the operator does not have, so a driver cannot invent items', async () => {
      const res = await service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
        items: [
          { id: 'tyres', label: 'x', value: 'Yes' },
          { id: 'clean', label: 'x', value: 'Yes' },
          { id: 'made-up', label: 'Made up', value: 'No' },
        ],
      });
      expect(res.result).toBe('PASSED');
      expect(res.items.map((i: any) => i.id)).toEqual(['tyres', 'clean']);
    });

    it('refuses a driver who is not assigned to the trip', async () => {
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), new Types.ObjectId().toHexString(), actor, { items: [] }),
      ).rejects.toThrow('You are not assigned to this trip.');
    });

    it('does not accept an override for an item of the locked Abra minimum', async () => {
      mockRuleDefaultsModel.findOne().lean().exec.mockResolvedValue({
        pre: [{ id: 'fit', label: 'Fit to drive', level: 'BLOCK', locked: true, active: true, scope: 'ALL', type: 'yesno', bad: 'No' }],
        end: [],
      });
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
          items: [{ id: 'fit', label: 'Fit', value: 'No' }],
          override: { reason: 'I feel fine' },
        }),
      ).rejects.toThrow(/cannot be overridden/);
    });

    it('succeeds with PASSED when all checks pass', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'Yes' },
            { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
          ],
        },
      );

      expect(res.result).toBe('PASSED');
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('submitEndTripChecklist', () => {
    it('submits end-of-trip check and ends trip', async () => {
      tripDoc.status = 'IN_TRANSIT'; // End of trip is only accepted after the bus has left
      const res = await service.submitEndTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12500,
          items: [
            { id: 'fuel', label: 'Fuel level', value: 'Full' },
          ],
        },
      );

      expect(res.check.result).toBe('PASSED');
      expect(mockTripOperations.endTrip).toHaveBeenCalledWith(tripId.toHexString(), driverId.toHexString());
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('trip states and earlier evidence (round 2, item 3)', () => {
    const ids = () => [tripId.toHexString(), driverId.toHexString(), actor] as const;
    const goodPre = { odometer: 1, items: [{ id: 'tyres', label: 'Tyres condition', value: 'Yes' }, { id: 'clean', label: 'Bus cleanliness', value: 'Yes' }] };
    const overridePre = {
      odometer: 2,
      items: [{ id: 'tyres', label: 'Tyres condition', value: 'No' }, { id: 'clean', label: 'Bus cleanliness', value: 'Yes' }],
      override: { reason: 'Spare fitted, going anyway' },
    };

    it.each(['SCHEDULED', 'BOARDING'])('accepts Before you start while the trip is %s', async (status) => {
      tripDoc.status = status;
      const res = await service.submitPreTripChecklist(...ids(), goodPre);
      expect(res.result).toBe('PASSED');
    });

    it.each(['DEPARTED', 'IN_TRANSIT', 'ARRIVED', 'DELAYED', 'CANCELLED', 'DRAFT'])('refuses Before you start when the trip is %s', async (status) => {
      tripDoc.status = status;
      await expect(service.submitPreTripChecklist(...ids(), goodPre)).rejects.toThrow(/can no longer be sent/);
      expect(storedChecks).toHaveLength(0);
    });

    it('a re-send before departure keeps the earlier submission, override reason and failed items', async () => {
      tripDoc.status = 'BOARDING';
      const first = await service.submitPreTripChecklist(...ids(), overridePre);
      expect(first.result).toBe('OVERRIDDEN');
      const second = await service.submitPreTripChecklist(...ids(), goodPre);
      expect(second.result).toBe('PASSED');
      expect(storedChecks).toHaveLength(1);
      const kept = storedChecks[0].history;
      expect(kept).toHaveLength(1);
      expect(kept[0].result).toBe('OVERRIDDEN');
      expect(kept[0].override.reason).toBe('Spare fitted, going anyway');
      expect(kept[0].items.find((i: any) => i.id === 'tyres').state).toBe('FAIL');
      expect(kept[0].warnings.join(' ')).toContain('Tyres condition');
    });

    it('a refused (failed) re-send does not wipe an earlier saved check either', async () => {
      tripDoc.status = 'SCHEDULED';
      await service.submitPreTripChecklist(...ids(), overridePre);
      await expect(
        service.submitPreTripChecklist(...ids(), { odometer: 3, items: [{ id: 'tyres', label: 'Tyres condition', value: 'No' }] }),
      ).rejects.toThrow(ApiException);
      expect(storedChecks[0].history[0].override.reason).toBe('Spare fitted, going anyway');
    });

    it('a re-send after the bus left is refused and the saved record is untouched', async () => {
      tripDoc.status = 'SCHEDULED';
      await service.submitPreTripChecklist(...ids(), overridePre);
      tripDoc.status = 'IN_TRANSIT';
      await expect(service.submitPreTripChecklist(...ids(), goodPre)).rejects.toThrow(/can no longer be sent/);
      expect(storedChecks[0].result).toBe('OVERRIDDEN');
      expect(storedChecks[0].override.reason).toBe('Spare fitted, going anyway');
      expect(storedChecks[0].history).toHaveLength(0);
    });

    const endBody = { odometer: 9, items: [{ id: 'fuel', label: 'Fuel level', value: 'Full' }] };

    it.each(['DEPARTED', 'IN_TRANSIT', 'DELAYED', 'ARRIVED'])('accepts End of trip when the trip is %s', async (status) => {
      tripDoc.status = status;
      const res = await service.submitEndTripChecklist(...ids(), endBody);
      expect(res.check.kind).toBe('END');
    });

    it.each(['SCHEDULED', 'BOARDING', 'CANCELLED', 'DRAFT'])('refuses End of trip when the trip is %s and saves nothing', async (status) => {
      tripDoc.status = status;
      await expect(service.submitEndTripChecklist(...ids(), endBody)).rejects.toThrow(/has not left yet/);
      expect(mockTripOperations.endTrip).not.toHaveBeenCalled();
      expect(storedChecks).toHaveLength(0);
    });

    it('a refused end (endTrip throws) leaves no END record and no audit row', async () => {
      tripDoc.status = 'IN_TRANSIT';
      mockTripOperations.endTrip.mockRejectedValueOnce(new ApiException('VALIDATION_FAILED', 'Trip is not in progress'));
      await expect(service.submitEndTripChecklist(...ids(), endBody)).rejects.toThrow('Trip is not in progress');
      expect(storedChecks).toHaveLength(0);
      expect(mockAudit.record).not.toHaveBeenCalled();
    });

    it('End of trip cannot be sent twice; the first record stays', async () => {
      tripDoc.status = 'IN_TRANSIT';
      await service.submitEndTripChecklist(...ids(), endBody);
      tripDoc.status = 'ARRIVED';
      await expect(
        service.submitEndTripChecklist(...ids(), { odometer: 10, items: [{ id: 'fuel', label: 'Fuel level', value: 'Low' }] }),
      ).rejects.toThrow(/already sent/);
      expect(storedChecks).toHaveLength(1);
      expect(storedChecks[0].odometer).toBe(9);
    });
  });
});
