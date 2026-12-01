import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { LiveTrackingCoreService } from '../live_tracking_core.service';

describe('LiveTrackingCoreService', () => {
  let service: LiveTrackingCoreService;
  let mockTrackingModel: any;
  let mockBreadcrumbsModel: any;
  let mockTripsModel: any;
  let mockBookingsModel: any;
  let mockLivePublisher: any;
  let mockRateLimiter: any;

  const tripId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  beforeEach(() => {
    mockTrackingModel = {
      countDocuments: jest.fn(),
      findOneAndUpdate: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };
    mockBreadcrumbsModel = {
      bulkWrite: jest.fn().mockResolvedValue({}),
      find: jest.fn(),
    };
    mockTripsModel = {
      findById: jest.fn(),
      find: jest.fn(),
      // No crew record links the drivers in these tests
      db: { collection: jest.fn().mockReturnValue({ find: jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) }) }) },
    };
    mockBookingsModel = {
      findOne: jest.fn(),
    };
    mockLivePublisher = {
      toTopic: jest.fn(),
      toStaff: jest.fn(),
      toOperator: jest.fn(),
    };
    mockRateLimiter = {
      key: jest.fn().mockReturnValue('test-key'),
      hit: jest.fn().mockResolvedValue({ allowed: true, count: 1, retryAfterSeconds: 60 }),
    };

    service = new LiveTrackingCoreService(
      mockTrackingModel,
      mockBreadcrumbsModel,
      mockTripsModel,
      mockBookingsModel,
      mockLivePublisher,
      mockRateLimiter,
    );
  });

  describe('getLiveTripCount (C15)', () => {
    it('counts running trips that sent a position in the last 3 minutes, moving or stopped', async () => {
      mockTrackingModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([{ tripId }]) }),
        }),
      });
      mockTripsModel.countDocuments = jest.fn().mockResolvedValue(1);

      expect(await service.getLiveTripCount()).toBe(1);
      expect(mockTripsModel.countDocuments).toHaveBeenCalledWith(
        expect.objectContaining({ _id: { $in: [tripId] } }),
      );
    });
  });

  describe('recordLocation', () => {
    it('records location and stores breadcrumb', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'IN_TRANSIT',
        bus: { registrationNumber: 'AP 09 CD 4321' },
        route: 'Hyderabad to Bengaluru',
      };
      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockTrip),
        }),
      });

      const saved = {
        tripId,
        operatorId,
        busRegistration: 'AP 09 CD 4321',
        latitude: 17.385,
        longitude: 78.486,
        speed: 45,
        heading: 180,
        state: 'MOVING',
        recordedAt: new Date(),
      };
      const query = (value: unknown) => ({
        lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(value) }),
      });
      mockTrackingModel.findOneAndUpdate.mockReturnValue(query(saved));
      // First read: nothing stored yet. Later reads: the saved position.
      mockTrackingModel.findOne
        .mockReturnValueOnce({ select: jest.fn().mockReturnValue(query(null)) })
        .mockReturnValue(query(saved));

      const view = await service.recordLocation(tripId.toHexString(), driverId.toHexString(), {
        latitude: 17.385,
        longitude: 78.486,
        speed: 45,
        heading: 180,
      });

      expect(view.tripId).toBe(tripId.toHexString());
      expect(view.speed).toBe(45);
      expect(mockBreadcrumbsModel.bulkWrite).toHaveBeenCalled();
      expect(mockLivePublisher.toTopic).toHaveBeenCalledWith(
        'tracking',
        tripId.toHexString(),
        'tracking.location',
        expect.anything(),
      );
      expect(mockLivePublisher.toTopic).not.toHaveBeenCalledWith(
        'trip',
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );
    });

    it('denies location update if driver is not assigned', async () => {
      const otherDriverId = new Types.ObjectId();
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId: otherDriverId,
        status: 'IN_TRANSIT',
      };
      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockTrip),
        }),
      });

      await expect(
        service.recordLocation(tripId.toHexString(), driverId.toHexString(), {
          latitude: 17.385,
          longitude: 78.486,
        }),
      ).rejects.toThrow(ApiException);
    });

    it('rejects GPS updates for a trip in ARRIVED status', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'ARRIVED',
      };
      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockTrip),
        }),
      });

      await expect(
        service.recordLocation(tripId.toHexString(), driverId.toHexString(), {
          latitude: 17.385,
          longitude: 78.486,
        }),
      ).rejects.toThrow(/only accepted while the trip is active/);
    });

    it('rate limits GPS updates to one per 2 seconds', async () => {
      const mockTrip: any = {
        _id: tripId,
        operatorId,
        driverId,
        status: 'IN_TRANSIT',
      };
      mockTripsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockTrip),
        }),
      });
      mockRateLimiter.hit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 2 });

      await expect(
        service.recordLocation(tripId.toHexString(), driverId.toHexString(), {
          latitude: 17.385,
          longitude: 78.486,
        }),
      ).rejects.toThrow(/rate limited/);
    });
  });

  describe('getPublicTrackingByPnr', () => {
    it('returns anonymized tracking for a valid PNR without driver PII', async () => {
      const mockBooking: any = {
        _id: new Types.ObjectId(),
        pnr: 'ABRA123456',
        tripId,
        status: 'CONFIRMED',
      };
      mockBookingsModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(mockBooking),
          }),
        }),
      });

      mockTrackingModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            tripId,
            busRegistration: 'AP 09 CD 4321',
            latitude: 17.385,
            longitude: 78.486,
            speed: 50,
            heading: 180,
            state: 'MOVING',
            recordedAt: new Date(),
          }),
        }),
      });

      mockTripsModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue({
              _id: tripId,
              route: 'Hyderabad to Bengaluru',
              status: 'IN_TRANSIT',
            }),
          }),
        }),
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: tripId,
            route: 'Hyderabad to Bengaluru',
            status: 'IN_TRANSIT',
          }),
        }),
      });

      const res = await service.getPublicTrackingByPnr('ABRA123456', '127.0.0.1');

      expect(res.found).toBe(true);
      expect(res.latitude).toBe(17.385);
      expect((res as any).driverPhone).toBeUndefined();
    });

    it('rate limits public tracking lookups', async () => {
      mockRateLimiter.hit.mockResolvedValue({ allowed: false, count: 21, retryAfterSeconds: 60 });

      await expect(service.getPublicTrackingByPnr('ABRA123456', '1.2.3.4')).rejects.toThrow(ApiException);
    });
  });
});
