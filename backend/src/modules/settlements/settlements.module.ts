import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { FilesModule } from '../files/files.module';
import { RbacModule } from '../rbac/rbac.module';
import { DevelopmentPayoutGateway, PayoutsCoreService } from './payouts_admin_manage.service';
import { SettlementsAdminController } from './settlements_admin_manage';
import { SettlementsClientController } from './settlements_client_manage';
import {
  PAYOUT_BATCH_MODEL,
  PAYOUT_ITEM_MODEL,
  SETTLEMENT_ADJUSTMENT_MODEL,
  SETTLEMENT_LINE_MODEL,
  SETTLEMENT_MODEL,
  payoutBatchSchema,
  payoutItemSchema,
  settlementAdjustmentSchema,
  settlementLineSchema,
  settlementSchema,
} from './settlements_core';
import { SettlementsCoreService } from './settlements_admin_manage.service';
import { SettlementsStatementsService } from './settlements_statements.service';

/**
 * `settlements` (Phase 6, contract C11): settlements, adjustments, holds and payouts. It only
 * reads bookings, payments, refunds and trips. The payout worker lives in workers/payout.worker.ts.
 * The Payout and fees settings are in payout_cfg_admin_manage.ts (PayoutCfgModule).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SETTLEMENT_MODEL, schema: settlementSchema },
      { name: SETTLEMENT_LINE_MODEL, schema: settlementLineSchema },
      { name: SETTLEMENT_ADJUSTMENT_MODEL, schema: settlementAdjustmentSchema },
      { name: PAYOUT_BATCH_MODEL, schema: payoutBatchSchema },
      { name: PAYOUT_ITEM_MODEL, schema: payoutItemSchema },
    ]),
    RbacModule,
    FilesModule,
    CatalogueSharedModule,
  ],
  controllers: [SettlementsAdminController, SettlementsClientController],
  providers: [SettlementsCoreService, PayoutsCoreService, SettlementsStatementsService, DevelopmentPayoutGateway],
  exports: [SettlementsCoreService, PayoutsCoreService],
})
export class SettlementsModule {}
