import { Controller, Get, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { type Response } from 'express';
import { csvOf, rupees } from '../reports/report_ranges';
import { formatIndiaYmdHm } from '../../common/format/india-time';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { BookingListQueryDto } from './bookings_admin_manage';
import {
  type AdminBookingDetail,
  type AdminBookingRow,
  BookingsAdminService,
  type OperatorBookingSummary,
} from './bookings_admin_manage.service';

/** The operator's own bookings in the client portal. Never another operator's. */
@ApiTags('bookings')
@Controller('client/bookings')
export class BookingsClientController {
  constructor(private readonly bookings: BookingsAdminService) {}

  @Get()
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary: 'My company bookings',
    description:
      'Requires bookings.read and an operator account. Only bookings of the caller operator, newest first. ' +
      'Filters: search (PNR, passenger, phone, email), status, from and to.',
  })
  list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: BookingListQueryDto,
  ): Promise<PaginatedResult<AdminBookingRow>> {
    return this.bookings.listForOperator(actor, query);
  }

  @Get('summary')
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary: 'The numbers on top of the bookings page',
    description:
      'Requires bookings.read and an operator account. Bookings, confirmed, cancelled, and the amount of the confirmed ones.',
  })
  summary(@CurrentActor() actor: AuthenticatedUserActor): Promise<OperatorBookingSummary> {
    return this.bookings.summaryForOperator(actor);
  }

  @Get('export')
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary: 'My company bookings as a CSV file (same filters as the list, at most 5,000 rows)',
  })
  async export(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: BookingListQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const rows: AdminBookingRow[] = [];
    for (let page = 1; page <= 50; page += 1) {
      const result = await this.bookings.listForOperator(actor, { ...query, page, pageSize: 100 });
      rows.push(...result.items);
      if (result.items.length < 100) break;
    }
    const csv = csvOf(
      [
        'PNR',
        'Status',
        'Passenger',
        'Phone',
        'Email',
        'Route',
        'Departure',
        'Seats',
        'Amount (Rs)',
        'Payment',
        'Booked at',
      ],
      rows.map((r) => [
        r.pnr,
        r.status,
        r.customerName,
        r.customerPhone,
        r.customerEmail,
        r.route,
        r.departureAt ? formatIndiaYmdHm(r.departureAt) : '',
        r.seats,
        rupees(r.amountPaise),
        r.paymentStatus,
        r.createdAt ? formatIndiaYmdHm(r.createdAt) : '',
      ]),
    );
    response.setHeader('Content-Disposition', 'attachment; filename="bookings.csv"');
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(Buffer.from(`\uFEFF${csv}`, 'utf8'), {
      type: 'text/csv; charset=utf-8',
    });
  }

  @Get(':id')
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary: 'One of my company bookings',
    description:
      'Requires bookings.read and an operator account. A booking of another operator answers 404.',
  })
  get(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ): Promise<AdminBookingDetail> {
    return this.bookings.getForOperator(actor, id);
  }
}
