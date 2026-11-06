import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { DatabaseModule } from '../../database/database.module';
import { EventsModule } from '../../events/events.module';
import { MessagesModule } from '../messages/messages_admin_manage';
import { MESSAGE_MODEL, messageSchema } from '../messages/messages_admin_manage.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { NOTIFICATION_MODEL, notificationSchema } from '../notifications/schemas/notification.schema';
import { OPERATOR_MODEL, operatorSchema } from '../operators/schemas/operator.schema';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { RbacModule } from '../rbac/rbac.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { ROUTE_MODEL, routeSchema } from '../routes/schemas/route.schema';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { USER_MODEL, userSchema } from '../users/schemas/user.schema';
import { AnnouncementsAdminController } from './announcements_admin_manage';
import { AnnouncementsAdminManageService } from './announcements_admin_manage.service';
import { ANNOUNCEMENT_MODEL, announcementSchema } from './schemas/announcement.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ANNOUNCEMENT_MODEL, schema: announcementSchema },
      { name: USER_MODEL, schema: userSchema },
      { name: OPERATOR_MODEL, schema: operatorSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: TRIP_MODEL, schema: tripSchema },
      { name: ROUTE_MODEL, schema: routeSchema },
      { name: NOTIFICATION_MODEL, schema: notificationSchema },
      { name: MESSAGE_MODEL, schema: messageSchema },
    ]),
    AuditLogsModule,
    CatalogueSharedModule,
    DatabaseModule,
    EventsModule,
    MessagesModule,
    NotificationsModule,
    RateLimitModule,
    RbacModule,
    RealtimeModule,
  ],
  controllers: [AnnouncementsAdminController],
  providers: [AnnouncementsAdminManageService],
  exports: [AnnouncementsAdminManageService],
})
export class AnnouncementsModule {}
