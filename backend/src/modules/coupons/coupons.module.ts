import { OfferRequestsClientExtraController } from './offer_requests_client_extra';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { RbacModule } from '../rbac/rbac.module';
import {
  CouponsAdminController,
  CouponsCustomerController,
  CouponsExportController,
  OfferRequestsAdminController,
  OfferRequestsClientController,
  OffersPublicController,
} from './coupons';
import {
  OFFER_REQUEST_MODEL,
  OfferRequestsService,
  offerRequestSchema,
} from './offer_requests.service';
import { COUPON_MODEL, CouponsService, couponSchema } from './coupons.service';

/**
 * `coupons`: Inventory and booking domain (documentation/architecture.md section 5). Admin makes
 * coupons, a customer checks a code, and a booking reserves it. The offers pages for operators
 * and the website come later.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: COUPON_MODEL, schema: couponSchema },
      { name: OFFER_REQUEST_MODEL, schema: offerRequestSchema },
    ]),
    RbacModule,
    CatalogueSharedModule,
  ],
  controllers: [
    CouponsExportController,
    CouponsCustomerController,
    CouponsAdminController,
    OfferRequestsAdminController,
    OfferRequestsClientExtraController,
    OfferRequestsClientController,
    OffersPublicController,
  ],
  providers: [CouponsService, OfferRequestsService],
  exports: [CouponsService],
})
export class CouponsModule {}
