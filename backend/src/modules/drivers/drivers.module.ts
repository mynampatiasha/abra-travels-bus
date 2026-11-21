import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EventsModule } from '../../events/events.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { BUS_MODEL, busSchema } from '../buses/schemas/bus.schema';
import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { CheckInModule } from '../check-in/check-in.module';
import { OPERATOR_MODEL, operatorSchema } from '../operators/schemas/operator.schema';
import { RbacModule } from '../rbac/rbac.module';
import { TripOperationsModule } from '../trip-operations/trip-operations.module';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { USER_MODEL, userSchema } from '../users/schemas/user.schema';
import { DriverCoreDriverController } from './driver_core_driver';
import { DriverCoreDriverService } from './driver_core_driver.service';
import { DriversAssistantTools } from './drivers_assistant_tools';
import { DriverReportsAdminManageController } from './driver_reports_admin_manage';
import { DriverReportsAdminManageService } from './driver_reports_admin_manage.service';
import { DriverReportsClientManageController } from './driver_reports_client_manage';
import { DriverReportsClientManageService } from './driver_reports_client_manage.service';
import { DriverReportsDriverController } from './driver_reports_driver';
import { DriverReportsDriverService } from './driver_reports_driver.service';
import { DriverRulesAdminManageController } from './driver_rules_admin_manage';
import { DriverRulesAdminManageService } from './driver_rules_admin_manage.service';
import { DriverRulesClientManageController } from './driver_rules_client_manage';
import { DriverRulesClientManageService } from './driver_rules_client_manage.service';
import { DriverRulesDriverController } from './driver_rules_driver';
import { DriverRulesDriverService } from './driver_rules_driver.service';
import { DRIVER_REPORT_MODEL, driverReportSchema } from './schemas/driver-report.schema';
import { DRIVER_RULE_MODEL, driverRuleSchema } from './schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, ruleDefaultSchema } from './schemas/rule-default.schema';
import { TRIP_CHECK_MODEL, tripCheckSchema } from './schemas/trip-check.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TRIP_MODEL, schema: tripSchema },
      { name: RULE_DEFAULT_MODEL, schema: ruleDefaultSchema },
      { name: DRIVER_RULE_MODEL, schema: driverRuleSchema },
      { name: TRIP_CHECK_MODEL, schema: tripCheckSchema },
      { name: DRIVER_REPORT_MODEL, schema: driverReportSchema },
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: BUS_MODEL, schema: busSchema },
      { name: USER_MODEL, schema: userSchema },
      { name: OPERATOR_MODEL, schema: operatorSchema },
    ]),
    CheckInModule,
    forwardRef(() => TripOperationsModule),
    RbacModule,
    AuditLogsModule,
    EventsModule,
    AssistantRegistryModule,
  ],
  controllers: [
    DriverCoreDriverController,
    DriverRulesAdminManageController,
    DriverRulesClientManageController,
    DriverRulesDriverController,
    DriverReportsAdminManageController,
    DriverReportsClientManageController,
    DriverReportsDriverController,
  ],
  providers: [
    DriverCoreDriverService,
    DriverRulesAdminManageService,
    DriverRulesClientManageService,
    DriverRulesDriverService,
    DriverReportsAdminManageService,
    DriverReportsClientManageService,
    DriverReportsDriverService,
    DriversAssistantTools,
  ],
  exports: [
    DriverCoreDriverService,
    DriverRulesAdminManageService,
    DriverRulesClientManageService,
    DriverRulesDriverService,
    DriverReportsAdminManageService,
    DriverReportsClientManageService,
    DriverReportsDriverService,
    MongooseModule,
  ],
})
export class DriversModule {}
