import { Types } from 'mongoose';
import { type DomainEventMessage } from '../../../events/domain-event.types';
import { CORE_EVENT_RULES } from '../event_router_core';
import { EventRouter, noticeData, renderText } from '../event_router_core.service';
import { bankChangedNotice } from '../../onboarding/kyc_client_manage.service';
import { onboardingNotice } from '../notifications';

describe('Notification Destinations & Payloads', () => {
  describe('noticeData helper', () => {
    it('sets route and includes all ID fields from payload', () => {
      const payload = {
        bookingId: 'bk_123',
        tripId: 'trp_456',
        operatorId: 'op_789',
        unrelated: 'should_not_be_copied_unless_id',
      };
      const data = noticeData(payload, '/bookings?open=bk_123');
      expect(data.route).toBe('/bookings?open=bk_123');
      expect(data.bookingId).toBe('bk_123');
      expect(data.tripId).toBe('trp_456');
      expect(data.operatorId).toBe('op_789');
      expect((data as Record<string, string>).unrelated).toBeUndefined();
    });

    it('substitutes route parameters with renderText', () => {
      const payload = {
        ticketId: 'tkt_999',
        operatorId: 'op_888',
      };
      const route = renderText('/tickets/{ticketId}', payload);
      const data = noticeData(payload, route);
      expect(data.route).toBe('/tickets/tkt_999');
      expect(data.ticketId).toBe('tkt_999');
    });
  });

  describe('bankChangedNotice', () => {
    it('creates notice with bank change verification route', () => {
      const event: DomainEventMessage = {
        eventId: 'evt-bank-1',
        type: 'operator.bank-changed',
        aggregateType: 'company',
        aggregateId: 'op_123',
        payload: {
          operatorId: 'op_123',
          companyName: 'Alpha Travels',
        },
        occurredAt: '2026-11-25T10:00:00.000Z',
      };
      const notice = bankChangedNotice(event);
      expect(notice).toBeDefined();
      expect(notice?.title).toBe('Bank account changed');
      expect(notice?.body).toContain('Alpha Travels changed the payout bank account. Verify it.');
    });
  });

  describe('onboardingNotice', () => {
    it('attaches review and submission routes to onboarding submissions', () => {
      const event: DomainEventMessage = {
        eventId: 'evt-onboarding-1',
        type: 'onboarding.submitted',
        aggregateType: 'kyc_submission',
        aggregateId: 'sub_123',
        payload: {
          submissionId: 'sub_123',
          subjectType: 'COMPANY',
          companyName: 'Beta Fleet',
        },
        occurredAt: '2026-11-25T10:00:00.000Z',
      };
      const notice = onboardingNotice(event);
      expect(notice).toBeDefined();
      expect(notice?.data.route).toBe('/onboarding/sub_123');
      expect(notice?.data.submissionId).toBe('sub_123');
    });

    it('attaches approved onboarding routes for company', () => {
      const event: DomainEventMessage = {
        eventId: 'evt-onboarding-2',
        type: 'onboarding.approved',
        aggregateType: 'kyc_submission',
        aggregateId: 'sub_123',
        payload: {
          submissionId: 'sub_123',
          subjectType: 'COMPANY',
          companyName: 'Beta Fleet',
        },
        occurredAt: '2026-11-25T10:00:00.000Z',
      };
      const notice = onboardingNotice(event);
      expect(notice).toBeDefined();
      expect(notice?.data.route).toBe('/onboarding/sub_123');
    });
  });

  describe('CORE_EVENT_RULES destinations', () => {
    const rulesMap = new Map(CORE_EVENT_RULES.map((r) => [r.event, r]));

    it('operator.signed-up navigates staff to operator details', () => {
      const rule = rulesMap.get('operator.signed-up');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { operatorId: 'op_777', companyName: 'Delta Express' };
      expect(renderText(notice!.goTo, payload)).toBe('/operators/op_777');
    });

    it('support.ticket.assigned navigates to specific ticket', () => {
      const rule = rulesMap.get('support.ticket.assigned');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { ticketId: 'tkt_333', ticketNumber: 'T-100', categoryLabel: 'Payment' };
      expect(renderText(notice!.goTo, payload)).toBe('/tickets/tkt_333');
    });

    it('ticket.created navigates staff to specific ticket', () => {
      const rule = rulesMap.get('ticket.created');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { ticketId: 'tkt_444', ticketRef: 'T-444', subject: 'Refund issue' };
      expect(renderText(notice!.goTo, payload)).toBe('/tickets/tkt_444');
    });

    it('settlement.query-raised navigates staff to specific settlement', () => {
      const rule = rulesMap.get('settlement.query-raised');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { settlementId: 'stl_555', operatorName: 'Delta', query: 'Tax mismatch' };
      expect(renderText(notice!.goTo, payload)).toBe('/settlements/stl_555');
    });

    it('settlement.status-changed navigates owner to earnings', () => {
      const rule = rulesMap.get('settlement.status-changed');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { settlementId: 'stl_666', statusLabel: 'Paid', settlementRef: 'S-666', cycle: 'Nov' };
      expect(renderText(notice!.goTo, payload)).toBe('/earnings');
      const data = noticeData(payload, renderText(notice!.goTo, payload));
      expect(data.settlementId).toBe('stl_666');
    });

    it('trip.driver-assigned navigates driver to trip details', () => {
      const rule = rulesMap.get('trip.driver-assigned');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { tripId: 'trp_111', route: 'Hyd to Blr', departureText: '10:00 AM' };
      expect(renderText(notice!.goTo, payload)).toBe('/trips/trp_111');
      const data = noticeData(payload, renderText(notice!.goTo, payload));
      expect(data.tripId).toBe('trp_111');
    });

    it('booking.created navigates operator to bookings list with bookingId', () => {
      const rule = rulesMap.get('booking.created');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { bookingId: 'bk_222', pnr: 'ABRA123', seatsText: 'A1, A2', route: 'Hyd to Blr' };
      expect(renderText(notice!.goTo, payload)).toBe('/bookings');
      const data = noticeData(payload, renderText(notice!.goTo, payload));
      expect(data.bookingId).toBe('bk_222');
    });

    it('booking.confirmed navigates customer to my-trips with bookingId', () => {
      const rule = rulesMap.get('booking.confirmed');
      expect(rule).toBeDefined();
      const notice = rule?.notices?.[0];
      const payload = { bookingId: 'bk_333', pnr: 'ABRA456', route: 'Hyd to Blr', departureText: '10:00 AM' };
      expect(renderText(notice!.goTo, payload)).toBe('/my-trips');
      const data = noticeData(payload, renderText(notice!.goTo, payload));
      expect(data.bookingId).toBe('bk_333');
    });

    it('sos.raised navigates staff to sos, owner to live, driver to trip', () => {
      const rule = rulesMap.get('sos.raised');
      expect(rule).toBeDefined();
      const staffNotice = rule?.notices?.[0];
      const ownerNotice = rule?.notices?.[1];
      const driverNotice = rule?.notices?.[2];

      const payload = { sosId: 'sos_123', tripId: 'trp_456', raisedByName: 'Ramesh', note: 'Emergency', route: 'Hyd-Blr' };
      expect(renderText(staffNotice!.goTo, payload)).toBe('/sos');
      expect(renderText(ownerNotice!.goTo, payload)).toBe('/live');
      expect(renderText(driverNotice!.goTo, payload)).toBe('/trip');

      const staffData = noticeData(payload, renderText(staffNotice!.goTo, payload));
      expect(staffData.sosId).toBe('sos_123');
      expect(staffData.tripId).toBe('trp_456');
    });
  });
});
