import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AssistantToolRegistry, rupees } from '../chatbot/assistant_registry';
import { DashboardAdminManageService } from './dashboard_admin_manage.service';
import { ownOperator } from './dashboard_client_manage';
import { DashboardClientManageService } from './dashboard_client_manage.service';
import { indiaDay } from './report_ranges';

/*
 * Dashboard numbers for the assistant, taken from the dashboard services themselves, so the
 * assistant and the dashboard can never disagree (contract C34 for the admin, C35 for operators).
 */
@Injectable()
export class ReportsAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly admin: DashboardAdminManageService,
    private readonly client: DashboardClientManageService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'daily_summary',
      description:
        "Operator: today's numbers of the operator's own dashboard: paid bookings today, earnings today and in 7 days after Abra commission, occupancy, trips coming up, buses live, and what needs attention (trips without a driver, expiring papers, refunds, driver reports).",
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['OPERATOR'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async ({ actor }) => {
        const now = new Date();
        // GET /client/dashboard, the same service and the same operator rule
        const view = await this.client.dashboard(ownOperator(actor), now);
        const card = (key: string) => view.cards.find((c) => c.key === key)?.value ?? null;
        const today = indiaDay(now);
        const earningsToday = view.earningsByDay.find((d) => d.day === today)?.earningsPaise ?? 0;
        const attention = view.attention
          .filter((item) => item.count > 0)
          .map((item) => ({ what: item.title, count: item.count }));
        const bookings = card('bookingsToday') ?? 0;
        return {
          day: today,
          bookingsToday: bookings,
          earningsToday: rupees(earningsToday),
          earnings7Days: rupees(card('earnings7d')),
          occupancy7DaysPercent: card('occupancy'),
          upcomingTrips7Days: card('upcomingTrips'),
          busesLiveNow: card('liveNow'),
          driversOnDuty: card('driversOnDuty'),
          needsAttention: attention,
          note: 'Earnings are your fare after Abra commission, before refunds.',
          summary:
            `Today so far: ${bookings} paid booking${bookings === 1 ? '' : 's'}, earnings ${rupees(earningsToday)} after commission ` +
            `(7 days: ${rupees(card('earnings7d'))}). Occupancy over 7 days ${String(card('occupancy'))}%.` +
            (attention.length > 0
              ? ` Needs attention: ${attention.map((a) => `${a.what}: ${a.count}`).join('; ')}.`
              : ' Nothing needs attention.'),
        };
      },
    });

    this.registry.register({
      name: 'sales_today',
      description:
        "Admin: today's numbers of the admin dashboard (India time): paid bookings, gross sales, Abra commission, change against yesterday, refunds pending, occupancy, and the items waiting for staff.",
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      audiences: ['ADMIN'],
      permission: 'bookings.read',
      kind: 'READ',
      run: async () => {
        // GET /admin/dashboard?range=today
        const view = await this.admin.dashboard('today');
        const card = (key: string) => view.cards.find((c) => c.key === key);
        const value = (key: string) => card(key)?.value ?? 0;
        const attention = view.attention
          .filter((item) => item.count > 0)
          .map((item) => ({ what: item.title, count: item.count }));
        return {
          bookings: value('bookings'),
          bookingsChangePercent: card('bookings')?.changePercent ?? null,
          gross: rupees(value('gross')),
          commission: rupees(value('commission')),
          refundsPending: value('refunds'),
          occupancyPercent: value('occupancy'),
          needsAttention: attention,
          summary:
            `Today so far: ${value('bookings')} paid booking${value('bookings') === 1 ? '' : 's'}, gross sales ${rupees(value('gross'))}, ` +
            `commission ${rupees(value('commission'))}. Refunds pending: ${value('refunds')}.` +
            (attention.length > 0
              ? ` Waiting for staff: ${attention.map((a) => `${a.what}: ${a.count}`).join('; ')}.`
              : ''),
        };
      },
    });
  }
}
