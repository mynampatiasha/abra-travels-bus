import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PayoutsCoreService } from '../modules/settlements/payouts_admin_manage.service';

/** Every 30 seconds. */
const EVERY_MS = 30_000;

/**
 * The payout worker (worker process only). It sends the items of payout batches to the payout
 * gateway, ONLY when PAYOUT_TRANSFERS_ENABLED=true (default false). With the switch off every run
 * does nothing and batches simply wait. Only the development gateway exists in this build.
 */
@Injectable()
export class PayoutWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(PayoutWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly payouts: PayoutsCoreService) {}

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
      const result = await this.payouts.sendDue(now);
      if (result.sent + result.failed + result.retried > 0) this.logger.log(result, 'Payouts processed');
    } catch (error) {
      this.logger.error({ message: error instanceof Error ? error.message : 'unknown' }, 'Payout worker run failed');
    } finally {
      this.running = false;
    }
  }
}
