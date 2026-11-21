import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AssistantToolRegistry } from '../chatbot/assistant_registry';
import { CrewClientManageService } from './crew_client_manage.service';

/*
 * Operator: the crew list the assistant may read, through the service of the client portal's
 * Crew page (own operator only, same permission as GET /client/crew). Names and status only:
 * no phone numbers or licence numbers go to the AI service.
 */
@Injectable()
export class CrewAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly crew: CrewClientManageService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'my_drivers',
      description:
        "Operator: the operator's own active drivers (name, licence expiring soon or expired, trips in the last 7 days), to choose one for a trip.",
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['OPERATOR'],
      permission: 'buses.read',
      kind: 'READ',
      run: async ({ actor }) => {
        const page = await this.crew.list(actor, {
          role: 'DRIVER',
          status: 'ACTIVE',
          page: 1,
          pageSize: 30,
        });
        const drivers = page.items.map((driver) => ({
          name: driver.name,
          ...(driver.isLicenceExpired
            ? { licence: 'expired' }
            : driver.isLicenceExpiringSoon
              ? { licence: 'expires soon' }
              : {}),
          ...(driver.tripsCount7Days !== undefined
            ? { tripsLast7Days: driver.tripsCount7Days }
            : {}),
        }));
        return {
          total: page.total,
          drivers,
          summary:
            drivers.length === 0
              ? 'You have no active drivers.'
              : `You have ${page.total} active driver${page.total === 1 ? '' : 's'}: ${drivers.map((d) => d.name).join(', ')}.`,
        };
      },
    });
  }
}
