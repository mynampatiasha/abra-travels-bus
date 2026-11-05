import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { SosCoreService } from '../sos_core.service';

describe('SosCoreService', () => {
  let service: SosCoreService;
  let mockSosAlertsModel: any;
  let mockContactsModel: any;
  let mockTripsModel: any;
  let mockBookingsModel: any;
  let mockAuditedChanges: any;
  let mockProofFiles: any;
  let mockLivePublisher: any;
  let mockEventRouter: any;

  const actor: any = {
    userId: new Types.ObjectId().toHexString(),
    role: 'STAFF',
    phone: '9876543210',
    name: 'Safety Agent',
  };
  const requestInfo: any = { ip: '127.0.0.1', userAgent: 'test-agent' };

  beforeEach(() => {
    mockSosAlertsModel = {
      countDocuments: jest.fn(),
      create: jest.fn(),
      findById: jest.fn(),
      find: jest.fn(),
    };
    mockContactsModel = {
      countDocuments: jest.fn(),
      create: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
      findByIdAndDelete: jest.fn(),
    };
    mockTripsModel = {
      findById: jest.fn(),
    };
    mockBookingsModel = {
      findById: jest.fn(),
    };
    mockAuditedChanges = {
      run: jest.fn().mockImplementation(async (change) => change.apply({} as any)),
      recordAudit: jest.fn().mockResolvedValue(undefined),
    };
    mockProofFiles = {
      attach: jest.fn().mockResolvedValue(undefined),
    };
    mockLivePublisher = {
      toStaff: jest.fn(),
      toOperator: jest.fn(),
      toTopic: jest.fn(),
    };
    mockEventRouter = {
      handle: jest.fn().mockResolvedValue(undefined),
    };

    service = new SosCoreService(
      mockSosAlertsModel,
      mockContactsModel,
      mockTripsModel,
      mockBookingsModel,
      mockAuditedChanges,
      mockProofFiles,
      mockLivePublisher,
      mockEventRouter,
    );
  });

  describe('getOpenSosCount (C15)', () => {
    it('returns count of active SOS alerts', async () => {
      mockSosAlertsModel.countDocuments.mockResolvedValue(3);
      const count = await service.getOpenSosCount();
      expect(count).toBe(3);
      expect(mockSosAlertsModel.countDocuments).toHaveBeenCalledWith({
        status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED'] },
      });
    });
  });

  describe('raiseCustomerSos', () => {
    it('creates SOS alert in TRIGGERED status and notifies staff', async () => {
      const createdAlert: any = {
        _id: new Types.ObjectId(),
        alertNumber: 'SOS-2026-1001',
        status: 'TRIGGERED',
        source: 'CUSTOMER',
      };
      mockSosAlertsModel.create.mockResolvedValue(createdAlert);

      const alert = await service.raiseCustomerSos(
        { userId: new Types.ObjectId().toHexString() } as any,
        { reason: 'Feeling unsafe', latitude: 17.385, longitude: 78.486 },
      );

      expect(alert.status).toBe('TRIGGERED');
      expect(mockSosAlertsModel.create).toHaveBeenCalled();
      expect(mockLivePublisher.toStaff).toHaveBeenCalledWith('sos.triggered', expect.anything());
    });
  });

  describe('acknowledgeSos', () => {
    it('acknowledges an alert and records audit log', async () => {
      const alertId = new Types.ObjectId();
      const mockAlert: any = {
        _id: alertId,
        alertNumber: 'SOS-2026-1002',
        status: 'TRIGGERED',
        operatorId: new Types.ObjectId(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });

      await service.acknowledgeSos(alertId.toHexString(), actor, requestInfo);

      expect(mockAlert.status).toBe('ACKNOWLEDGED');
      expect(mockAlert.acknowledgedBy).toEqual(new Types.ObjectId(actor.userId));
      expect(mockAuditedChanges.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'safety.sos.acknowledged',
        }),
      );
    });
  });

  describe('resolveSos', () => {
    it('resolves alert with reason and attaches proofs', async () => {
      const alertId = new Types.ObjectId();
      const mockAlert: any = {
        _id: alertId,
        alertNumber: 'SOS-2026-1003',
        status: 'ACKNOWLEDGED',
        operatorId: new Types.ObjectId(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });

      await service.resolveSos(
        alertId.toHexString(),
        actor,
        { reason: 'Passenger contacted and safe', proofFileIds: ['file-sos-proof'] },
        requestInfo,
      );

      expect(mockAlert.status).toBe('RESOLVED');
      expect(mockAlert.resolutionReason).toBe('Passenger contacted and safe');
      expect(mockProofFiles.attach).toHaveBeenCalledWith(['file-sos-proof'], expect.anything());
      expect(mockAuditedChanges.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'safety.sos.resolved',
        }),
      );
    });
  });

  describe('emergency contacts', () => {
    it('limits emergency contacts to 5', async () => {
      mockContactsModel.countDocuments.mockResolvedValue(5);

      await expect(
        service.addContact(actor.userId, {
          name: 'Friend',
          phone: '9876543210',
          relationship: 'Friend',
        }),
      ).rejects.toThrow(/at most 5 emergency contacts/i);
    });
  });
});
