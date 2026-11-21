import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverRulesDriverService } from './driver_rules_driver.service';
import { SubmitChecklistDto } from './dto/driver_rules.dto';

@ApiTags('Driver Rules & Checklists')
@Controller('driver')
export class DriverRulesDriverController {
  constructor(private readonly service: DriverRulesDriverService) {}

  private assertDriver(actor: AuthenticatedUserActor): void {
    if (actor.userType !== 'DRIVER') {
      throw new ApiException('PERMISSION_DENIED', 'Only assigned drivers can access this endpoint.');
    }
  }

  @Get('trips/:id/checklist')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get pre-trip checklist items and evaluate automatic checks' })
  async getPreTripChecklist(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.service.getPreTripChecklist(id, actor.userId);
  }

  @Post('trips/:id/checklist')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Submit pre-trip checklist answers and optional override' })
  @ZodApiBody(SubmitChecklistDto)
  async submitPreTripChecklist(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SubmitChecklistDto,
  ) {
    this.assertDriver(actor);
    return this.service.submitPreTripChecklist(id, actor.userId, actor, body);
  }

  @Get('trips/:id/end-checklist')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get end-of-trip checklist items' })
  async getEndTripChecklist(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.service.getEndTripChecklist(id, actor.userId);
  }

  @Post('trips/:id/end-checklist')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Submit end-of-trip checklist answers and complete trip' })
  @ZodApiBody(SubmitChecklistDto)
  async submitEndTripChecklist(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: SubmitChecklistDto,
  ) {
    this.assertDriver(actor);
    return this.service.submitEndTripChecklist(id, actor.userId, actor, body);
  }
}
