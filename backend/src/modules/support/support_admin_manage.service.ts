import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { ProofFilesService, type ProofFileView } from '../files/files_core.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { UsersService } from '../users/services/users.service';

/*
 * Support tickets. A customer raises a ticket (category, message, optional proof files, optional
 * booking number kept as text), staff answer it, and the customer sees the status and the replies.
 * A ticket that staff have not answered within SUPPORT_RESPONSE_HOURS is flagged `overdue`.
 * Bookings are never read here: the booking number is only what the customer typed.
 */

export const SUPPORT_TICKET_MODEL = 'SupportTicket';
export const SUPPORT_REPLY_MODEL = 'SupportReply';
export const SUPPORT_CANNED_MODEL = 'SupportCannedReply';
export const SUPPORT_AGENT_MODEL = 'SupportAgent';
export const SUPPORT_SETTINGS_MODEL = 'SupportSettings';

/** How many open tickets one agent holds before new ones go to somebody else (or wait), until staff change it. */
export const SUPPORT_AGENT_CAPACITY = 5;
export const MAX_AGENT_CAPACITY = 50;
/** How often unanswered tickets of agents who went away, and overdue ones, are looked at. */
const SWEEP_EVERY_MS = 60_000;
export const CATEGORY_LABELS: Readonly<Record<TicketCategory, string>> = {
  BOOKING: 'booking',
  PAYMENT: 'payment',
  REFUND: 'refund',
  TRIP: 'trip',
  SAFETY: 'safety',
  ACCOUNT: 'account',
  OTHER: 'general',
};

