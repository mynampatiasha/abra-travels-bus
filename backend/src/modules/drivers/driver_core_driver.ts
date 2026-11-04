import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { DriverCoreDriverService } from './driver_core_driver.service';

export const CheckInSchema = z.object({
  qrCode: z.string().optional(),
  bookingId: z.string().optional(),
  pnr: z.string().optional(),
  seatId: z.string().optional(),
});
export class CheckInDto extends createZodDto(CheckInSchema) {}

export const DelayTripSchema = z.object({
  delayMinutes: z.number().int().positive(),
  reason: z.string().min(1),
  proofFileIds: z.array(z.string()).optional(),
});
export class DelayTripDto extends createZodDto(DelayTripSchema) {}

@ApiTags('Driver Core')
@Controller('driver')
export class DriverCoreDriverController {
  constructor(private readonly driverService: DriverCoreDriverService) {}

  private assertDriver(actor: AuthenticatedUserActor): void {
    if (actor.userType !== 'DRIVER' && actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Only assigned drivers can access this endpoint.');
    }
  }

  @Get('trips')
  @ApiOperation({ summary: 'List trips assigned to the logged-in driver' })
  async getTrips(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('status') status?: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getTrips(actor.userId, status);
  }

  @Get('trips/:id')
  @ApiOperation({ summary: 'Get details of an assigned trip' })
  async getTrip(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getTripById(id, actor.userId);
  }

  @Get('trips/:id/manifest')
  @ApiOperation({ summary: 'Get passenger manifest for an assigned trip' })
  async getManifest(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getManifest(id, actor.userId);
  }

  @Post('trips/:id/check-in')
  @ApiOperation({ summary: 'Check in a passenger via QR code or seat details' })
  @ZodApiBody(CheckInDto)
  async checkIn(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: CheckInDto,
  ) {
    this.assertDriver(actor);
    return this.driverService.checkInPassenger(id, actor.userId, body);
  }

  @Post('trips/:id/board')
  @ApiOperation({ summary: 'Start boarding passengers' })
  async board(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.boardTrip(id, actor.userId);
  }

  @Post('trips/:id/start')
  @ApiOperation({ summary: 'Start the trip' })
  async start(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.startTrip(id, actor.userId);
  }

  @Post('trips/:id/end')
  @ApiOperation({ summary: 'End the trip upon arrival' })
  async end(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.endTrip(id, actor.userId);
  }

  @Post('trips/:id/delay')
  @ApiOperation({ summary: 'Report a trip delay' })
  @ZodApiBody(DelayTripDto)
  async delay(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: DelayTripDto,
  ) {
    this.assertDriver(actor);
    return this.driverService.delayTrip(id, actor.userId, body);
  }

  @Get('reports/due')
  @ApiOperation({ summary: 'Check pending reports/checklists for driver' })
  async getDueReports(@CurrentActor() actor: AuthenticatedUserActor) {
    this.assertDriver(actor);
    return this.driverService.getDueReports(actor.userId);
  }
}
