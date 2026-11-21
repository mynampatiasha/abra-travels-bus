import {
  Body,
  Controller,
  UseGuards,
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
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { PlatformStaffGuard } from './platform_staff.guard';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverReportsAdminManageService } from './driver_reports_admin_manage.service';
import { RemindOperatorReportDto } from './dto/driver_rules.dto';

@ApiTags('Admin Driver Reports')
@Controller('admin')
@UseGuards(PlatformStaffGuard)
export class DriverReportsAdminManageController {
  constructor(private readonly service: DriverReportsAdminManageService) {}

  @Get('driver-reports')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List driver reports across operators' })
  async getReports(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('typeId') typeId?: string,
    @Query('driverId') driverId?: string,
    @Query('operatorId') operatorId?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.service.getReports({ q, status, typeId, driverId, operatorId, limit, offset });
  }

  @Get('driver-reports/stats')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get summary statistics cards for driver reports' })
  async getStats() {
    return this.service.getStats();
  }

  @Get('driver-reports/missing')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List missing reports across operators' })
  async getMissing() {
    return this.service.getMissing();
  }

  @Post('driver-reports/remind')
  @HttpCode(200)
  @RequirePermission('driver-reports.manage')
  @ApiOperation({ summary: 'Remind operator of a missing report' })
  @ZodApiBody(RemindOperatorReportDto)
  async remindOperator(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: RemindOperatorReportDto,
  ) {
    return this.service.remindOperator(body, actor);
  }

  @Get('driver-reports/export')
  @RequirePermission('driver-reports.export')
  @ApiOperation({ summary: 'Export driver reports as CSV' })
  async exportCsv(
    @Query('q') q: string | undefined,
    @Query('status') status: string | undefined,
    @Query('typeId') typeId: string | undefined,
    @Query('driverId') driverId: string | undefined,
    @Query('operatorId') operatorId: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.service.exportCsv({ q, status, typeId, driverId, operatorId });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.data);
  }

  @Get('driver-reports/:id')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get a single driver report with system snapshot' })
  async getReport(@Param('id') id: string) {
    return this.service.getReportById(id);
  }

  @Get('trip-checks')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'List trip checklist results across operators' })
  async getTripChecks(
    @Query('q') q?: string,
    @Query('result') result?: string,
    @Query('kind') kind?: string,
    @Query('operatorId') operatorId?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.service.getTripChecks({ q, result, kind, operatorId, limit, offset });
  }

  @Get('trip-checks/:id')
  @RequirePermission('driver-reports.read')
  @ApiOperation({ summary: 'Get a single trip checklist result' })
  async getTripCheck(@Param('id') id: string) {
    return this.service.getTripCheckById(id);
  }
}
