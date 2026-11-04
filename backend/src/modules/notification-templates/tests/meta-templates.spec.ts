import {
  CUSTOMER_MESSAGE_TEMPLATES,
  fieldsOf,
  fillCustomerMessage,
  META_TEMPLATE_PARAMETERS,
  metaTemplateBody,
} from '../customer_message_templates';

/** The 14 templates approved in Meta WhatsApp Manager (reference file of 2 Nov 2026). */
const META_NAMES = [
  'booking_confirmed',
  'booking_cancelled',
  'refund_processed',
  'payment_failed',
  'bus_delayed',
  'boarding_started',
  'travel_reminder_24h',
  'travel_reminder_2h',
  'trip_completed_feedback',
  'support_replied',
  'bus_changed',
  'trip_cancelled',
  'trip_share',
  'sos_acknowledged',
];

describe('the WhatsApp templates approved in Meta', () => {
  it('has every Meta template, under its exact name', () => {
    const keys = CUSTOMER_MESSAGE_TEMPLATES.map((t) => t.key);
    for (const name of META_NAMES) expect(keys).toContain(name);
    expect(Object.keys(META_TEMPLATE_PARAMETERS).sort()).toEqual([...META_NAMES].sort());
  });

  it("sends the body variables in Meta's order and number", () => {
    const counts: Record<string, number> = {
      booking_confirmed: 7,
      booking_cancelled: 5,
      refund_processed: 4,
      payment_failed: 5,
      bus_delayed: 6,
      boarding_started: 5,
      travel_reminder_24h: 6,
      travel_reminder_2h: 6,
      trip_completed_feedback: 2,
      support_replied: 3,
      bus_changed: 6,
      trip_cancelled: 5,
      trip_share: 4,
      sos_acknowledged: 0,
    };
    for (const template of CUSTOMER_MESSAGE_TEMPLATES) {
      const expected = META_TEMPLATE_PARAMETERS[template.key];
      if (!expected) continue;
      expect([template.key, fieldsOf(template.text)]).toEqual([template.key, expected]);
      expect([template.key, expected.length]).toEqual([template.key, counts[template.key]]);
    }
  });

  it('fills the parameters from the payload, never empty, and sends no button parameter for static buttons', () => {
    const filled = fillCustomerMessage('bus_delayed', {
      contactName: 'Asha Rao',
      route: 'Hyderabad to Bengaluru',
      pnr: 'ABR7K2M9QX',
      minutes: 25,
      reason: '',
      newDepartureTime: '10:05 pm',
      tripId: 'abc',
    });
    expect(filled.whatsAppParameters).toEqual([
      'Asha Rao',
      'Hyderabad to Bengaluru',
      'ABR7K2M9QX',
      '25',
      '-',
      '10:05 pm',
    ]);
    expect(filled.whatsAppButtonParameter).toBeUndefined();
    expect(metaTemplateBody(filled.text)).not.toContain('{{7}}');
  });

  it('marks the two templates with a ticket PDF header', () => {
    expect(fillCustomerMessage('booking_confirmed', {}).whatsAppDocument).toBe(true);
    expect(fillCustomerMessage('bus_changed', {}).whatsAppDocument).toBe(true);
    expect(fillCustomerMessage('booking_cancelled', {}).whatsAppDocument).toBe(false);
  });
});
