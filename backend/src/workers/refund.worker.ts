import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { RefundsAdminService } from '../modules/refunds/refunds_admin_manage.service';

/** Every 30 seconds. A refund waits at most this long after approval before it goes to the gateway. */
const EVERY_MS = 30_000;

/**
 * The refund worker (worker process only): cancels the bookings of cancelled trips with a full
 * refund, sends approved refunds to the gateway (a failure is tried again after 1, 5, 15 and 60
 * minutes, then shows as Failed for the admin to retry), and closes refunds the gateway confirmed.
 */
@Injectable()
export class RefundWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RefundWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly refunds: RefundsAdminService) {}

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
      const trips = await this.refunds.cancelTripBookings();
      if (trips.bookings > 0) this.logger.log(trips, 'Cancelled the bookings of cancelled trips');
      const sent = await this.refunds.sendDue(now);
      if (sent.sent + sent.failed > 0) this.logger.log(sent, 'Refunds sent');
      const settled = await this.refunds.settleSent();
      if (settled.completed > 0) this.logger.log(settled, 'Refunds completed by the gateway');
    } catch (error) {
      this.logger.error(
        { message: error instanceof Error ? error.message : 'unknown' },
        'Refund worker run failed',
      );
    } finally {
      this.running = false;
    }
  }
}
