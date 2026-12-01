import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { TripSharingCoreService } from '../trip_sharing_core.service';

describe('TripSharingCoreService', () => {
  let service: TripSharingCoreService;
  let mockSharesModel: any;
  let mockTripsModel: any;
  let mockTrackingModel: any;
  let mockAuditedChanges: any;
  let mockEventRouter: any;

  const tripId = new Types.ObjectId();
  const actor: any = {
    userId: new Types.ObjectId().toHexString(),
  };

  beforeEach(() => {
    mockSharesModel = {
      create: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
      findById: jest.fn(),
      findOneAndUpdate: jest.fn(),
    };
    mockTripsModel = {
      findById: jest.fn(),
    };
    mockTrackingModel = {
      findOne: jest.fn(),
    };
    mockAuditedChanges = {
      run: jest.fn().mockImplementation(async (change) => change.apply({} as any)),
      recordAudit: jest.fn().mockResolvedValue(undefined),
    };
    mockEventRouter = {
      handle: jest.fn().mockResolvedValue(undefined),
    };

    service = new TripSharingCoreService(
      mockSharesModel,
      mockTripsModel,
      mockTrackingModel,
      mockAuditedChanges,
      mockEventRouter,
    );
  });

  describe('createShare', () => {
    it('creates share token and emits trip.shared domain event', async () => {
      const mockTrip: any = {
        _id: tripId,
        route: 'Hyderabad to Bengaluru',
        arrivalAt: new Date(Date.now() + 8 * 3600 * 1000),
      };
      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockTrip),
        }),
      });

      const shareId = new Types.ObjectId();
      mockSharesModel.create.mockResolvedValue({
        _id: shareId,
        token: 'sharetoken123',
      });

      const res = await service.createShare(actor, {
        tripId: tripId.toHexString(),
        sharedWithName: 'Mom',
        sharedWithPhone: '9876543210',
      });

      expect(res.shareId).toBe(shareId.toHexString());
      expect(res.shareUrl).toMatch(/^https:\/\/[^/]+\/track\/share\/[0-9a-f]{32}$/);
      expect(mockEventRouter.handle).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'trip.shared' }),
      );
    });
  });

  describe('getShareByToken', () => {
    it('returns inactive when share is revoked or trip has arrived', async () => {
      const mockShare: any = {
        _id: new Types.ObjectId(),
        tripId,
        isRevoked: false,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      mockSharesModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockShare),
        }),
      });

      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: tripId,
            status: 'ARRIVED',
            route: 'Hyderabad to Bengaluru',
          }),
        }),
      });

      const res = await service.getShareByToken('validtoken');
      expect(res.active).toBe(false);
      expect(res.message).toContain('Trip sharing has ended');
    });

    it('returns active live tracking when trip is in transit', async () => {
      const mockShare: any = {
        _id: new Types.ObjectId(),
        tripId,
        isRevoked: false,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      mockSharesModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockShare),
        }),
      });

      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: tripId,
            status: 'IN_TRANSIT',
            route: 'Hyderabad to Bengaluru',
            bus: { registrationNumber: 'AP 09 CD 4321' },
          }),
        }),
      });

      mockTrackingModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            tripId,
            latitude: 17.385,
            longitude: 78.486,
            speed: 55,
            heading: 180,
            state: 'MOVING',
            recordedAt: new Date(),
          }),
        }),
      });

      const res = await service.getShareByToken('validtoken');
      expect(res.active).toBe(true);
      expect(res.latitude).toBe(17.385);
      expect(res.speed).toBe(55);
    });
  });

  describe('revokeShare', () => {
    it('revokes share link and writes audit log', async () => {
      const shareId = new Types.ObjectId();
      const mockShare: any = {
        _id: shareId,
        customerId: new Types.ObjectId(actor.userId),
        isRevoked: false,
      };
      mockSharesModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockShare),
        }),
        exec: jest.fn().mockResolvedValue(mockShare),
      });
      mockSharesModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...mockShare,
          isRevoked: true,
        }),
      });

      const res = await service.revokeShare(shareId.toHexString(), actor, { ip: '127.0.0.1' } as any);

      expect(res.success).toBe(true);
      expect(mockSharesModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: shareId, isRevoked: false },
        { $set: { isRevoked: true } },
        expect.anything(),
      );
      expect(mockAuditedChanges.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'safety.share.revoked',
        }),
      );
    });

    it('throws INVALID_STATE when revoking an already revoked share', async () => {
      const shareId = new Types.ObjectId();
      const mockShare: any = {
        _id: shareId,
        customerId: new Types.ObjectId(actor.userId),
        isRevoked: true,
      };
      mockSharesModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockShare),
        }),
        exec: jest.fn().mockResolvedValue(mockShare),
      });
      mockSharesModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.revokeShare(shareId.toHexString(), actor, { ip: '127.0.0.1' } as any),
      ).rejects.toThrow('This share was already revoked or not found.');
    });
  });
});
