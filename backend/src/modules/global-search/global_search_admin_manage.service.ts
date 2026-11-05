import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { escapeRegExp } from '../../common/pipes/list-query';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuthorizationService } from '../rbac/services/authorization.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { OPERATOR_MODEL, type Operator } from '../operators/schemas/operator.schema';
import { BUS_MODEL, type Bus } from '../buses/schemas/bus.schema';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import {
  SUPPORT_TICKET_MODEL,
  type SupportTicket,
} from '../support/support_admin_manage.service';

export interface GlobalSearchResultItem {
  id: string;
  type: string; // 'Booking' | 'Operator' | 'Bus' | 'Trip' | 'Customer' | 'Ticket'
  title: string;
  subtitle?: string;
  route: string;
  icon: string;
}

export interface GlobalSearchGroupResult {
  group: string; // 'Bookings' | 'Operators' | 'Buses' | 'Trips' | 'Customers' | 'Tickets'
  type: string;
  total: number;
  items: GlobalSearchResultItem[];
  seeAllRoute: string;
}

export interface GlobalSearchOutput {
  query: string;
  groups: GlobalSearchGroupResult[];
  items: GlobalSearchResultItem[];
}

export interface GlobalSearchGroupProvider {
  readonly name: string;
  readonly requiredPermission: string;
  search(query: string, actor: AuthenticatedUserActor): Promise<GlobalSearchGroupResult | null>;
}

export function maskPhoneNumber(phone?: string | null): string {
  if (!phone) return '';
  const clean = phone.trim();
  return clean.length <= 7 ? '***' : `${clean.slice(0, 3)}******${clean.slice(-4)}`;
}

export function maskEmail(email?: string | null): string {
  if (!email) return '';
  const clean = email.trim();
  const parts = clean.split('@');
  if (parts.length < 2) return '***';
  const local = parts[0] ?? '';
  const domain = parts[1] ?? '';
  if (local.length <= 1) return `*@${domain}`;
  return `${local[0]}***@${domain}`;
}

@Injectable()
export class GlobalSearchAdminManageService {
  private readonly logger = new Logger(GlobalSearchAdminManageService.name);
  private readonly providers = new Map<string, GlobalSearchGroupProvider>();

  constructor(
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(OPERATOR_MODEL) private readonly operators: Model<Operator>,
    @InjectModel(BUS_MODEL) private readonly buses: Model<Bus>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectModel(SUPPORT_TICKET_MODEL) private readonly tickets: Model<SupportTicket>,
    private readonly authorization: AuthorizationService,
    private readonly rateLimiter: RateLimiterService,
  ) {
    this.registerDefaultProviders();
  }

  /** Registers a group provider dynamically. Called by other modules to plug in their search groups. */
  registerProvider(provider: GlobalSearchGroupProvider): void {
    this.providers.set(provider.name, provider);
  }

  async search(query: string, actor: AuthenticatedUserActor): Promise<GlobalSearchOutput> {
    const q = query.trim();
    if (q.length < 2) {
      return { query: q, groups: [], items: [] };
    }

    // Rate limiting: 120 searches per minute per user
    const rateLimitKey = this.rateLimiter.key('rate-limit', 'global-search', actor.userId);
    const decision = await this.rateLimiter.hit(rateLimitKey, 120, 60);
    if (!decision.allowed) {
      throw new ApiException(
        'RATE_LIMITED',
        'Too many search requests. Please slow down and try again shortly.',
      );
    }

    const permittedProviders: GlobalSearchGroupProvider[] = [];
    for (const provider of this.providers.values()) {
      const allowed = await this.authorization.can(actor, provider.requiredPermission);
      if (allowed) {
        permittedProviders.push(provider);
      }
    }

    const results = await Promise.allSettled(
      permittedProviders.map((p) => p.search(q, actor)),
    );

    const groups: GlobalSearchGroupResult[] = [];
    const allItems: GlobalSearchResultItem[] = [];

    for (const res of results) {
      if (res.status === 'fulfilled' && res.value && res.value.items.length > 0) {
        groups.push(res.value);
        allItems.push(...res.value.items);
      }
    }

    return {
      query: q,
      groups,
      items: allItems,
    };
  }

