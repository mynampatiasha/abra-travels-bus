import { Controller, Get, Param, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';
import { z } from 'zod';
import { ApiException } from '../../common/errors/api-exception';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { PlatformStaffOnlyGuard } from '../settlements/settlements_platform_only.guard';
import {
  DashboardAdminManageService,
  type DashboardView,
  REPORT_TYPES,
  type ReportType,
  type ReportView,
} from './dashboard_admin_manage.service';
import { DASHBOARD_RANGES, REPORT_RANGES } from './report_ranges';

export class DashboardQueryDto extends createZodDto(
  z.object({ range: z.enum(DASHBOARD_RANGES).default('7d') }),
) {}

export class ReportQueryDto extends createZodDto(
  z.object({
    range: z.enum(REPORT_RANGES).default('30d'),
    search: z.string().trim().max(100).optional(),
  }),
) {}

export class ReportExportQueryDto extends createZodDto(
  z.object({
    type: z.enum(REPORT_TYPES),
    range: z.enum(REPORT_RANGES).default('30d'),
    search: z.string().trim().max(100).optional(),
    /** Excel opens the CSV file; there is no separate xlsx writer. */
    format: z.enum(['csv', 'xlsx']).default('csv'),
  }),
) {}

export class ReportRowsQueryDto extends createZodDto(
  z.object({
    range: z.enum(REPORT_RANGES).default('30d'),
    key: z.string().trim().min(1, 'Choose a row.').max(200),
  }),
) {}

const typeOf = (value: string): ReportType => {
  if (!(REPORT_TYPES as readonly string[]).includes(value)) {
    throw new ApiException('RESOURCE_NOT_FOUND', 'There is no such report.');
  }
  return value as ReportType;
};

function csvFile(response: Response, name: string, body: string): StreamableFile {
  response.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  response.setHeader('Cache-Control', 'no-store');
  return new StreamableFile(Buffer.from(`\uFEFF${body}`, 'utf8'), {
    type: 'text/csv; charset=utf-8',
  });
}

/** Admin dashboard (master plan D.1). Abra staff only; Support and Accounts may look (bookings.read). */
@ApiTags('admin-dashboard')
@UseGuards(PlatformStaffOnlyGuard)
@Controller('admin/dashboard')
export class DashboardAdminManageController {
  constructor(private readonly dashboard: DashboardAdminManageService) {}

  @Get()
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary:
      'Number cards, items that need attention, charts, top routes and operators, latest activity',
  })
  view(@Query() query: DashboardQueryDto): Promise<DashboardView> {
    return this.dashboard.dashboard(query.range);
  }

  @Get('export')
  @RequirePermission('bookings.read')
  @ApiOperation({ summary: 'The dashboard numbers as a CSV file' })
  async export(
    @Query() query: DashboardQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return csvFile(
      response,
      `dashboard-${query.range}.csv`,
      await this.dashboard.dashboardCsv(query.range),
    );
  }
}

/** Admin reports (master plan D.32). Abra staff with reports.read (Admin, Accounts). */
@ApiTags('admin-reports')
@UseGuards(PlatformStaffOnlyGuard)
@Controller('admin/reports')
export class ReportsAdminManageController {
  constructor(private readonly reports: DashboardAdminManageService) {}

  @Get('export')
  @RequirePermission('reports.read')
  @ApiOperation({
    summary: 'One report as a CSV file (opens in Excel), same range and search as on screen',
  })
  async export(
    @Query() query: ReportExportQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return csvFile(
      response,
      `report-${query.type}-${query.range}.csv`,
      await this.reports.reportCsv(query.type, query.range, query.search),
    );
  }

  @Get(':type')
  @RequirePermission('reports.read')
  @ApiOperation({
    summary:
      'Sales, operators, routes, cancellations, refunds, occupancy or commission for 7, 30 or 90 days',
  })
  report(@Param('type') type: string, @Query() query: ReportQueryDto): Promise<ReportView> {
    return this.reports.report(typeOf(type), query.range, query.search);
  }

  @Get(':type/rows')
  @RequirePermission('reports.read')
  @ApiOperation({ summary: 'The bookings behind one row (the inline detail panel)' })
  rows(
    @Param('type') type: string,
    @Query() query: ReportRowsQueryDto,
  ): Promise<Array<Record<string, string | number | null>>> {
    return this.reports.reportRows(typeOf(type), query.range, query.key);
  }

  @Get(':type/export')
  @RequirePermission('reports.read')
  @ApiOperation({
    summary: 'The rows of the open detail panel as a CSV file ("Export these rows")',
  })
  async exportRows(
    @Param('type') type: string,
    @Query() query: ReportRowsQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const kind = typeOf(type);
    return csvFile(
      response,
      `report-${kind}-rows.csv`,
      await this.reports.reportRowsCsv(kind, query.range, query.key),
    );
  }
}
