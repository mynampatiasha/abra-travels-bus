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

  const tripId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  const actor: any = {
    userId: driverId.toHexString(),
    userType: 'DRIVER',
    name: 'Driver Alex',
  };

  beforeEach(() => {
    const tripDoc: any = {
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
    mockTripChecksModel = {
      findOneAndUpdate: jest.fn().mockImplementation((filter: any, update: any) => ({
        exec: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(),
          ...update,
          toObject: function () {
            return this;
          },
        }),
      })),
      findOne: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(null),
          }),
        }),
      }),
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
      const saved = mockTripChecksModel.findOneAndUpdate.mock.calls[0][1];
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
});
