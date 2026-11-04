import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { CheckInModule } from '../check-in/check-in.module';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { TripOperationsCoreService } from './trip_operations_core.service';
import { TripStartHookService } from './trip_start_hook.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TRIP_MODEL, schema: tripSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
    ]),
    CheckInModule,
    FilesModule,
    RealtimeModule,
    forwardRef(() => NotificationsModule),
  ],
  providers: [TripOperationsCoreService, TripStartHookService],
  exports: [TripOperationsCoreService, TripStartHookService],
})
export class TripOperationsModule {}