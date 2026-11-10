import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { TripOperationsCoreService } from '../trip_operations_core.service';

describe('TripOperationsCoreService', () => {
  let service: TripOperationsCoreService;
  let mockTripsModel: any;
  let mockBookingsModel: any;
  let mockCheckInService: any;
  let mockTripStartHook: any;
  let mockLivePublisher: any;
  let mockProofFiles: any;
  let mockEventRouter: any;

  const tripId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  beforeEach(() => {
    mockTripsModel = {
      findById: jest.fn(),
    };
    mockBookingsModel = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
    };
    mockCheckInService = {
      finalizeManifestResults: jest.fn().mockResolvedValue(undefined),
    };
    mockTripStartHook = {
      canStartTrip: jest.fn().mockResolvedValue({ allowed: true }),
    };
    mockLivePublisher = {
      toTopic: jest.fn(),
      toStaff: jest.fn(),
      toOperator: jest.fn(),
    };
    mockProofFiles = {
      attach: jest.fn().mockResolvedValue(undefined),
    };
    mockEventRouter = {
      handle: jest.fn().mockResolvedValue(undefined),
    };

    service = new TripOperationsCoreService(
      mockTripsModel,
      mockBookingsModel,
      mockCheckInService,
      mockTripStartHook,
      mockLivePublisher,
      mockProofFiles,
      mockEventRouter,
    );
  });

  describe('boardTrip', () => {
    it('transitions trip status to BOARDING and records boardingStartedAt', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'SCHEDULED',
        save: jest.fn().mockResolvedValue(true),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      const result = await service.boardTrip(tripId.toHexString(), driverId.toHexString());

      expect(mockTrip.status).toBe('BOARDING');
      expect(mockTrip.boardingStartedAt).toBeInstanceOf(Date);
      expect(mockTrip.save).toHaveBeenCalled();
      expect(mockLivePublisher.toTopic).toHaveBeenCalledWith(
        'trip',
        tripId.toHexString(),
        'trip.status-changed',
        expect.objectContaining({ status: 'BOARDING' }),
      );
    });

    it('rejects boarding if trip is already CANCELLED', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'CANCELLED',
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      await expect(service.boardTrip(tripId.toHexString(), driverId.toHexString())).rejects.toThrow(ApiException);
    });
  });

  describe('startTrip (C14)', () => {
    it('starts trip when C14 hook allows it', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'BOARDING',
        save: jest.fn().mockResolvedValue(true),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });
      mockTripStartHook.canStartTrip.mockResolvedValue({ allowed: true });

      const result = await service.startTrip(tripId.toHexString(), driverId.toHexString());

      expect(mockTrip.status).toBe('IN_TRANSIT');
      expect(mockTrip.departedAt).toBeInstanceOf(Date);
      expect(mockTrip.save).toHaveBeenCalled();
      expect(mockEventRouter.handle).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'trip.started' }),
      );
    });

    it('rejects trip start when C14 hook disallows it', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'BOARDING',
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });
      mockTripStartHook.canStartTrip.mockResolvedValue({ allowed: false, reason: 'Checklist incomplete' });

      await expect(service.startTrip(tripId.toHexString(), driverId.toHexString())).rejects.toThrow(
        /Checklist incomplete/,
      );
    });
  });

  describe('delayTrip', () => {
    it('records delay minutes, reason, and attaches proofs', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'SCHEDULED',
        save: jest.fn().mockResolvedValue(true),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      await service.delayTrip(tripId.toHexString(), driverId.toHexString(), {
        delayMinutes: 30,
        reason: 'Heavy traffic on highway',
        proofFileIds: ['file-123'],
      });

      expect(mockTrip.status).toBe('DELAYED');
      expect(mockTrip.delayMinutes).toBe(30);
      expect(mockTrip.delayReason).toBe('Heavy traffic on highway');
      expect(mockTrip.delayedAt).toBeInstanceOf(Date);
      expect(mockProofFiles.attach).toHaveBeenCalledWith(['file-123'], {
        type: 'trip-delay',
        id: tripId,
        operatorId,
      });
    });

    it('validates delay minutes must be > 0', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'SCHEDULED',
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      await expect(
        service.delayTrip(tripId.toHexString(), driverId.toHexString(), {
          delayMinutes: 0,
          reason: 'No delay',
        }),
      ).rejects.toThrow(/greater than zero/);
    });
  });

  describe('endTrip (C12, C13)', () => {
    it('sets status ARRIVED, updates bookings to COMPLETED, and finalizes manifest', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'IN_TRANSIT',
        save: jest.fn().mockResolvedValue(true),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      await service.endTrip(tripId.toHexString(), driverId.toHexString());

      expect(mockTrip.status).toBe('ARRIVED');
      expect(mockTrip.arrivedAt).toBeInstanceOf(Date);
      expect(mockCheckInService.finalizeManifestResults).toHaveBeenCalledWith(tripId.toHexString());
      expect(mockBookingsModel.updateMany).toHaveBeenCalledWith(
        {
          tripId,
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
        },
        {
          $set: { status: 'COMPLETED' },
        },
      );
      expect(mockEventRouter.handle).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'trip.arrived' }),
      );
    });

    it('is idempotent if trip is already ARRIVED', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'ARRIVED',
        save: jest.fn(),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      const res = await service.endTrip(tripId.toHexString(), driverId.toHexString());
      expect(mockTrip.save).not.toHaveBeenCalled();
      expect(mockBookingsModel.updateMany).not.toHaveBeenCalled();
    });

    it('rejects ending a trip that has not departed yet (SCHEDULED or BOARDING)', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'SCHEDULED',
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      await expect(service.endTrip(tripId.toHexString(), driverId.toHexString())).rejects.toThrow(
        /has not departed yet/,
      );
    });

    it('handles concurrent endTrip calls idempotently (contract C12)', async () => {
      let status = 'IN_TRANSIT';
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        get status() {
          return status;
        },
        set status(s: string) {
          status = s;
        },
        save: jest.fn().mockImplementation(async () => {
          status = 'ARRIVED';
        }),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });

      // Run two endTrip calls concurrently
      const [res1, res2] = await Promise.all([
        service.endTrip(tripId.toHexString(), driverId.toHexString()),
        service.endTrip(tripId.toHexString(), driverId.toHexString()),
      ]);

      expect(res1.status).toBe('ARRIVED');
      expect(res2.status).toBe('ARRIVED');
      // The event router should have been called only once or idempotently
      expect(mockEventRouter.handle).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'trip.arrived' }),
      );
    });
  });

  describe('departTrip', () => {
    it('transitions trip status from BOARDING to DEPARTED and records departedAt', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'BOARDING',
        save: jest.fn().mockResolvedValue(true),
      };
      mockTripsModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(mockTrip) });
      mockTripStartHook.canStartTrip.mockResolvedValue({ allowed: true });

      await service.departTrip(tripId.toHexString(), driverId.toHexString());

      expect(mockTrip.status).toBe('DEPARTED');
      expect(mockTrip.departedAt).toBeInstanceOf(Date);
      expect(mockTrip.save).toHaveBeenCalled();
    });
  });
});
