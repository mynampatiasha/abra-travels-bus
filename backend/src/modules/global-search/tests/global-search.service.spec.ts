import { Types } from 'mongoose';
import {
  GlobalSearchAdminManageService,
  maskEmail,
  maskPhoneNumber,
  resolvePhoneSearchPatterns,
} from '../global_search_admin_manage.service';

describe('GlobalSearchAdminManageService', () => {
  let service: GlobalSearchAdminManageService;
  let bookingsModel: any;
  let operatorsModel: any;
  let busesModel: any;
  let tripsModel: any;
  let usersModel: any;
  let ticketsModel: any;
  let authorization: any;
  let rateLimiter: any;

  const mockActor: any = {
    userId: new Types.ObjectId().toHexString(),
    userType: 'STAFF',
    sessionId: 'session-1',
    roleIds: ['role-1'],
  };

  beforeEach(() => {
    bookingsModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };
    operatorsModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };
    busesModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };
    tripsModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };
    usersModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };
    ticketsModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
    };

    authorization = {
      can: jest.fn().mockResolvedValue(true),
    };

    rateLimiter = {
      key: jest.fn((...parts) => parts.join(':')),
      hit: jest.fn().mockResolvedValue({ allowed: true, count: 1, retryAfterSeconds: 60 }),
    };

    service = new GlobalSearchAdminManageService(
      bookingsModel,
      operatorsModel,
      busesModel,
      tripsModel,
      usersModel,
      ticketsModel,
      authorization,
      rateLimiter,
    );
  });

  describe('Query length and rate limiting', () => {
    it('returns empty groups if query is shorter than 2 characters without hitting providers', async () => {
      const result = await service.search('a', mockActor);
      expect(result.groups).toHaveLength(0);
      expect(result.items).toHaveLength(0);
      expect(rateLimiter.hit).not.toHaveBeenCalled();
    });

    it('enforces rate limiting on search', async () => {
      rateLimiter.hit.mockResolvedValue({ allowed: false, count: 121, retryAfterSeconds: 30 });
      await expect(service.search('Hyderabad', mockActor)).rejects.toThrow(
        'Too many search requests. Please slow down and try again shortly.',
      );
    });
  });

  describe('Role-based group filtering (access matrix)', () => {
    it('filters out groups whose page the actor cannot View', async () => {
      // Allow customers.read, deny bookings.read and operators.read
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        if (perm === 'customers.read') return Promise.resolve(true);
        return Promise.resolve(false);
      });

      usersModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                { _id: new Types.ObjectId(), name: 'Asha Customer', phone: '+919876543210' },
              ]),
            }),
          }),
        }),
      });
      usersModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const result = await service.search('Asha', mockActor);
      const groupNames = result.groups.map((g) => g.group);
      expect(groupNames).toContain('Customers');
      expect(groupNames).not.toContain('Bookings');
      expect(groupNames).not.toContain('Operators');
      expect(bookingsModel.find).not.toHaveBeenCalled();
    });
  });

  describe('Privacy masking for view-only vs edit roles', () => {
    it('masks phone numbers and emails when role only has View', async () => {
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        if (perm === 'customers.read') return Promise.resolve(true);
        if (perm === 'customers.update') return Promise.resolve(false); // View only!
        return Promise.resolve(false);
      });

      usersModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(),
                  name: 'Asha M',
                  phone: '+919876543210',
                  email: 'asha@example.com',
                },
              ]),
            }),
          }),
        }),
      });

      const result = await service.search('Asha', mockActor);
      const customerGroup = result.groups.find((g) => g.group === 'Customers');
      expect(customerGroup).toBeDefined();
      const item = customerGroup!.items[0]!;
      // Expect masked phone (+91******3210) and masked email (a***@example.com)
      expect(item.title).toContain('+91******3210');
      expect(item.subtitle).toBe('a***@example.com');
    });

    it('masks booking contact mobile when role only has View on bookings', async () => {
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        if (perm === 'bookings.read') return Promise.resolve(true);
        if (perm === 'bookings.update') return Promise.resolve(false); // View only!
        return Promise.resolve(false);
      });

      bookingsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(),
                  pnr: 'ABRA12345',
                  contact: { mobile: '+919876543210', email: 'secret@example.com' },
                  passengers: [{ name: 'Jane Doe' }],
                },
              ]),
            }),
          }),
        }),
      });

      const result = await service.search('ABRA12345', mockActor);
      const bookingGroup = result.groups.find((g) => g.group === 'Bookings');
      expect(bookingGroup).toBeDefined();
      const item = bookingGroup!.items[0]!;
      expect(item.title).toBe('ABRA12345 - Jane Doe');
      expect(item.subtitle).toBe('Phone: +91******3210');
    });

    it('unmasks booking contact mobile when role has Edit on bookings', async () => {
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        if (perm === 'bookings.read') return Promise.resolve(true);
        if (perm === 'bookings.update') return Promise.resolve(true); // Edit permission!
        return Promise.resolve(false);
      });

      bookingsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(),
                  pnr: 'ABRA12345',
                  contact: { mobile: '+919876543210', email: 'secret@example.com' },
                  passengers: [{ name: 'Jane Doe' }],
                },
              ]),
            }),
          }),
        }),
      });

      const result = await service.search('ABRA12345', mockActor);
      const bookingGroup = result.groups.find((g) => g.group === 'Bookings');
      expect(bookingGroup).toBeDefined();
      const item = bookingGroup!.items[0]!;
      expect(item.subtitle).toBe('Phone: +919876543210');
    });

    it('unmasks phone numbers and emails when role has Edit permission', async () => {
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        if (perm === 'customers.read') return Promise.resolve(true);
        if (perm === 'customers.update') return Promise.resolve(true); // Edit permission!
        return Promise.resolve(false);
      });

      usersModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(),
                  name: 'Asha M',
                  phone: '+919876543210',
                  email: 'asha@example.com',
                },
              ]),
            }),
          }),
        }),
      });
      usersModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const result = await service.search('Asha', mockActor);
      const customerGroup = result.groups.find((g) => g.group === 'Customers');
      const item = customerGroup!.items[0]!;
      expect(item.title).toContain('+919876543210');
      expect(item.subtitle).toBe('asha@example.com');
    });

    it('maskPhoneNumber and maskEmail helpers work correctly', () => {
      expect(maskPhoneNumber('+919876543210')).toBe('+91******3210');
      expect(maskPhoneNumber('+91')).toBe('***');
      expect(maskPhoneNumber('123')).toBe('***');

      expect(maskEmail('john.doe@example.com')).toBe('j***@example.com');
      expect(maskEmail('a@b.com')).toBe('*@b.com');
      expect(maskEmail('')).toBe('');
    });
  });

  describe('Group limits and see all routes', () => {
    it('limits to at most 5 results per group and attaches seeAllRoute', async () => {
      authorization.can.mockResolvedValue(true);

      const buses = Array.from({ length: 6 }, (_, i) => ({
        _id: new Types.ObjectId(),
        registrationNumber: `TS09UB${1000 + i}`,
        name: `Bus ${i + 1}`,
      }));

      busesModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue(buses),
            }),
          }),
        }),
      });

      // Other providers empty
      bookingsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          }),
        }),
      });
      operatorsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          }),
        }),
      });
      tripsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          }),
        }),
      });
      usersModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          }),
        }),
      });
      ticketsModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          }),
        }),
      });

      const result = await service.search('TS09', mockActor);
      expect(result.groups).toHaveLength(1);
      const busGroup = result.groups[0]!;
      expect(busGroup.items).toHaveLength(5);
      expect(busGroup.total).toBe(6);
      expect(busGroup.seeAllRoute).toBe('/buses?search=TS09');
    });
  });

  describe('Extensibility (dynamic provider registration)', () => {
    it('allows a new module to register a group provider and includes it when permitted', async () => {
      authorization.can.mockImplementation((_actor: any, perm: string) => {
        return Promise.resolve(perm === 'coupons.read');
      });

      service.registerProvider({
        name: 'coupons',
        requiredPermission: 'coupons.read',
        search: async (q) => ({
          group: 'Coupons',
          type: 'Coupon',
          total: 1,
          seeAllRoute: `/offers?search=${encodeURIComponent(q)}`,
          items: [
            {
              id: 'c-1',
              type: 'Coupon',
              title: `ABRA50 - 50% discount`,
              route: `/offers?search=ABRA50`,
              icon: 'tag',
            },
          ],
        }),
      });

      const result = await service.search('ABRA', mockActor);
      const couponGroup = result.groups.find((g) => g.group === 'Coupons');
      expect(couponGroup).toBeDefined();
      expect(couponGroup!.items[0]!.title).toBe('ABRA50 - 50% discount');
    });
  });

  describe('Phone search pattern normalization', () => {
    it('normalizes 10-digit Indian phone to include +91 prefix pattern', () => {
      const patterns = resolvePhoneSearchPatterns('9876501234');
      expect(patterns).toContain('^\\+919876501234');
      expect(patterns).toContain('^9876501234');
    });

    it('normalizes partial phone starting with 6-9 to include +91 prefix pattern', () => {
      const patterns = resolvePhoneSearchPatterns('98765');
      expect(patterns).toContain('^\\+9198765');
      expect(patterns).toContain('^98765');
    });

    it('preserves leading plus for E.164 query', () => {
      const patterns = resolvePhoneSearchPatterns('+919876501234');
      expect(patterns).toEqual(['^\\+919876501234']);
    });
  });
});
