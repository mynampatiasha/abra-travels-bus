import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { SosCoreService } from './sos_core.service';

export const RaiseDriverSosSchema = z.object({
  tripId: z.string().min(1),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  address: z.string().optional(),
  reason: z.string().min(1),
  severity: z.enum(['HIGH', 'CRITICAL']).optional(),
});
export class RaiseDriverSosDto extends createZodDto(RaiseDriverSosSchema) {}

@ApiTags('Driver SOS')
@RequirePermission('trips.read')
@Controller('driver')
export class SosDriverController {
  constructor(private readonly sosService: SosCoreService) {}

  @Post('sos')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Driver raises emergency SOS alert' })
  @ZodApiBody(RaiseDriverSosDto)
  async raiseDriverSos(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: RaiseDriverSosDto,
  ) {
    if (actor.userType !== 'DRIVER') {
      throw new ApiException('PERMISSION_DENIED', 'Only drivers can raise driver SOS.');
    }
    return this.sosService.raiseDriverSos(actor, body);
  }
}
