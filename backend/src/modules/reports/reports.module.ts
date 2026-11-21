import { Module } from '@nestjs/common';
import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { DriversModule } from '../drivers/drivers.module';
import {
  DashboardAdminManageController,
  ReportsAdminManageController,
} from './dashboard_admin_manage';
import { DashboardAdminManageService } from './dashboard_admin_manage.service';
import { DashboardClientManageController } from './dashboard_client_manage';
import { DashboardClientManageService } from './dashboard_client_manage.service';
import { ReportsAssistantTools } from './reports_assistant_tools';

/**
 * `reports`: the admin dashboard and reports (Phase 7, master plan D.1 and D.32), read-only over
 * bookings, payments, refunds, trips, operators and the work queues; and the driver reports of
 * Phase 9 through DriversModule.
 */
@Module({
  imports: [DriversModule, AssistantRegistryModule],
  controllers: [
    DashboardAdminManageController,
    ReportsAdminManageController,
    DashboardClientManageController,
  ],
  providers: [DashboardAdminManageService, DashboardClientManageService, ReportsAssistantTools],
  exports: [DashboardAdminManageService, DriversModule],
})
export class ReportsModule {}