  private registerDefaultProviders(): void {
    // 1. Bookings provider
    this.registerProvider({
      name: 'bookings',
      requiredPermission: 'bookings.read',
      search: async (q, actor) => {
        const canEdit = await this.authorization.can(actor, 'bookings.update');
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter: Record<string, unknown> = {
          $or: [
            { pnr: pattern },
            { 'contact.mobile': pattern },
            { 'contact.email': pattern },
            { 'passengers.name': pattern },
          ],
        };

        const [items, total] = await Promise.all([
          this.bookings
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(5)
            .lean<Array<BookingRow & { _id: Types.ObjectId }>>()
            .exec(),
          this.bookings.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Bookings',
          type: 'Booking',
          total,
          seeAllRoute: `/bookings?search=${encodeURIComponent(q)}`,
          items: items.map((x) => {
            const customer = x.passengers?.[0]?.name || 'Passenger';
            const phone = canEdit ? x.contact?.mobile : maskPhoneNumber(x.contact?.mobile);
            return {
              id: x._id.toHexString(),
              type: 'Booking',
              title: `${x.pnr} - ${customer}`,
              subtitle: phone ? `Phone: ${phone}` : undefined,
              route: `/bookings?search=${encodeURIComponent(x.pnr)}`,
              icon: 'ticket',
            };
          }),
        };
      },
    });

    // 2. Operators provider
    this.registerProvider({
      name: 'operators',
      requiredPermission: 'operators.read',
      search: async (q, actor) => {
        const canEdit = await this.authorization.can(actor, 'operators.update');
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter = {
          deletedAt: null,
          $or: [
            { companyName: pattern },
            { displayName: pattern },
            { 'contact.city': pattern },
            { 'contact.ownerName': pattern },
            { 'contact.supportPhone': pattern },
          ],
        };

        const [items, total] = await Promise.all([
          this.operators
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(5)
            .lean<Array<Operator & { _id: Types.ObjectId }>>()
            .exec(),
          this.operators.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Operators',
          type: 'Operator',
          total,
          seeAllRoute: `/operators?search=${encodeURIComponent(q)}`,
          items: items.map((x) => {
            const city = x.contact?.city ? ` - ${x.contact.city}` : '';
            const phone = canEdit ? x.contact?.supportPhone : maskPhoneNumber(x.contact?.supportPhone);
            return {
              id: x._id.toHexString(),
              type: 'Operator',
              title: `${x.displayName || x.companyName}${city}`,
              subtitle: phone ? `Phone: ${phone}` : undefined,
              route: `/operators?search=${encodeURIComponent(x.companyName)}`,
              icon: 'brief',
            };
          }),
        };
      },
    });

    // 3. Buses provider
    this.registerProvider({
      name: 'buses',
      requiredPermission: 'buses.read',
      search: async (q) => {
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter = {
          deletedAt: null,
          $or: [{ registrationNumber: pattern }, { name: pattern }],
        };

        const [items, total] = await Promise.all([
          this.buses
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(5)
            .lean<Array<Bus & { _id: Types.ObjectId }>>()
            .exec(),
          this.buses.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Buses',
          type: 'Bus',
          total,
          seeAllRoute: `/buses?search=${encodeURIComponent(q)}`,
          items: items.map((x) => ({
            id: x._id.toHexString(),
            type: 'Bus',
            title: `${x.registrationNumber}${x.name ? ' - ' + x.name : ''}`,
            route: `/buses?search=${encodeURIComponent(x.registrationNumber)}`,
            icon: 'bus',
          })),
        };
      },
    });

    // 4. Trips provider
    this.registerProvider({
      name: 'trips',
      requiredPermission: 'trips.read',
      search: async (q) => {
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter: Record<string, unknown> = {
          deletedAt: null,
          $or: [
            { tripCode: pattern },
            { route: pattern },
            { 'bus.registrationNumber': pattern },
            { 'bus.name': pattern },
          ],
        };

        const [items, total] = await Promise.all([
          this.trips
            .find(filter)
            .sort({ departureAt: -1 })
            .limit(5)
            .lean<Array<Trip & { _id: Types.ObjectId }>>()
            .exec(),
          this.trips.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Trips',
          type: 'Trip',
          total,
          seeAllRoute: `/trips?search=${encodeURIComponent(q)}`,
          items: items.map((x) => ({
            id: x._id.toHexString(),
            type: 'Trip',
            title: `${x.tripCode || x._id.toHexString()}${x.route ? ' - ' + x.route : ''}`,
            route: `/trips?search=${encodeURIComponent(x.tripCode || x._id.toHexString())}`,
            icon: 'cal',
          })),
        };
      },
    });

    // 5. Customers provider
    this.registerProvider({
      name: 'customers',
      requiredPermission: 'customers.read',
      search: async (q, actor) => {
        const canEdit = await this.authorization.can(actor, 'customers.update');
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter: Record<string, unknown> = {
          userType: 'CUSTOMER',
          deletedAt: null,
          $or: [{ name: pattern }, { phone: pattern }, { email: pattern }],
        };

        const [items, total] = await Promise.all([
          this.users
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(5)
            .lean<Array<User & { _id: Types.ObjectId }>>()
            .exec(),
          this.users.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Customers',
          type: 'Customer',
          total,
          seeAllRoute: `/customers?search=${encodeURIComponent(q)}`,
          items: items.map((x) => {
            const phone = canEdit ? x.phone : maskPhoneNumber(x.phone);
            const email = canEdit ? x.email : maskEmail(x.email);
            return {
              id: x._id.toHexString(),
              type: 'Customer',
              title: `${x.name || 'Customer'} - ${phone || email || ''}`,
              subtitle: email && phone ? email : undefined,
              route: `/customers?search=${encodeURIComponent(x.name || x.phone || '')}`,
              icon: 'user',
            };
          }),
        };
      },
    });

    // 6. Support Tickets provider
    this.registerProvider({
      name: 'tickets',
      requiredPermission: 'support.read',
      search: async (q) => {
        const pattern = { $regex: escapeRegExp(q), $options: 'i' };
        const filter = {
          $or: [
            { shortId: pattern },
            { subject: pattern },
            { customerName: pattern },
            { bookingRef: pattern },
          ],
        };

        const [items, total] = await Promise.all([
          this.tickets
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(5)
            .lean<Array<SupportTicket & { _id: Types.ObjectId }>>()
            .exec(),
          this.tickets.countDocuments(filter).exec(),
        ]);

        if (items.length === 0) return null;

        return {
          group: 'Tickets',
          type: 'Ticket',
          total,
          seeAllRoute: `/tickets?search=${encodeURIComponent(q)}`,
          items: items.map((x) => ({
            id: x._id.toHexString(),
            type: 'Ticket',
            title: `${x.shortId} - ${x.subject}`,
            subtitle: x.customerName ? `By: ${x.customerName}` : undefined,
            route: `/tickets?search=${encodeURIComponent(x.shortId)}`,
            icon: 'help',
          })),
        };
      },
    });
  }
}
