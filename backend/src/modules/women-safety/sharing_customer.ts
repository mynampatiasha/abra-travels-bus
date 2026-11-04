import { Body, Controller, Delete, Get, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { TripSharingCoreService } from './trip_sharing_core.service';

export const CreateTripShareSchema = z.object({
  tripId: z.string().min(1),
  bookingId: z.string().optional(),
  sharedWithName: z.string().min(1),
  sharedWithPhone: z.string().min(10),
  relationship: z.string().optional(),
  message: z.string().optional(),
});
export class CreateTripShareDto extends createZodDto(CreateTripShareSchema) {}

@ApiTags('Trip Sharing')
@RequireFeature('women_safety')
@Controller('customer/trip-shares')
export class SharingCustomerController {
  constructor(private readonly sharingService: TripSharingCoreService) {}

  @Post()
  @ApiOperation({ summary: 'Create a live trip sharing link for family' })
  @ZodApiBody(CreateTripShareDto)
  async createShare(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateTripShareDto,
  ) {
    return this.sharingService.createShare(actor, body);
  }

  @Get()
  @ApiOperation({ summary: 'List customer trip shares' })
  async listShares(@CurrentActor() actor: AuthenticatedUserActor) {
    return this.sharingService.listCustomerShares(actor.userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Revoke a trip share link' })
  async revokeShare(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.sharingService.revokeShare(id, actor, clientRequestInfo(req));
  }
}

@ApiTags('Public Trip Share')
@PublicEndpoint()
@Controller('public/share')
export class SharingPublicController {
  constructor(private readonly sharingService: TripSharingCoreService) {}

  @Get(':token')
  @ApiOperation({ summary: 'Family view for live shared trip' })
  async getSharedTrip(@Param('token') token: string) {
    return this.sharingService.getShareByToken(token);
  }
}
