import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { SafetySettingsAdminManageService } from './safety_settings_admin_manage.service';
import { SosCoreService } from './sos_core.service';

export const SosNoteSchema = z.object({
  note: z.string().min(1),
});
export class SosNoteDto extends createZodDto(SosNoteSchema) {}

export const SosEscalateSchema = z.object({
  escalatedTo: z.string().min(1),
});
export class SosEscalateDto extends createZodDto(SosEscalateSchema) {}

export const SosResolveSchema = z.object({
  reason: z.string().min(1),
  proofFileIds: z.array(z.string()).optional(),
});
export class SosResolveDto extends createZodDto(SosResolveSchema) {}

export const UpdateSafetySettingsSchema = z.object({
  acknowledgeWithinMinutes: z.number().int().positive().optional(),
  escalateAfterMinutes: z.number().int().positive().optional(),
  policeNumber: z.string().optional(),
  ambulanceNumber: z.string().optional(),
  safetyHelpline: z.string().optional(),
  autoAlertPoliceOnSos: z.boolean().optional(),
});
export class UpdateSafetySettingsDto extends createZodDto(UpdateSafetySettingsSchema) {}

export const AddTeamMemberSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(10),
  role: z.string().min(1),
  email: z.string().email().optional(),
});
export class AddTeamMemberDto extends createZodDto(AddTeamMemberSchema) {}

@ApiTags('Admin SOS Board & Safety Settings')
@Controller('admin')
export class SosAdminManageController {
  constructor(
    private readonly sosService: SosCoreService,
    private readonly settingsService: SafetySettingsAdminManageService,
  ) {}

  @Get('sos')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'List SOS alerts for safety monitoring board' })
  async listSos(
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.sosService.listWithDetails({ status, search });
  }

  @Get('sos/export')
  @RequirePermission('safety.export')
  @ApiOperation({ summary: 'Export SOS alerts' })
  async exportSos(
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const list = await this.sosService.listSos({ status, search });
    return {
      exportedAt: new Date().toISOString(),
      count: list.length,
      alerts: list,
    };
  }

  @Get('sos/:id')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'Get SOS alert details' })
  async getSos(@Param('id') id: string) {
    return this.sosService.getSosById(id);
  }

  @Post(['sos/:id/acknowledge', 'sos/:id/ack'])
  @HttpCode(200)
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Acknowledge an SOS alert' })
  async acknowledge(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.sosService.acknowledgeSos(id, actor, clientRequestInfo(req));
  }

  @Post('sos/:id/notes')
  @HttpCode(200)
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Add note to SOS alert investigation log' })
  @ZodApiBody(SosNoteDto)
  async addNote(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SosNoteDto,
    @Req() req: Request,
  ) {
    return this.sosService.addSosNote(id, actor, body.note, clientRequestInfo(req));
  }

  @Post('sos/:id/escalate')
  @HttpCode(200)
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Escalate SOS to emergency response team or police' })
  @ZodApiBody(SosEscalateDto)
  async escalate(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SosEscalateDto,
    @Req() req: Request,
  ) {
    return this.sosService.escalateSos(id, actor, body.escalatedTo, clientRequestInfo(req));
  }

  @Post('sos/:id/resolve')
  @HttpCode(200)
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Resolve SOS alert (with reason and proof)' })
  @ZodApiBody(SosResolveDto)
  async resolve(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SosResolveDto,
    @Req() req: Request,
  ) {
    return this.sosService.resolveSos(id, actor, body, clientRequestInfo(req));
  }

  @Post('sos/:id/false-alarm')
  @HttpCode(200)
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Mark SOS as false alarm' })
  @ZodApiBody(SosResolveDto)
  async falseAlarm(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SosResolveDto,
    @Req() req: Request,
  ) {
    return this.sosService.falseAlarmSos(id, actor, body, clientRequestInfo(req));
  }

  // ===== SAFETY SETTINGS =====

  @Get('safety/settings')
  @RequirePermission('safety.read')
  @ApiOperation({ summary: 'Get platform safety settings & emergency contacts' })
  async getSettings() {
    return this.settingsService.getSettings();
  }

  @Put('safety/settings')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Update platform safety settings' })
  @ZodApiBody(UpdateSafetySettingsDto)
  async updateSettings(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: UpdateSafetySettingsDto,
    @Req() req: Request,
  ) {
    return this.settingsService.updateSettings(actor, body, clientRequestInfo(req));
  }

  @Post('safety/team')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Add a safety team member' })
  @ZodApiBody(AddTeamMemberDto)
  async addTeamMember(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: AddTeamMemberDto,
    @Req() req: Request,
  ) {
    return this.settingsService.addTeamMember(actor, body, clientRequestInfo(req));
  }

  @Delete('safety/team/:id')
  @RequirePermission('safety.manage')
  @ApiOperation({ summary: 'Remove a safety team member' })
  async removeTeamMember(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.settingsService.removeTeamMember(actor, id, clientRequestInfo(req));
  }
}
