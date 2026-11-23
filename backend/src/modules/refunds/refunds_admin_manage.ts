import { Body, Controller, Get, HttpCode, Module, Param, Post, Query, Req } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { objectIdString, pagingShape } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BookingsModule } from '../bookings/bookings.module';
import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { exportController } from '../catalogue-shared/catalogue_export_manage';
import { type ExportKind, readable } from '../catalogue-shared/catalogue_export_manage.service';
import { FilesModule } from '../files/files.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PaymentsModule } from '../payments/payments.module';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { RbacModule } from '../rbac/rbac.module';
import { TicketsModule } from '../tickets/tickets.module';
import { MyTripsCustomerController } from './my_trips_customer';
import { MyTripsCustomerService } from './my_trips_customer.service';
import { RefundsAssistantTools } from './refunds_assistant_tools';
import {
  type AdminRefundRow,
  type RefundSummary,
  RefundsAdminService,
} from './refunds_admin_manage.service';
import { RefundsClientController, RefundsClientService } from './refunds_client_manage';
import { RefundsCustomerController } from './refunds_customer';
import {
  type CancelResultView,
  REFUND_BEARERS,
  REFUND_MODEL,
  REFUND_STATUSES,
  type RefundView,
  RefundsCoreService,
  RefundsCustomerService,
  refundSchema,
} from './refunds_customer.service';

/*
 * The admin Refunds page (plan D.19) and the admin "Cancel and refund" of a booking (D.17).
 * Collection: refunds. Permissions: refunds.read, refunds.manage, refunds.export, bookings.cancel.
 */

// ===== 2. REQUESTS =====

export class RefundListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(REFUND_STATUSES).optional(),
    bearer: z.enum(REFUND_BEARERS).optional(),
    ...pagingShape,
  }),
) {}

class RejectDto extends createZodDto(
  z.object({
    reason: z.string().trim().min(3).max(500),
    proofFileIds: z.array(objectIdString).min(1).max(5),
  }),
) {}

class BulkApproveDto extends createZodDto(
  z.object({ ids: z.array(objectIdString).min(1).max(100) }),
) {}

class MarkPaidDto extends createZodDto(z.object({ reference: z.string().trim().min(4).max(60) })) {}

class AdminCancelDto extends createZodDto(
  z.object({
    reason: z.string().trim().min(3).max(500),
    /** Admin override of the slab; none: the slab that applies now. */
    refundPercent: z.number().int().min(0).max(100).optional(),
    /** Some seats only; none: the whole booking. */
    seatIds: z.array(z.string().trim().min(1).max(20)).max(6).optional(),
    proofFileIds: z.array(objectIdString).max(5).optional(),
  }),
) {}

const rupees = (paise: number) => paise / 100;

export const REFUND_EXPORT_KIND: ExportKind<AdminRefundRow> = {
  key: 'refunds',
  columns: [
    { header: 'Refund', value: (row) => row.refundNo },
    { header: 'PNR', value: (row) => row.pnr },
    { header: 'Customer', value: (row) => row.customerName },
    { header: 'Route', value: (row) => row.route },
    { header: 'Operator', value: (row) => row.operatorName },
    { header: 'Seats', value: (row) => row.seatIds.join(', ') },
    { header: 'Amount (Rs)', value: (row) => rupees(row.amountPaise) },
    { header: 'Refund %', value: (row) => row.refundPercent },
    { header: 'Reason', value: (row) => row.reason },
    { header: 'Paid by', value: (row) => readable(row.bearer) },
    { header: 'Status', value: (row) => (row.rejected ? 'Rejected' : readable(row.status)) },
    { header: 'Reference', value: (row) => row.reference ?? '' },
    { header: 'Started', value: (row) => new Date(row.requestedAt) },
  ],
};

// ===== 3. CONTROLLERS =====

/** Registered first: the main controller has `GET :id`, which would take "export" for an id. */
export const RefundsExportController = exportController({
  base: 'admin/refunds',
  permission: 'refunds.export',
  kind: REFUND_EXPORT_KIND,
  service: RefundsAdminService,
  query: RefundListQueryDto,
  title: 'the refunds',
  load: (service, query) => service.rows(query as never),
});

@ApiTags('refunds')
@Controller('admin/refunds')
export class RefundsAdminController {
  constructor(private readonly refunds: RefundsAdminService) {}

  @Get()
  @RequirePermission('refunds.read')
  @ApiOperation({
    summary: 'List refunds',
    description:
      'Requires refunds.read. Newest first. Filters: search (refund, PNR, reason), status, bearer.',
  })
  list(@Query() query: RefundListQueryDto): Promise<PaginatedResult<AdminRefundRow>> {
    return this.refunds.list(query);
  }

