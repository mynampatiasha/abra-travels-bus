import { Module } from '@nestjs/common';
import { AnnouncementsModule } from '../modules/announcements/announcements.module';
import { AssistantInboxModule } from '../modules/chatbot/assistant_inbox';
import { BusDocumentsModule } from '../modules/buses/bus_documents_client_manage';
import { InventoryModule } from '../modules/inventory/inventory.module';
import { EventRouterModule } from '../modules/notifications/event_router_core';
import { PaymentsModule } from '../modules/payments/payments.module';
import { RefundsModule } from '../modules/refunds/refunds.module';
import { SettlementsModule } from '../modules/settlements/settlements.module';
import { OperatorStaffModule } from '../modules/operator-staff/crew_client_manage';
import { PartnerWebhooksModule } from '../modules/partner-webhooks/partner-webhooks.module';
import { WomenSafetyModule } from '../modules/women-safety/women-safety.module';
import { AnnouncementSchedulerWorker } from './announcement-scheduler.worker';
import { AssistantReminderWorker } from './assistant-reminder.worker';
import { BusDocumentReminderWorker } from './bus-document-reminder.worker';
import { CrewDocumentReminderWorker } from './crew-document-reminder.worker';
import { DomainEventDispatchProcessor } from './domain-event-dispatch.processor';
import { OutboxRelayWorker } from './outbox-relay.worker';
import { QueueWorkerHost } from './queue-worker-host.service';
import { PartnerWebhookWorker } from './partner-webhook.worker';
import { PayoutWorker } from './payout.worker';
import { RefundWorker } from './refund.worker';
import { SeatLockExpiryWorker } from './seat-lock-expiry.worker';
import { SosEscalationWorker } from './sos-escalation.worker';

/** Background processing. Imported only by WorkerModule — never by the HTTP API. */
@Module({
  imports: [
    AnnouncementsModule,
    OperatorStaffModule,
    BusDocumentsModule,
    EventRouterModule,
    InventoryModule,
    PaymentsModule,
    WomenSafetyModule,
    RefundsModule,
    SettlementsModule,
    PartnerWebhooksModule,
    AssistantInboxModule,
  ],
  providers: [
    DomainEventDispatchProcessor,
    QueueWorkerHost,
    OutboxRelayWorker,
    CrewDocumentReminderWorker,
    BusDocumentReminderWorker,
    SeatLockExpiryWorker,
    SosEscalationWorker,
    AnnouncementSchedulerWorker,
    RefundWorker,
    PayoutWorker,
    PartnerWebhookWorker,
    AssistantReminderWorker,
  ],
  exports: [QueueWorkerHost, OutboxRelayWorker],
})
export class WorkersModule {}
