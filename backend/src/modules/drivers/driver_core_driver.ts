import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverCoreDriverService } from './driver_core_driver.service';

export const CheckInSchema = z.object({
  qrCode: z.string().optional(),
  qrData: z.string().optional(),
  bookingId: z.string().optional(),
  pnr: z.string().optional(),
  seatId: z.string().optional(),
});
export class CheckInDto extends createZodDto(CheckInSchema) {}

export const DelayTripSchema = z.object({
  delayMinutes: z.number().int().positive(),
  reason: z.string().min(1),
  proofFileIds: z.array(z.string()).optional(),
  proofNote: z.string().optional(),
});
export class DelayTripDto extends createZodDto(DelayTripSchema) {}

@ApiTags('Driver Core')
@Controller('driver')
@RequirePermission('trips.read')
export class DriverCoreDriverController {
  constructor(private readonly driverService: DriverCoreDriverService) {}

  private assertDriver(actor: AuthenticatedUserActor): void {
    if (actor.userType !== 'DRIVER') {
      throw new ApiException('PERMISSION_DENIED', 'Only assigned drivers can access this endpoint.');
    }
  }

  @Get('profile')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: "The logged-in driver's own profile, company and licence" })
  async getProfile(@CurrentActor() actor: AuthenticatedUserActor) {
    this.assertDriver(actor);
    return this.driverService.getProfile(actor.userId);
  }

  @Get('trips')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'List trips assigned to the logged-in driver' })
  async getTrips(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('status') status?: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getTrips(actor.userId, status);
  }

  @Get('trips/:id')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get details of an assigned trip' })
  async getTrip(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getTripById(id, actor.userId);
  }

  @Get('trips/:id/manifest')
  @RequirePermission('trips.read')
  @ApiOperation({ summary: 'Get passenger manifest for an assigned trip' })
  async getManifest(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.getManifest(id, actor.userId);
  }

  @Post('trips/:id/check-in')
  @HttpCode(200)
  @RequirePermission('trips.operate')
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
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Start boarding passengers' })
  async board(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.boardTrip(id, actor.userId);
  }

  @Post('trips/:id/depart')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Depart from the station' })
  async depart(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.departTrip(id, actor.userId);
  }

  @Post('trips/:id/start')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'Start the trip' })
  async start(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.startTrip(id, actor.userId);
  }

  @Post('trips/:id/end')
  @HttpCode(200)
  @RequirePermission('trips.operate')
  @ApiOperation({ summary: 'End the trip upon arrival' })
  async end(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    this.assertDriver(actor);
    return this.driverService.endTrip(id, actor.userId);
  }

  @Post('trips/:id/delay')
  @HttpCode(200)
  @RequirePermission('trips.operate')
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
}
