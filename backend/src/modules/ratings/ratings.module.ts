import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { RbacModule } from '../rbac/rbac.module';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { RATING_MODEL, bookingRatingSchema } from './rating.schema';
import {
  BookingsRatingCustomerController,
  RatingsAdminController,
  RatingsClientController,
} from './ratings.controllers';
import { RatingsService } from './ratings.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RATING_MODEL, schema: bookingRatingSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: TRIP_MODEL, schema: tripSchema },
    ]),
    RbacModule,
  ],
  controllers: [
    BookingsRatingCustomerController,
    RatingsClientController,
    RatingsAdminController,
  ],
  providers: [RatingsService],
  exports: [RatingsService],
})
export class RatingsModule {}
