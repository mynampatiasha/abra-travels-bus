import { Module } from '@nestjs/common';
import {
  DashboardAdminManageController,
  ReportsAdminManageController,
} from './dashboard_admin_manage';
import { DashboardAdminManageService } from './dashboard_admin_manage.service';

/**
 * `reports`: the admin dashboard and reports (Phase 7, master plan D.1 and D.32). Read-only over
 * bookings, payments, refunds, trips, operators and the work queues; owns no collection.
 */
@Module({
  controllers: [DashboardAdminManageController, ReportsAdminManageController],
  providers: [DashboardAdminManageService],
  exports: [DashboardAdminManageService],
})
export class ReportsModule {}
