import { Types } from 'mongoose';
import { TrackingCustomerController } from '../tracking_customer';
import { ApiException } from '../../../common/errors/api-exception';
import type { AuthenticatedUserActor } from '../../../common/request-context/request-actor';

describe('TrackingCustomerController', () => {
  let controller: TrackingCustomerController;
  let mockTrackingService: any;
  let mockBookingsModel: any;

  const customerId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();

  const customerActor: AuthenticatedUserActor = {
    actorType: 'USER',
    userId: customerId.toHexString(),
    userType: 'CUSTOMER',
    sessionId: 'sess-1',
    permissionVersion: 1,
    roleIds: [],
    dataScope: { type: 'OWN_RECORDS', operatorIds: [] },
    mfaEnrollmentPending: false,
  };

  const bookingDoc = {
    _id: bookingId,
    customerId,
    tripId,
    status: 'CONFIRMED',
  };

  beforeEach(() => {
    mockTrackingService = {
      getPassengerTracking: jest.fn().mockResolvedValue({
        tripId: tripId.toHexString(),
        latitude: 17.385,
        longitude: 78.486,
      }),
    };

    mockBookingsModel = {
      findById: jest.fn().mockImplementation((id: Types.ObjectId) => ({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockImplementation(async () => {
            if (id.equals(bookingId)) {
              return { ...bookingDoc };
            }
            return null;
          }),
        }),
      })),
    };

    controller = new TrackingCustomerController(mockTrackingService, mockBookingsModel);
  });

  it('allows tracking for a CONFIRMED booking', async () => {
    const result = await controller.getBookingTracking(customerActor, bookingId.toHexString());
    expect(result).toBeDefined();
    expect(mockTrackingService.getPassengerTracking).toHaveBeenCalledWith(tripId.toHexString(), {
      boardingPointId: undefined,
      droppingPointId: undefined,
    });
  });

  it('allows tracking for a PARTIALLY_CANCELLED or COMPLETED booking', async () => {
    bookingDoc.status = 'PARTIALLY_CANCELLED';
    let result = await controller.getBookingTracking(customerActor, bookingId.toHexString());
    expect(result).toBeDefined();

    bookingDoc.status = 'COMPLETED';
    result = await controller.getBookingTracking(customerActor, bookingId.toHexString());
    expect(result).toBeDefined();
  });

  it('refuses tracking for INITIATED, EXPIRED, PAYMENT_PENDING, or FAILED booking', async () => {
    const unconfirmedStatuses = ['INITIATED', 'EXPIRED', 'PAYMENT_PENDING', 'FAILED'];
    for (const status of unconfirmedStatuses) {
      bookingDoc.status = status;
      await expect(
        controller.getBookingTracking(customerActor, bookingId.toHexString()),
      ).rejects.toThrow(
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          message: 'Cannot track a booking that is not confirmed.',
        }),
      );
    }
  });

  it('refuses tracking for CANCELLED or REFUNDED booking with clear message', async () => {
    for (const status of ['CANCELLED', 'REFUNDED']) {
      bookingDoc.status = status;
      await expect(
        controller.getBookingTracking(customerActor, bookingId.toHexString()),
      ).rejects.toThrow(
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          message: 'Cannot track a cancelled booking.',
        }),
      );
    }
  });

  it('refuses tracking if booking does not belong to customer', async () => {
    bookingDoc.status = 'CONFIRMED';
    const otherActor: AuthenticatedUserActor = {
      ...customerActor,
      userId: new Types.ObjectId().toHexString(),
    };
    await expect(
      controller.getBookingTracking(otherActor, bookingId.toHexString()),
    ).rejects.toThrow(
      expect.objectContaining({
        code: 'PERMISSION_DENIED',
      }),
    );
  });

  it('throws RESOURCE_NOT_FOUND if booking does not exist', async () => {
    await expect(
      controller.getBookingTracking(customerActor, new Types.ObjectId().toHexString()),
    ).rejects.toThrow(
      expect.objectContaining({
        code: 'RESOURCE_NOT_FOUND',
      }),
    );
  });
});
