import { Injectable } from '@nestjs/common';
import { isValidObjectId, type QueryFilter, Types } from 'mongoose';
import { dayRange, escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { isAuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequestContextService } from '../../common/request-context/request-context.service';
import { type StoredDocument } from '../../database/scoped-repository.base';
import { RoleRepository } from '../rbac/repositories/role.repository';
import { UsersService } from '../users/services/users.service';
import { AuditLogRepository } from './repositories/audit-log.repository';
import { AUDIT_ACTIONS, type AuditAction, type AuditLog } from './schemas/audit-log.schema';
import { type AuditLogView } from './services/audit-log.service';

/*
 * The audit log page of the admin app and the client portal (demo page "audit"): the same trail
 * the rest of the platform writes, read through the caller's data scope, with the words a person
 * needs on the screen (who, what, which record) and the filters of the demo.
 */

/** What each action says on screen. Typed over every action: a new action cannot be forgotten. */
export const AUDIT_ACTION_LABELS: Readonly<Record<AuditAction, string>> = {
  'user.roles.changed': 'Changed roles of a person',
  'user.permission-override.set': 'Changed a personal permission',
  'user.permission-override.removed': 'Removed a personal permission',
  'user.data-scope.changed': 'Changed what data a person can see',
  'role.access.changed': 'Changed role access',
  'role.created': 'Created a role',
  'role.renamed': 'Renamed a role',
  'role.deleted': 'Deleted a role',
  'message.resent': 'Sent a message again',
  'booking.ticket-resent': 'Sent a ticket again',
  'coupon.created': 'Created a coupon',
  'coupon.updated': 'Changed a coupon',
  'coupon.status-changed': 'Paused or resumed a coupon',
  'coupon.deleted': 'Deleted a coupon',
  'offer.request.created': 'Asked for an offer',
  'offer.request.approved': 'Approved an offer request',
  'offer.request.rejected': 'Rejected an offer request',
  'offer.request.cancelled': 'Took back an offer request',
  'settings.integration.changed': 'Changed an integration',
  'assistant.action.confirmed': 'Confirmed an assistant action',
  'assistant.action.declined': 'Declined an assistant action',
  'feature-flag.changed': 'Changed a feature switch',
  'maintenance.changed': 'Changed maintenance mode',
  'settings.whatsapp.changed': 'Changed WhatsApp settings',
  'settings.email.changed': 'Changed email settings',
  'onboarding.invited': 'Invited an operator',
  'onboarding.invitation-resent': 'Sent an invitation again',
  'onboarding.invitation-revoked': 'Cancelled an invitation',
  'onboarding.invitation-updated': 'Changed an invitation',
  'onboarding.submitted': 'Sent documents for review',
  'onboarding.approved': 'Approved documents',
  'onboarding.rejected': 'Rejected documents',
  'user.super-admin.bootstrapped': 'Created the first Super Admin',
  'catalogue.created': 'Added a record',
  'catalogue.updated': 'Changed a record',
  'catalogue.status-changed': 'Switched a record on or off',
  'catalogue.deleted': 'Deleted a record',
  'catalogue.restored': 'Brought a record back',
  'catalogue.exported': 'Downloaded a list',
  'catalogue.imported': 'Imported a list',
  'trip.published': 'Published a trip',
  'trip.cancelled': 'Cancelled a trip',
  'banner.created': 'Added a banner',
  'banner.updated': 'Changed a banner',
  'banner.status-changed': 'Switched a banner on or off',
  'banner.image-changed': 'Changed a banner picture',
  'banner.deleted': 'Deleted a banner',
  'place-request.created': 'Asked for a new place',
  'place-request.approved': 'Approved a place request',
  'place-request.rejected': 'Rejected a place request',
  'bus-type-request.created': 'Asked for a new bus type',
  'bus-type-request.approved': 'Approved a bus type request',
  'bus-type-request.rejected': 'Rejected a bus type request',
  'bus-document.added': 'Added a bus document',
  'bus-document.updated': 'Changed a bus document',
  'bus-document.removed': 'Removed a bus document',
  'operator.suspended': 'Suspended an operator',
  'operator.reactivated': 'Reactivated an operator',
  'operator.messaged': 'Messaged the operator owner',
  'operator.payout-mode-changed': 'Changed the payout mode',
  'operator.bank-verified': 'Verified bank details',
  'operator.bank-failed': 'Marked bank details as failed',
  'operator.bank-checked': 'Ran the automatic bank account check',
  'operator.profile-updated': 'Changed the company profile',
  'operator.bank-changed': 'Changed bank details',
  'commission.rule.created': 'Created a commission rule',
  'commission.rule.versioned': 'Saved a new version of a commission rule',
  'commission.rule.activated': 'Activated a commission rule',
  'commission.rule.deactivated': 'Deactivated a commission rule',
  'commission.rule.deleted': 'Deleted a commission rule',
  'commission.rule.restored': 'Restored a deleted commission rule',
  'commission.default.changed': 'Changed the default commission',
  'fare.created': 'Created a fare rule',
  'fare.updated': 'Updated a fare rule',
  'fare.versioned': 'Saved a new version of a fare rule',
  'fare.deleted': 'Deleted a fare rule',
  'fare.restored': 'Restored a fare rule',
  'partner.created': 'Added a partner',
  'partner.updated': 'Changed partner details',
  'partner.status-changed': 'Suspended or re-activated a partner',
  'partner.wallet-credited': 'Added money to a partner wallet',
  'api-client.created': 'Created a partner API key',
  'api-client.rotated': 'Rotated a partner API key',
  'api-client.revoked': 'Revoked a partner API key',
  'partner-webhook.saved': 'Saved a partner webhook',
  'partner-webhook.removed': 'Removed a partner webhook',
  'partner-webhook.retried': 'Sent a partner webhook again',
  'translation.saved': 'Changed an app text',
  'translation.removed': 'Removed an app text override',
  'translation.imported': 'Imported app translations',
  'translation.exported': 'Downloaded the translation pack',
  'trip.delayed': 'Delayed a trip',
  'trip.crew-assigned': 'Assigned crew to a trip',
  'seat.blocked': 'Blocked a seat',
  'seat.unblocked': 'Unblocked a seat',
  'staff.invited': 'Invited staff',
  'staff.created': 'Added staff',
  'staff.invitation-resent': 'Sent staff invitation again',
  'staff.updated': 'Changed staff details',
  'staff.deactivated': 'Deactivated staff',
  'staff.activated': 'Activated staff',
  'staff.session.revoked': 'Signed out staff session',
  'portal-user.invited': 'Invited portal user',
  'portal-user.updated': 'Changed portal user',
  'portal-user.deactivated': 'Deactivated portal user',
  'portal-user.activated': 'Activated portal user',
  'payout.settings-changed': 'Changed payout and fee settings',
  'payout.slab-added': 'Added a refund slab',
  'payout.slab-removed': 'Removed a refund slab',
  'payout.slab-restored': 'Restored a refund slab',
  'content.page.saved': 'Saved an information page',
  'content.faq.created': 'Added a FAQ',
  'content.faq.updated': 'Changed a FAQ',
  'content.faq.deleted': 'Deleted a FAQ',
  'content.contact.saved': 'Saved the contact details',
  'content.guide.created': 'Created a travel guide',
  'content.guide.updated': 'Updated a travel guide',
  'content.guide.deleted': 'Deleted a travel guide',
  'customer.updated': 'Changed a customer',
  'customer.blocked': 'Blocked a customer',
  'customer.unblocked': 'Unblocked a customer',
  'customer.sessions-revoked': 'Signed a customer out of all devices',
  'customer.deleted': 'Deleted a customer',
  'customer.restored': 'Restored a customer',
  'customer.account-deleted': 'A customer deleted their own account',
  'support.ticket.updated': 'Changed a support ticket',
  'support.ticket.assigned': 'Assigned a support ticket',
  'support.ticket.replied': 'Replied to a support ticket',
  'support.ticket.resolved': 'Resolved a support ticket',
  'support.ticket.reopened': 'Reopened a support ticket',
  'support.canned.created': 'Added a ready-made reply',
  'support.canned.deleted': 'Removed a ready-made reply',
  'support.ticket.auto-assigned': 'A support ticket was assigned automatically',
  'support.ticket.auto-released': 'A support ticket was taken back from an agent',
  'support.settings.changed': 'Changed the support assignment settings',
  'safety.sos.acknowledged': 'Acknowledged an SOS alert',
  'safety.sos.escalated': 'Escalated an SOS alert',
  'safety.sos.resolved': 'Resolved an SOS alert',
  'safety.sos.false-alarm': 'Marked an SOS alert as false alarm',
  'safety.sos.note': 'Added a note to an SOS alert',
  'safety.settings.updated': 'Changed safety settings',
  'safety.team.added': 'Added a member to the safety team',
  'safety.team.removed': 'Removed a member from the safety team',
  'safety.incident.created': 'Logged a safety incident',
  'safety.incident.updated': 'Updated a safety incident',
  'safety.incident.deleted': 'Deleted a safety incident',
  'safety.incident.restored': 'Restored a safety incident',
  'safety.share.revoked': 'Revoked a trip sharing link',
  'trip.boarding-started': 'Trip boarding started',
  'trip.started': 'Trip started',
  'trip.departed': 'Trip departed',
  'trip.ended': 'Trip ended',
  'passenger.checked-in': 'Passenger checked in',
  'safety.sos.raised': 'SOS alert raised',
  'safety.sos.safe': 'Reported safe after SOS',
  'safety.contact.added': 'Added emergency contact',
  'safety.contact.deleted': 'Deleted emergency contact',
  'safety.share.created': 'Created trip sharing link',
  'booking.cancelled': 'Cancelled a booking',
  'booking.seats-cancelled': 'Cancelled seats of a booking',
  'refund.approved': 'Approved a refund',
  'refund.rejected': 'Rejected a refund',
  'refund.retried': 'Retried a refund',
  'refund.marked-paid': 'Marked a refund paid',
  'settlement.generated': 'Generated settlements',
  'settlement.approved': 'Approved a settlement',
  'settlement.held': 'Put a settlement on hold',
  'settlement.hold-released': 'Released a settlement hold',
  'settlement.adjusted': 'Added a settlement adjustment',
  'settlement.marked-paid': 'Marked a settlement paid',
  'settlement.query-raised': 'Raised a settlement query',
  'settlement.query-answered': 'Answered a settlement query',
  'settlement.noted': 'Changed a settlement note',
  'settlement.carried-forward': 'Carried a settlement forward',
  'payout.batch-created': 'Created a payout batch',
  'payout.batch-cancelled': 'Cancelled a payout batch',
  'gst-statement.downloaded': 'Downloaded the GST statement (draft)',
  'payout-file.downloaded': 'Downloaded the payout file',
  'announcement.saved': 'Saved an announcement',
  'announcement.sent': 'Sent an announcement',
  'announcement.deleted': 'Deleted an announcement',
  'website.enquiry.updated': 'Updated a website enquiry',
  'popular-route.added': 'Added a popular route',
  'popular-route.reordered': 'Changed the order of popular routes',
  'popular-route.shown': 'Showed a popular route',
  'popular-route.hidden': 'Hid a popular route',
  'popular-route.deleted': 'Deleted a popular route',
  'popular-route.restored': 'Restored a popular route',
  'driver-rule.saved': 'Saved driver rule',
  'driver-rule.changed': 'Changed driver rule',
  'driver-rule.removed': 'Removed driver rule',
  'driver-rule.reset': 'Reset driver rules',
  'driver-rule.pushed': 'Pushed driver rule minimum',
  'driver-report-type.saved': 'Saved report type',
  'driver-report-type.changed': 'Changed report type',
  'driver-report-type.removed': 'Removed report type',
  'driver-report-type.question-added': 'Added question to report type',
  'driver-report-type.question-removed': 'Removed question from report type',
  'driver-report.approved': 'Approved driver report',
  'driver-report.returned': 'Sent back driver report',
  'driver-report.reminded': 'Reminded driver of report',
  'driver-report.operator-reminded': 'Told operator of missing reports',
  'trip-check.started-with-override': 'Trip started past a failed check',
  'trip-check.completed': 'Completed trip check',
  'driver-report.submitted': 'Driver submitted report',
  'booking.operator-cancelled': 'Operator cancelled a booking (operator pays the refund)',
  'operator-role.created': 'Created an operator staff role',
  'operator-role.renamed': 'Renamed an operator staff role',
  'operator-role.changed': 'Changed what an operator staff role may do',
  'operator-role.deleted': 'Deleted an operator staff role',
  'welcome-offer.changed': 'Changed the welcome offer',
  'rating.follow-up-completed': 'Marked a rating follow-up complete',
};

/**
 * Actions that change who may do what, money or safety settings, or that remove things. The demo
 * marks these "Sensitive" and shows what changed (before and after) when the entry is opened.
 */
export const SENSITIVE_ACTIONS: ReadonlySet<AuditAction> = new Set<AuditAction>([
  'refund.rejected',
  'refund.marked-paid',
  'settlement.approved',
  'settlement.held',
  'settlement.hold-released',
  'settlement.adjusted',
  'settlement.marked-paid',
  'payout.batch-created',
  'payout.batch-cancelled',
  'gst-statement.downloaded',
  'payout-file.downloaded',
  'payout.settings-changed',
  'payout.slab-added',
  'payout.slab-removed',
  'payout.slab-restored',
  'operator.suspended',
  'operator.payout-mode-changed',
  'operator.bank-verified',
  'operator.bank-failed',
  'operator.bank-checked',
  'operator.bank-changed',
  'commission.rule.created',
  'commission.rule.versioned',
  'commission.rule.activated',
  'commission.rule.deactivated',
  'commission.rule.deleted',
  'commission.rule.restored',
  'commission.default.changed',
  'fare.created',
  'fare.updated',
  'fare.versioned',
  'fare.deleted',
  'trip.delayed',
  'seat.blocked',
  'seat.unblocked',
  'user.roles.changed',
  'user.permission-override.set',
  'user.permission-override.removed',
  'user.data-scope.changed',
  'role.access.changed',
  'role.created',
  'role.renamed',
  'role.deleted',
  'booking.operator-cancelled',
  'operator-role.created',
  'operator-role.renamed',
  'operator-role.changed',
  'operator-role.deleted',
  'settings.integration.changed',
  'settings.whatsapp.changed',
  'settings.email.changed',
  'feature-flag.changed',
  'maintenance.changed',
  'assistant.action.confirmed',
  'onboarding.approved',
  'onboarding.rejected',
  'user.super-admin.bootstrapped',
  'catalogue.deleted',
  'banner.deleted',
  'trip.cancelled',
  'staff.deactivated',
  'staff.session.revoked',
  'portal-user.deactivated',
]);

/** What an operator's people see instead of the name of a member of the Abra team. */
export const ABRA_TEAM_LABEL = 'Abra team';

export const AUDIT_SORTS = ['newest', 'oldest', 'action'] as const;
export type AuditSort = (typeof AUDIT_SORTS)[number];

export interface AuditListQuery {
  search?: string | undefined;
  /** `actor.userId` of the Person filter. */
  personId?: string | undefined;
  /** `sensitive` is the demo's "Sensitive only". */
  type?: 'sensitive' | undefined;
  action?: AuditAction | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  operatorId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort: AuditSort;
  page: number;
  pageSize: number;
}

/** A row of the page: the stored entry plus the words for the screen. */
export interface AuditEntryView extends AuditLogView {
  actionLabel: string;
  sensitive: boolean;
  /** Name of the person; "Abra team" when an operator looks at a platform member's entry. */
  actorName: string;
  /** Role names of the person at the time, as one text. */
  actorRoleLabel: string;
  /** The record the change was about, by its name where the entry has one. */
  targetLabel: string;
}

export interface AuditFilterChoices {
  people: Array<{ id: string; name: string }>;
  actions: Array<{ key: AuditAction; label: string; sensitive: boolean }>;
}

/** `PLACE_REQUEST` or `place-request` as "Place request". */
function words(value: string): string {
  const text = value
    .replace(/[_.\-\s]+/g, ' ')
    .trim()
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The name a change record carries for the thing it was about, if any. */
function nameIn(values: Record<string, unknown>): string | undefined {
  for (const field of ['name', 'title', 'companyName', 'key', 'label']) {
    const value = values[field];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

export function targetLabelOf(entry: Pick<AuditLog, 'entityType' | 'before' | 'after'>): string {
  const name = nameIn(entry.after) ?? nameIn(entry.before);
  const kind = words(entry.entityType);
  return name ? `${kind}: ${name}` : kind;
}

@Injectable()
export class AuditLogAdminService {
  constructor(
    private readonly repository: AuditLogRepository,
    private readonly users: UsersService,
    private readonly roles: RoleRepository,
  ) {}

  async list(query: AuditListQuery): Promise<PaginatedResult<AuditEntryView>> {
    const filter = await this.filterOf(query);
    const [entries, total] = await Promise.all([
      this.repository.searchSorted(filter, {
        sort: this.sortOf(query.sort),
        skip: skipOf(query),
        limit: query.pageSize,
      }),
      this.repository.count(filter),
    ]);
    return new PaginatedResult(await this.present(entries), query.page, query.pageSize, total);
  }

  async get(id: string): Promise<AuditEntryView> {
    // Out of scope or unknown: the same answer, so ids of other operators cannot be probed
    const entry = await this.repository.getById(id);
    return (await this.present([entry]))[0] as AuditEntryView;
  }

  /** The Person and Action choices of the filters: only what the caller can see in the trail. */
  async filters(): Promise<AuditFilterChoices> {
    const platform = this.viewerIsPlatform();
    const [actorIds, actions] = await Promise.all([
      this.repository.distinctInScope<Types.ObjectId>('actor.userId'),
      this.repository.distinctInScope<AuditAction>('action'),
    ]);
    const found = await this.users.findNames(actorIds);
    const people = found
      // An operator is not told who is on the Abra team
      .filter((user) => platform || user.userType !== 'STAFF')
      .map((user) => ({ id: user._id.toHexString(), name: user.name?.trim() || 'Unnamed' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      people,
      actions: actions
        .filter((action) => action in AUDIT_ACTION_LABELS)
        .map((key) => ({
          key,
          label: AUDIT_ACTION_LABELS[key],
          sensitive: SENSITIVE_ACTIONS.has(key),
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }

  /** Platform staff see every name; an operator's people see "Abra team" for the platform's. */
  private viewerIsPlatform(): boolean {
    const actor = RequestContextService.actor();
    return !isAuthenticatedUserActor(actor) || actor.userType === 'STAFF';
  }

  private sortOf(sort: AuditSort): Record<string, 1 | -1> {
    if (sort === 'oldest') return { at: 1, _id: 1 };
    if (sort === 'action') return { action: 1, at: -1, _id: -1 };
    return { at: -1, _id: -1 };
  }

  /** The database filter of a query. Filters only narrow: the data scope is added by the repository. */
  private async filterOf(query: AuditListQuery): Promise<QueryFilter<AuditLog>> {
    const all: Array<QueryFilter<AuditLog>> = [];
    const objectId = (field: string, value: string | undefined) => {
      if (value === undefined) return;
      // An id that cannot exist matches nothing instead of being ignored
      all.push({
        [field]: isValidObjectId(value) ? new Types.ObjectId(value) : { $in: [] },
      });
    };
    objectId('actor.userId', query.personId);
    objectId('entityId', query.entityId);
    objectId('operatorId', query.operatorId);
    if (query.entityType) all.push({ entityType: query.entityType });

    if (query.action && query.type === 'sensitive') {
      // Both chosen: the action must also be a sensitive one
      all.push({ action: SENSITIVE_ACTIONS.has(query.action) ? query.action : { $in: [] } });
    } else if (query.action) {
      all.push({ action: query.action });
    } else if (query.type === 'sensitive') {
      all.push({ action: { $in: [...SENSITIVE_ACTIONS] } });
    }

    const range = dayRange(query);
    if (range) all.push({ at: range });

    const term = query.search?.trim();
    if (term) all.push(await this.searchFilter(term));
    return all.length === 0 ? {} : { $and: all };
  }

  /** Search covers what a row shows: the person, the action words, the record's name, the reason and the IP. */
  private async searchFilter(term: string): Promise<QueryFilter<AuditLog>> {
    const pattern = new RegExp(escapeRegExp(term), 'i');
    const lower = term.toLowerCase();
    const people = await this.users.findIdsByName(pattern);
    const actions = AUDIT_ACTIONS.filter(
      (action) =>
        AUDIT_ACTION_LABELS[action].toLowerCase().includes(lower) || action.includes(lower),
    );
    const or: Array<QueryFilter<AuditLog>> = [
      { entityType: pattern },
      { reason: pattern },
      { ip: pattern },
      { 'after.name': pattern },
      { 'before.name': pattern },
      { 'after.title': pattern },
      { 'before.title': pattern },
    ];
    if (people.length > 0) or.push({ 'actor.userId': { $in: people } });
    if (actions.length > 0) or.push({ action: { $in: actions } });
    return { $or: or };
  }

  /** Adds names and labels to stored entries, with one lookup of people and one of roles. */
  private async present(entries: readonly StoredDocument<AuditLog>[]): Promise<AuditEntryView[]> {
    const people = new Map(
      (await this.users.findNames(entries.map((entry) => entry.actor.userId))).map((user) => [
        user._id.toHexString(),
        user,
      ]),
    );
    const roleKeys = [...new Set(entries.flatMap((entry) => entry.actor.roleKeys))];
    const roleNames = new Map(
      (await this.roles.findByKeys(roleKeys)).map((role) => [role.key, role.name]),
    );
    const viewerIsPlatform = this.viewerIsPlatform();

    return entries.map((entry) => {
      const person = people.get(entry.actor.userId.toHexString());
      const hidden = !viewerIsPlatform && entry.actor.userType === 'STAFF';
      return {
        id: entry._id.toHexString(),
        at: entry.at.toISOString(),
        action: entry.action,
        actionLabel: AUDIT_ACTION_LABELS[entry.action] ?? words(entry.action),
        sensitive: SENSITIVE_ACTIONS.has(entry.action),
        actor: {
          userId: hidden ? '' : entry.actor.userId.toHexString(),
          userType: entry.actor.userType,
          roleKeys: hidden ? [] : entry.actor.roleKeys,
        },
        actorName: hidden ? ABRA_TEAM_LABEL : person?.name?.trim() || 'Unnamed',
        actorRoleLabel: hidden
          ? ''
          : entry.actor.roleKeys.map((key) => roleNames.get(key) ?? words(key)).join(', '),
        entityType: entry.entityType,
        entityId: entry.entityId.toHexString(),
        targetLabel: targetLabelOf(entry),
        operatorId: entry.operatorId?.toHexString() ?? null,
        partnerId: entry.partnerId?.toHexString() ?? null,
        before: entry.before,
        after: entry.after,
        reason: entry.reason ?? null,
        requestId: entry.requestId ?? null,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
      };
    });
  }
}
