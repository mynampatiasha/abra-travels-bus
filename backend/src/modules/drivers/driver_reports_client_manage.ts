import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverReportsClientManageService } from './driver_reports_client_manage.service';
import { RemindDriverReportDto, ReturnReportDto } from './dto/driver_rules.dto';

@ApiTags('Client Driver Reports')
@Controller('client')
export class DriverReportsClientManageController {
  constructor(private readonly service: DriverReportsClientManageService) {}

  private getOperatorId(actor: AuthenticatedUserActor): string {
    const opId = actor.operatorId ?? (actor.dataScope?.operatorIds ? actor.dataScope.operatorIds[0] : undefined);
    if (!opId) {
      throw new ApiException('PERMISSION_DENIED', 'Operator context is required.');
    }
    return typeof opId === 'string' ? opId : (opId as any).toHexString();
  }

  @Get('driver-reports')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List driver reports for this operator' })
  async getReports(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('typeId') typeId?: string,
    @Query('driverId') driverId?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getReports(operatorId, { q, status, typeId, driverId, limit, offset });
  }

  @Get('driver-reports/stats')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get summary statistics cards for operator driver reports' })
  async getStats(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getStats(operatorId);
  }

  @Get('driver-reports/missing')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List missing reports for this operator’s drivers' })
  async getMissing(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getMissing(operatorId);
  }

  @Post('driver-reports/remind')
  @HttpCode(200)
  @RequirePermission('driver-reports.manage')
  @ApiOperation({ summary: 'Remind driver to submit a report' })
  @ZodApiBody(RemindDriverReportDto)
  async remindDriver(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: RemindDriverReportDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.remindDriver(operatorId, body, actor);
  }

  @Get('driver-reports/export')
  @RequirePermission('driver-reports.export')
  @ApiOperation({ summary: 'Export operator driver reports as CSV' })
  async exportCsv(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('q') q: string | undefined,
    @Query('status') status: string | undefined,
    @Query('typeId') typeId: string | undefined,
    @Query('driverId') driverId: string | undefined,
    @Res() res: Response,
  ) {
    const operatorId = this.getOperatorId(actor);
    const file = await this.service.exportCsv(operatorId, { q, status, typeId, driverId });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.data);
  }

  @Get('driver-reports/:id')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get a single driver report with answers and snapshot' })
  async getReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getReportById(operatorId, id);
  }

  @Post('driver-reports/:id/approve')
  @HttpCode(200)
  @RequirePermission('driver-reports.manage')
  @ApiOperation({ summary: 'Approve a submitted driver report' })
  async approveReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.approveReport(operatorId, id, actor);
  }

  @Post('driver-reports/:id/return')
  @HttpCode(200)
  @RequirePermission('driver-reports.manage')
  @ApiOperation({ summary: 'Send back a driver report with notes' })
  @ZodApiBody(ReturnReportDto)
  async returnReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: ReturnReportDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.returnReport(operatorId, id, body.comment, actor);
  }

  @Get('trip-checks')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List trip checklist results for this operator' })
  async getTripChecks(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('q') q?: string,
    @Query('result') result?: string,
    @Query('kind') kind?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getTripChecks(operatorId, { q, result, kind, limit, offset });
  }

  @Get('trip-checks/:id')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get a single trip checklist result' })
  async getTripCheck(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getTripCheckById(operatorId, id);
  }
}
