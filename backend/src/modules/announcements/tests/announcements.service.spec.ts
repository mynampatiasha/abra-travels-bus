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
  let dispatcher: any;
  let messages: any;
  let realtime: any;
  let rateLimiter: any;
  let changes: any;
  let outbox: any;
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

    handlerRegistry = {
      register: jest.fn(),
    };

    service = new AnnouncementsAdminManageService(
      announcementsModel,
      usersModel,
      operatorsModel,
      bookingsModel,
      dispatcher,
      messages,
      realtime,
      rateLimiter,
      changes,
      outbox,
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
  });

  describe('Delivery and Idempotence', () => {
    it('delivers once per recipient with eventId key and counts delivery stats', async () => {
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

      // Check dispatcher delivered with stable eventId
      expect(dispatcher.deliver).toHaveBeenCalledTimes(2);
      expect(dispatcher.deliver).toHaveBeenCalledWith(
        expect.objectContaining({ userId: userA }),
        expect.objectContaining({ eventId: `event-101:${userA.toHexString()}` }),
      );

      // Check WhatsApp sent with ANNOUNCEMENT kind
      expect(messages.send).toHaveBeenCalledTimes(2);
      expect(messages.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'WHATSAPP',
          kind: 'ANNOUNCEMENT',
          userId: userA,
          eventId: `event-101:${userA.toHexString()}`,
        }),
      );

      // Check incremental stats update
      expect(announcementsModel.findByIdAndUpdate).toHaveBeenCalledWith(
        announcementId,
        expect.objectContaining({
          reach: 2,
          deliveryStats: {
            push: { delivered: 2, failed: 0 },
            whatsapp: { delivered: 2, failed: 0 },
          },
        }),
      );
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

      announcementsModel.findByIdAndUpdate.mockReturnValue({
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
});
