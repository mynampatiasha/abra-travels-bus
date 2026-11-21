import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { ApiClientsModule } from '../api-clients/api-clients.module';
import { BookingsModule } from '../bookings/bookings.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PartnerWebhooksModule } from '../partner-webhooks/partner-webhooks.module';
import { PaymentsModule } from '../payments/payments.module';
import { RbacModule } from '../rbac/rbac.module';
import { RefundsModule } from '../refunds/refunds.module';
import { TripsModule } from '../trips/trips.module';
import { PartnerApiController } from './partner_api';
import { PartnerApiGuard, PartnerRequestLogInterceptor } from './partner_api.guard';
import { PartnerApiService } from './partner_api.service';
import { PartnersAdminManageController } from './partners_admin_manage';
import { PartnersAdminManageService } from './partners_admin_manage.service';

/**
 * `partners`: Channels domain (documentation/architecture.md section 5). Partners and their prepaid
 * wallet, the admin partners page, and the signed partner API (/api/v1/partner/...), which books
 * through the same seat hold and booking code as customers.
 */
@Module({
  imports: [
    RbacModule,
    RateLimitModule,
    ApiClientsModule,
    PartnerWebhooksModule,
    BookingsModule,
    InventoryModule,
    PaymentsModule,
    RefundsModule,
    TripsModule,
  ],
  controllers: [PartnersAdminManageController, PartnerApiController],
  providers: [
    PartnersAdminManageService,
    PartnerApiService,
    PartnerApiGuard,
    PartnerRequestLogInterceptor,
  ],
  exports: [PartnersAdminManageService, PartnerWebhooksModule],
})
export class PartnersModule {}
