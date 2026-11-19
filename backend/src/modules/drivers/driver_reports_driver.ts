import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverReportsDriverService } from './driver_reports_driver.service';
import { SubmitReportDto } from './dto/driver_rules.dto';

@ApiTags('Driver Reports')
@Controller('driver/reports')
export class DriverReportsDriverController {
  constructor(private readonly service: DriverReportsDriverService) {}

  private assertDriver(actor: AuthenticatedUserActor): void {
    if (actor.userType !== 'DRIVER') {
      throw new ApiException('PERMISSION_DENIED', 'Only assigned drivers can access this endpoint.');
    }
  }

  @Get('types')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Report types the driver can send (daily, weekly and event reports)' })
  async getReportTypes(@CurrentActor() actor: AuthenticatedUserActor) {
    this.assertDriver(actor);
    return this.service.getReportTypesFor(actor.userId);
  }

  @Get('due')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get list of reports due or returned for this driver' })
  async getDueReports(@CurrentActor() actor: AuthenticatedUserActor) {
    this.assertDriver(actor);
    return this.service.getDueReports(actor.userId);
  }

  @Get('preview')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Preview computed system numbers for a report period' })
  async getReportPreview(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('type') typeId: string,
    @Query('period') period: string,
  ) {
    this.assertDriver(actor);
    return this.service.getReportPreview(actor.userId, typeId, period);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Save draft or submit a driver report' })
  @ZodApiBody(SubmitReportDto)
  async createReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: SubmitReportDto,
  ) {
    this.assertDriver(actor);
    return this.service.createOrUpdateReport(actor.userId, actor, body);
  }

  @Patch(':id')
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Update an existing draft or returned report' })
  @ZodApiBody(SubmitReportDto)
  async updateReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SubmitReportDto,
  ) {
    this.assertDriver(actor);
    return this.service.createOrUpdateReport(actor.userId, actor, body, id);
  }

  @Post(':id/send')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Send a draft or returned report to the operator' })
  async sendReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.service.sendReport(actor.userId, id, actor);
  }

  @Get()
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'List all reports sent or drafted by this driver' })
  async getMyReports(@CurrentActor() actor: AuthenticatedUserActor) {
    this.assertDriver(actor);
    return this.service.getMyReports(actor.userId);
  }

  @Get(':id')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get details of a report submitted by this driver' })
  async getMyReport(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.service.getMyReportById(actor.userId, id);
  }
}
