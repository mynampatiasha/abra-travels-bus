import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { LiveTrackingCoreService } from './live_tracking_core.service';

@ApiTags('Client Live Tracking')
@RequireFeature('live_tracking')
@RequirePermission('trips.read')
@Controller('client')
export class TrackingClientManageController {
  constructor(private readonly trackingService: LiveTrackingCoreService) {}

  @Get('live')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get live buses of the operator' })
  async getOperatorLiveBuses(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorIds = actor.dataScope?.operatorIds ?? [];
    if (!operatorIds || operatorIds.length === 0) {
      throw new ApiException('PERMISSION_DENIED', 'Operator not identified.');
    }
    return this.trackingService.getOperatorLiveBuses(operatorIds);
  }
}
