import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { LiveTrackingCoreService } from './live_tracking_core.service';

@ApiTags('Public Tracking')
@RequireFeature('live_tracking')
@PublicEndpoint()
@Controller('public/tracking')
export class TrackingPublicController {
  constructor(private readonly trackingService: LiveTrackingCoreService) {}

  @Get(':pnr')
  @ApiOperation({ summary: 'Public bus tracking by PNR (rate-limited, anonymized)' })
  async trackByPnr(@Param('pnr') pnr: string, @Req() req: Request) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    return this.trackingService.getPublicTrackingByPnr(pnr, ip);
  }
}
