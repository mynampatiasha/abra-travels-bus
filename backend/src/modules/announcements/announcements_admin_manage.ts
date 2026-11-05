import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { pagingShape } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { exportController } from '../catalogue-shared/catalogue_export_manage';
import { type ExportKind } from '../catalogue-shared/catalogue_export_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type AnnouncementRowView,
  AnnouncementsAdminManageService,
} from './announcements_admin_manage.service';
import { ANNOUNCEMENT_STATUSES } from './schemas/announcement.schema';

export class AnnouncementListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    status: z.string().trim().optional(),
    ...pagingShape,
  }),
) {}

export class CreateAnnouncementDto extends createZodDto(
  z.object({
    title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be 200 characters or fewer'),
    body: z.string().trim().min(1, 'Message is required').max(240, 'Keep it under 240 characters'),
    audience: z.string().trim().min(1, 'Audience is required'),
    channel: z.string().trim().min(1, 'Channel is required'),
    sendTime: z.enum(['now', 'later']).optional(),
    scheduledAt: z.string().trim().optional(),
    targetRouteId: z.string().trim().optional(),
    targetTripId: z.string().trim().optional(),
    action: z.enum(['DRAFT', 'SEND']).optional(),
  }),
) {}

export class UpdateAnnouncementDto extends createZodDto(
  z.object({
    title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be 200 characters or fewer'),
    body: z.string().trim().min(1, 'Message is required').max(240, 'Keep it under 240 characters'),
    audience: z.string().trim().min(1, 'Audience is required'),
    channel: z.string().trim().min(1, 'Channel is required'),
    sendTime: z.enum(['now', 'later']).optional(),
    scheduledAt: z.string().trim().optional(),
    targetRouteId: z.string().trim().optional(),
    targetTripId: z.string().trim().optional(),
    action: z.enum(['DRAFT', 'SEND']).optional(),
  }),
) {}

export const ANNOUNCEMENT_EXPORT_KIND: ExportKind<AnnouncementRowView> = {
  key: 'announcements',
  columns: [
    { header: 'Title', value: (row) => row.title },
    { header: 'Message', value: (row) => row.body },
    { header: 'Audience', value: (row) => row.audience },
    { header: 'Channel', value: (row) => row.channel },
    { header: 'Status', value: (row) => row.status },
    { header: 'Reached', value: (row) => row.reach },
    {
      header: 'When',
      value: (row) =>
        row.sentAt
          ? new Date(row.sentAt)
          : row.scheduledAt
            ? new Date(row.scheduledAt)
            : new Date(row.createdAt),
    },
  ],
};

export const AnnouncementsExportController = exportController({
  base: 'admin/announcements',
  permission: 'notifications.read',
  kind: ANNOUNCEMENT_EXPORT_KIND,
  service: AnnouncementsAdminManageService,
  query: AnnouncementListQueryDto,
  title: 'the announcements',
  load: (service, query) => service.list({} as never, query as never),
});

@ApiTags('announcements')
@Controller('admin/announcements')
export class AnnouncementsAdminController {
  constructor(private readonly service: AnnouncementsAdminManageService) {}

  @Get()
  @RequirePermission('notifications.read')
  @ApiOperation({ summary: 'List announcements matching filters' })
  async list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: AnnouncementListQueryDto,
  ): Promise<PaginatedResult<AnnouncementRowView>> {
    return this.service.list(actor, query);
  }

  @Get(':id')
  @RequirePermission('notifications.read')
  @ApiOperation({ summary: 'Read one announcement' })
  async get(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ): Promise<AnnouncementRowView> {
    return this.service.get(actor, id);
  }

  @Post()
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Save draft or send an announcement' })
  async create(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() dto: CreateAnnouncementDto,
    @Req() req: Request,
  ): Promise<AnnouncementRowView> {
    return this.service.create(actor, dto, clientRequestInfo(req));
  }

  @Put(':id')
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Update a draft announcement' })
  async update(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() dto: UpdateAnnouncementDto,
    @Req() req: Request,
  ): Promise<AnnouncementRowView> {
    return this.service.update(actor, id, dto, clientRequestInfo(req));
  }

  @Post(':id/send')
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Send a draft or scheduled announcement immediately' })
  async send(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<AnnouncementRowView> {
    return this.service.send(actor, id, clientRequestInfo(req));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('notifications.delete')
  @ApiOperation({ summary: 'Delete a draft announcement' })
  async delete(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.service.delete(actor, id, clientRequestInfo(req));
  }

  @Post(':id/restore')
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Restore a deleted draft announcement' })
  async restore(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<AnnouncementRowView> {
    return this.service.restore(actor, id, clientRequestInfo(req));
  }
}
