# WhatsApp message templates

Abra Travels sends customer WhatsApp messages only through templates approved in Meta WhatsApp Manager.
The source of truth is the Meta reference written on 2 November 2026
(`Abra_Travels_WhatsApp_Template_Reference.md`, from WhatsApp Manager). Where the code and that file disagree, the
file wins.

In the code:

- Words and variable order: `backend/src/modules/notification-templates/customer_message_templates.ts`
  (`CUSTOMER_MESSAGE_TEMPLATES` and `META_TEMPLATE_PARAMETERS`). The test `meta-templates.spec.ts` checks every
  name and the number and order of the body variables.
- Who gets what: `backend/src/modules/notifications/event_router_core.ts`.
- Sending: `backend/src/modules/messages/messages_admin_manage.service.ts`. A template is sent as itself only when
  it is ticked under **Approved templates** in the admin WhatsApp settings and its **language code** is filled in
  there (copy it from WhatsApp Manager; the app never guesses it). Otherwise the message goes through the general
  notification template, or is skipped with the reason in Messages sent.
- The old `abra_*` template names are retired. Nothing sends them.

## The 14 templates and their body variables, in order

| Template | Category | Header | Body variables ({{1}}, {{2}}, ...) |
|---|---|---|---|
| `booking_confirmed` | Utility | Ticket PDF | contactName, pnr, route, departureText, seatsText, boardingPoint, amountText |
| `booking_cancelled` | Utility | Text | contactName, pnr, route, departureText, refundAmountText |
| `refund_processed` | Utility | Text | contactName, amountText, pnr, reference |
| `payment_failed` | Utility | Text | contactName, amountText, route, reason, holdMinutes |
| `bus_delayed` | Utility | Text | contactName, route, pnr, minutes, reason, newDepartureTime |
| `boarding_started` | Utility | Text | contactName, pnr, busRegistration, boardingPoint, seatsText |
| `travel_reminder_24h` | Utility | Text | contactName, route, departureTime, pnr, seatsText, boardingPoint |
| `travel_reminder_2h` | Utility | Text | contactName, departureTime, busRegistration, driverName, driverPhone, boardingPoint |
| `trip_completed_feedback` | Utility | Text | contactName, route |
| `support_replied` | Utility | Text | contactName, ticketRef, subject |
| `bus_changed` | Utility | Ticket PDF | contactName, pnr, busRegistration, busTypeLabel, seatsText, departureText |
| `trip_cancelled` | Utility | Text | contactName, route, departureText, pnr, refundAmountText |
| `trip_share` | Marketing | Text | customerName, route, busRegistration, trackingUrl |
| `sos_acknowledged` | Utility | Text | none |

- The "Visit Website" buttons are static: no button parameter is sent.
- `booking_confirmed` and `bus_changed` were still "In review" on 2 November: keep them unticked until the owner turns
  them on. The ticket PDF of the booking is sent as their document header; if it cannot be made, the WhatsApp is not
  sent (marked failed) and the email still goes.
- `trip_share` and `sos_acknowledged` are defined here; Phase 5 sends their events.
- `login_otp` is not created in Meta (permission error). The login code keeps its own template setting.
