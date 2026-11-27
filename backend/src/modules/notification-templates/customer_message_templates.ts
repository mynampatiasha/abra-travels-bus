/*
 * The customer message templates: every WhatsApp message, SMS and email Abra sends to a customer
 * about login, bookings, payments, trips, support and safety
 * (documentation/customer-message-templates.md, which is the source of the words).
 *
 * One text per template, written with `{field}` placeholders filled from the event payload. The
 * same text is the email body, the copy kept in the messages log, and the WhatsApp message. For
 * Meta and DLT the placeholders become `{{1}}, {{2}}` and `{#var#}` in the order they appear
 * (`metaTemplateBody`, `dltTemplateBody`), so the text submitted for approval and the parameters
 * sent always line up.
 *
 * The words are English; per-language versions are added later (multilingual.md).
 */

import { type MessageKind } from '../messages/messages_admin_manage.service';

// ===== 1. TYPES =====

export interface CustomerMessageTemplate {
  /** Also the Meta template name and the DLT template key, so it stays lowercase with `_`. */
  key: string;
  kind: MessageKind;
  /** The Meta category the WhatsApp template is submitted under. */
  category: 'AUTHENTICATION' | 'UTILITY' | 'MARKETING';
  /** Email subject, and the title of the log copy. */
  subject: string;
  /** The full message: WhatsApp body, email body and log copy. Absent for SMS-only templates. */
  text?: string;
  /** The short SMS version (DLT). Absent when the template is never sent by SMS. */
  sms?: string;
  /**
   * The payload field that fills a WhatsApp button parameter. Only the login code (Copy code) has
   * one: the approved templates' "Visit Website" buttons are static and take no parameter.
   */
  buttonField?: string;
  /** The approved template has a PDF document header: the booking's ticket goes there. */
  document?: boolean;
}

// ===== 2. THE TEMPLATES =====

const SIGN_OFF = '– Team Abra Travels';

