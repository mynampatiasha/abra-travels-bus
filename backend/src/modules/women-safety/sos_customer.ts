import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { SosCoreService } from './sos_core.service';

export const RaiseCustomerSosSchema = z.object({
  bookingId: z.string().optional(),
  tripId: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  address: z.string().optional(),
  reason: z.string().optional(),
  severity: z.enum(['HIGH', 'CRITICAL']).optional(),
});
export class RaiseCustomerSosDto extends createZodDto(RaiseCustomerSosSchema) {}

export const AddEmergencyContactSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(10),
  relationship: z.string().min(1),
  isPrimary: z.boolean().optional(),
});
export class AddEmergencyContactDto extends createZodDto(AddEmergencyContactSchema) {}

@ApiTags('Customer Safety & SOS')
@AuthenticatedOnly()
@Controller('customer')
export class SosCustomerController {
  constructor(private readonly sosService: SosCoreService) {}

  @Post('sos')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Trigger emergency SOS alert' })
  @ZodApiBody(RaiseCustomerSosDto)
  async raiseSos(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: RaiseCustomerSosDto,
  ) {
    return this.sosService.raiseCustomerSos(actor, body);
  }

  @Post('sos/:id/cancel')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Mark I am safe / cancel SOS' })
  async cancelSos(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    return this.sosService.cancelSos(id, actor);
  }

  @Get('emergency-contacts')
  @AuthenticatedOnly()
  @RequireFeature('women_safety')
  @ApiOperation({ summary: 'List customer emergency contacts' })
  async listContacts(@CurrentActor() actor: AuthenticatedUserActor) {
    return this.sosService.getContacts(actor.userId);
  }

  @Post('emergency-contacts')
  @AuthenticatedOnly()
  @RequireFeature('women_safety')
  @ApiOperation({ summary: 'Add an emergency contact (max 5)' })
  @ZodApiBody(AddEmergencyContactDto)
  async addContact(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: AddEmergencyContactDto,
  ) {
    return this.sosService.addContact(actor.userId, body);
  }

  @Delete('emergency-contacts/:id')
  @AuthenticatedOnly()
  @RequireFeature('women_safety')
  @ApiOperation({ summary: 'Delete an emergency contact' })
  async deleteContact(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') contactId: string,
  ) {
    return this.sosService.deleteContact(actor.userId, contactId);
  }
}