  @Get('summary')
  @RequirePermission('refunds.read')
  @ApiOperation({
    summary: 'The number cards',
    description: 'Requires refunds.read. Waiting for approval, processing, completed, failed.',
  })
  summary(): Promise<RefundSummary> {
    return this.refunds.summary();
  }

  // Requires refunds.manage. Audit refund.approved (each). Event refund.updated per refund.
  @Post('bulk-approve')
  @HttpCode(200)
  @ZodApiBody(BulkApproveDto)
  @RequirePermission('refunds.manage')
  @ApiOperation({
    summary: 'Approve selected refunds',
    description:
      'Requires refunds.manage. Refunds not waiting for approval are skipped and counted.',
  })
  bulkApprove(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: BulkApproveDto,
    @Req() request: Request,
  ) {
    return this.refunds.bulkApprove(actor, clientRequestInfo(request), body.ids);
  }

  @Get(':id')
  @RequirePermission('refunds.read')
  @ApiOperation({ summary: 'One refund', description: 'Requires refunds.read. With the proofs.' })
  get(@Param('id') id: string) {
    return this.refunds.get(id);
  }

  // Requires refunds.manage. Audit refund.approved. Event refund.updated (customer notice).
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('refunds.manage')
  @ApiOperation({
    summary: 'Approve',
    description:
      'Requires refunds.manage. INITIATED to PROCESSING; the refund worker sends it to Razorpay.',
  })
  approve(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<RefundView> {
    return this.refunds.approve(actor, clientRequestInfo(request), id);
  }

  // Requires refunds.manage. Audit refund.rejected with the proof. Event refund.updated (customer reads the reason).
  @Post(':id/reject')
  @HttpCode(200)
  @ZodApiBody(RejectDto)
  @RequirePermission('refunds.manage')
  @ApiOperation({
    summary: 'Reject',
    description: 'Requires refunds.manage. Reason and at least one proof file. No money goes back.',
  })
  reject(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: RejectDto,
    @Req() request: Request,
  ): Promise<RefundView> {
    return this.refunds.reject(actor, clientRequestInfo(request), id, body);
  }

  // Requires refunds.manage. Audit refund.retried. Event refund.updated.
  @Post(':id/retry')
  @HttpCode(200)
  @RequirePermission('refunds.manage')
  @ApiOperation({
    summary: 'Retry',
    description: 'Requires refunds.manage. A refund that failed at the gateway is sent again.',
  })
  retry(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<RefundView> {
    return this.refunds.retry(actor, clientRequestInfo(request), id);
  }

  // Requires refunds.manage. Audit refund.marked-paid. Event refund.updated: WhatsApp and email refund_processed.
  @Post(':id/mark-paid')
  @HttpCode(200)
  @ZodApiBody(MarkPaidDto)
  @RequirePermission('refunds.manage')
  @ApiOperation({
    summary: 'Mark paid',
    description:
      'Requires refunds.manage. For a refund paid outside the gateway; the bank reference is required.',
  })
  markPaid(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: MarkPaidDto,
    @Req() request: Request,
  ): Promise<RefundView> {
    return this.refunds.markPaid(actor, clientRequestInfo(request), id, body.reference);
  }
}

@ApiTags('refunds')
@Controller('admin/bookings')
export class BookingCancelAdminController {
  constructor(private readonly refunds: RefundsAdminService) {}

  // Requires bookings.cancel. Audit booking.cancelled / booking.seats-cancelled. Events booking.cancelled, refund.updated.
  @Post(':id/cancel')
  @HttpCode(200)
  @ZodApiBody(AdminCancelDto)
  @RequirePermission('bookings.cancel')
  @ApiOperation({
    summary: 'Cancel and refund',
    description:
      'Requires bookings.cancel. Frees the seats at once, records the refund (paid by the platform) waiting for approval, ' +
      'messages the customer. refundPercent overrides the slab.',
  })
  cancel(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: AdminCancelDto,
    @Req() request: Request,
  ): Promise<CancelResultView> {
    return this.refunds.cancelBooking(actor, clientRequestInfo(request), id, body);
  }
}

// ===== 4. MODULE =====

/** `refunds`: cancellation and refunds (plan Phase 4). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: REFUND_MODEL, schema: refundSchema }]),
    BookingsModule,
    InventoryModule,
    PaymentsModule,
    FilesModule,
    RbacModule,
    CatalogueSharedModule,
    TicketsModule,
    AssistantRegistryModule,
  ],
  controllers: [
    RefundsExportController,
    RefundsAdminController,
    BookingCancelAdminController,
    RefundsCustomerController,
    RefundsClientController,
    MyTripsCustomerController,
  ],
  providers: [
    RefundsCoreService,
    RefundsCustomerService,
    RefundsClientService,
    RefundsAdminService,
    MyTripsCustomerService,
    RefundsAssistantTools,
  ],
  exports: [RefundsCoreService, RefundsAdminService],
})
export class RefundsModule {}
