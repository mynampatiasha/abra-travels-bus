import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AssistantToolRegistry, indiaDateTime } from '../chatbot/assistant_registry';
import { type SubmissionListQueryDto } from './dto/onboarding.dto';
import { SubmissionsService } from './services/submissions.service';

/*
 * Admin: the KYC review queue, through the service of the Reviews page
 * (GET /onboarding/submissions?status=PENDING, oldest first). It is the same count as the
 * dashboard's "KYC waiting for review". Company names and dates only: no documents.
 */
@Injectable()
export class OnboardingAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly submissions: SubmissionsService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'kyc_waiting',
      description:
        'Admin: how many KYC and bus onboarding files wait for review, and the five that have waited longest (company, kind, sent on, times sent).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['ADMIN'],
      permission: 'documents.view',
      kind: 'READ',
      run: async () => {
        const query: SubmissionListQueryDto = { status: 'PENDING', page: 1, pageSize: 5 };
        const page = await this.submissions.list(query);
        const oldest = page.items.map((item) => ({
          company: item.companyName,
          kind: item.subjectType,
          ...(item.busRegistrationNumber ? { bus: item.busRegistrationNumber } : {}),
          sent: indiaDateTime(item.submittedAt),
          timesSent: item.submitCount,
        }));
        return {
          waiting: page.total,
          oldest,
          summary:
            page.total === 0
              ? 'No KYC or onboarding file is waiting for review.'
              : `${page.total} file${page.total === 1 ? '' : 's'} wait for review. Waiting longest: ` +
                oldest
                  .map((o) => `${o.company} (${o.kind}${o.bus ? ` ${o.bus}` : ''}, sent ${o.sent})`)
                  .join('; ') +
                '.',
        };
      },
    });
  }
}
