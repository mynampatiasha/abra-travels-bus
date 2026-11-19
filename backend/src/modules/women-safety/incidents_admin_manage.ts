import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { IncidentsAdminManageService } from './incidents_admin_manage.service';
import { TripSharingCoreService } from './trip_sharing_core.service';

export const CreateIncidentSchema = z.object({
  tripId: z.string().optional(),
  bookingId: z.string().optional(),
  busRegistration: z.string().optional(),
  reporterType: z.enum(['CUSTOMER', 'DRIVER', 'STAFF']),
  reporterName: z.string().min(1),
  reporterPhone: z.string().min(10),
  category: z.enum([
    'HARASSMENT',
    'THEFT',
    'RUDE_STAFF',
    'RECKLESS_DRIVING',
    'BREAKDOWN',
    'ACCIDENT',
    'OTHER',
  ]),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  title: z.string().min(1),
  description: z.string().min(1),
  proofFileIds: z.array(z.string()).optional(),
});
export class CreateIncidentDto extends createZodDto(CreateIncidentSchema) {}

export const UpdateIncidentSchema = z.object({
  category: z
    .enum(['HARASSMENT', 'THEFT', 'RUDE_STAFF', 'RECKLESS_DRIVING', 'BREAKDOWN', 'ACCIDENT', 'OTHER'])
    .optional(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  status: z.enum(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED']).optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  resolutionNotes: z.string().optional(),
  proofFileIds: z.array(z.string()).optional(),
});
export class UpdateIncidentDto extends createZodDto(UpdateIncidentSchema) {}

@ApiTags('Admin Incidents & Trip Shares')
@Controller('admin')
export class IncidentsAdminManageController {
  constructor(
    private readonly incidentsService: IncidentsAdminManageService,
    private readonly sharingService: TripSharingCoreService,
  ) {}

  @Get('incidents')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'List safety incidents' })
  async listIncidents(
    @Query('status') status?: string,
    @Query('severity') severity?: string,
    @Query('search') search?: string,
  ) {
    return this.incidentsService.list({ status, severity, search });
  }

  @Post('incidents')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Create a safety incident report' })
  @ZodApiBody(CreateIncidentDto)
  async createIncident(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateIncidentDto,
    @Req() req: Request,
  ) {
    return this.incidentsService.create(actor, body, clientRequestInfo(req));
  }

  @Get('incidents/export')
  @RequirePermission('safety.export')
  @ApiOperation({ summary: 'Export incidents log' })
  async exportIncidents(
    @Query('status') status?: string,
    @Query('severity') severity?: string,
  ) {
    return this.incidentsService.exportIncidents({ status, severity });
  }

  @Get('incidents/:id')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'Get incident details' })
  async getIncident(@Param('id') id: string) {
    return this.incidentsService.getById(id);
  }

  @Patch('incidents/:id')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Update an incident' })
  @ZodApiBody(UpdateIncidentDto)
  async updateIncident(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: UpdateIncidentDto,
    @Req() req: Request,
  ) {
    return this.incidentsService.update(actor, id, body, clientRequestInfo(req));
  }

  @Delete('incidents/:id')
  @RequirePermission('safety.delete')
  @ApiOperation({ summary: 'Delete an incident (soft delete)' })
  async deleteIncident(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.incidentsService.delete(actor, id, clientRequestInfo(req));
  }

  @Post('incidents/:id/restore')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Restore a deleted incident' })
  async restoreIncident(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.incidentsService.restore(actor, id, clientRequestInfo(req));
  }

  // ===== ADMIN TRIP SHARES =====

  @Get('trip-shares')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'List all trip sharing links' })
  async listShares() {
    return this.sharingService.listAllShares();
  }

  @Delete('trip-shares/:id')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Revoke a trip share link' })
  async revokeShare(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.sharingService.revokeShare(id, actor, clientRequestInfo(req));
  }
}
