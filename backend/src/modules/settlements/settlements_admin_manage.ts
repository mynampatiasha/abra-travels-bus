import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { objectIdString, pagingShape } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { CatalogueExportService, EXPORT_FORMATS, readable } from '../catalogue-shared/catalogue_export_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { PayoutsCoreService } from './payouts_admin_manage.service';
import { PlatformStaffOnlyGuard } from './settlements_platform_only.guard';
import { SETTLEMENT_MODES, SETTLEMENT_STATUSES } from './settlements_core';
import {
  type GenerateResult,
  type SettlementDetailView,
  SettlementsCoreService,
  type SettlementRowView,
  rowViewOf,
} from './settlements_admin_manage.service';
import { SettlementsStatementsService } from './settlements_statements.service';
import { SETTLEMENT_EXPORT_KIND } from './settlements_client_manage';

/*
 * The admin Settlements page (plan D.20) and the payouts behind it.
 * Permissions: settlements.read, .manage, .pay, .export, .gst.
 */

const cycleKey = z.string().regex(/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/, 'a cycle like 2026-10-01..2026-10-07');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date like 2026-10-01');

export class SettlementListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(SETTLEMENT_STATUSES).optional(),
    operatorId: objectIdString.optional(),
    mode: z.enum(SETTLEMENT_MODES).optional(),
    card: z.enum(['STILL_TO_PAY', 'PAID', 'WAITING', 'ON_HOLD']).optional(),
    ...pagingShape,
  }),
) {}

export class SettlementExportQueryDto extends createZodDto(
  z
    .object({
      search: z.string().trim().max(100).optional(),
      status: z.enum(SETTLEMENT_STATUSES).optional(),
      operatorId: objectIdString.optional(),
      mode: z.enum(SETTLEMENT_MODES).optional(),
      card: z.enum(['STILL_TO_PAY', 'PAID', 'WAITING', 'ON_HOLD']).optional(),
      format: z.enum(EXPORT_FORMATS).default('csv'),
    })
    .strict(),
) {}

class IdParamDto extends createZodDto(z.object({ id: objectIdString })) {}
class QueryReplyParamDto extends createZodDto(z.object({ id: objectIdString, queryId: z.string().min(8).max(64) })) {}

class GenerateDto extends createZodDto(
  z
    .object({
      cycle: z.enum(['LAST_7_DAYS', 'LAST_14_DAYS', 'CUSTOM']),
      from: isoDate.optional(),
      to: isoDate.optional(),
      operatorId: objectIdString.optional(),
    })
    .strict(),
) {}

class HoldDto extends createZodDto(
  z
    .object({
      reason: z.string().trim().min(3).max(500),
      proofFileIds: z.array(objectIdString).max(5).optional(),
    })
    .strict(),
) {}

class AdjustmentDto extends createZodDto(
  z
    .object({
      settlementId: objectIdString.optional(),
      operatorId: objectIdString.optional(),
      /** Signed whole paise, never zero. */
      amountPaise: z
        .number()
        .int()
        .refine((n) => n !== 0, 'not zero')
        .refine((n) => Math.abs(n) <= 100_000_000_00, 'too large'),
      reason: z.string().trim().min(3).max(500),
    })
    .strict()
    .refine((d) => !!d.settlementId !== !!d.operatorId, 'Give a settlement or an operator, not both'),
) {}

class MarkPaidDto extends createZodDto(
  z
    .object({
      reference: z.string().trim().min(3).max(100),
      proofFileIds: z.array(objectIdString).max(5).optional(),
    })
    .strict(),
) {}

class BatchDto extends createZodDto(
  z.object({ settlementIds: z.array(objectIdString).min(1).max(200) }).strict(),
) {}

class ReplyDto extends createZodDto(z.object({ reply: z.string().trim().min(2).max(1000) }).strict()) {}

class CycleQueryDto extends createZodDto(z.object({ cycle: cycleKey.optional() })) {}

class GstQueryDto extends createZodDto(
  z.object({ cycle: cycleKey.optional(), format: z.enum(['csv', 'json']).default('csv') }),
) {}

