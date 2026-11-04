import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { InjectModel } from '@nestjs/mongoose';
import { type Model } from 'mongoose';
import { LiveTrackingCoreService } from './live_tracking_core.service';

@ApiTags('Customer Tracking')
@RequireFeature('live_tracking')
@Controller('customer')
export class TrackingCustomerController {
  constructor(
    private readonly trackingService: LiveTrackingCoreService,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
  ) {}

  @Get('bookings/:id/tracking')
  @ApiOperation({ summary: 'Get live tracking for a booked bus trip' })
  async getBookingTracking(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') bookingId: string,
  ) {
    if (!Types.ObjectId.isValid(bookingId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    }
    const booking = await this.bookings.findById(new Types.ObjectId(bookingId)).lean<BookingRow>().exec();
    if (!booking) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
    }

    if (actor.userType !== 'STAFF' && booking.customerId.toHexString() !== actor.userId) {
      throw new ApiException('PERMISSION_DENIED', 'This booking does not belong to you.');
    }

    return this.trackingService.getTripTracking(booking.tripId.toHexString());
  }

  @Get('trips/:id/tracking')
  @ApiOperation({ summary: 'Get live tracking for a trip' })
  async getTripTracking(
    @CurrentActor() _actor: AuthenticatedUserActor,
    @Param('id') tripId: string,
  ) {
    return this.trackingService.getTripTracking(tripId);
  }

  @Get('trips/:id/replay')
  @ApiOperation({ summary: 'Get GPS breadcrumb replay for a trip' })
  async getTripReplay(
    @CurrentActor() _actor: AuthenticatedUserActor,
    @Param('id') tripId: string,
  ) {
    return this.trackingService.getTripReplay(tripId);
  }
}
