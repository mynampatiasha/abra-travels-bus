import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { objectIdString, pagingShape } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  CatalogueExportService,
  EXPORT_FORMATS,
  type ExportKind,
  readable,
} from '../catalogue-shared/catalogue_export_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type SettlementDetailView,
  SettlementsCoreService,
  type SettlementRowView,
  rowViewOf,
} from './settlements_admin_manage.service';
import { SettlementsStatementsService } from './settlements_statements.service';

/*
 * The operator's own earnings and settlements (plan E.16). Never another operator's: every
 * call is scoped to the caller's operator, and a settlement of another operator reads "not found".
 */

const rupees = (paise: number): string => (paise / 100).toFixed(2);

/** The columns of the settlements export (admin and operator use the same file layout). */
export const SETTLEMENT_EXPORT_KIND: ExportKind<SettlementRowView> = {
  key: 'settlements',
  columns: [
    { header: 'Settlement', value: (r) => r.settlementNo },
    { header: 'Operator', value: (r) => r.operator },
    { header: 'Cycle', value: (r) => r.cycleKey },
    { header: 'Gross (Rs)', value: (r) => rupees(r.grossPaise) },
    { header: 'Commission (Rs)', value: (r) => rupees(r.commissionPaise) },
    { header: 'Refunds (Rs)', value: (r) => rupees(r.refundsPaise) },
    { header: 'Adjustments (Rs)', value: (r) => rupees(r.adjustmentsPaise) },
    { header: 'Carried forward (Rs)', value: (r) => rupees(r.carriedForwardPaise) },
    { header: 'Net payable (Rs)', value: (r) => rupees(r.netPaise) },
    { header: 'Mode', value: (r) => readable(r.mode) },
    { header: 'Status', value: (r) => readable(r.status) },
    { header: 'Paid on', value: (r) => r.paidAt },
    { header: 'Reference', value: (r) => r.paymentReference },
  ],
};

class ClientListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    ...pagingShape,
  }),
) {}

class ClientExportQueryDto extends createZodDto(
  z.object({ search: z.string().trim().max(100).optional(), format: z.enum(EXPORT_FORMATS).default('csv') }).strict(),
) {}

class IdParamDto extends createZodDto(z.object({ id: objectIdString })) {}
class QueryBodyDto extends createZodDto(z.object({ text: z.string().trim().min(3).max(1000) }).strict()) {}
class NoteBodyDto extends createZodDto(z.object({ operatorNote: z.string().trim().max(1000) }).strict()) {}

function operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
  if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
    throw new ApiException('PERMISSION_DENIED', 'Only an operator account can see these settlements.');
  }
  return new Types.ObjectId(actor.operatorId);
}

@ApiTags('settlements')
@Controller('client/settlements')
export class SettlementsClientController {
  constructor(
    private readonly settlements: SettlementsCoreService,
    private readonly statements: SettlementsStatementsService,
    private readonly exporter: CatalogueExportService,
  ) {}

  @Get()
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'My settlements', description: 'Requires settlements.read and an operator account. Only the caller\'s operator.' })
  list(@CurrentActor() actor: AuthenticatedUserActor, @Query() query: ClientListQueryDto): Promise<PaginatedResult<SettlementRowView>> {
    return this.settlements.list({ search: query.search, page: query.page, pageSize: query.pageSize }, operatorOf(actor));
  }

  @Get('summary')
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'The number cards', description: 'Requires settlements.read. Gross sales, Abra commission, refunds you bore and your net, last 30 days.' })
  summary(@CurrentActor() actor: AuthenticatedUserActor) {
    return this.settlements.summaryForOperator(operatorOf(actor));
  }

  @Get('export')
  @RequirePermission('settlements.export')
  @ApiOperation({ summary: 'Export my settlements', description: 'Requires settlements.export. Same search as the list. Audited.' })
  async export(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: ClientExportQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const operatorId = operatorOf(actor);
    const { format, ...filters } = query;
    const file = await this.exporter.export(SETTLEMENT_EXPORT_KIND, actor, clientRequestInfo(request), format, filters, async () =>
      this.settlements.rows(filters, operatorId),
    );
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.body, { type: file.contentType });
  }

  @Get(':id')
  @RequirePermission('settlements.read')
  @ApiOperation({ summary: 'One of my settlements with its lines', description: 'Requires settlements.read. Another operator\'s settlement answers 404.' })
  get(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto): Promise<SettlementDetailView> {
    return this.settlements.detail(params.id, operatorOf(actor));
  }

  @Get(':id/statement.pdf')
  @RequirePermission('settlements.export')
  @ApiOperation({ summary: 'Download my settlement statement (PDF)', description: 'Requires settlements.export.' })
  async statement(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Res({ passthrough: true }) response: Response): Promise<StreamableFile> {
    const file = await this.statements.statementPdf(params.id, operatorOf(actor));
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.body, { type: 'application/pdf' });
  }

  @Post(':id/queries')
  @RequirePermission('settlements.query')
  @ZodApiBody(QueryBodyDto)
  @ApiOperation({ summary: 'Raise a query on a settlement', description: 'Requires settlements.query. Tells Abra\'s staff.' })
  async raise(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Body() dto: QueryBodyDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.raiseQuery(operatorOf(actor), actor, clientRequestInfo(request), params.id, dto.text));
  }

  @Patch(':id')
  @RequirePermission('settlements.query')
  @ZodApiBody(NoteBodyDto)
  @ApiOperation({ summary: 'Save my note on a settlement', description: 'Requires settlements.query. Only the note can be changed: amounts and status never. Audited before and after.' })
  async save(@CurrentActor() actor: AuthenticatedUserActor, @Param() params: IdParamDto, @Body() dto: NoteBodyDto, @Req() request: Request) {
    return rowViewOf(await this.settlements.saveOperatorNote(operatorOf(actor), actor, clientRequestInfo(request), params.id, dto.operatorNote));
  }
}
