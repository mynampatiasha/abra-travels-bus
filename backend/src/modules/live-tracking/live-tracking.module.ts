import { Module, type OnModuleInit } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { FeatureFlagsModule } from '../feature-flags/flags_admin_manage';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TopicAuthorizerRegistry } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { LiveTrackingCoreService } from './live_tracking_core.service';
import { RoadRouteService } from './road_route.service';
import {
  LIVE_BREADCRUMB_MODEL,
  LIVE_TRACKING_MODEL,
  liveTrackingBreadcrumbSchema,
  liveTrackingSchema,
} from './schemas/live-tracking.schema';
import { TrackingAdminManageController } from './tracking_admin_manage';
import { TrackingAssistantTools } from './tracking_assistant_tools';
import { TrackingClientManageController } from './tracking_client_manage';
import { TrackingCustomerController } from './tracking_customer';
import { TrackingDriverController } from './tracking_driver';
import { TrackingPublicController } from './tracking_public';
import { isUserCrewOfTrip } from '../drivers/driver_identity';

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
    AssistantRegistryModule,
    FeatureFlagsModule,
  ],
  controllers: [
    TrackingDriverController,
    TrackingCustomerController,
    TrackingClientManageController,
    TrackingAdminManageController,
    TrackingPublicController,
  ],
  providers: [LiveTrackingCoreService, RoadRouteService, TrackingAssistantTools],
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
      authorize: async (subject, id) => {
        if (!subject || !subject.userId || !Types.ObjectId.isValid(id)) return false;
        const tripOid = new Types.ObjectId(id);
        const trip = await this.connection.collection('trips').findOne(
          { _id: tripOid },
          { projection: { operatorId: 1, driverId: 1, conductorId: 1 } },
        );
        if (!trip) return false;

        // 1. Staff with trips.read
        if (subject.userType === 'STAFF') {
          if (!Types.ObjectId.isValid(subject.userId)) return false;
          const user = await this.connection.collection('users').findOne({ _id: new Types.ObjectId(subject.userId) });
          if (!user) return false;
          if (Array.isArray(user.roleIds) && user.roleIds.length > 0) {
            const count = await this.connection.collection('roles').countDocuments({
              _id: { $in: user.roleIds },
              permissionKeys: 'trips.read',
            });
            return count > 0;
          }
          return true;
        }

        // 2. The trip's operator
        const tripOpIdStr = trip.operatorId ? trip.operatorId.toString() : null;
        if (tripOpIdStr) {
          if (subject.operatorId && subject.operatorId === tripOpIdStr) return true;
          if (subject.userType === 'OPERATOR_STAFF' && Types.ObjectId.isValid(subject.userId)) {
            const user = await this.connection.collection('users').findOne({ _id: new Types.ObjectId(subject.userId) });
            if (user?.operatorId && user.operatorId.toString() === tripOpIdStr) return true;
          }
        }

        // 3. The assigned driver or conductor
        if (await isUserCrewOfTrip(this.connection, trip as { driverId?: Types.ObjectId; conductorId?: Types.ObjectId }, subject.userId)) {
          return true;
        }

        // 4. Customer with an active confirmed booking on that trip
        if (Types.ObjectId.isValid(subject.userId)) {
          const userOid = new Types.ObjectId(subject.userId);
          const activeBooking = await this.connection.collection('bookings').findOne({
            tripId: tripOid,
            customerId: userOid,
            status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
          });
          if (activeBooking) return true;
        }

        return false;
      },
    });
  }
}