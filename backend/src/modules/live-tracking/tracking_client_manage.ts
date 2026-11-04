import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { LiveTrackingCoreService } from './live_tracking_core.service';

@ApiTags('Client Live Tracking')
@Controller('client')
export class TrackingClientManageController {
  constructor(private readonly trackingService: LiveTrackingCoreService) {}

  @Get('live')
  @ApiOperation({ summary: 'Get live buses of the operator' })
  async getOperatorLiveBuses(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = actor.dataScope?.operatorIds?.[0];
    if (!operatorId) {
      if (actor.userType === 'STAFF') {
        // Staff can see all
        return this.trackingService.getAdminTrackingTrips();
      }
      throw new ApiException('PERMISSION_DENIED', 'Operator not identified.');
    }
    return this.trackingService.getOperatorLiveBuses(operatorId);
  }
}