export const CUSTOMER_MESSAGE_TEMPLATES = [
  // ----- login (sent by otp-delivery, listed here so every template is in one place) -----
  // Not created in Meta yet (permission error, 2 Nov 2026): the login code keeps its own settings.
  {
    key: 'login_otp',
    kind: 'GENERAL',
    category: 'AUTHENTICATION',
    subject: 'Your Abra Travels code',
    text: '{code} is your verification code. For your security, do not share this code.',
    sms: '{code} is your Abra Travels login code. Valid for 5 minutes. Do not share it. -ABRA',
    buttonField: 'code',
  },

  // ----- booking and payment -----
  {
    key: 'booking_confirmed',
    kind: 'BOOKING_CONFIRMED',
    category: 'UTILITY',
    document: true,
    subject: 'Booking confirmed: {pnr}',
    text: [
      'Hi {contactName} 👋',
      '',
      'Your bus ticket is confirmed! ✅',
      '',
      '🎫 *PNR:* {pnr}',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '💺 *Seats:* {seatsText}',
      '📌 *Boarding:* {boardingPoint}',
      '💳 *Amount paid:* {amountText}',
      '',
      'Your e-ticket is attached above. Please arrive at least 15 minutes before boarding and carry a valid photo ID. Have a safe and comfortable journey!',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Booking confirmed. PNR {pnr}, {route}, {departureText}, Seats {seatsText}. Ticket: {ticketUrl} -ABRA',
  },
  {
    key: 'payment_failed',
    kind: 'PAYMENT_FAILED',
    category: 'UTILITY',
    subject: 'Payment failed: please try again',
    text: [
      "Hi {contactName}, we couldn't complete your payment for your booking.",
      '',
      '💳 *Amount:* {amountText}',
      '🚌 *Route:* {route}',
      'ℹ️ *Reason:* {reason}',
      '⏳ *Seat hold remaining:* {holdMinutes} minutes',
      '',
      'Please open your booking in the Abra Travels app to retry. If money was deducted, refund timing depends on payment verification and your bank.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Payment of {amountText} failed. Seats held for {holdMinutes} min. Retry: {retryUrl} -ABRA',
  },
  {
    key: 'booking_cancelled',
    kind: 'BOOKING_CANCELLED',
    category: 'UTILITY',
    subject: 'Booking cancelled: {pnr}',
    text: [
      'Hi {contactName}, your booking has been cancelled as requested.',
      '',
      '🎫 *PNR:* {pnr}',
      '📍 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '💰 *Eligible refund:* {refundAmountText}',
      '',
      "We'll notify you when your refund is processed. You can check your booking details in the Abra Travels app.",
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: PNR {pnr} cancelled. Refund {refundAmountText} in 5-7 working days. -ABRA',
  },
  {
    key: 'refund_processed',
    kind: 'REFUND_PAID',
    category: 'UTILITY',
    subject: 'Refund processed: {pnr}',
    text: [
      'Hi {contactName}, your refund has been processed ✅',
      '',
      '💰 *Refund amount:* {amountText}',
      '🎫 *PNR:* {pnr}',
      '*Reference number:* {reference}',
      '',
      'It may take 1–3 working days to reflect in your account, depending on your bank.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Refund {amountText} for PNR {pnr} processed. Ref {reference} -ABRA',
  },

  // ----- before the trip -----
  {
    key: 'travel_reminder_24h',
    kind: 'TRAVEL_REMINDER',
    category: 'UTILITY',
    subject: 'Your trip is tomorrow: {pnr}',
    text: [
      'Hello {contactName} 👋',
      '',
      'Your Abra Travels journey is tomorrow. 🚌',
      '',
      '📍 *Route:* {route}',
      '🕒 *Departure:* {departureTime}',
      '🎫 *PNR:* {pnr}',
      '💺 *Seats:* {seatsText}',
      '📌 *Boarding:* {boardingPoint}',
      '',
      'Please keep your ticket and valid photo ID ready, and arrive at your boarding point 15 minutes early. See you on board!',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Your bus {route} leaves tomorrow {departureTime}. PNR {pnr}. Boarding: {boardingPoint} -ABRA',
  },
  {
    key: 'travel_reminder_2h',
    kind: 'TRAVEL_REMINDER',
    category: 'UTILITY',
    subject: 'Your bus leaves in 2 hours: {pnr}',
    text: [
      'Hi {contactName}, your bus departs in 2 hours, at *{departureTime}*. 🚌',
      '',
      '🚍 *Bus:* {busRegistration}',
      '👤 *Driver:* {driverName}',
      '📞 *Driver contact:* {driverPhone}',
      '📌 *Boarding:* {boardingPoint}',
      '',
      'Please arrive 15 minutes before departure. You can view your booking and journey updates in the Abra Travels app. Safe travels!',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Bus {busRegistration} leaves at {departureTime}. Driver {driverName} {driverPhone}. Boarding {boardingPoint} -ABRA',
  },

  // ----- trip day -----
  {
    key: 'boarding_started',
    kind: 'BOARDING_STARTED',
    category: 'UTILITY',
    subject: 'Boarding now: {pnr}',
    text: [
      'Hi {contactName}, boarding has started for your journey! 🚌',
      '',
      '🎫 *PNR:* {pnr}',
      '🚍 *Bus:* {busRegistration}',
      '📌 *Boarding point:* {boardingPoint}',
      '💺 *Seats:* {seatsText}',
      '',
      'Please proceed to your bus and keep your ticket ready. Have a safe and comfortable journey!',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Boarding started. Bus {busRegistration} at {boardingPoint}. PNR {pnr} -ABRA',
  },
  {
    key: 'bus_delayed',
    kind: 'TRIP_DELAYED',
    category: 'UTILITY',
    subject: 'Bus delayed: {pnr}',
    text: [
      "Hi {contactName}, we're sorry for the delay to your journey.",
      '',
      '📍 *Route:* {route}',
      '🎫 *PNR:* {pnr}',
      '⏳ *Delay:* {minutes} minutes',
      'ℹ️ *Reason:* {reason}',
      '🕒 *Updated departure:* {newDepartureTime}',
      '',
      'Please check the Abra Travels app for journey updates. Thank you for your patience.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Bus for PNR {pnr} is {minutes} min late. New time {newDepartureTime} -ABRA',
  },
  {
    key: 'trip_cancelled',
    kind: 'TRIP_CANCELLED',
    category: 'UTILITY',
    subject: 'Trip cancelled: {pnr}',
    text: [
      "Hi {contactName}, we're sorry to inform you that your scheduled bus service has been cancelled by the operator.",
      '',
      '📍 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '🎫 *PNR:* {pnr}',
      '💰 *Refund initiated:* {refundAmountText}',
      '',
      'We apologise for the inconvenience. Please open the Abra Travels app to check your refund or contact support about this booking.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Trip PNR {pnr} on {departureText} cancelled by operator. Refund {refundAmountText} started -ABRA',
  },
  {
    key: 'bus_changed',
    kind: 'BUS_CHANGED',
    category: 'UTILITY',
    document: true,
    subject: 'Bus changed for your trip: {pnr}',
    text: [
      'Hi {contactName}, here is an update for your upcoming trip.',
      '',
      '🎫 *PNR:* {pnr}',
      '🚌 *New bus:* {busRegistration}',
      '*Bus type:* {busTypeLabel}',
      '💺 *Seats:* {seatsText}',
      '🕒 *Departure:* {departureText}',
      '',
      'Your updated ticket is attached above. Please check the latest bus details before boarding. Thank you for your understanding.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Bus changed for PNR {pnr}. New bus {busRegistration}, seats {seatsText} -ABRA',
  },
  {
    key: 'trip_completed_feedback',
    kind: 'TRIP_FEEDBACK',
    category: 'UTILITY',
    subject: 'How was your trip?',
    text: [
      'Hi {contactName}, your Abra Travels journey on *{route}* is complete. 🙏',
      '',
      'Thank you for travelling with us. Please rate this trip in the Abra Travels app and let us know how it went. Your feedback helps us improve our service.',
      SIGN_OFF,
    ].join('\n'),
  },

  // ----- support and safety -----
  {
    key: 'support_replied',
    kind: 'SUPPORT_REPLIED',
    category: 'UTILITY',
    subject: 'Reply to your ticket {ticketRef}',
    text: [
      'Hi {contactName}, our support team has responded to your request. 💬',
      '',
      '🎟️ *Ticket:* {ticketRef}',
      '📝 *Subject:* {subject}',
      '',
      "Please open your support ticket in the Abra Travels app to read the reply and continue the conversation. We're here to help.",
      SIGN_OFF,
    ].join('\n'),
  },
  {
    // Phase 5 owns the SOS events; defined here, sent by them
    key: 'sos_acknowledged',
    kind: 'SOS_ALERT',
    category: 'UTILITY',
    subject: 'We have your SOS alert',
    text: [
      'We have received your SOS alert. Our safety team is calling you right now. Please stay calm and keep your phone close.',
      '',
      'If you are in immediate danger, call 112.',
      '– Abra Travels Safety Team',
    ].join('\n'),
    sms: 'Abra Travels: We received your SOS. Our safety team is calling you now. In danger? Call 112. -ABRA',
  },
  {
    // Not a Meta template: goes through the general notification template
    key: 'sos_emergency_contact',
    kind: 'SOS_ALERT',
    category: 'UTILITY',
    subject: 'SOS alert from {customerName}',
    // Sent to the customer's saved emergency contact, who has no Abra account: calm, no emojis
    text: [
      'Urgent: {customerName} has raised an SOS alert on their Abra Travels bus.',
      'Bus: {busRegistration}',
      'Route: {route}',
      'Live location: {trackingUrl}',
      '',
      'Our safety team is responding now. If you cannot reach them, call 112.',
      '– Abra Travels Safety Team',
    ].join('\n'),
    sms: 'ALERT: {customerName} raised an SOS on bus {busRegistration} ({route}). Live location: {trackingUrl}. Abra safety team is on it. -ABRA',
  },
  {
    // Phase 5 owns the trip.shared event; {trackingUrl} must be the real tracking link
    key: 'trip_share',
    kind: 'TRIP_SHARED',
    category: 'MARKETING',
    subject: '{customerName} shared a bus trip with you',
    text: [
      'Hello! *{customerName}* has shared their live Abra Travels journey with you.',
      '',
      '📍 *Route:* {route}',
      '🚍 *Bus:* {busRegistration}',
      '',
      '🔗 *Live tracking:* {trackingUrl}',
      '',
      "Open the link to follow the trip's progress.",
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: {customerName} is sharing their bus trip {route}, bus {busRegistration}. Track: {trackingUrl} -ABRA',
  },

  // ----- operator and driver trip events -----
  {
    key: 'trip_published_operator',
    kind: 'GENERAL',
    category: 'UTILITY',
    subject: 'Trip published: {route}',
    text: [
      'Hi {operatorName} 👋',
      '',
      'Your trip has been published successfully and is now open for bookings. ✅',
      '',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '🚍 *Bus:* {busRegistration}',
      '',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Trip published. {route}, Dep: {departureText}, Bus: {busRegistration}. -ABRA',
  },
  {
    key: 'trip_cancelled_operator',
    kind: 'TRIP_CANCELLED',
    category: 'UTILITY',
    subject: 'Trip cancelled: {route}',
    text: [
      'Notice: Trip cancellation confirmed',
      '',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      'ℹ️ *Reason:* {reason}',
      '',
      'Passenger bookings for this trip are being cancelled and full refunds are initiated automatically.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Trip {route} on {departureText} has been cancelled. -ABRA',
  },
  {
    key: 'trip_cancelled_driver',
    kind: 'TRIP_CANCELLED',
    category: 'UTILITY',
    subject: 'Trip cancelled: {route}',
    text: [
      'Hi {driverName},',
      '',
      'Your assigned trip has been cancelled:',
      '',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      'ℹ️ *Reason:* {reason}',
      '',
      'Please check your driver app for your updated schedule.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Hello {driverName}, trip {route} on {departureText} is cancelled. Check your driver app. -ABRA',
  },
  {
    key: 'driver_assigned_driver',
    kind: 'GENERAL',
    category: 'UTILITY',
    subject: 'Trip assigned: {route}',
    text: [
      'Hi {driverName} 👋',
      '',
      'You have been assigned to a trip:',
      '',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '🚍 *Bus:* {busRegistration}',
      '',
      'Please report for duty 30 minutes before departure and complete your pre-trip checklist in the driver app.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Hello {driverName}, you are assigned to {route}, Dep: {departureText}, Bus: {busRegistration}. -ABRA',
  },
  {
    key: 'driver_assigned_operator',
    kind: 'GENERAL',
    category: 'UTILITY',
    subject: 'Driver assigned: {driverName}',
    text: [
      'Driver assignment update:',
      '',
      '👤 *Driver:* {driverName}',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '🚍 *Bus:* {busRegistration}',
      '',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Driver {driverName} assigned to {route}, Dep: {departureText}. -ABRA',
  },
  {
    key: 'trip_delayed_operator',
    kind: 'TRIP_DELAYED',
    category: 'UTILITY',
    subject: 'Trip delayed: {route}',
    text: [
      'Trip delay logged:',
      '',
      '🚌 *Route:* {route}',
      '📅 *Departure:* {departureText}',
      '⏳ *Delay:* {minutes} minutes',
      'ℹ️ *Reason:* {reason}',
      '',
      'Passengers have been notified.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Delay reported for {route}: {minutes} min. Reason: {reason}. -ABRA',
  },
  {
    key: 'trip_delayed_driver',
    kind: 'TRIP_DELAYED',
    category: 'UTILITY',
    subject: 'Delay logged: {route}',
    text: [
      'Hi {driverName},',
      '',
      'A delay report has been recorded for your trip:',
      '',
      '🚌 *Route:* {route}',
      '⏳ *Delay:* {minutes} minutes',
      'ℹ️ *Reason:* {reason}',
      '',
      'Drive safely and update your status in the driver app.',
      SIGN_OFF,
    ].join('\n'),
    sms: 'Abra Travels: Delay of {minutes} min logged for {route}. Drive safely. -ABRA',
  },
  // ----- onboarding & promotions -----
  {
    // Sent once on a new customer's first sign-up when admin has set an active welcome offer
    key: 'welcome_offer',
    kind: 'WELCOME_OFFER',
    category: 'MARKETING',
    subject: 'Welcome to Abra Travels!',
    text: [
      'Welcome to Abra Travels! Enjoy {offer} on your first booking with code *{code}*.',
      '',
      'Book now: {link}',
      SIGN_OFF,
    ].join('\n'),
  },
] as const satisfies readonly CustomerMessageTemplate[];

/**
 * The 14 templates approved in Meta (WhatsApp Manager, 2 Nov 2026, Downloads/Abra_Travels_WhatsApp_
 * Template_Reference.md) with their body variables in Meta's order. The test checks that each text
 * above gives exactly this order, so the parameters sent always line up with Meta's {{1}}, {{2}}.
 */
export const META_TEMPLATE_PARAMETERS: Readonly<Record<string, readonly string[]>> = {
  booking_confirmed: [
    'contactName',
    'pnr',
    'route',
    'departureText',
    'seatsText',
    'boardingPoint',
    'amountText',
  ],
  booking_cancelled: ['contactName', 'pnr', 'route', 'departureText', 'refundAmountText'],
  refund_processed: ['contactName', 'amountText', 'pnr', 'reference'],
  payment_failed: ['contactName', 'amountText', 'route', 'reason', 'holdMinutes'],
  bus_delayed: ['contactName', 'route', 'pnr', 'minutes', 'reason', 'newDepartureTime'],
  boarding_started: ['contactName', 'pnr', 'busRegistration', 'boardingPoint', 'seatsText'],
  travel_reminder_24h: [
    'contactName',
    'route',
    'departureTime',
    'pnr',
    'seatsText',
    'boardingPoint',
  ],
  travel_reminder_2h: [
    'contactName',
    'departureTime',
    'busRegistration',
    'driverName',
    'driverPhone',
    'boardingPoint',
  ],
  trip_completed_feedback: ['contactName', 'route'],
  support_replied: ['contactName', 'ticketRef', 'subject'],
  bus_changed: [
    'contactName',
    'pnr',
    'busRegistration',
    'busTypeLabel',
    'seatsText',
    'departureText',
  ],
  trip_cancelled: ['contactName', 'route', 'departureText', 'pnr', 'refundAmountText'],
  trip_share: ['customerName', 'route', 'busRegistration', 'trackingUrl'],
  sos_acknowledged: [],
};

export type CustomerTemplateKey = (typeof CUSTOMER_MESSAGE_TEMPLATES)[number]['key'];

const BY_KEY = new Map<string, CustomerMessageTemplate>(
  CUSTOMER_MESSAGE_TEMPLATES.map((template) => [template.key, template]),
);

export function customerTemplate(key: CustomerTemplateKey): CustomerMessageTemplate {
  const template = BY_KEY.get(key);
  if (!template) throw new Error(`No customer message template "${key}"`);
  return template;
}

// ===== 3. FILLING IN =====

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

const valueOf = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/** The payload fields a text needs, in the order they first appear. */
export function fieldsOf(text: string): string[] {
  const fields: string[] = [];
  for (const [, field] of text.matchAll(PLACEHOLDER)) {
    if (field && !fields.includes(field)) fields.push(field);
  }
  return fields;
}

/** The text with every `{field}` filled from the payload; a missing value becomes `-`. */
export function fillTemplate(text: string, payload: Record<string, unknown>): string {
  return text
    .replace(PLACEHOLDER, (_match, field: string) => valueOf(payload[field]) || '-')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Text for the Meta template submission: `{field}` becomes `{{1}}`, `{{2}}`, ... in order. */
export function metaTemplateBody(text: string): string {
  const fields = fieldsOf(text);
  return text.replace(PLACEHOLDER, (_match, field: string) => `{{${fields.indexOf(field) + 1}}}`);
}

/** Text for the DLT registration: every `{field}` becomes `{#var#}`. */
export function dltTemplateBody(text: string): string {
  return text.replace(PLACEHOLDER, '{#var#}');
}

/** What is sent for one template and one event, on every channel the template has. */
export interface FilledCustomerMessage {
  key: string;
  kind: MessageKind;
  subject: string;
  /** Full text: email body, log copy, and the body of the general WhatsApp template. */
  text: string;
  /** The values of WhatsApp `{{1}}, {{2}}, ...` for the template's own approved version. */
  whatsAppParameters: string[];
  whatsAppButtonParameter?: string;
  /** The approved template carries the ticket PDF as its document header. */
  whatsAppDocument?: boolean;
  /** The SMS text; empty when the template has no SMS version. */
  sms: string;
}

/** WhatsApp template parameters cannot hold line breaks, tabs or long runs of spaces. */
const forParameter = (value: string): string => value.replace(/\s+/g, ' ').trim().slice(0, 900);

export function fillCustomerMessage(
  key: CustomerTemplateKey,
  payload: Record<string, unknown>,
): FilledCustomerMessage {
  const template = customerTemplate(key);
  const text = template.text ?? template.sms ?? '';
  // Static "Visit Website" buttons take no parameter; only the login code has one
  const button =
    template.category === 'AUTHENTICATION' && template.buttonField
      ? valueOf(payload[template.buttonField])
      : '';
  return {
    key: template.key,
    kind: template.kind,
    subject: fillTemplate(template.subject, payload).slice(0, 200),
    text: fillTemplate(text, payload),
    whatsAppParameters: fieldsOf(text).map((field) => forParameter(valueOf(payload[field])) || '-'),
    ...(button ? { whatsAppButtonParameter: button } : {}),
    whatsAppDocument: 'document' in template && template.document === true,
    sms: template.sms ? fillTemplate(template.sms, payload) : '',
  };
}
