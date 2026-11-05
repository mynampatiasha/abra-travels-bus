import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { DatabaseModule } from '../../database/database.module';
import { EventsModule } from '../../events/events.module';
import { MessagesModule } from '../messages/messages_admin_manage';
import { NotificationsModule } from '../notifications/notifications.module';
import { OPERATOR_MODEL, operatorSchema } from '../operators/schemas/operator.schema';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { RbacModule } from '../rbac/rbac.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { USER_MODEL, userSchema } from '../users/schemas/user.schema';
import {
  AnnouncementsAdminController,
  AnnouncementsExportController,
} from './announcements_admin_manage';
import { AnnouncementsAdminManageService } from './announcements_admin_manage.service';
import { ANNOUNCEMENT_MODEL, announcementSchema } from './schemas/announcement.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ANNOUNCEMENT_MODEL, schema: announcementSchema },
      { name: USER_MODEL, schema: userSchema },
      { name: OPERATOR_MODEL, schema: operatorSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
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
  controllers: [AnnouncementsExportController, AnnouncementsAdminController],
  providers: [AnnouncementsAdminManageService],
  exports: [AnnouncementsAdminManageService],
})
export class AnnouncementsModule {}
