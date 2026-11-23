import { Types } from 'mongoose';
import { LiveTrackingModule } from '../live-tracking.module';
import { TopicAuthorizerRegistry, type TopicAuthorizer, type LiveSubject } from '../../realtime/live_updates_channel.service';

describe('Tracking topic authorization', () => {
  let module: LiveTrackingModule;
  let registry: TopicAuthorizerRegistry;
  let mockConnection: any;
  let registeredAuthorizer: TopicAuthorizer;

  const tripId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const conductorId = new Types.ObjectId();
  const customerId = new Types.ObjectId();
  const otherCustomerId = new Types.ObjectId();

  const tripDoc = {
    _id: tripId,
    operatorId,
    driverId,
    conductorId,
  };

  let mockBookingStatus = 'CONFIRMED';

  beforeEach(() => {
    mockBookingStatus = 'CONFIRMED';
    registry = {
      register: jest.fn().mockImplementation((auth: TopicAuthorizer) => {
        registeredAuthorizer = auth;
      }),
      get: jest.fn(),
    } as any;

    mockConnection = {
      collection: jest.fn().mockImplementation((name: string) => {
        if (name === 'trips') {
          return {
            findOne: jest.fn().mockImplementation((query) => {
              if (query._id?.equals?.(tripId) || query._id?.toString?.() === tripId.toString()) {
                return Promise.resolve(tripDoc);
              }
              return Promise.resolve(null);
            }),
          };
        }
        if (name === 'operator_crew') {
          // No crew record links these users
          return { find: jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) }) };
        }
        if (name === 'users') {
          return {
            findOne: jest.fn().mockImplementation((query) => {
              return Promise.resolve({
                _id: query._id,
                roleIds: [new Types.ObjectId()],
                operatorId,
              });
            }),
          };
        }
        if (name === 'roles') {
          return {
            countDocuments: jest.fn().mockImplementation((query) => {
              if (query.permissionKeys === 'trips.read') {
                return Promise.resolve(1);
              }
              return Promise.resolve(0);
            }),
          };
        }
        if (name === 'bookings') {
          return {
            findOne: jest.fn().mockImplementation((query) => {
              if (
                (query.tripId?.equals?.(tripId) || query.tripId?.toString?.() === tripId.toString()) &&
                (query.customerId?.equals?.(customerId) || query.customerId?.toString?.() === customerId.toString())
              ) {
                if (query.status?.$in && !query.status.$in.includes(mockBookingStatus)) {
                  return Promise.resolve(null);
                }
                return Promise.resolve({
                  _id: new Types.ObjectId(),
                  tripId,
                  customerId,
                  status: mockBookingStatus,
                });
              }
              return Promise.resolve(null);
            }),
          };
        }
        return {};
      }),
    };

    module = new LiveTrackingModule(registry, mockConnection);
    module.onModuleInit();
  });

  it('registers the tracking topic authorizer', () => {
    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'tracking' }),
    );
  });

  it('allows staff with trips.read', async () => {
    const staffSubject: LiveSubject = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'STAFF',
      sessionId: 'sess-1',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(staffSubject, tripId.toHexString());
    expect(allowed).toBe(true);
  });

  it('allows the trip operator staff', async () => {
    const operatorSubject: LiveSubject = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'OPERATOR_STAFF',
      sessionId: 'sess-2',
      permissionVersion: 1,
      operatorId: operatorId.toHexString(),
    };
    const allowed = await registeredAuthorizer.authorize(operatorSubject, tripId.toHexString());
    expect(allowed).toBe(true);
  });

  it('refuses operator staff of a different operator', async () => {
    const otherOpSubject: LiveSubject = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'OPERATOR_STAFF',
      sessionId: 'sess-3',
      permissionVersion: 1,
      operatorId: new Types.ObjectId().toHexString(),
    };
    mockConnection.collection = jest.fn().mockImplementation((name: string) => {
      if (name === 'trips') return { findOne: jest.fn().mockResolvedValue(tripDoc) };
      if (name === 'users') return { findOne: jest.fn().mockResolvedValue({ operatorId: new Types.ObjectId() }) };
      return {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) }),
      };
    });
    const allowed = await registeredAuthorizer.authorize(otherOpSubject, tripId.toHexString());
    expect(allowed).toBe(false);
  });

  it('allows the assigned driver', async () => {
    const driverSubject: LiveSubject = {
      userId: driverId.toHexString(),
      userType: 'DRIVER',
      sessionId: 'sess-4',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(driverSubject, tripId.toHexString());
    expect(allowed).toBe(true);
  });

  it('allows the assigned conductor', async () => {
    const conductorSubject: LiveSubject = {
      userId: conductorId.toHexString(),
      userType: 'DRIVER',
      sessionId: 'sess-5',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(conductorSubject, tripId.toHexString());
    expect(allowed).toBe(true);
  });

  it('refuses an unassigned driver', async () => {
    const otherDriverSubject: LiveSubject = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'DRIVER',
      sessionId: 'sess-6',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(otherDriverSubject, tripId.toHexString());
    expect(allowed).toBe(false);
  });

  it('allows a customer with an active booking on that trip', async () => {
    const customerSubject: LiveSubject = {
      userId: customerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-7',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(customerSubject, tripId.toHexString());
    expect(allowed).toBe(true);
  });

  it('allows a customer with a PARTIALLY_CANCELLED or COMPLETED booking', async () => {
    const customerSubject: LiveSubject = {
      userId: customerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-part',
      permissionVersion: 1,
    };
    mockBookingStatus = 'PARTIALLY_CANCELLED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(true);

    mockBookingStatus = 'COMPLETED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(true);
  });

  it('refuses a customer whose booking is INITIATED or EXPIRED', async () => {
    const customerSubject: LiveSubject = {
      userId: customerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-init',
      permissionVersion: 1,
    };
    mockBookingStatus = 'INITIATED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);

    mockBookingStatus = 'EXPIRED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);

    mockBookingStatus = 'PAYMENT_PENDING';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);

    mockBookingStatus = 'FAILED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);
  });

  it('refuses a customer whose booking is CANCELLED or REFUNDED', async () => {
    const customerSubject: LiveSubject = {
      userId: customerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-canc',
      permissionVersion: 1,
    };
    mockBookingStatus = 'CANCELLED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);

    mockBookingStatus = 'REFUNDED';
    expect(await registeredAuthorizer.authorize(customerSubject, tripId.toHexString())).toBe(false);
  });

  it('refuses a customer without a booking on that trip', async () => {
    const customerSubject: LiveSubject = {
      userId: otherCustomerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-8',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(customerSubject, tripId.toHexString());
    expect(allowed).toBe(false);
  });

  it('refuses when trip does not exist', async () => {
    const customerSubject: LiveSubject = {
      userId: customerId.toHexString(),
      userType: 'CUSTOMER',
      sessionId: 'sess-9',
      permissionVersion: 1,
    };
    const allowed = await registeredAuthorizer.authorize(customerSubject, new Types.ObjectId().toHexString());
    expect(allowed).toBe(false);
  });
});
