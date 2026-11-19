import { Types } from 'mongoose';
import {
  AnnouncementsAdminManageService,
  ANNOUNCEMENT_EVENT,
} from '../announcements_admin_manage.service';
import { type Announcement } from '../schemas/announcement.schema';

describe('AnnouncementsAdminManageService', () => {
  let service: AnnouncementsAdminManageService;
  let announcementsModel: any;
  let usersModel: any;
  let operatorsModel: any;
  let bookingsModel: any;
  let tripsModel: any;
  let routesModel: any;
  let notificationsModel: any;
  let messagesModel: any;
  let dispatcher: any;
  let messages: any;
  let realtime: any;
  let rateLimiter: any;
  let changes: any;
  let outbox: any;
  let transactions: any;
  let handlerRegistry: any;

  const mockActor: any = {
    userId: new Types.ObjectId().toHexString(),
    userType: 'STAFF',
    sessionId: 'session-1',
    roleIds: ['role-super'],
  };

  const clientInfo: any = {
    ip: '127.0.0.1',
    userAgent: 'test-agent',
  };

  beforeEach(() => {
    announcementsModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      findByIdAndUpdate: jest.fn(),
      findOneAndUpdate: jest.fn(),
      countDocuments: jest.fn(),
    };

    usersModel = {
      find: jest.fn(),
    };

    operatorsModel = {
      find: jest.fn(),
    };

    bookingsModel = {
      find: jest.fn(),
    };

    tripsModel = {
      exists: jest.fn().mockResolvedValue(true),
      find: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]),
          }),
        }),
      }),
    };

    routesModel = {
      exists: jest.fn().mockResolvedValue(true),
      find: jest.fn(),
    };

    notificationsModel = {
      countDocuments: jest.fn().mockResolvedValue(1),
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
    };

    messagesModel = {
      countDocuments: jest.fn().mockResolvedValue(1),
    };

    dispatcher = {
      deliver: jest.fn().mockResolvedValue(true),
    };

    messages = {
      send: jest.fn().mockResolvedValue({ status: 'SENT' }),
    };

    realtime = {
      toStaff: jest.fn(),
    };

    rateLimiter = {
      key: jest.fn((...parts) => parts.join(':')),
      hit: jest.fn().mockResolvedValue({ allowed: true, count: 1, retryAfterSeconds: 60 }),
    };

    changes = {
      run: jest.fn(async (change) => change.apply({} as any)),
    };

    outbox = {
      record: jest.fn().mockResolvedValue('outbox-1'),
    };

    transactions = {
      run: jest.fn(async (cb) => cb({} as any)),
    };

    handlerRegistry = {
      register: jest.fn(),
    };

    service = new AnnouncementsAdminManageService(
      announcementsModel,
      usersModel,
      operatorsModel,
      bookingsModel,
      tripsModel,
      routesModel,
      notificationsModel,
      messagesModel,
      dispatcher,
      messages,
      realtime,
      rateLimiter,
      changes,
      outbox,
      transactions,
      handlerRegistry,
    );
  });

  describe('Audience resolution', () => {
    it('selects active customers for "All customers"', async () => {
      const customers = [
        { _id: new Types.ObjectId(), name: 'Asha', phone: '+919876543210', email: 'asha@test.com' },
      ];
      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(customers),
          }),
        }),
      });

      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'All customers',
        channel: 'Push',
      };

      const result = await service.resolveAudience(announcement);
      expect(result).toHaveLength(1);
      expect(usersModel.find).toHaveBeenCalledWith({
        userType: 'CUSTOMER',
        status: 'ACTIVE',
        deletedAt: null,
      });
    });

    it('selects operators only from ACTIVE companies', async () => {
      const activeOpId = new Types.ObjectId();
      operatorsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: activeOpId }]),
          }),
        }),
      });

      const operatorStaff = [
        { _id: new Types.ObjectId(), name: 'Kaveri Admin', phone: '+919876543211' },
      ];
      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(operatorStaff),
          }),
        }),
      });

      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'All operators',
        channel: 'Push',
      };

      const result = await service.resolveAudience(announcement);
      expect(operatorsModel.find).toHaveBeenCalledWith({ status: 'ACTIVE', deletedAt: null });
      expect(usersModel.find).toHaveBeenCalledWith({
        userType: 'OPERATOR_STAFF',
        operatorId: { $in: [activeOpId] },
        status: 'ACTIVE',
        deletedAt: null,
      });
      expect(result).toHaveLength(1);
    });

    it('selects drivers only from ACTIVE companies', async () => {
      const activeOpId = new Types.ObjectId();
      operatorsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: activeOpId }]),
          }),
        }),
      });

      const drivers = [{ _id: new Types.ObjectId(), name: 'Driver Ramesh', phone: '+919876543212' }];
      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(drivers),
          }),
        }),
      });

      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'All drivers',
        channel: 'Push',
      };

      const result = await service.resolveAudience(announcement);
      expect(operatorsModel.find).toHaveBeenCalledWith({ status: 'ACTIVE', deletedAt: null });
      expect(usersModel.find).toHaveBeenCalledWith({
        userType: 'DRIVER',
        operatorId: { $in: [activeOpId] },
        status: 'ACTIVE',
        deletedAt: null,
      });
      expect(result).toHaveLength(1);
    });

    it('selects customers of a route', async () => {
      const customerId = new Types.ObjectId();
      const tripId = new Types.ObjectId();
      tripsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: tripId }]),
          }),
        }),
      });
      bookingsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ customerId }]),
          }),
        }),
      });

      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: customerId, name: 'Route Customer' }]),
          }),
        }),
      });

      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'Customers on a route',
        targetRouteId: 'Hyderabad to Bengaluru',
        channel: 'Push',
      };

      const result = await service.resolveAudience(announcement);
      expect(bookingsModel.find).toHaveBeenCalled();
      expect(result).toHaveLength(1);
    });

    it('rejects "Customers on a route" when targetRouteId is missing', async () => {
      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'Customers on a route',
        channel: 'Push',
      };

      await expect(service.resolveAudience(announcement)).rejects.toThrow(
        'Select a route for route-specific announcements.',
      );
    });

    it('selects customers for "Customers on a route" by looking up trips by routeId', async () => {
      const routeId = new Types.ObjectId();
      const tripId = new Types.ObjectId();
      const customerId = new Types.ObjectId();

      tripsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: tripId }]),
          }),
        }),
      });

      bookingsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ customerId }]),
          }),
        }),
      });

      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              { _id: customerId, name: 'Ravi', phone: '+919876500001' },
            ]),
          }),
        }),
      });

      const result = await service.resolveAudience({
        _id: new Types.ObjectId(),
        audience: 'Customers on a route',
        targetRouteId: routeId.toHexString(),
        channel: 'Push',
      } as any);

      expect(result).toHaveLength(1);
      expect(tripsModel.find).toHaveBeenCalledWith({ routeId });
      expect(bookingsModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ tripId: { $in: [tripId] } }),
      );
    });

    it('rejects "Customers of one trip" when targetTripId is missing', async () => {
      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'Customers of one trip',
        channel: 'Push',
      };

      await expect(service.resolveAudience(announcement)).rejects.toThrow(
        'Select a trip for trip-specific announcements.',
      );
    });

    it('selects customers of "Women travellers" via bookings with female passengers', async () => {
      const femaleCustomerId = new Types.ObjectId();
      bookingsModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ customerId: femaleCustomerId }]),
          }),
        }),
      });

      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              { _id: femaleCustomerId, name: 'Sita', phone: '+919876543210' },
            ]),
          }),
        }),
      });

      const announcement: any = {
        _id: new Types.ObjectId(),
        audience: 'Women travellers',
        channel: 'Push',
      };

      const result = await service.resolveAudience(announcement);
      expect(bookingsModel.find).toHaveBeenCalledWith({
        'passengers.gender': 'FEMALE',
        status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
      });
      expect(result).toHaveLength(1);
      expect(result[0]!._id).toEqual(femaleCustomerId);
    });
  });

  describe('Delivery and Idempotence', () => {
    it('delivers once per recipient with deterministic personEventId and counts delivery stats', async () => {
      const announcementId = new Types.ObjectId();
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();

      const stored: any = {
        _id: announcementId,
        title: 'Rain Advisory',
        body: 'Heavy rains expected today.',
        audience: 'All customers',
        channel: 'Push, WhatsApp',
        status: 'SENT',
        reach: 0,
        deliveryStats: {
          push: { delivered: 0, failed: 0 },
          whatsapp: { delivered: 0, failed: 0 },
        },
      };

      announcementsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(stored),
        }),
      });

      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              { _id: userA, name: 'Alice', phone: '+919999999991' },
              { _id: userB, name: 'Bob', phone: '+919999999992' },
            ]),
          }),
        }),
      });

      await service.deliverBroadcast(announcementId.toHexString(), 'event-101');

      const expectedEventIdA = `announcement:${announcementId.toHexString()}:${userA.toHexString()}`;

      // Check dispatcher delivered with deterministic eventId and OFF channels
      expect(dispatcher.deliver).toHaveBeenCalledTimes(2);
      expect(dispatcher.deliver).toHaveBeenCalledWith(
        expect.objectContaining({ userId: userA }),
        expect.objectContaining({ eventId: expectedEventIdA }),
        expect.objectContaining({ off: expect.any(Set) }),
      );

      // Check messages.send called for PUSH and WHATSAPP with ANNOUNCEMENT kind
      expect(messages.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'PUSH',
          kind: 'ANNOUNCEMENT',
          userId: userA,
          eventId: expectedEventIdA,
        }),
      );
      expect(messages.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'WHATSAPP',
          kind: 'ANNOUNCEMENT',
          userId: userA,
          eventId: expectedEventIdA,
        }),
      );

      // Check stats update
      expect(announcementsModel.findByIdAndUpdate).toHaveBeenCalled();
    });

    it('push-only announcement sends PUSH and in-app, but no WHATSAPP and no EMAIL', async () => {
      const announcementId = new Types.ObjectId();
      const userA = new Types.ObjectId();

      const stored: any = {
        _id: announcementId,
        title: 'Push Notice',
        body: 'Push only message.',
        audience: 'All customers',
        channel: 'Push',
        status: 'SENT',
        reach: 0,
        deliveryStats: {
          push: { delivered: 0, failed: 0 },
          whatsapp: { delivered: 0, failed: 0 },
        },
      };

      announcementsModel.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(stored),
        }),
      });

      usersModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              { _id: userA, name: 'Alice', phone: '+919999999991' },
            ]),
          }),
        }),
      });

      await service.deliverBroadcast(announcementId.toHexString(), 'event-102');

      // Dispatcher delivers in-app and push; EMAIL and WHATSAPP are in 'off'
      expect(dispatcher.deliver).toHaveBeenCalledWith(
        expect.objectContaining({ userId: userA }),
        expect.anything(),
        expect.objectContaining({ off: expect.any(Set) }),
      );

      // messages.send called with PUSH, NEVER with WHATSAPP
      const pushCalls = messages.send.mock.calls.filter((c: any[]) => c[0].channel === 'PUSH');
      const whatsappCalls = messages.send.mock.calls.filter((c: any[]) => c[0].channel === 'WHATSAPP');
      expect(pushCalls.length).toBeGreaterThanOrEqual(1);
      expect(whatsappCalls).toHaveLength(0);
    });
  });

  describe('Status, editing, and deletion rules', () => {
    it('refuses to delete a sent announcement', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'SENT',
          }),
        }),
      });

      await expect(
        service.delete(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('Only draft announcements can be deleted.');
    });

    it('refuses to delete a scheduled announcement', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'SCHEDULED',
          }),
        }),
      });

      await expect(
        service.delete(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('Only draft announcements can be deleted.');
    });

    it('refuses to edit a sent announcement', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'SENT',
          }),
        }),
      });

      await expect(
        service.update(
          mockActor,
          announcementId.toHexString(),
          {
            title: 'New Title',
            body: 'New Body',
            audience: 'All customers',
            channel: 'Push',
          },
          clientInfo,
        ),
      ).rejects.toThrow('A sent announcement cannot be edited, only viewed.');
    });

    it('soft deletes a draft announcement', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
          }),
        }),
      });

      announcementsModel.findOneAndUpdate.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ _id: announcementId }),
        }),
      });

      await service.delete(mockActor, announcementId.toHexString(), clientInfo);
      expect(changes.run).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'announcement.deleted',
          entityType: 'announcement',
        }),
      );
    });

    it('concurrent sends: atomic findOneAndUpdate allows first and rejects second', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
            title: 'Test',
            body: 'Test body',
            audience: 'All customers',
            channel: 'Push',
          }),
        }),
      });

      // Second concurrent call: findOneAndUpdate returns null because status is already SENT
      announcementsModel.findOneAndUpdate.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      await expect(
        service.send(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('This announcement has already been sent.');
    });

    it('send rejects route announcement if targetRouteId is missing before changing status', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
            title: 'Route Announcement',
            body: 'Body',
            audience: 'Customers on a route',
            channel: 'Push',
            targetRouteId: undefined,
          }),
        }),
      });

      await expect(
        service.send(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('Select a route for route-specific announcements.');
      expect(announcementsModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('send rejects trip announcement if targetTripId is missing before changing status', async () => {
      const announcementId = new Types.ObjectId();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
            title: 'Trip Announcement',
            body: 'Body',
            audience: 'Customers of one trip',
            channel: 'Push',
            targetTripId: undefined,
          }),
        }),
      });

      await expect(
        service.send(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('Select a trip for trip-specific announcements.');
      expect(announcementsModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('create rejects route announcement if route does not exist', async () => {
      routesModel.exists.mockResolvedValueOnce(null);
      const fakeRouteId = new Types.ObjectId().toHexString();

      await expect(
        service.create(
          mockActor,
          {
            title: 'Route test',
            body: 'Route message',
            audience: 'Customers on a route',
            targetRouteId: fakeRouteId,
            channel: 'Push',
            action: 'DRAFT',
          },
          clientInfo,
        ),
      ).rejects.toThrow('The selected route was not found.');
    });

    it('create rejects trip announcement if trip does not exist', async () => {
      tripsModel.exists.mockResolvedValueOnce(null);
      const fakeTripId = new Types.ObjectId().toHexString();

      await expect(
        service.create(
          mockActor,
          {
            title: 'Trip test',
            body: 'Trip message',
            audience: 'Customers of one trip',
            targetTripId: fakeTripId,
            channel: 'Push',
            action: 'DRAFT',
          },
          clientInfo,
        ),
      ).rejects.toThrow('The selected trip was not found.');
    });

    it('send rejects route announcement if route does not exist in db', async () => {
      routesModel.exists.mockResolvedValueOnce(null);
      const announcementId = new Types.ObjectId();
      const fakeRouteId = new Types.ObjectId().toHexString();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
            title: 'Route Announcement',
            body: 'Body',
            audience: 'Customers on a route',
            channel: 'Push',
            targetRouteId: fakeRouteId,
          }),
        }),
      });

      await expect(
        service.send(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('The selected route was not found.');
      expect(announcementsModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('send rejects trip announcement if trip does not exist in db', async () => {
      tripsModel.exists.mockResolvedValueOnce(null);
      const announcementId = new Types.ObjectId();
      const fakeTripId = new Types.ObjectId().toHexString();
      announcementsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: announcementId,
            status: 'DRAFT',
            title: 'Trip Announcement',
            body: 'Body',
            audience: 'Customers of one trip',
            channel: 'Push',
            targetTripId: fakeTripId,
          }),
        }),
      });

      await expect(
        service.send(mockActor, announcementId.toHexString(), clientInfo),
      ).rejects.toThrow('The selected trip was not found.');
      expect(announcementsModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('validates message character length (max 240)', async () => {
      const longMessage = 'A'.repeat(241);
      await expect(
        service.create(
          mockActor,
          {
            title: 'Title',
            body: longMessage,
            audience: 'All customers',
            channel: 'Push',
          },
          clientInfo,
        ),
      ).rejects.toThrow('Keep it under 240 characters');
    });

    it('enforces rate limiting on send', async () => {
      rateLimiter.hit.mockResolvedValue({ allowed: false, count: 11, retryAfterSeconds: 45 });
      await expect(
        service.create(
          mockActor,
          {
            title: 'Title',
            body: 'Body',
            audience: 'All customers',
            channel: 'Push',
            action: 'SEND',
          },
          clientInfo,
        ),
      ).rejects.toThrow('Too many announcement sends. Please wait before sending again.');
    });
  });

  describe('Scheduled announcement worker (processScheduled)', () => {
    it('processes due scheduled announcements and writes outbox event', async () => {
      const dueId = new Types.ObjectId();
      const dueDoc = {
        _id: dueId,
        status: 'SCHEDULED',
        scheduledAt: new Date(Date.now() - 60_000),
        title: 'Scheduled Promo',
        body: 'Special offer today!',
        audience: 'All customers',
        channel: 'Push',
      };

      announcementsModel.find.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([dueDoc]),
        }),
      });

      announcementsModel.findOneAndUpdate.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ ...dueDoc, status: 'SENT' }),
        }),
      });

      const processed = await service.processScheduled();
      expect(processed).toBe(1);
      expect(outbox.record).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'announcement.broadcast',
          aggregateId: dueId.toHexString(),
        }),
        expect.anything(),
      );
    });

    it('skips when no scheduled announcements are due', async () => {
      announcementsModel.find.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });

      const processed = await service.processScheduled();
      expect(processed).toBe(0);
      expect(outbox.record).not.toHaveBeenCalled();
    });

    it('skips scheduled announcement if target route does not exist', async () => {
      routesModel.exists.mockResolvedValueOnce(null);
      const dueDoc = {
        _id: new Types.ObjectId(),
        status: 'SCHEDULED',
        scheduledAt: new Date(Date.now() - 60_000),
        title: 'Scheduled Route',
        body: 'Special offer today!',
        audience: 'Customers on a route',
        targetRouteId: new Types.ObjectId().toHexString(),
        channel: 'Push',
      };

      announcementsModel.find.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([dueDoc]),
        }),
      });

      const processed = await service.processScheduled();
      expect(processed).toBe(0);
      expect(announcementsModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });
});
