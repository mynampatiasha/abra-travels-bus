import { Schema, type Types } from 'mongoose';
import { type UserType } from '../../../common/request-context/request-actor';

export const AUDIT_LOG_MODEL = 'AuditLog';

/** Actions recorded so far. Each module adds its own actions when it starts auditing. */
export const AUDIT_ACTIONS = [
  'user.roles.changed',
  'user.permission-override.set',
  'user.permission-override.removed',
  'user.data-scope.changed',
  'role.access.changed',
  'role.created',
  'role.renamed',
  'role.deleted',
  'message.resent',
  'booking.ticket-resent',
  'coupon.created',
  'coupon.updated',
  'coupon.status-changed',
  'coupon.deleted',
  'offer.request.created',
  'offer.request.approved',
  'offer.request.rejected',
  'offer.request.cancelled',
  'settings.integration.changed',
  'assistant.action.confirmed',
  'assistant.action.declined',
  'feature-flag.changed',
  'maintenance.changed',
  'settings.whatsapp.changed',
  'settings.email.changed',
  'onboarding.invited',
  'onboarding.invitation-resent',
  'onboarding.invitation-revoked',
  'onboarding.submitted',
  'onboarding.approved',
  'onboarding.rejected',
  'user.super-admin.bootstrapped',
  'catalogue.created',
  'catalogue.updated',
  'catalogue.status-changed',
  'trip.published',
  'trip.cancelled',
  'banner.created',
  'banner.updated',
  'banner.status-changed',
  'banner.image-changed',
  'banner.deleted',
  'catalogue.deleted',
  'catalogue.restored',
  'catalogue.exported',
  'catalogue.imported',
  'onboarding.invitation-updated',
  'place-request.created',
  'place-request.approved',
  'place-request.rejected',
  'bus-type-request.created',
  'bus-type-request.approved',
  'bus-type-request.rejected',
  'bus-document.added',
  'bus-document.updated',
  'bus-document.removed',
  'operator.suspended',
  'operator.reactivated',
  'operator.messaged',
  'operator.payout-mode-changed',
  'operator.bank-verified',
  'operator.bank-failed',
  'operator.profile-updated',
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
  'trip.crew-assigned',
  'seat.blocked',
  'seat.unblocked',
  'staff.invited',
  'staff.invitation-resent',
  'staff.updated',
  'staff.deactivated',
  'staff.activated',
  'staff.session.revoked',
  'portal-user.invited',
  'portal-user.updated',
  'portal-user.deactivated',
  'portal-user.activated',
  'payout.settings-changed',
  'payout.slab-added',
  'payout.slab-removed',
  'payout.slab-restored',
  'content.page.saved',
  'content.faq.created',
  'content.faq.updated',
  'content.faq.deleted',
  'content.contact.saved',
  'customer.updated',
  'customer.blocked',
  'customer.unblocked',
  'customer.sessions-revoked',
  'customer.deleted',
  'customer.restored',
  'customer.account-deleted',
  'support.ticket.updated',
  'support.ticket.assigned',
  'support.ticket.replied',
  'support.ticket.resolved',
  'support.ticket.reopened',
  'support.canned.created',
  'support.canned.deleted',
  'support.ticket.auto-assigned',
  'support.ticket.auto-released',
  'support.settings.changed',
  'safety.sos.acknowledged',
  'safety.sos.escalated',
  'safety.sos.resolved',
  'safety.sos.false-alarm',
  'safety.sos.note',
  'safety.settings.updated',
  'safety.team.added',
  'safety.team.removed',
  'safety.incident.created',
  'safety.incident.updated',
  'safety.incident.deleted',
  'safety.incident.restored',
  'safety.share.revoked',
  'trip.boarding-started',
  'trip.started',
  'trip.departed',
  'trip.ended',
  'passenger.checked-in',
  'safety.sos.raised',
  'safety.sos.safe',
  'safety.contact.added',
  'safety.contact.deleted',
  'safety.share.created',
  'booking.cancelled',
  'booking.seats-cancelled',
  'refund.approved',
  'refund.rejected',
  'refund.retried',
  'refund.marked-paid',
  'settlement.generated',
  'settlement.approved',
  'settlement.held',
  'settlement.hold-released',
  'settlement.adjusted',
  'settlement.marked-paid',
  'settlement.query-raised',
  'settlement.query-answered',
  'settlement.noted',
  'settlement.carried-forward',
  'payout.batch-created',
  'payout.batch-cancelled',
  'gst-statement.downloaded',
  'payout-file.downloaded',
  'announcement.saved',
  'announcement.sent',
  'announcement.deleted',
  'driver-rule.saved',
  'driver-rule.changed',
  'driver-rule.removed',
  'driver-rule.reset',
  'driver-rule.pushed',
  'driver-report-type.saved',
  'driver-report-type.changed',
  'driver-report-type.removed',
  'driver-report-type.question-added',
  'driver-report-type.question-removed',
  'driver-report.approved',
  'driver-report.returned',
  'driver-report.reminded',
  'driver-report.operator-reminded',
  'trip-check.started-with-override',
  'trip-check.completed',
  'driver-report.submitted',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditLogActor {
  userId: Types.ObjectId;
  userType: UserType;
  roleKeys: string[];
}

/**
 * One audited change: who did what to which record, the state before and after, and why.
 * Append-only — the application never updates or deletes an entry. `before` / `after` hold
 * authorization facts (role keys, permission keys, scope), never credentials or tokens.
 */
export interface AuditLog {
  actor: AuditLogActor;
  action: AuditAction;
  entityType: string;
  entityId: Types.ObjectId;
  /** Operator the affected record belongs to; scopes who may read the entry. */
  operatorId?: Types.ObjectId;
  /** Partner the affected record belongs to; scopes who may read the entry. */
  partnerId?: Types.ObjectId;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  reason?: string;
  requestId?: string;
  ip?: string;
  userAgent?: string;
  at: Date;
}

/** `audit_logs` (database-architecture.md §10). */
export const auditLogSchema = new Schema<AuditLog>(
  {
    actor: {
      userId: { type: Schema.Types.ObjectId, required: true },
      userType: { type: String, required: true },
      roleKeys: { type: [String], default: [] },
    },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    entityType: { type: String, required: true, maxlength: 64 },
    entityId: { type: Schema.Types.ObjectId, required: true },
    operatorId: { type: Schema.Types.ObjectId },
    partnerId: { type: Schema.Types.ObjectId },
    before: { type: Schema.Types.Mixed, required: true },
    after: { type: Schema.Types.Mixed, required: true },
    reason: { type: String, maxlength: 300 },
    requestId: { type: String, maxlength: 128 },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 256 },
    at: { type: Date, required: true },
  },
  { collection: 'audit_logs', minimize: false, versionKey: false },
);

auditLogSchema.index({ entityType: 1, entityId: 1, at: -1 });
auditLogSchema.index({ 'actor.userId': 1, at: -1 });
auditLogSchema.index({ action: 1, at: -1 });
auditLogSchema.index({ operatorId: 1, at: -1 });
