# Notification Architecture

```
State change (in transaction) ─▶ outbox_events ─▶ outbox-relay.worker ─▶ BullMQ "domain-events"
                                                                              │
                                                     notification-planner.worker
                                   (event → recipients → channels from preferences + mandatory rules
                                    → language → template version) → notifications rows (QUEUED)
                                                                              │
                          ┌───────────────┬───────────────┬───────────────┬───┴───────────┐
                     whatsapp queue    sms queue      email queue     push queue     in-app (direct write)
                          │               │               │               │
                   WhatsAppProvider   SmsProvider    EmailProvider   PushProvider (FCM)
```

## Rules

- Notifications never run inside the booking transaction. Provider failure never changes booking state.
- Idempotent: unique `(eventId, channel, recipientKey)` on `notifications`, so relay retries do not double-send.
- Retries: exponential back-off, 5 attempts per channel. If WhatsApp fails permanently for a mandatory message, fall back to SMS, then email.
- Channel selection: transactional messages (booking confirmed, ticket, cancellation, refund, trip delay/cancel, safety) are mandatory on at least one channel; marketing respects `notificationPreferences` and consent.
- Customer message words: `backend/src/modules/notification-templates/customer_message_templates.ts`, one template per message (see [customer-message-templates.md](customer-message-templates.md)). SMS is sent only when WhatsApp did not reach the person; a template Meta approved is sent as itself once its key is in the WhatsApp settings' `approvedTemplateKeys`, otherwise through the general notification template.
- Templates (later, per language): `notification_templates` keyed by `key + channel + language + version`, with variables, provider template id and approval status (WhatsApp templates must be approved by Meta). Missing language → fall back to English and log `translation.missing`.
- Delivery receipts from providers update `notifications.status` via provider webhooks.
- Admin → Notifications screen shows queue depth, failure rates per provider and per template, and allows resend with `notifications.manage`.

## Events → messages

| Event | Customer | Operator | Admin |
|---|---|---|---|
| booking.confirmed | WhatsApp/SMS/email/push + ticket | in-app | — |
| payment.failed | push/SMS with retry link | — | alert if rate spikes |
| seat lock about to expire (60 s) | in-app timer only | — | — |
| travel reminder (T-24h, T-2h) | WhatsApp/push | — | — |
| trip.delayed / trip.cancelled / bus.changed | all mandatory channels | WhatsApp summary | alert |
| refund.created / refund.completed | WhatsApp/SMS/email | — | — |
| safety SOS | confirmation to reporter + emergency contact SMS | WhatsApp alert | WhatsApp + in-app critical alert |
| webhook / payment / inventory failures | — | — | WhatsApp admin bot + dashboard alert |


## Assistant inbox (proactive help)

The assistant observes the notification router (`EventRouter.observe`) and writes short in-app
messages in the person's assistant inbox (`assistant_inbox`, `GET /assistant/inbox`) for
`trip.delayed`, `booking.cancelled` and `refund.updated`, plus an hourly check for operator trips in
the next 48 hours without a driver. The text is written by code from the event's data, one message
per person per event. It is in-app only: push, WhatsApp, SMS and e-mail stay with the rules above,
so nothing is sent twice. Trip events that trip operations hand to the router directly (trip.boarding-started, trip.started)
now carry `customerIds` (the customers of the trip's live bookings) and the trip operations module
has the router, so passengers are told (they were not before). The outbox trip events of C37 now
carry them too (contract C39, R-assistant-1): trip.delayed, trip.cancelled (active bookings) and
trip.arrived get `customerIds` (CUSTOMER accounts only, never partner bookings or partner ids),
read in the change's transaction, and a delay records one `booking.trip-delayed` per active
customer booking, which sends the `bus_delayed` WhatsApp and e-mail to that booking's contact.
A cancelled trip is told by `trip.cancelled` (app notice) and by the refund worker's
`booking.cancelled` with cancelledBy TRIP_CANCELLED (the `trip_cancelled` message, C22); that
booking event gives no second app notice and sends nothing to a partner booking's traveller (the
partner tells them through its webhook). The assistant inbox uses the event's `customerIds`.
See ai-assistant.md.
