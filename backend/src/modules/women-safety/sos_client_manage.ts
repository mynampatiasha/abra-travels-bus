import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { SosCoreService } from './sos_core.service';

/** Not behind a feature switch: an alert already raised must stay visible. */
@ApiTags('Client SOS')
@RequirePermission('trips.read')
@Controller('client')
export class SosClientManageController {
  constructor(private readonly sosService: SosCoreService) {}

  @Get('sos')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'SOS alerts on the operator’s own buses (read only)' })
  async list(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorIds = actor.dataScope?.operatorIds ?? [];
    if (operatorIds.length === 0) {
      throw new ApiException('PERMISSION_DENIED', 'Operator not identified.');
    }
    return this.sosService.listOperatorSos(operatorIds);
  }
}
