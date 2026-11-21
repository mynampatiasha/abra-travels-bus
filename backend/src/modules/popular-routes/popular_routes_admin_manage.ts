import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { PlatformStaffOnlyGuard } from '../settlements/settlements_platform_only.guard';
import {
  PopularRoutesAdminManageService,
  type PopularRouteAdminView,
} from './popular_routes_admin_manage.service';

export class AddPopularRouteDto extends createZodDto(
  z.object({
    slug: z.string({ error: 'Choose a route.' }).trim().min(3, 'Choose a route.').max(160),
  }),
) {}

export class ReorderPopularRoutesDto extends createZodDto(
  z.object({ ids: z.array(z.string().regex(/^[0-9a-f]{24}$/i, 'Not a route id.')).max(200) }),
) {}

/** Admin popular routes (master plan D.28): Abra staff with the help-content keys. */
@ApiTags('admin-popular-routes')
@UseGuards(PlatformStaffOnlyGuard)
@Controller('admin/popular-routes')
export class PopularRoutesAdminManageController {
  constructor(private readonly routes: PopularRoutesAdminManageService) {}

  @Get()
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'The list in order, with bookings of the last 30 days and the live numbers',
  })
  list(): Promise<PopularRouteAdminView[]> {
    return this.routes.list();
  }

  @Get('candidates')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'City pairs with an active route that are not on the list yet' })
  candidates(): Promise<Array<{ slug: string; route: string; busesThisWeek: number }>> {
    return this.routes.candidates();
  }

  @Get('export')
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'The list as a CSV file' })
  async export(@Res({ passthrough: true }) response: Response): Promise<StreamableFile> {
    response.setHeader('Content-Disposition', 'attachment; filename="popular-routes.csv"');
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(Buffer.from(`\uFEFF${await this.routes.exportCsv()}`, 'utf8'), {
      type: 'text/csv; charset=utf-8',
    });
  }

  @Patch('order')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Save a new order (every route once)' })
  reorder(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: ReorderPopularRoutesDto,
    @Req() request: Request,
  ): Promise<PopularRouteAdminView[]> {
    return this.routes.reorder(actor, clientRequestInfo(request), body.ids);
  }

  @Get(':id')
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'One popular route for the detail window' })
  get(@Param('id') id: string): Promise<PopularRouteAdminView> {
    return this.routes.get(id);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Add a city pair to the end of the list' })
  add(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: AddPopularRouteDto,
    @Req() request: Request,
  ): Promise<PopularRouteAdminView> {
    return this.routes.add(actor, clientRequestInfo(request), body.slug);
  }

  @Patch(':id/active')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Show or hide the route on the website and the customer home' })
  toggle(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<PopularRouteAdminView> {
    return this.routes.setShown(actor, clientRequestInfo(request), id);
  }

  @Delete(':id')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Delete (soft); Undo calls restore' })
  remove(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<{ id: string; deleted: true }> {
    return this.routes.remove(actor, clientRequestInfo(request), id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Undo a delete' })
  restore(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<PopularRouteAdminView> {
    return this.routes.restore(actor, clientRequestInfo(request), id);
  }
}
