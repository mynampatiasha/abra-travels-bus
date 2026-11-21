import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PartnerWebhooksCoreService } from '../modules/partner-webhooks/partner_webhooks_core.service';

/** Every 15 seconds. */
const EVERY_MS = 15_000;

/**
 * The partner webhook sender (worker process only): POSTs due deliveries, signed, and plans the
 * next try after a failure (1m, 5m, 15m, 1h, 4h, 12h, then FAILED for admin to retry).
 */
@Injectable()
export class PartnerWebhookWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(PartnerWebhookWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly webhooks: PartnerWebhooksCoreService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const sent = await this.webhooks.sendDue(now);
      if (sent.delivered + sent.failed + sent.retrying > 0)
        this.logger.log(sent, 'Partner webhooks sent');
    } catch (error) {
      this.logger.error(
        { message: error instanceof Error ? error.message : 'unknown' },
        'Partner webhook run failed',
      );
    } finally {
      this.running = false;
    }
  }
}
