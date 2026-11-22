import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { maskPhoneNumber } from '../../common/validation/contact-identifiers';
import {
  AssistantToolRegistry,
  indiaDateTime,
  rupees,
  shortName,
  textArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { SOLD_STATUSES } from '../reports/dashboard_admin_manage.service';
import { startOfIndiaDay } from '../reports/report_ranges';
import { BookingsAdminService } from './bookings_admin_manage.service';
import { BOOKING_MODEL, type BookingRow } from './bookings_customer.service';

/*
 * Booking tools for staff. Operator staff: today's bookings of their own operator, through the
 * client portal's Bookings service (never another operator's) and counted with the dashboard
 * definition (contract C34/C35). Abra staff: find a booking by PNR or phone, through the admin
 * Bookings service (staff only), with the phone masked and the e-mail left out, as in the admin
 * search; the passenger name is shortened.
 */
@Injectable()
export class BookingsAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly admin: BookingsAdminService,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'bookings_today',
      description:
        'Operator: how many paid bookings the operator got today (India time, same number as the dashboard) and the latest ten: PNR, route, departure, seats, amount, status. No customer contact details.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['OPERATOR'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }) => {
        const now = new Date();
        const from = startOfIndiaDay(now);
        // The portal list of the caller's own operator (refuses anyone who is not operator staff)
        const page = await this.admin.listForOperator(actor, { page: 1, pageSize: 100 });
        const sold = new Set<string>(SOLD_STATUSES);
        const latest = page.items
          .filter((row) => sold.has(row.status) && new Date(row.createdAt) >= from)
          .slice(0, 10)
          .map((row) => ({
            pnr: row.pnr,
            route: row.route,
            departs: indiaDateTime(row.departureAt),
            seats: row.seatCount,
            amount: rupees(row.amountPaise),
            status: row.status,
            booked: indiaDateTime(row.createdAt),
          }));
        // The dashboard's "Bookings today" card: sold statuses, created today so far (C34)
        const count = await this.bookings.countDocuments({
          operatorId: new Types.ObjectId(actor.operatorId),
          status: { $in: [...SOLD_STATUSES] },
          createdAt: { $gte: from, $lt: now },
        });
        return {
          bookingsToday: count,
          latest,
          summary:
            count === 0
              ? 'No paid bookings yet today.'
              : `${count} paid booking${count === 1 ? '' : 's'} today. Latest: ` +
                latest
                  .map(
                    (b) =>
                      `${b.pnr} ${b.route} (${b.seats} seat${b.seats === 1 ? '' : 's'}, ${b.amount})`,
                  )
                  .join('; ') +
                '.',
        };
      },
    });

    this.registry.register({
      name: 'find_booking',
      description:
        'Admin: find bookings by PNR, phone number or e-mail: status, route, operator, departure, seats, amount, payment status. The phone is masked as in the admin search.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'A PNR (ABR...) or a phone number' } },
        required: ['query'],
        additionalProperties: false,
      },
      audiences: ['ADMIN'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }, args) => {
        const query = textArg(args, 'query', 60);
        if (!query || query.length < 3) return toolMessage('Tell me the PNR or the phone number.');
        const digits = query.replace(/[\s()-]/g, '');
        // A phone is stored as +91XXXXXXXXXX: search the last ten digits
        const search = /^\+?\d{10,13}$/.test(digits) ? digits.slice(-10) : query.toUpperCase();
        const page = await this.admin.list(actor, { search, page: 1, pageSize: 5 });
        const found = page.items.map((row) => ({
          pnr: row.pnr,
          status: row.status,
          customer: shortName(row.customerName),
          phone: row.customerPhone ? maskPhoneNumber(row.customerPhone) : null,
          route: row.route,
          operator: row.operatorName,
          departs: indiaDateTime(row.departureAt),
          seats: row.seats,
          amount: rupees(row.amountPaise),
          payment: row.paymentStatus,
          booked: indiaDateTime(row.createdAt),
        }));
        return {
          total: page.total,
          bookings: found,
          summary:
            found.length === 0
              ? `No booking matches ${query}.`
              : `${page.total} booking${page.total === 1 ? '' : 's'} found: ` +
                found
                  .map(
                    (b) =>
                      `${b.pnr} (${b.status}) ${b.route} with ${b.operator}, departs ${b.departs}, ${b.amount}, phone ${b.phone ?? 'none'}`,
                  )
                  .join('; ') +
                '.',
        };
      },
    });
  }
}
