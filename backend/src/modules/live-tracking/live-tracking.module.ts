import { Module, type OnModuleInit } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TopicAuthorizerRegistry } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { LiveTrackingCoreService } from './live_tracking_core.service';
import {
  LIVE_BREADCRUMB_MODEL,
  LIVE_TRACKING_MODEL,
  liveTrackingBreadcrumbSchema,
  liveTrackingSchema,
} from './schemas/live-tracking.schema';
import { TrackingAdminManageController } from './tracking_admin_manage';
import { TrackingClientManageController } from './tracking_client_manage';
import { TrackingCustomerController } from './tracking_customer';
import { TrackingDriverController } from './tracking_driver';
import { TrackingPublicController } from './tracking_public';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LIVE_TRACKING_MODEL, schema: liveTrackingSchema },
      { name: LIVE_BREADCRUMB_MODEL, schema: liveTrackingBreadcrumbSchema },
      { name: TRIP_MODEL, schema: tripSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
    ]),
    RealtimeModule,
    RateLimitModule,
  ],
  controllers: [
    TrackingDriverController,
    TrackingCustomerController,
    TrackingClientManageController,
    TrackingAdminManageController,
    TrackingPublicController,
  ],
  providers: [LiveTrackingCoreService],
  exports: [LiveTrackingCoreService],
})
export class LiveTrackingModule implements OnModuleInit {
  constructor(
    private readonly topics: TopicAuthorizerRegistry,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  onModuleInit(): void {
    this.topics.register({
      kind: 'tracking',
      authorize: async (_subject, id) =>
        Types.ObjectId.isValid(id) &&
        (await this.connection.collection('trips').countDocuments({ _id: new Types.ObjectId(id) }, { limit: 1 })) > 0,
    });
  }
}