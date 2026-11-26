import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { changeReason, objectIdString, pagingShape } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { exportController } from '../catalogue-shared/catalogue_export_manage';
import {
  type ExportKind,
  readable,
  timeOf,
} from '../catalogue-shared/catalogue_export_manage.service';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { MessagesModule } from '../messages/messages_admin_manage';
import { NotificationsModule } from '../notifications/notifications.module';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { RbacModule } from '../rbac/rbac.module';
import { UsersModule } from '../users/users.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { BankAccountCheckService } from './bank_account_check.service';
import { OperatorListQueryDto } from './dto/operator.dto';
import {
  type AdminOperatorDetail,
  type AdminOperatorRow,
  type BankCheckView,
  OperatorNotificationHandler,
  OperatorsAdminService,
} from './operators_admin_manage.service';
import { OPERATOR_STATUSES, PAYOUT_MODES } from './schemas/operator.schema';
import { type OperatorView, OperatorsService } from './services/operators.service';

/** The operators list as a file. */
export const OPERATORS_EXPORT_KIND: ExportKind<OperatorView> = {
  key: 'operators',
  columns: [
    { header: 'Operator', value: (operator) => operator.companyName },
    { header: 'Display name', value: (operator) => operator.displayName },
    { header: 'Status', value: (operator) => readable(operator.status) },
    { header: 'Updated', value: (operator) => timeOf(operator.updatedAt) },
  ],
};

/** `GET catalogue/operators/export`. Register it before the module's other controllers. */
export const OperatorsExportController = exportController({
  base: 'catalogue/operators',
  permission: 'operators.export',
  kind: OPERATORS_EXPORT_KIND,
  service: OperatorsService,
  query: OperatorListQueryDto,
  title: 'operators',
  load: (service, query) => service.list(query as never),
});

// ===== OPERATOR DETAIL (Phase 1 step 6): requests, controller, module =====

export class AdminOperatorListQueryDto extends createZodDto(
  z.object({
    /** Part of the company or display name. */
    query: z.string().trim().max(100).optional(),
    status: z.enum(OPERATOR_STATUSES).optional(),
    ...pagingShape,
  }),
) {}

export class AdminOperatorIdParamDto extends createZodDto(z.object({ id: objectIdString })) {}

export class SuspendOperatorDto extends createZodDto(
  z.object({
    /** Shown to the owner. */
    reason: changeReason,
    /** What Abra saw (a note as proof); kept for staff only. */
    proofNote: z.string().trim().min(3).max(1000).optional(),
    /** Proof files from POST /files/proofs (stored now; checked once proof uploads exist). */
    proofFileIds: z.array(objectIdString).max(5).optional(),
  }),
) {}

export class ReactivateOperatorDto extends createZodDto(
  z.object({ note: z.string().trim().min(3).max(300).optional() }),
) {}

export class MessageOwnerDto extends createZodDto(
  z.object({ message: z.string().trim().min(2).max(1000) }),
) {}

export class PayoutModeDto extends createZodDto(z.object({ mode: z.enum(PAYOUT_MODES) })) {}

export class VerifyBankDto extends createZodDto(
  z.object({
    outcome: z.enum(['VERIFIED', 'FAILED']),
    /** What was checked; for a failure this is the reason the owner reads. */
    note: changeReason,
    /** VERIFIED only: "I checked the proof and the details match" was ticked. */
    proofChecked: z.boolean().optional(),
  }),
) {}

/** The admin Operators list as a file (the columns of the demo). */
export const ADMIN_OPERATORS_EXPORT_KIND: ExportKind<AdminOperatorRow> = {
  key: 'operators',
  columns: [
    { header: 'Operator', value: (row) => row.name },
    { header: 'Company', value: (row) => row.companyName },
    { header: 'Owner', value: (row) => row.owner.name },
    { header: 'Email', value: (row) => row.owner.email },
    { header: 'Status', value: (row) => readable(row.status) },
    { header: 'KYC', value: (row) => readable(row.kycStatus) },
    { header: 'Buses', value: (row) => row.buses },
    { header: 'Trips', value: (row) => row.trips },
    { header: 'Joined', value: (row) => timeOf(row.joinedAt) },
  ],
};

/** `GET admin/operators/export`. Registered before the controller below. */
export const OperatorsAdminExportController = exportController({
  base: 'admin/operators',
  permission: 'operators.export',
  kind: ADMIN_OPERATORS_EXPORT_KIND,
  service: OperatorsAdminService,
  query: AdminOperatorListQueryDto,
  title: 'operators',
  load: (service, query) => service.list(query as never),
});

/** The admin Operators list and the operator detail page (#/operators/:id). */
@ApiTags('operators')
@Controller('admin/operators')
export class OperatorsAdminController {
  constructor(private readonly operators: OperatorsAdminService) {}

  // operators.read; read only
  @Get()
  @RequirePermission('operators.read')
  @ApiOperation({
    summary: 'Operators with owner, KYC and counts',
    description:
      'Requires operators.read. Newest first. Filters: query (company or display name), ' +
      'status. Each row has the owner, the company KYC state, and the number of buses and trips.',
  })
  list(@Query() query: AdminOperatorListQueryDto): Promise<PaginatedResult<AdminOperatorRow>> {
    return this.operators.list(query);
  }

  // operators.read; read only
  @Get(':id')
  @RequirePermission('operators.read')
  @ApiOperation({
    summary: 'One operator for the detail page',
    description:
      'Requires operators.read. Company, owner, KYC state, the numbers (buses, trips; bookings ' +
      'and sales are 0 until the booking journey exists), what a suspension leaves running, ' +
      'and the last suspension.',
  })
  detail(@Param() params: AdminOperatorIdParamDto): Promise<AdminOperatorDetail> {
    return this.operators.detail(params.id);
  }

