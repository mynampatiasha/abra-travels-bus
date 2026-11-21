import { Module } from '@nestjs/common';
import { ApiClientsCoreService } from './api_clients_core.service';

/**
 * `api-clients`: Channels domain (documentation/architecture.md section 5). Partner API keys,
 * their scopes and the check of every signed partner request. Managed from the admin partners
 * page (PartnersModule).
 */
@Module({
  providers: [ApiClientsCoreService],
  exports: [ApiClientsCoreService],
})
export class ApiClientsModule {}
