import { Module } from '@nestjs/common';
import { PartnerWebhooksCoreService } from './partner_webhooks_core.service';

/**
 * `partner-webhooks`: Channels domain (documentation/architecture.md section 5). Webhooks out to
 * partners: subscriptions, one delivery record per event, the signed sender and its retries.
 * Managed from the admin partners page and the partner API (PartnersModule).
 */
@Module({
  providers: [PartnerWebhooksCoreService],
  exports: [PartnerWebhooksCoreService],
})
export class PartnerWebhooksModule {}