@ApiTags('settlements')
@UseGuards(PlatformStaffOnlyGuard)
@Controller('admin/settlements')
export class SettlementsAdminController {
  constructor(
    private readonly settlements: SettlementsCoreService,
    private readonly payouts: PayoutsCoreService,
    private readonly statements: SettlementsStatementsService,
    private readonly exporter: CatalogueExportService,
  ) {}

  @Get()
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'Settlements', description: 'Requires settlements.read. Filters: search, status, operatorId, mode, card (a number card).' })
  list(@Query() query: SettlementListQueryDto): Promise<PaginatedResult<SettlementRowView>> {
    return this.settlements.list(query);
  }

  @Get('summary')
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'The number cards on top of the page', description: 'Requires settlements.read. Still to pay, paid this cycle, waiting for approval, on hold.' })
  summary() {
    return this.settlements.summary();
  }

  // ----- static routes before :id -----

  @Get('export')
  @RequirePermission('settlements.export')
  @ApiOperation({ summary: 'Export settlements', description: 'Requires settlements.export. Same filters as the list. Audited.' })
  async export(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: SettlementExportQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const { format, ...filters } = query;
    const file = await this.exporter.export(SETTLEMENT_EXPORT_KIND, actor, clientRequestInfo(request), format, filters, async () =>
      this.settlements.rows(filters),
    );
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.body, { type: file.contentType });
  }

  @Get('payout-file')
  @RequirePermission('settlements.pay')
  @ApiOperation({ summary: 'Bank file for manual payment', description: 'Requires settlements.pay. CSV of the approved manual settlements (account numbers included), audited. Settlements whose bank account is not verified are left out and counted in X-Skipped-Count.' })
  async payoutFile(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: CycleQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.payouts.payoutFile(actor, clientRequestInfo(request), { cycle: query.cycle });
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Skipped-Count', String(file.skipped.length));
    return new StreamableFile(file.body, { type: 'text/csv; charset=utf-8' });
  }

  @Get('gst-statement')
  @RequirePermission('settlements.gst')
  @ApiOperation({ summary: 'GST statement (DRAFT, not accountant-approved)', description: 'Requires settlements.gst. csv (default) or json. Every copy says DRAFT - NOT ACCOUNTANT-APPROVED. Audited.' })
  async gstStatement(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: GstQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Statement-Status', 'DRAFT-NOT-ACCOUNTANT-APPROVED');
    const file = await this.statements.gstStatementFile(actor, clientRequestInfo(request), query.cycle);
    if (query.format === 'json') return file.statement;
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    return new StreamableFile(file.body, { type: 'text/csv; charset=utf-8' });
  }

  @Get('payouts')
  @RequirePermission('settlements.pay')
  @ApiOperation({ summary: 'Payout batches', description: 'Requires settlements.pay.' })
  batches() {
    return this.payouts.listBatches();
  }

  @Post('payouts')
  @RequirePermission('settlements.pay')
  @ZodApiBody(BatchDto)
  @ApiOperation({ summary: 'Put approved settlements in a payout batch', description: 'Requires settlements.pay. All or nothing. The batch waits until the payout worker sends it, which happens only when PAYOUT_TRANSFERS_ENABLED is on (it is off by default).' })
  createBatch(@CurrentActor() actor: AuthenticatedUserActor, @Body() dto: BatchDto, @Req() request: Request) {
    return this.payouts.createBatch(actor, clientRequestInfo(request), dto.settlementIds);
  }

  @Get('payouts/:id')
  @RequirePermission('settlements.pay')
  @ApiOperation({ summary: 'One payout batch', description: 'Requires settlements.pay.' })
  batch(@Param() params: IdParamDto) {
    return this.payouts.batchView(params.id);
  }

  @Post('payouts/:id/cancel')
  @HttpCode(200)
  @RequirePermission('settlements.pay')
  @ApiOperation({ summary: 'Take a batch back before it is sent', description: 'Requires settlements.pay. Waiting items are cancelled and their settlements are approved again.' })
  cancelBatch(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Req() request: Request) {
    return this.payouts.cancelBatch(actor, clientRequestInfo(request), params.id);
  }

  @Post('generate')
  @HttpCode(200)
  @RequirePermission('settlements.manage')
  @ZodApiBody(GenerateDto)
  @ApiOperation({
    summary: 'Generate settlements for a cycle',
    description:
      'Requires settlements.manage. One draft per operator per cycle. Takes every booking of trips that ended (ARRIVED) at least the hold days ago, up to the cycle end, that is not in a settlement yet. Running it again never doubles anything: it only adds what became payable since.',
  })
  generate(@CurrentActor() actor: AuthenticatedUserActor, @Body() dto: GenerateDto, @Req() request: Request): Promise<GenerateResult> {
    return this.settlements.generate(actor, clientRequestInfo(request), dto);
  }

  @Post('adjustments')
  @RequirePermission('settlements.manage')
  @ZodApiBody(AdjustmentDto)
  @ApiOperation({ summary: 'Add an adjustment', description: 'Requires settlements.manage. With settlementId: into that draft now. With operatorId: waits for the operator\'s next settlement. Signed paise, audited.' })
  adjust(@CurrentActor() actor: AuthenticatedUserActor, @Body() dto: AdjustmentDto, @Req() request: Request) {
    return this.settlements.addAdjustment(actor, clientRequestInfo(request), dto);
  }

  // ----- one settlement -----

  @Get(':id')
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'One settlement with its lines', description: 'Requires settlements.read.' })
  get(@Param() params: IdParamDto): Promise<SettlementDetailView> {
    return this.settlements.detail(params.id);
  }

  @Get(':id/statement.pdf')
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'Settlement statement (PDF)', description: 'Requires settlements.read.' })
  async statement(@Param() params: IdParamDto, @Res({ passthrough: true }) response: Response): Promise<StreamableFile> {
    const file = await this.statements.statementPdf(params.id);
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.body, { type: 'application/pdf' });
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('settlements.manage')
  @ApiOperation({ summary: 'Approve a draft settlement', description: 'Requires settlements.manage. Freezes the totals. A net below the minimum payout is carried to the next cycle instead.' })
  async approve(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.approve(actor, clientRequestInfo(request), params.id));
  }

  @Post(':id/hold')
  @HttpCode(200)
  @RequirePermission('settlements.manage')
  @ZodApiBody(HoldDto)
  @ApiOperation({ summary: 'Put a settlement on hold', description: 'Requires settlements.manage. A reason is required; proof files may be attached.' })
  async hold(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Body() dto: HoldDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.hold(actor, clientRequestInfo(request), params.id, dto));
  }

  @Post(':id/release-hold')
  @HttpCode(200)
  @RequirePermission('settlements.manage')
  @ApiOperation({ summary: 'Release a hold', description: 'Requires settlements.manage. Audited.' })
  async release(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.releaseHold(actor, clientRequestInfo(request), params.id));
  }

  @Post(':id/mark-paid')
  @HttpCode(200)
  @RequirePermission('settlements.pay')
  @ZodApiBody(MarkPaidDto)
  @ApiOperation({ summary: 'Mark a settlement paid (manual payout)', description: 'Requires settlements.pay. Reference required. Repeating the same reference is harmless; another reference on a paid settlement is refused.' })
  async markPaid(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Body() dto: MarkPaidDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.markPaid(actor, clientRequestInfo(request), params.id, dto));
  }

  @Post(':id/retry')
  @HttpCode(200)
  @RequirePermission('settlements.pay')
  @ApiOperation({ summary: 'Retry a failed payout', description: 'Requires settlements.pay. FAILED goes back to APPROVED.' })
  async retry(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Req() request: Request) {
    return rowViewOf(await this.payouts.retryFailed(actor, clientRequestInfo(request), params.id));
  }

  @Post(':id/queries/:queryId/reply')
  @HttpCode(200)
  @RequirePermission('settlements.manage')
  @ZodApiBody(ReplyDto)
  @ApiOperation({ summary: 'Answer an operator query', description: 'Requires settlements.manage. Tells the operator.' })
  async reply(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: QueryReplyParamDto, @Body() dto: ReplyDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.answerQuery(actor, clientRequestInfo(request), params.id, params.queryId, dto.reply));
  }
}

export const SETTLEMENT_STATUS_OPTIONS = SETTLEMENT_STATUSES.map((value) => ({ value, label: readable(value) }));
