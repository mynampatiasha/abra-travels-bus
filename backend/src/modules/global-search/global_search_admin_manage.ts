import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  type GlobalSearchOutput,
  GlobalSearchAdminManageService,
} from './global_search_admin_manage.service';

export class GlobalSearchQueryDto extends createZodDto(
  z.object({
    q: z.string().trim().max(100).default(''),
  }),
) {}

@ApiTags('search')
@Controller('admin/search')
export class GlobalSearchAdminController {
  constructor(private readonly service: GlobalSearchAdminManageService) {}

  @Get()
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'Global search across bookings, operators, buses, trips, customers and tickets',
  })
  async search(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: GlobalSearchQueryDto,
  ): Promise<GlobalSearchOutput> {
    if (actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Only staff can access admin search.');
    }
    return this.service.search(query.q, actor);
  }
}
