import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { LiveTrackingCoreService } from './live_tracking_core.service';

@ApiTags('Customer Tracking')
@RequireFeature('live_tracking')
@AuthenticatedOnly()
@Controller('customer')
export class TrackingCustomerController {
  constructor(
    private readonly trackingService: LiveTrackingCoreService,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
  ) {}

  @Get('bookings/:id/tracking')
  @AuthenticatedOnly()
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

    const ALLOWED_STATUSES = ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'];
    if (!ALLOWED_STATUSES.includes(booking.status)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        ['CANCELLED', 'REFUNDED'].includes(booking.status)
          ? 'Cannot track a cancelled booking.'
          : 'Cannot track a booking that is not confirmed.',
      );
    }

    // The passenger does not get the driver phone's battery and network details
    const { batteryLevel, networkStrength, ...view } = await this.trackingService.getPassengerTracking(
      booking.tripId.toHexString(),
      { boardingPointId: booking.boardingPointId, droppingPointId: booking.droppingPointId },
    );
    // A finished journey does not keep the driver's number
    if (booking.status === 'COMPLETED') view.driverPhone = undefined;
    return view;
  }
}