  // operators.approve; audit operator.suspended (reason); event tells the owner
  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermission('operators.approve')
  @ZodApiBody(SuspendOperatorDto)
  @ApiOperation({
    summary: 'Suspend an operator',
    description:
      'Requires operators.approve (platform staff). Only an ACTIVE operator. New sales stop ' +
      'at once (its trips leave customer search); trips already sold still run. The reason is ' +
      'shown to the owner; the proof note stays with Abra. Audited; the owner is told.',
  })
  suspend(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Body() body: SuspendOperatorDto,
    @Req() request: Request,
  ): Promise<AdminOperatorDetail> {
    return this.operators.suspend(actor, params.id, body, clientRequestInfo(request));
  }

  // operators.approve; audit operator.reactivated; event tells the owner
  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission('operators.approve')
  @ZodApiBody(ReactivateOperatorDto)
  @ApiOperation({
    summary: 'Reactivate a suspended operator',
    description:
      'Requires operators.approve (platform staff). Only a SUSPENDED operator. Its trips can ' +
      'be sold again. Audited; the owner is told.',
  })
  reactivate(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Body() body: ReactivateOperatorDto,
    @Req() request: Request,
  ): Promise<AdminOperatorDetail> {
    return this.operators.reactivate(actor, params.id, body.note, clientRequestInfo(request));
  }

  // operators.approve; audit operator.messaged (the text); in-app, email and WhatsApp to the owner
  @Post(':id/messages')
  @HttpCode(200)
  @RequirePermission('operators.approve')
  @ZodApiBody(MessageOwnerDto)
  @ApiOperation({
    summary: 'Message the owner',
    description:
      'Requires operators.approve (platform staff). The owner (every administrator of the ' +
      'operator) gets it as a notification in the portal and by email and WhatsApp. Audited.',
  })
  message(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Body() body: MessageOwnerDto,
    @Req() request: Request,
  ): Promise<{ sent: true }> {
    return this.operators.messageOwner(actor, params.id, body.message, clientRequestInfo(request));
  }

  // operators.approve; audit operator.payout-mode-changed
  @Put(':id/payout-mode')
  @RequirePermission('operators.approve')
  @ZodApiBody(PayoutModeDto)
  @ApiOperation({
    summary: 'Set how the operator is paid',
    description:
      'Requires operators.approve (platform staff). AUTO_SPLIT (Razorpay Route splits each ' +
      'payment) needs a verified bank account; MANUAL (Abra settles each cycle) does not. ' +
      'Settlements already drafted keep their mode. Audited.',
  })
  payoutMode(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Body() body: PayoutModeDto,
    @Req() request: Request,
  ): Promise<AdminOperatorDetail> {
    return this.operators.setPayoutMode(actor, params.id, body.mode, clientRequestInfo(request));
  }

  // operators.approve: what the Verify bank account window shows
  @Get(':id/bank/check')
  @RequirePermission('operators.approve')
  @ApiOperation({
    summary: 'The bank account check of an operator',
    description:
      'Requires operators.approve (platform staff). The account holder, the masked account ' +
      'number (last four digits only), the IFSC with its bank and branch codes, the operator ' +
      'bank proof file(s), the company and owner names to compare, and whether the automatic ' +
      'check (Razorpay penny drop) is available and what it found.',
  })
  bankCheck(@Param() params: AdminOperatorIdParamDto): Promise<BankCheckView> {
    return this.operators.bankCheck(params.id);
  }

  // operators.approve; audit operator.bank-checked
  @Post(':id/bank/check')
  @HttpCode(200)
  @RequirePermission('operators.approve')
  @ApiOperation({
    summary: 'Run the automatic bank account check',
    description:
      'Requires operators.approve. With PAYMENT_GATEWAY=razorpay, its keys and a RazorpayX ' +
      'account number: starts Razorpay fund account validation (Re 1 penny drop), or asks ' +
      'again while it is still running. Refused otherwise (no check is pretended). Audited.',
  })
  checkBankAutomatically(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Req() request: Request,
  ): Promise<BankCheckView> {
    return this.operators.checkBankAutomatically(actor, params.id, clientRequestInfo(request));
  }

  // operators.approve; audit operator.bank-verified / operator.bank-failed; event tells the owner
  @Post(':id/bank/verify')
  @HttpCode(200)
  @RequirePermission('operators.approve')
  @ZodApiBody(VerifyBankDto)
  @ApiOperation({
    summary: 'Record the check of the operator bank account',
    description:
      'Requires operators.approve (platform staff). VERIFIED needs proofChecked=true, a note, ' +
      'the operator bank proof file, and (when Razorpay is set up for it) a passed automatic ' +
      'check. FAILED needs a reason, which the owner reads. Refused when no account was added ' +
      'or it is already verified. A failure returns an automatic operator to manual payouts. ' +
      'Audited; the admin and portal screens are told live.',
  })
  verifyBank(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: AdminOperatorIdParamDto,
    @Body() body: VerifyBankDto,
    @Req() request: Request,
  ): Promise<AdminOperatorDetail> {
    return this.operators.verifyBank(actor, params.id, body, clientRequestInfo(request));
  }
}

/** The admin Operators list and detail page: suspend, reactivate, message the owner. */
@Module({
  imports: [
    RbacModule,
    UsersModule,
    NotificationsModule,
    MessagesModule,
    CatalogueSharedModule,
    RealtimeModule,
    SystemSettingsModule,
  ],
  controllers: [OperatorsAdminExportController, OperatorsAdminController],
  providers: [OperatorsAdminService, OperatorNotificationHandler, BankAccountCheckService],
})
export class OperatorsAdminModule {}
