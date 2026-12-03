import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { FeatureFlagsModule } from '../feature-flags/flags_admin_manage';
import { FilesModule } from '../files/files.module';
import { LIVE_TRACKING_MODEL, liveTrackingSchema } from '../live-tracking/schemas/live-tracking.schema';
import { EventRouterModule } from '../notifications/event_router_core';
import { NotificationsModule } from '../notifications/notifications.module';
import { RoadRouteService } from '../live-tracking/road_route.service';
import { RbacModule } from '../rbac/rbac.module';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { IncidentsAdminManageController } from './incidents_admin_manage';
import { IncidentsAdminManageService } from './incidents_admin_manage.service';
import { SafetyAssistantTools } from './safety_assistant_tools';
import { SafetySettingsAdminManageService } from './safety_settings_admin_manage.service';
import { EMERGENCY_CONTACT_MODEL, emergencyContactSchema } from './schemas/emergency-contact.schema';
import { INCIDENT_MODEL, incidentSchema } from './schemas/incident.schema';
import { SAFETY_SETTINGS_MODEL, safetySettingsSchema } from './schemas/safety-settings.schema';
import { SOS_MODEL, sosAlertSchema } from './schemas/sos.schema';
import { SosClientManageController } from './sos_client_manage';
import { TRIP_SHARE_MODEL, tripShareSchema } from './schemas/trip-share.schema';
import { SharingCustomerController, SharingPublicController } from './sharing_customer';
import { SosAdminManageController } from './sos_admin_manage';
import { SosCoreService } from './sos_core.service';
import { SosCustomerController } from './sos_customer';
import { SosDriverController } from './sos_driver';
import { TripSharingCoreService } from './trip_sharing_core.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SOS_MODEL, schema: sosAlertSchema },
      { name: SAFETY_SETTINGS_MODEL, schema: safetySettingsSchema },
      { name: TRIP_SHARE_MODEL, schema: tripShareSchema },
      { name: INCIDENT_MODEL, schema: incidentSchema },
      { name: EMERGENCY_CONTACT_MODEL, schema: emergencyContactSchema },
      { name: TRIP_MODEL, schema: tripSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: LIVE_TRACKING_MODEL, schema: liveTrackingSchema },
    ]),
    RbacModule,
    FilesModule,
    RealtimeModule,
    forwardRef(() => NotificationsModule),
    // Without it the SOS events have no router and nobody is told
    forwardRef(() => EventRouterModule),
    AssistantRegistryModule,
    FeatureFlagsModule,
  ],
  controllers: [
    SosCustomerController,
    SosDriverController,
    SosClientManageController,
    SharingCustomerController,
    SharingPublicController,
    SosAdminManageController,
    IncidentsAdminManageController,
  ],
  providers: [
    // The same road line as live tracking, for the family page
    RoadRouteService,
    SosCoreService,
    SafetySettingsAdminManageService,
    TripSharingCoreService,
    IncidentsAdminManageService,
    SafetyAssistantTools,
  ],
  exports: [
    SosCoreService,
    SafetySettingsAdminManageService,
    TripSharingCoreService,
    IncidentsAdminManageService,
  ],
})
export class WomenSafetyModule {}