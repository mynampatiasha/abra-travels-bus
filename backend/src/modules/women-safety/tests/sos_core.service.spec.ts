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
      findOneAndUpdate: jest.fn(),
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

  describe('raiseCustomerSos: what the app may tell the customer', () => {
    const raise = () =>
      service.raiseCustomerSos({ userId: new Types.ObjectId().toHexString() } as any, { reason: 'Feeling unsafe' });
    const savedContacts = (contacts: unknown[]) =>
      mockContactsModel.find.mockReturnValue({ lean: () => ({ exec: () => Promise.resolve(contacts) }) });

    beforeEach(() => {
      mockSosAlertsModel.create.mockResolvedValue({ _id: new Types.ObjectId(), status: 'TRIGGERED' });
    });

    it('reports zero when no emergency contact is saved', async () => {
      savedContacts([]);
      await expect(raise()).resolves.toMatchObject({ emergencyContactCount: 0 });
    });

    it('reports how many saved contacts a message was asked for', async () => {
      savedContacts([
        { name: 'Mother', phone: '9876500001' },
        { name: 'Friend', phone: '9876500002' },
      ]);
      await expect(raise()).resolves.toMatchObject({ emergencyContactCount: 2 });
      expect(mockEventRouter.handle).toHaveBeenCalledTimes(2);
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
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });
      const updatedAlert = {
        ...mockAlert,
        status: 'ACKNOWLEDGED',
        acknowledgedBy: new Types.ObjectId(actor.userId),
      };
      mockSosAlertsModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(updatedAlert),
      });

      const res = await service.acknowledgeSos(alertId.toHexString(), actor, requestInfo);

      expect(res.status).toBe('ACKNOWLEDGED');
      expect(mockSosAlertsModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: alertId, status: 'TRIGGERED' },
        expect.anything(),
        expect.anything(),
      );
      expect(mockAuditedChanges.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'safety.sos.acknowledged',
        }),
      );
    });

    it('throws INVALID_STATE when acknowledging an already closed or missing alert', async () => {
      const alertId = new Types.ObjectId();
      const mockAlert: any = {
        _id: alertId,
        alertNumber: 'SOS-2026-1002',
        status: 'RESOLVED',
        operatorId: new Types.ObjectId(),
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });
      mockSosAlertsModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.acknowledgeSos(alertId.toHexString(), actor, requestInfo),
      ).rejects.toThrow('This SOS alert was already closed or not found.');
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
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });
      const resolvedAlert = {
        ...mockAlert,
        status: 'RESOLVED',
        resolutionReason: 'Passenger contacted and safe',
      };
      mockSosAlertsModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(resolvedAlert),
      });

      const res = await service.resolveSos(
        alertId.toHexString(),
        actor,
        { reason: 'Passenger contacted and safe', proofFileIds: ['file-sos-proof'] },
        requestInfo,
      );

      expect(res.status).toBe('RESOLVED');
      expect(res.resolutionReason).toBe('Passenger contacted and safe');
      expect(mockProofFiles.attach).toHaveBeenCalledWith(['file-sos-proof'], expect.anything(), expect.anything());
      expect(mockAuditedChanges.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'safety.sos.resolved',
        }),
      );
    });

    it('throws INVALID_STATE when resolving an alert that was already resolved', async () => {
      const alertId = new Types.ObjectId();
      const mockAlert: any = {
        _id: alertId,
        alertNumber: 'SOS-2026-1003',
        status: 'RESOLVED',
        operatorId: new Types.ObjectId(),
      };
      mockSosAlertsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockAlert),
        }),
        exec: jest.fn().mockResolvedValue(mockAlert),
      });
      mockSosAlertsModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.resolveSos(
          alertId.toHexString(),
          actor,
          { reason: 'Duplicate resolution' },
          requestInfo,
        ),
      ).rejects.toThrow('This SOS alert was already closed or not found.');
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
  it('tells the person who raised the SOS when staff acknowledge it', async () => {
    const raisedById = new Types.ObjectId();
    const alert = { _id: new Types.ObjectId(), status: 'ACKNOWLEDGED', raisedBy: 'CUSTOMER', raisedById };
    jest.spyOn(service, 'getSosById').mockResolvedValue({ ...alert, status: 'TRIGGERED' } as any);
    mockSosAlertsModel.findOneAndUpdate.mockReturnValue({ exec: jest.fn().mockResolvedValue(alert) });

    await service.acknowledgeSos(alert._id.toHexString(), actor, requestInfo);

    expect(mockEventRouter.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'sos.updated',
        payload: expect.objectContaining({ status: 'ACKNOWLEDGED', raisedById: raisedById.toHexString() }),
      }),
    );
  });

});
