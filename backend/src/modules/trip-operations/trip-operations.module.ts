import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { EventsModule } from '../../events/events.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { CheckInModule } from '../check-in/check-in.module';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RbacModule } from '../rbac/rbac.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { DRIVER_RULE_MODEL, driverRuleSchema } from '../drivers/schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, ruleDefaultSchema } from '../drivers/schemas/rule-default.schema';
import { TRIP_CHECK_MODEL, tripCheckSchema } from '../drivers/schemas/trip-check.schema';
import { EventRouterModule } from '../notifications/event_router_core';
import { TripOperationsCoreService } from './trip_operations_core.service';
import { TripStartHookService } from './trip_start_hook.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TRIP_MODEL, schema: tripSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: TRIP_CHECK_MODEL, schema: tripCheckSchema },
      { name: DRIVER_RULE_MODEL, schema: driverRuleSchema },
      { name: RULE_DEFAULT_MODEL, schema: ruleDefaultSchema },
    ]),
    DatabaseModule,
    EventsModule,
    RbacModule,
    CheckInModule,
    FilesModule,
    RealtimeModule,
    forwardRef(() => NotificationsModule),
    // Routes trip.delayed and the other trip events to passengers and staff (it was not wired,
    // so the optional router was always missing and nobody was told)
    forwardRef(() => EventRouterModule),
  ],
  providers: [TripOperationsCoreService, TripStartHookService],
  exports: [TripOperationsCoreService, TripStartHookService],
})
export class TripOperationsModule {}