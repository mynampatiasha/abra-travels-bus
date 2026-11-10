import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { LiveTrackingCoreService } from './live_tracking_core.service';

export const LocationUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().optional(),
  speed: z.number().min(0).optional(),
  heading: z.number().min(0).max(360).optional(),
  distanceCoveredKm: z.number().min(0).optional(),
  distanceRemainingKm: z.number().min(0).optional(),
  nextStopName: z.string().optional(),
  etaMinutes: z.number().min(0).optional(),
  batteryLevel: z.number().min(0).max(100).optional(),
  networkStrength: z.string().optional(),
});
export class LocationUpdateDto extends createZodDto(LocationUpdateSchema) {}

@ApiTags('Driver Tracking')
@RequireFeature('live_tracking')
@RequirePermission('tracking.send')
@Controller('driver/trips')
export class TrackingDriverController {
  constructor(private readonly trackingService: LiveTrackingCoreService) {}

  @Post(':id/location')
  @HttpCode(200)
  @RequirePermission('tracking.send')
  @ApiOperation({ summary: 'Driver pings GPS coordinates' })
  @ZodApiBody(LocationUpdateDto)
  async updateLocation(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: LocationUpdateDto,
  ) {
    if (actor.userType !== 'DRIVER') {
      throw new ApiException('PERMISSION_DENIED', 'Only drivers can send GPS location.');
    }
    return this.trackingService.recordLocation(id, actor.userId, body);
  }
}
