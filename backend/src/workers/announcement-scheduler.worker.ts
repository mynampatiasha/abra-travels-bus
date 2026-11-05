import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { AnnouncementsAdminManageService } from '../modules/announcements/announcements_admin_manage.service';

/**
 * Periodically checks for due scheduled announcements and transitions them to SENT,
 * triggering broadcast delivery via domain event outbox.
 */
@Injectable()
export class AnnouncementSchedulerWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(AnnouncementSchedulerWorker.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly announcements: AnnouncementsAdminManageService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(async () => {
      try {
        await this.announcements.processScheduled();
      } catch (err) {
        this.logger.error(`Failed to process scheduled announcements: ${String(err)}`);
      }
    }, 30_000);
  }

  beforeApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
