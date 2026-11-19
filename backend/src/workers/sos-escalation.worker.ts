import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { SosCoreService } from '../modules/women-safety/sos_core.service';

const FIRST_CHECK_DELAY_MS = 15_000;
const CHECK_EVERY_MS = 60_000;

/**
 * Checks open SOS alerts against the safety settings (acknowledge within and escalate after)
 * and escalates overdue alerts to the safety team and police.
 */
@Injectable()
export class SosEscalationWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(SosEscalationWorker.name);
  private first: NodeJS.Timeout | undefined;
  private every: NodeJS.Timeout | undefined;

  constructor(private readonly sosCoreService: SosCoreService) {}

  onApplicationBootstrap(): void {
    this.first = setTimeout(() => void this.check(), FIRST_CHECK_DELAY_MS);
    this.every = setInterval(() => void this.check(), CHECK_EVERY_MS);
    this.first.unref();
    this.every.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.first) clearTimeout(this.first);
    if (this.every) clearInterval(this.every);
  }

  async check(now = new Date()): Promise<{ checked: number; overdue: number; escalated: number }> {
    try {
      const res = await this.sosCoreService.escalateOverdueSos(now);
      if (res.overdue > 0 || res.escalated > 0) {
        this.logger.log(`SOS escalation check: ${res.overdue} overdue, ${res.escalated} escalated`);
      }
      return res;
    } catch (error) {
      this.logger.error(
        { message: error instanceof Error ? error.message : 'unknown' },
        'SOS escalation check failed',
      );
      return { checked: 0, overdue: 0, escalated: 0 };
    }
  }
}
