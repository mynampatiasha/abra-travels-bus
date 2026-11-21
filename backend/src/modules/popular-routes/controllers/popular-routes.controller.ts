import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PublicEndpoint } from '../../../common/decorators/public-endpoint.decorator';
import { PopularRoutesService, type PopularRouteView } from '../services/popular-routes.service';

@ApiTags('discovery')
@PublicEndpoint()
@Controller('popular-routes')
export class PopularRoutesController {
  constructor(private readonly popularRoutes: PopularRoutesService) {}

  @Get()
  @ApiOperation({
    summary: 'Active popular bus routes',
    description:
      'Public. Returns curated popular routes with distance, journey time, and starting fares.',
  })
  @ApiResponse({ status: 200, description: 'Popular routes list' })
  list(): Promise<PopularRouteView[]> {
    return this.popularRoutes.list();
  }

  @Get(':slug')
  @ApiOperation({
    summary: 'One popular route by slug',
    description: 'Public. Details for route landing page.',
  })
  @ApiResponse({ status: 200, description: 'Popular route details' })
  @ApiResponse({ status: 404, description: 'RESOURCE_NOT_FOUND' })
  bySlug(@Param('slug') slug: string): Promise<PopularRouteView> {
    return this.popularRoutes.bySlug(slug);
  }
}