export const TICKET_CATEGORIES = [
  'BOOKING',
  'PAYMENT',
  'REFUND',
  'TRIP',
  'SAFETY',
  'ACCOUNT',
  'OTHER',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Staff have this long to answer a new ticket or a customer's new message. */
export const SUPPORT_RESPONSE_HOURS = 24;
export const MAX_MESSAGE_LENGTH = 2000;
export const PROOF_SUBJECT = 'support-ticket';

// ===== 1. STORED DOCUMENTS =====

export interface SupportTicket {
  shortId: string;
  seq: number;
  customerId: Types.ObjectId;
  customerName: string;
  category: TicketCategory;
  /** A short title; the first line of the message when the customer gave none. */
  subject: string;
  message: string;
  /** What the customer typed (a PNR); never looked up. */
  bookingRef: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedTo: Types.ObjectId | null;
  assignedToName: string;
  /** When staff must have answered by; null once they have. */
  respondBy: Date | null;
  lastReplyBy: 'CUSTOMER' | 'STAFF';
  lastReplyAt: Date;
  resolvedAt: Date | null;
  reopenedCount: number;
  /** The system gave this ticket to the agent (the least loaded one who was free). */
  autoAssigned: boolean;
  /** Agents who had it and did not answer in time or went away: it is not given to them again. */
  triedAgents: Types.ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredTicket = SupportTicket & { _id: Types.ObjectId };

export interface SupportReply {
  ticketId: Types.ObjectId;
  authorType: 'CUSTOMER' | 'STAFF';
  authorId: Types.ObjectId;
  authorName: string;
  body: string;
  createdAt?: Date;
}
export type StoredReply = SupportReply & { _id: Types.ObjectId };

export interface SupportCanned {
  title: string;
  body: string;
  createdBy: Types.ObjectId;
}
export type StoredCanned = SupportCanned & { _id: Types.ObjectId };

/** `support_tickets`. */
export const supportTicketSchema = new Schema<SupportTicket>(
  {
    shortId: { type: String, required: true },
    seq: { type: Number, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    customerName: { type: String, default: '', maxlength: 120 },
    category: { type: String, enum: TICKET_CATEGORIES, required: true },
    subject: { type: String, default: '', maxlength: 120 },
    message: { type: String, required: true, maxlength: MAX_MESSAGE_LENGTH },
    bookingRef: { type: String, default: '', maxlength: 40 },
    status: { type: String, enum: TICKET_STATUSES, required: true },
    priority: { type: String, enum: TICKET_PRIORITIES, default: 'NORMAL' },
    assignedTo: { type: Schema.Types.ObjectId, default: null },
    assignedToName: { type: String, default: '', maxlength: 120 },
    respondBy: { type: Date, default: null },
    lastReplyBy: { type: String, enum: ['CUSTOMER', 'STAFF'], required: true },
    lastReplyAt: { type: Date, required: true },
    resolvedAt: { type: Date, default: null },
    reopenedCount: { type: Number, default: 0 },
    autoAssigned: { type: Boolean, default: false },
    triedAgents: { type: [Schema.Types.ObjectId], default: [] },
  },
  { collection: 'support_tickets', timestamps: true, versionKey: false },
);
supportTicketSchema.index({ shortId: 1 }, { unique: true });
supportTicketSchema.index({ seq: 1 }, { unique: true });
supportTicketSchema.index({ customerId: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, respondBy: 1 });
supportTicketSchema.index({ assignedTo: 1, status: 1 });

/** `support_agents`: who is free to receive tickets. An agent turns themselves Available or not. */
export interface AgentShift {
  enabled: boolean;
  /** 0 is Sunday. India time. */
  days: number[];
  /** `HH:MM`, India time; an end before the start means the shift runs past midnight. */
  start: string;
  end: string;
}

export const DEFAULT_SHIFT: AgentShift = {
  enabled: false,
  days: [1, 2, 3, 4, 5, 6],
  start: '09:00',
  end: '18:00',
};

export interface SupportAgent {
  userId: Types.ObjectId;
  available: boolean;
  /** The kinds of ticket this agent is best for; empty means any. Others are still given to them when nobody better is free. */
  categories: TicketCategory[];
  shift: AgentShift;
  lastAssignedAt: Date | null;
}
export type StoredAgent = SupportAgent & { _id: Types.ObjectId };

export const supportAgentSchema = new Schema<SupportAgent>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    available: { type: Boolean, default: false },
    categories: { type: [String], enum: TICKET_CATEGORIES, default: [] },
    shift: {
      type: new Schema(
        {
          enabled: { type: Boolean, default: false },
          days: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
          start: { type: String, default: '09:00' },
          end: { type: String, default: '18:00' },
        },
        { _id: false },
      ),
      default: () => ({ ...DEFAULT_SHIFT }),
    },
    lastAssignedAt: { type: Date, default: null },
  },
  { collection: 'support_agents', timestamps: true, versionKey: false },
);
supportAgentSchema.index({ userId: 1 }, { unique: true });

/** `support_settings`: holds at most one document. */
export interface SupportSettings {
  capacity: number;
}
export const supportSettingsSchema = new Schema<SupportSettings>(
  { capacity: { type: Number, default: SUPPORT_AGENT_CAPACITY, min: 1, max: MAX_AGENT_CAPACITY } },
  { collection: 'support_settings', timestamps: true, versionKey: false },
);

/** Is the agent on shift at this moment (India time)? An agent with no shift is always on. */
export function isOnShift(shift: AgentShift | undefined, now: Date = new Date()): boolean {
  if (!shift?.enabled) return true;
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const day = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const at = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  const start = at(shift.start);
  const end = at(shift.end);
  if (start <= end) return shift.days.includes(day) && minutes >= start && minutes < end;
  // past midnight: the evening belongs to the day it started, the early hours to the day before
  return (
    (shift.days.includes(day) && minutes >= start) ||
    (shift.days.includes((day + 6) % 7) && minutes < end)
  );
}

/** `support_replies`. */
export const supportReplySchema = new Schema<SupportReply>(
  {
    ticketId: { type: Schema.Types.ObjectId, required: true },
    authorType: { type: String, enum: ['CUSTOMER', 'STAFF'], required: true },
    authorId: { type: Schema.Types.ObjectId, required: true },
    authorName: { type: String, default: '', maxlength: 120 },
    body: { type: String, required: true, maxlength: MAX_MESSAGE_LENGTH },
  },
  {
    collection: 'support_replies',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
supportReplySchema.index({ ticketId: 1, createdAt: 1 });

/** `support_canned_replies`: ready-made answers staff can paste. */
export const supportCannedSchema = new Schema<SupportCanned>(
  {
    title: { type: String, required: true, maxlength: 80 },
    body: { type: String, required: true, maxlength: MAX_MESSAGE_LENGTH },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'support_canned_replies', timestamps: true, versionKey: false },
);

// ===== 2. VIEWS =====

export interface ReplyView {
  id: string;
  authorType: 'CUSTOMER' | 'STAFF';
  authorName: string;
  body: string;
  at: string | null;
}

export interface TicketView {
  id: string;
  ticketNumber: string;
  customerId: string;
  customerName: string;
  category: TicketCategory;
  subject: string;
  message: string;
  bookingRef: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedToName: string;
  assignedToMe: boolean;
  /** Given automatically to the least loaded free agent. */
  autoAssigned: boolean;
  respondBy: string | null;
  /** Staff have not answered in time. */
  overdue: boolean;
  lastReplyBy: 'CUSTOMER' | 'STAFF';
  repliesCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface TicketDetailView extends TicketView {
  replies: ReplyView[];
  proofs: ProofFileView[];
}

export function isOverdue(ticket: SupportTicket, now: Date = new Date()): boolean {
  return (
    ticket.status !== 'RESOLVED' &&
    ticket.respondBy !== null &&
    ticket.respondBy.getTime() < now.getTime()
  );
}

export function respondByFrom(now: Date): Date {
  return new Date(now.getTime() + SUPPORT_RESPONSE_HOURS * 60 * 60 * 1000);
}

export function replyViewOf(reply: StoredReply): ReplyView {
  return {
    id: reply._id.toHexString(),
    authorType: reply.authorType,
    authorName: reply.authorName,
    body: reply.body,
    at: reply.createdAt ? reply.createdAt.toISOString() : null,
  };
}

export function ticketViewOf(
  ticket: StoredTicket,
  options: { repliesCount?: number; viewerId?: string } = {},
): TicketView {
  return {
    id: ticket._id.toHexString(),
    ticketNumber: ticket.shortId,
    customerId: ticket.customerId.toHexString(),
    customerName: ticket.customerName,
    category: ticket.category,
    subject: ticket.subject || ticket.message.split('\n')[0]?.slice(0, 80) || '',
    message: ticket.message,
    bookingRef: ticket.bookingRef,
    status: ticket.status,
    priority: ticket.priority,
    assignedToName: ticket.assignedToName,
    assignedToMe: Boolean(
      options.viewerId && ticket.assignedTo?.toHexString() === options.viewerId,
    ),
    autoAssigned: Boolean(ticket.autoAssigned),
    respondBy: ticket.respondBy ? ticket.respondBy.toISOString() : null,
    overdue: isOverdue(ticket),
    lastReplyBy: ticket.lastReplyBy,
    repliesCount: options.repliesCount ?? 0,
    createdAt: ticket.createdAt ? ticket.createdAt.toISOString() : null,
    updatedAt: ticket.updatedAt ? ticket.updatedAt.toISOString() : null,
  };
}

export function fieldError(path: string, message: string): ApiException {
  return new ApiException('VALIDATION_FAILED', 'Request validation failed', {
    location: 'body',
    issues: [{ path, code: 'custom', message }],
  });
}

export interface AgentView {
  available: boolean;
  capacity: number;
  open: number;
  categories: TicketCategory[];
  shift: AgentShift;
  /** Free to receive tickets at this moment: available and on shift. */
  onShiftNow: boolean;
}

export interface AgentProfileInput {
  available?: boolean | undefined;
  categories?: TicketCategory[] | undefined;
  shift?: AgentShift | undefined;
}

export interface TicketListQuery {
  search?: string | undefined;
  status?: TicketStatus | undefined;
  category?: TicketCategory | undefined;
  priority?: TicketPriority | undefined;
  overdue?: boolean | undefined;
  mine?: boolean | undefined;
  /** Waiting for an agent. */
  unassigned?: boolean | undefined;
  page: number;
  pageSize: number;
}

// ===== 3. THE ADMIN SERVICE =====

@Injectable()
export class SupportAdminService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupportAdminService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @InjectModel(SUPPORT_TICKET_MODEL) readonly tickets: Model<SupportTicket>,
    @InjectModel(SUPPORT_REPLY_MODEL) readonly replies: Model<SupportReply>,
    @InjectModel(SUPPORT_CANNED_MODEL) private readonly canned: Model<SupportCanned>,
    @InjectModel(SUPPORT_AGENT_MODEL) private readonly agents: Model<SupportAgent>,
    @InjectModel(SUPPORT_SETTINGS_MODEL) private readonly settings: Model<SupportSettings>,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
    private readonly audit: AuditLogService,
    private readonly changes: AuditedChangeRunner,
    private readonly users: UsersService,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    // Tests drive the sweep themselves; a timer would only keep them open
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(
      () => void this.sweep().catch((error) => this.logger.warn(String(error))),
      SWEEP_EVERY_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Found when needed: importing the files module here would make the modules import each other. */
  get proofFiles(): ProofFilesService {
    return this.moduleRef.get(ProofFilesService, { strict: false });
  }

  // ----- reading -----

  async list(
    actor: AuthenticatedUserActor,
    query: TicketListQuery,
  ): Promise<PaginatedResult<TicketView>> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.category) filter.category = query.category;
    if (query.priority) filter.priority = query.priority;
    if (query.mine) filter.assignedTo = new Types.ObjectId(actor.userId);
    if (query.unassigned) {
      filter.assignedTo = null;
      filter.status = { $ne: 'RESOLVED' };
    }
    if (query.overdue) {
      filter.status = { $ne: 'RESOLVED' };
      filter.respondBy = { $lt: new Date() };
    }
    const text = query.search?.trim();
    if (text) {
      const pattern = { $regex: escapeRegExp(text), $options: 'i' };
      filter.$or = [
        { shortId: pattern },
        { customerName: pattern },
        { subject: pattern },
        { message: pattern },
        { bookingRef: pattern },
      ];
    }
    const [items, total] = await Promise.all([
      this.tickets
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(query))
        .limit(query.pageSize)
        .lean<StoredTicket[]>()
        .exec(),
      this.tickets.countDocuments(filter).exec(),
    ]);
    const counts = await this.replyCounts(items.map((ticket) => ticket._id));
    return new PaginatedResult(
      items.map((ticket) =>
        ticketViewOf(ticket, {
          repliesCount: counts.get(ticket._id.toHexString()) ?? 0,
          viewerId: actor.userId,
        }),
      ),
      query.page,
      query.pageSize,
      total,
    );
  }

  async get(actor: AuthenticatedUserActor, id: string): Promise<TicketDetailView> {
    const ticket = await this.find(id);
    return this.detail(ticket, actor.userId);
  }

  async detail(ticket: StoredTicket, viewerId: string): Promise<TicketDetailView> {
    const [replies, proofs] = await Promise.all([
      this.replies
        .find({ ticketId: ticket._id })
        .sort({ createdAt: 1, _id: 1 })
        .lean<StoredReply[]>()
        .exec(),
      this.proofFiles.listFor(PROOF_SUBJECT, ticket._id),
    ]);
    return {
      ...ticketViewOf(ticket, { repliesCount: replies.length, viewerId }),
      replies: replies.map(replyViewOf),
      proofs,
    };
  }

  // ----- changing -----

  async setPriority(
    actor: AuthenticatedUserActor,
    id: string,
    priority: TicketPriority,
    client: ClientRequestInfo,
  ): Promise<TicketDetailView> {
    const before = await this.find(id);
    await this.change(actor, client, 'support.ticket.updated', before, (session) =>
      this.save(before._id, { $set: { priority } }, session),
    );
    return this.get(actor, id);
  }

  /** Staff take the ticket, or put it back (`assignToMe` false). */
  async assign(
    actor: AuthenticatedUserActor,
    id: string,
    assignToMe: boolean,
    client: ClientRequestInfo,
  ): Promise<TicketDetailView> {
    const before = await this.find(id);
    if (before.status === 'RESOLVED') {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This ticket is resolved. Reopen it before assigning it.',
      );
    }
    const who = await this.whoIs(actor);
    await this.change(actor, client, 'support.ticket.assigned', before, (session) =>
      this.save(
        before._id,
        assignToMe
          ? {
              $set: {
                assignedTo: who.id,
                assignedToName: who.name,
                status: before.status === 'OPEN' ? 'IN_PROGRESS' : before.status,
              },
            }
          : { $set: { assignedTo: null, assignedToName: '' } },
        session,
      ),
    );
    return this.get(actor, id);
  }

  async reply(
    actor: AuthenticatedUserActor,
    id: string,
    message: string,
    client: ClientRequestInfo,
  ): Promise<TicketDetailView> {
    const body = message.trim();
    if (!body) throw fieldError('message', 'Write your reply');
    const before = await this.find(id);
    if (before.status === 'RESOLVED') {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This ticket is resolved. Reopen it to reply.',
      );
    }
    const who = await this.whoIs(actor);
    await this.change(actor, client, 'support.ticket.replied', before, async (session) => {
      await this.replies.create(
        [
          {
            ticketId: before._id,
            authorType: 'STAFF',
            authorId: who.id,
            authorName: who.name,
            body,
          },
        ],
        { session },
      );
      // The customer is told in the app and by WhatsApp (support_replied) and email
      const customer = await this.tickets.db
        .collection<{ name?: string; phone?: string; email?: string }>('users')
        .findOne({ _id: before.customerId }, { session });
      await this.outbox.record(
        {
          type: 'ticket.agent-replied',
          aggregateType: 'support_ticket',
          aggregateId: before._id.toHexString(),
          payload: {
            ticketId: before._id.toHexString(),
            ticketRef: before.shortId,
            customerId: before.customerId.toHexString(),
            subject: before.subject || before.message.split(/\r?\n/)[0]?.slice(0, 80) || '',
            contactName: customer?.name || customer?.phone || 'Customer',
            ...(customer?.phone ? { contactPhone: customer.phone } : {}),
            ...(customer?.email ? { contactEmail: customer.email } : {}),
          },
        },
        session,
      );
      return this.save(
        before._id,
        {
          $set: {
            status: 'IN_PROGRESS',
            respondBy: null,
            lastReplyBy: 'STAFF',
            lastReplyAt: new Date(),
            ...(before.assignedTo ? {} : { assignedTo: who.id, assignedToName: who.name }),
          },
        },
        session,
      );
    });
    return this.get(actor, id);
  }

  async resolve(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<TicketDetailView> {
    const before = await this.find(id);
    if (before.status === 'RESOLVED') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'This ticket is already resolved.');
    }
    await this.change(actor, client, 'support.ticket.resolved', before, (session) =>
      this.save(
        before._id,
        { $set: { status: 'RESOLVED', resolvedAt: new Date(), respondBy: null } },
        session,
      ),
    );
    if (before.assignedTo) await this.fillAgent(before.assignedTo);
    return this.get(actor, id);
  }

  async reopen(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<TicketDetailView> {
    const before = await this.find(id);
    if (before.status !== 'RESOLVED') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'Only a resolved ticket can be reopened.');
    }
    await this.change(actor, client, 'support.ticket.reopened', before, (session) =>
      this.save(
        before._id,
        {
          $set: { status: 'OPEN', resolvedAt: null, respondBy: respondByFrom(new Date()) },
          $inc: { reopenedCount: 1 },
        },
        session,
      ),
    );
    return this.get(actor, id);
  }

  // ----- canned replies -----

  async listCanned(): Promise<Array<{ id: string; title: string; body: string }>> {
    const found = await this.canned.find().sort({ title: 1 }).lean<StoredCanned[]>().exec();
    return found.map((item) => ({
      id: item._id.toHexString(),
      title: item.title,
      body: item.body,
    }));
  }

  async addCanned(
    actor: AuthenticatedUserActor,
    input: { title: string; body: string },
    client: ClientRequestInfo,
  ) {
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title) throw fieldError('title', 'Give the reply a short title');
    if (!body) throw fieldError('body', 'Write the reply');
    const who = await this.whoIs(actor);
    const created = await this.changes.run({
      actor,
      client,
      action: 'support.canned.created',
      entityType: 'support-canned-reply',
      before: {},
      apply: async (session) => {
        const [doc] = await this.canned.create([{ title, body, createdBy: who.id }], { session });
        if (!doc) throw new Error('Canned reply was not created');
        return doc.toObject() as StoredCanned;
      },
      describe: (item) => ({ name: item.title }),
    });
    return { id: created._id.toHexString(), title: created.title, body: created.body };
  }

  async removeCanned(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<void> {
    const found = Types.ObjectId.isValid(id)
      ? await this.canned.findById(id).lean<StoredCanned>().exec()
      : null;
    if (!found)
      throw new ApiException('RESOURCE_NOT_FOUND', 'This ready-made reply no longer exists.');
    await this.changes.run({
      actor,
      client,
      action: 'support.canned.deleted',
      entityType: 'support-canned-reply',
      before: { name: found.title },
      apply: async (session) => {
        await this.canned.deleteOne({ _id: found._id }, { session }).exec();
        return found;
      },
      describe: (item) => ({ name: item.title, deleted: true }),
    });
  }

  // ----- automatic assignment -----

  /** How many open tickets one agent may hold: the team setting, or the default. */
  async capacity(): Promise<number> {
    const stored = await this.settings.findOne().lean<SupportSettings>().exec();
    return stored?.capacity ?? SUPPORT_AGENT_CAPACITY;
  }

  async getSettings(): Promise<{ capacity: number }> {
    return { capacity: await this.capacity() };
  }

  async saveSettings(
    actor: AuthenticatedUserActor,
    input: { capacity: number },
    client: ClientRequestInfo,
  ): Promise<{ capacity: number }> {
    if (
      !Number.isInteger(input.capacity) ||
      input.capacity < 1 ||
      input.capacity > MAX_AGENT_CAPACITY
    ) {
      throw fieldError('capacity', `Enter a number from 1 to ${MAX_AGENT_CAPACITY}`);
    }
    const before = await this.capacity();
    await this.changes.run({
      actor,
      client,
      action: 'support.settings.changed',
      entityType: 'support-settings',
      before: { name: 'Tickets per agent', capacity: before },
      apply: async (session) => {
        const saved = await this.settings
          .findOneAndUpdate(
            {},
            { $set: { capacity: input.capacity } },
            { upsert: true, returnDocument: 'after', session },
          )
          .lean<SupportSettings & { _id: Types.ObjectId }>()
          .exec();
        if (!saved) throw new Error('Settings were not saved');
        return saved;
      },
      describe: (saved) => ({ name: 'Tickets per agent', capacity: saved.capacity }),
    });
    // A higher limit lets agents take waiting tickets now
    await this.fillEveryone();
    return { capacity: input.capacity };
  }

  async availability(actor: AuthenticatedUserActor): Promise<AgentView> {
    const me = new Types.ObjectId(actor.userId);
    const agent = await this.agents.findOne({ userId: me }).lean<StoredAgent>().exec();
    const shift = { ...DEFAULT_SHIFT, ...(agent?.shift ?? {}) };
    return {
      available: agent?.available ?? false,
      capacity: await this.capacity(),
      open: await this.openCount(me),
      categories: agent?.categories ?? [],
      shift,
      onShiftNow: isOnShift(shift),
    };
  }

  /**
   * An agent says whether they are free, which kinds of ticket suit them, and when they work.
   * Becoming free hands them the waiting tickets; going away hands their unanswered ones back.
   */
  async setAvailability(
    actor: AuthenticatedUserActor,
    input: AgentProfileInput,
  ): Promise<AgentView> {
    const me = new Types.ObjectId(actor.userId);
    const set: Record<string, unknown> = {};
    if (input.available !== undefined) set.available = input.available;
    if (input.categories !== undefined) set.categories = [...new Set(input.categories)];
    if (input.shift !== undefined) {
      if (input.shift.days.length === 0) throw fieldError('shift', 'Pick at least one working day');
      set.shift = input.shift;
    }
    if (Object.keys(set).length > 0)
      await this.agents.updateOne({ userId: me }, { $set: set }, { upsert: true }).exec();
    await this.sweep();
    await this.fillAgent(me);
    return this.availability(actor);
  }

  /**
   * Gives a waiting ticket to the best free agent: one whose kinds of ticket match first, then
   * anybody; among them the fewest open tickets, then whoever was given one longest ago. Nobody
   * free: the ticket stays in the waiting list.
   */
  async autoAssign(ticketId: Types.ObjectId): Promise<boolean> {
    const ticket = await this.tickets.findById(ticketId).lean<StoredTicket>().exec();
    if (!ticket || ticket.assignedTo || ticket.status === 'RESOLVED') return false;
    for (const agent of await this.freeAgents(ticket)) {
      if (await this.claim(ticket, agent.userId)) return true;
    }
    return false;
  }

  /** Hands the agent the most urgent waiting tickets until they hold as many as they may. */
  async fillAgent(agentId: Types.ObjectId): Promise<void> {
    const agent = await this.agents
      .findOne({ userId: agentId, available: true })
      .lean<StoredAgent>()
      .exec();
    if (!agent || !isOnShift(agent.shift)) return;
    const capacity = await this.capacity();
    let open = await this.openCount(agentId);
    while (open < capacity) {
      const waiting = await this.tickets
        .find({ assignedTo: null, status: { $ne: 'RESOLVED' }, triedAgents: { $ne: agentId } })
        .sort({ createdAt: 1 })
        .limit(50)
        .lean<StoredTicket[]>()
        .exec();
      const rank = { HIGH: 0, NORMAL: 1, LOW: 2 } as const;
      const suits = (t: StoredTicket) =>
        agent.categories.length === 0 || agent.categories.includes(t.category) ? 0 : 1;
      const next = [...waiting].sort(
        (a, b) =>
          Number(isOverdue(b)) - Number(isOverdue(a)) ||
          suits(a) - suits(b) ||
          rank[a.priority] - rank[b.priority] ||
          (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
      )[0];
      if (!next || !(await this.claim(next, agentId))) return;
      open += 1;
    }
  }

  private async fillEveryone(): Promise<void> {
    for (const agent of await this.agents.find({ available: true }).lean<StoredAgent[]>().exec()) {
      await this.fillAgent(agent.userId);
    }
  }

  /**
   * Takes tickets back from agents who cannot answer them and gives them to someone who can:
   *  - an agent who went away or is off shift: their tickets that the customer is still waiting on;
   *  - an agent who did not answer in time: the ticket, when somebody else is free.
   * Only tickets the system gave out are taken back, never ones staff assigned by hand.
   * An agent who had a ticket does not get it again.
   */
  async sweep(): Promise<void> {
    const handed = await this.tickets
      .find({
        assignedTo: { $ne: null },
        status: { $ne: 'RESOLVED' },
        autoAssigned: true,
        lastReplyBy: 'CUSTOMER',
      })
      .lean<StoredTicket[]>()
      .exec();
    if (handed.length === 0) return;
    const holderIds = [...new Set(handed.map((t) => t.assignedTo!.toHexString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const holders = new Map(
      (
        await this.agents
          .find({ userId: { $in: holderIds } })
          .lean<StoredAgent[]>()
          .exec()
      ).map((a) => [a.userId.toHexString(), a]),
    );
    for (const ticket of handed) {
      const holder = holders.get(ticket.assignedTo!.toHexString());
      const away = !holder || !holder.available || !isOnShift(holder.shift);
      const late = isOverdue(ticket);
      if (!away && !late) continue;
      // A late ticket moves only when somebody else can take it; an away agent's always goes back
      if (
        !away &&
        (
          await this.freeAgents({
            ...ticket,
            triedAgents: [...ticket.triedAgents, ticket.assignedTo!],
          })
        ).length === 0
      ) {
        continue;
      }
      if (
        await this.release(
          ticket,
          away ? 'The agent went away' : 'The agent did not answer in time',
        )
      ) {
        await this.autoAssign(ticket._id);
      }
    }
  }

  private async freeAgents(ticket: StoredTicket): Promise<Array<StoredAgent & { load: number }>> {
    const agents = await this.agents.find({ available: true }).lean<StoredAgent[]>().exec();
    if (agents.length === 0) return [];
    const rows = await this.tickets
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        {
          $match: { assignedTo: { $in: agents.map((a) => a.userId) }, status: { $ne: 'RESOLVED' } },
        },
        { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
      ])
      .exec();
    const loads = new Map(rows.map((row) => [row._id.toHexString(), row.n]));
    const capacity = await this.capacity();
    const tried = new Set((ticket.triedAgents ?? []).map((id) => id.toHexString()));
    // 0: the kind of ticket suits them, 1: they take any kind, 2: they prefer other kinds
    const fit = (agent: StoredAgent) =>
      agent.categories.length === 0 ? 1 : agent.categories.includes(ticket.category) ? 0 : 2;
    return agents
      .filter((agent) => isOnShift(agent.shift) && !tried.has(agent.userId.toHexString()))
      .map((agent) => ({ ...agent, load: loads.get(agent.userId.toHexString()) ?? 0 }))
      .filter((agent) => agent.load < capacity)
      .sort(
        (a, b) =>
          fit(a) - fit(b) ||
          a.load - b.load ||
          (a.lastAssignedAt?.getTime() ?? 0) - (b.lastAssignedAt?.getTime() ?? 0),
      );
  }

  /** One atomic step: the ticket goes to this agent only if nobody has it yet; the change, its audit entry and the agent's notification are stored together. */
  private async claim(ticket: StoredTicket, agentId: Types.ObjectId): Promise<boolean> {
    const [found] = await this.users.findNames([agentId]);
    const name = found?.name?.trim() || 'Support';
    const taken = await this.transactions.run(async (session) => {
      const saved = await this.tickets
        .findOneAndUpdate(
          { _id: ticket._id, assignedTo: null, status: { $ne: 'RESOLVED' } },
          {
            $set: {
              assignedTo: agentId,
              assignedToName: name,
              status: 'IN_PROGRESS',
              autoAssigned: true,
            },
          },
          { returnDocument: 'after', session },
        )
        .lean<StoredTicket>()
        .exec();
      if (!saved) return null;
      await this.recordSystemChange(session, agentId, 'support.ticket.auto-assigned', saved, {
        reason: 'Assigned automatically: the best free agent for this kind of ticket',
        before: { name: saved.shortId, assignedTo: '' },
        after: { name: saved.shortId, assignedTo: name, category: saved.category },
      });
      await this.outbox.record(
        {
          type: 'support.ticket.assigned',
          aggregateType: 'support_ticket',
          aggregateId: saved._id.toHexString(),
          payload: {
            ticketId: saved._id.toHexString(),
            ticketNumber: saved.shortId,
            agentId: agentId.toHexString(),
            category: saved.category,
            categoryLabel: CATEGORY_LABELS[saved.category],
          },
        },
        session,
      );
      return saved;
    });
    if (!taken) return false;
    await this.agents
      .updateOne({ userId: agentId }, { $set: { lastAssignedAt: new Date() } })
      .exec();
    return true;
  }

  /** Puts a ticket back in the waiting list, remembering who had it so it does not return to them. */
  private async release(ticket: StoredTicket, why: string): Promise<boolean> {
    const holder = ticket.assignedTo;
    if (!holder) return false;
    return this.transactions.run(async (session) => {
      const saved = await this.tickets
        .findOneAndUpdate(
          {
            _id: ticket._id,
            assignedTo: holder,
            status: { $ne: 'RESOLVED' },
            lastReplyBy: 'CUSTOMER',
          },
          {
            $set: {
              assignedTo: null,
              assignedToName: '',
              status: 'OPEN',
              autoAssigned: false,
              respondBy: respondByFrom(new Date()),
            },
            $addToSet: { triedAgents: holder },
          },
          { returnDocument: 'after', session },
        )
        .lean<StoredTicket>()
        .exec();
      if (!saved) return false;
      await this.recordSystemChange(session, holder, 'support.ticket.auto-released', saved, {
        reason: why,
        before: { name: saved.shortId, assignedTo: ticket.assignedToName },
        after: { name: saved.shortId, assignedTo: '' },
      });
      return true;
    });
  }

  /** The audit entry of something the system did: it is filed under the agent it concerns, with the reason. */
  private recordSystemChange(
    session: ClientSession,
    agentId: Types.ObjectId,
    action: 'support.ticket.auto-assigned' | 'support.ticket.auto-released',
    ticket: StoredTicket,
    detail: { reason: string; before: Record<string, unknown>; after: Record<string, unknown> },
  ): Promise<void> {
    return this.audit.record(
      {
        actor: { userId: agentId.toHexString(), userType: 'STAFF' } as AuthenticatedUserActor,
        actorRoleKeys: ['SYSTEM'],
        action,
        entityType: 'support-ticket',
        entityId: ticket._id,
        before: detail.before,
        after: detail.after,
        reason: detail.reason,
        client: { ip: 'system', userAgent: 'support auto-assignment' },
      },
      session,
    );
  }

  private openCount(agentId: Types.ObjectId): Promise<number> {
    return this.tickets.countDocuments({ assignedTo: agentId, status: { $ne: 'RESOLVED' } }).exec();
  }

  // ----- helpers -----

  async find(id: string): Promise<StoredTicket> {
    const ticket = Types.ObjectId.isValid(id)
      ? await this.tickets.findById(id).lean<StoredTicket>().exec()
      : null;
    if (!ticket) throw new ApiException('RESOURCE_NOT_FOUND', 'This ticket no longer exists.');
    return ticket;
  }

  private async save(
    id: Types.ObjectId,
    update: Record<string, unknown>,
    session: ClientSession,
  ): Promise<StoredTicket> {
    const saved = await this.tickets
      .findOneAndUpdate({ _id: id }, update, { returnDocument: 'after', session })
      .lean<StoredTicket>()
      .exec();
    if (!saved) throw new ApiException('RESOURCE_NOT_FOUND', 'This ticket no longer exists.');
    return saved;
  }

  private change(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    action:
      | 'support.ticket.updated'
      | 'support.ticket.assigned'
      | 'support.ticket.replied'
      | 'support.ticket.resolved'
      | 'support.ticket.reopened',
    before: StoredTicket,
    apply: (session: ClientSession) => Promise<StoredTicket>,
  ): Promise<StoredTicket> {
    return this.changes.run({
      actor,
      client,
      action,
      entityType: 'support-ticket',
      before: this.describe(before),
      apply,
      describe: (ticket) => this.describe(ticket),
    });
  }

  /** What the audit trail keeps: the ticket number and its state, never what the customer wrote. */
  private describe(ticket: StoredTicket): Record<string, unknown> {
    return {
      name: ticket.shortId,
      status: ticket.status,
      priority: ticket.priority,
      assignedTo: ticket.assignedToName,
    };
  }

  private async replyCounts(ids: Types.ObjectId[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (ids.length === 0) return result;
    const rows = await this.replies
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { ticketId: { $in: ids } } },
        { $group: { _id: '$ticketId', n: { $sum: 1 } } },
      ])
      .exec();
    for (const row of rows) result.set(row._id.toHexString(), row.n);
    return result;
  }

  private async whoIs(
    actor: AuthenticatedUserActor,
  ): Promise<{ id: Types.ObjectId; name: string }> {
    const id = new Types.ObjectId(actor.userId);
    const [found] = await this.users.findNames([id]);
    return { id, name: found?.name?.trim() || 'Support' };
  }
}
