import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { AssistantInboxService } from '../modules/chatbot/assistant_inbox';

const FIRST_CHECK_DELAY_MS = 60_000;
const CHECK_EVERY_MS = 60 * 60_000;

/**
 * Once an hour: tells operator staff, in their assistant inbox, about trips in the next 48 hours
 * that still have no driver (at most one message per trip per day).
 */
@Injectable()
export class AssistantReminderWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(AssistantReminderWorker.name);
  private first: NodeJS.Timeout | undefined;
  private every: NodeJS.Timeout | undefined;

  constructor(private readonly inbox: AssistantInboxService) {}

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

  async check(now = new Date()): Promise<number> {
    try {
      return await this.inbox.remindTripsWithoutDriver(now);
    } catch (error) {
      this.logger.error(
        { message: error instanceof Error ? error.message : 'unknown' },
        'Assistant reminder check failed',
      );
      return 0;
    }
  }
}
