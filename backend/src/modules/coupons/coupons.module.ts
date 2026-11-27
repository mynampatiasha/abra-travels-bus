import { OfferRequestsClientExtraController } from './offer_requests_client_extra';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CatalogueSharedModule } from '../catalogue-shared/catalogue_shared_manage';
import { RbacModule } from '../rbac/rbac.module';
import { CampaignsClientController, CampaignsClientService } from './campaigns_client';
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
import { WelcomeOfferAdminController } from './welcome_offer';
import {
  WELCOME_OFFER_MODEL,
  WelcomeOfferService,
  welcomeOfferSettingSchema,
} from './welcome_offer.service';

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
      { name: WELCOME_OFFER_MODEL, schema: welcomeOfferSettingSchema },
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
    WelcomeOfferAdminController,
    CampaignsClientController,
  ],
  providers: [CouponsService, OfferRequestsService, WelcomeOfferService, CampaignsClientService],
  exports: [CouponsService, WelcomeOfferService],
})
export class CouponsModule {}
