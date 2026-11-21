import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  type ApiClientView,
  ApiClientsCoreService,
  type ApiScope,
  type IssuedApiKey,
  viewOfApiClient,
} from '../api-clients/api_clients_core.service';
import {
  PartnerWebhooksCoreService,
  viewOfDelivery,
  viewOfSubscription,
  type WebhookDeliveryView,
  type WebhookSubscriptionView,
} from '../partner-webhooks/partner_webhooks_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { ensureRequestLogIndexes } from './partner_api.guard';
import { creditWallet, ensureWalletIndexes, type WalletEntryRow } from './partner_wallet';

/*
 * Partners for Abra staff (api-architecture.md: /admin/partners, /admin/api-clients,
 * /admin/webhook-deliveries, /admin/api-monitoring). Every change is audited. A partner is made
 * here, given money in its wallet after it paid Abra, API keys with scopes, and webhooks.
 */

export const PARTNER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export interface PartnerRow {
  _id: Types.ObjectId;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  useCase: string;
  status: PartnerStatus;
  walletBalancePaise: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface PartnerView {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  useCase: string;
  status: PartnerStatus;
  walletBalancePaise: number;
  activeKeys: number;
  bookings: number;
  createdAt: string;
}

export interface PartnerInput {
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  useCase: string;
}

export interface WalletEntryView {
  id: string;
  type: string;
  amountPaise: number;
  balanceAfterPaise: number;
  bookingId: string | null;
  reference: string;
  note: string;
  createdAt: string;
}

export function viewOfWalletEntry(row: WalletEntryRow): WalletEntryView {
  return {
    id: row._id.toHexString(),
    type: row.type,
    amountPaise: row.amountPaise,
    balanceAfterPaise: row.balanceAfterPaise,
    bookingId: row.bookingId ? row.bookingId.toHexString() : null,
    reference: row.reference ?? '',
    note: row.note ?? '',
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PartnersAdminManageService implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly changes: AuditedChangeRunner,
    private readonly apiClients: ApiClientsCoreService,
    private readonly webhooks: PartnerWebhooksCoreService,
  ) {}

  private partners() {
    return this.connection.collection<PartnerRow>('partners');
  }

  async onModuleInit(): Promise<void> {
    await this.partners().createIndex({ status: 1 });
    await this.partners().createIndex({ email: 1 }, { unique: true });
    await ensureWalletIndexes(this.connection);
    await ensureRequestLogIndexes(this.connection);
  }

  private async views(rows: PartnerRow[]): Promise<PartnerView[]> {
    const ids = rows.map((r) => r._id);
    const [keys, bookings] = await Promise.all([
      this.connection
        .collection('api_clients')
        .aggregate<{ _id: Types.ObjectId; n: number }>([
          { $match: { partnerId: { $in: ids }, status: 'ACTIVE' } },
          { $group: { _id: '$partnerId', n: { $sum: 1 } } },
        ])
        .toArray(),
      this.connection
        .collection('bookings')
        .aggregate<{ _id: Types.ObjectId; n: number }>([
          { $match: { partnerId: { $in: ids }, status: { $nin: ['FAILED', 'EXPIRED'] } } },
          { $group: { _id: '$partnerId', n: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const count = (list: Array<{ _id: Types.ObjectId; n: number }>, id: Types.ObjectId) =>
      list.find((k) => k._id.equals(id))?.n ?? 0;
    return rows.map((row) => ({
      id: row._id.toHexString(),
      companyName: row.companyName,
      contactName: row.contactName,
      email: row.email,
      phone: row.phone,
      useCase: row.useCase,
      status: row.status,
      walletBalancePaise: row.walletBalancePaise ?? 0,
      activeKeys: count(keys, row._id),
      bookings: count(bookings, row._id),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async list(query: {
    search?: string | undefined;
    status?: string | undefined;
  }): Promise<PartnerView[]> {
    const search = query.search?.trim();
    const rows = await this.partners()
      .find({
        ...(query.status && query.status !== 'ALL'
          ? { status: query.status as PartnerStatus }
          : {}),
        ...(search
          ? {
              companyName: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
            }
          : {}),
      })
      .sort({ companyName: 1 })
      .limit(500)
      .toArray();
    return this.views(rows);
  }

  async find(id: string): Promise<PartnerRow> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Partner not found.');
    const row = await this.partners().findOne({ _id: new Types.ObjectId(id) });
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Partner not found.');
    return row;
  }

  async get(id: string): Promise<PartnerView> {
    const [view] = await this.views([await this.find(id)]);
    if (!view) throw new ApiException('RESOURCE_NOT_FOUND', 'Partner not found.');
    return view;
  }

  private async refresh(id: Types.ObjectId): Promise<PartnerRow> {
    const row = await this.partners().findOne({ _id: id });
    if (!row) throw new Error('The partner disappeared');
    return row;
  }

  private emailTaken(error: unknown): never {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiException('ALREADY_REGISTERED', 'A partner with this email already exists.');
    }
    throw error;
  }

  async create(
    actor: AuthenticatedUserActor,
    input: PartnerInput,
    client: ClientRequestInfo,
  ): Promise<PartnerView> {
    const now = new Date();
    const saved = await this.changes
      .run<PartnerRow>({
        actor,
        client,
        action: 'partner.created',
        entityType: 'partner',
        before: {},
        apply: async (session) => {
          const row: PartnerRow = {
            _id: new Types.ObjectId(),
            ...input,
            status: 'ACTIVE',
            walletBalancePaise: 0,
            createdBy: new Types.ObjectId(actor.userId),
            createdAt: now,
            updatedAt: now,
          };
          await this.partners().insertOne(row, { session });
          return row;
        },
        describe: (row) => ({ companyName: row.companyName, email: row.email }),
      })
      .catch((error: unknown) => this.emailTaken(error));
    return this.get(saved._id.toHexString());
  }

  async update(
    actor: AuthenticatedUserActor,
    id: string,
    input: PartnerInput,
    client: ClientRequestInfo,
  ): Promise<PartnerView> {
    const before = await this.find(id);
    await this.changes
      .run<PartnerRow>({
        actor,
        client,
        action: 'partner.updated',
        entityType: 'partner',
        before: {
          companyName: before.companyName,
          contactName: before.contactName,
          email: before.email,
          phone: before.phone,
          useCase: before.useCase,
        },
        apply: async (session) => {
          await this.partners().updateOne(
            { _id: before._id },
            { $set: { ...input, updatedAt: new Date() } },
            { session },
          );
          return { ...before, ...input };
        },
        describe: (row) => ({
          companyName: row.companyName,
          contactName: row.contactName,
          email: row.email,
          phone: row.phone,
          useCase: row.useCase,
        }),
      })
      .catch((error: unknown) => this.emailTaken(error));
    return this.get(id);
  }

  /** A suspended partner's keys stop working at once; nothing is deleted. */
  async setStatus(
    actor: AuthenticatedUserActor,
    id: string,
    status: PartnerStatus,
    reason: string,
    client: ClientRequestInfo,
  ): Promise<PartnerView> {
    const before = await this.find(id);
    if (before.status === status) return this.get(id);
    await this.changes.run<PartnerRow>({
      actor,
      client,
      action: 'partner.status-changed',
      entityType: 'partner',
      before: { status: before.status },
      reason,
      apply: async (session) => {
        await this.partners().updateOne(
          { _id: before._id },
          { $set: { status, updatedAt: new Date() } },
          { session },
        );
        return { ...before, status };
      },
      describe: (row) => ({ status: row.status }),
    });
    return this.get(id);
  }

  async creditWallet(
    actor: AuthenticatedUserActor,
    id: string,
    input: { amountPaise: number; reference: string; note?: string | undefined },
    client: ClientRequestInfo,
  ): Promise<PartnerView> {
    const before = await this.find(id);
    await this.changes.run<PartnerRow>({
      actor,
      client,
      action: 'partner.wallet-credited',
      entityType: 'partner',
      before: { walletBalancePaise: before.walletBalancePaise ?? 0 },
      reason: input.reference,
      apply: async (session) => {
        await creditWallet(this.connection, session, {
          partnerId: before._id,
          amountPaise: input.amountPaise,
          reference: input.reference,
          ...(input.note ? { note: input.note } : {}),
          createdBy: new Types.ObjectId(actor.userId),
        });
        const row = await this.partners().findOne({ _id: before._id }, { session });
        if (!row) throw new Error('The partner disappeared');
        return row;
      },
      describe: (row) => ({
        walletBalancePaise: row.walletBalancePaise,
        creditedPaise: input.amountPaise,
        reference: input.reference,
      }),
    });
    return this.get(id);
  }

  async walletEntries(id: string): Promise<WalletEntryView[]> {
    const partner = await this.find(id);
    const rows = await this.connection
      .collection<WalletEntryRow>('partner_wallet_entries')
      .find({ partnerId: partner._id })
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();
    return rows.map(viewOfWalletEntry);
  }

  // ----- API keys -----

  async keysOf(id: string): Promise<ApiClientView[]> {
    return this.apiClients.listForPartner((await this.find(id))._id);
  }

  async issueKey(
    actor: AuthenticatedUserActor,
    id: string,
    input: { name: string; scopes: ApiScope[]; rateLimitPerMinute?: number | undefined },
    client: ClientRequestInfo,
  ): Promise<IssuedApiKey> {
    const partner = await this.find(id);
    let issued: IssuedApiKey | undefined;
    await this.changes.run<{ _id: Types.ObjectId }>({
      actor,
      client,
      action: 'api-client.created',
      entityType: 'api-client',
      before: {},
      apply: async (session) => {
        issued = await this.apiClients.issue(
          {
            partnerId: partner._id,
            name: input.name,
            scopes: input.scopes,
            rateLimitPerMinute: input.rateLimitPerMinute,
            createdBy: new Types.ObjectId(actor.userId),
          },
          session,
        );
        return { _id: new Types.ObjectId(issued.id) };
      },
      // Never the secret: only which key and what it may do
      describe: () => ({
        partnerId: partner._id.toHexString(),
        keyId: issued?.keyId,
        scopes: issued?.scopes,
      }),
    });
    if (!issued) throw new Error('The key was not made');
    return issued;
  }

  async rotateKey(
    actor: AuthenticatedUserActor,
    keyId: string,
    client: ClientRequestInfo,
  ): Promise<IssuedApiKey> {
    const old = await this.apiClients.byId(keyId);
    let issued: IssuedApiKey | undefined;
    await this.changes.run<{ _id: Types.ObjectId }>({
      actor,
      client,
      action: 'api-client.rotated',
      entityType: 'api-client',
      before: { keyId: old.keyId, status: old.status },
      apply: async (session) => {
        issued = await this.apiClients.rotate(old, new Types.ObjectId(actor.userId), session);
        return { _id: old._id };
      },
      describe: () => ({ status: 'ROTATED', newKeyId: issued?.keyId }),
    });
    if (!issued) throw new Error('The key was not rotated');
    return issued;
  }

  async revokeKey(
    actor: AuthenticatedUserActor,
    keyId: string,
    reason: string,
    client: ClientRequestInfo,
  ): Promise<ApiClientView> {
    const row = await this.apiClients.byId(keyId);
    const saved = await this.changes.run({
      actor,
      client,
      action: 'api-client.revoked',
      entityType: 'api-client',
      before: { keyId: row.keyId, status: row.status },
      reason,
      apply: (session) => this.apiClients.revoke(row, session),
      describe: (record) => ({ status: record.status }),
    });
    return viewOfApiClient(saved);
  }

  // ----- webhooks -----

  async webhooksOf(id: string): Promise<WebhookSubscriptionView[]> {
    return this.webhooks.listForPartner((await this.find(id))._id);
  }

  async addWebhook(
    actor: AuthenticatedUserActor,
    id: string,
    input: { url: string; events: string[] },
    client: ClientRequestInfo,
  ): Promise<WebhookSubscriptionView & { secret: string }> {
    const partner = await this.find(id);
    let saved: (WebhookSubscriptionView & { secret: string }) | undefined;
    await this.changes.run<{ _id: Types.ObjectId }>({
      actor,
      client,
      action: 'partner-webhook.saved',
      entityType: 'partner-webhook',
      before: {},
      apply: async (session) => {
        saved = await this.webhooks.subscribe(
          { partnerId: partner._id, url: input.url, events: input.events },
          session,
        );
        return { _id: new Types.ObjectId(saved.id) };
      },
      describe: () => ({
        partnerId: partner._id.toHexString(),
        url: saved?.url,
        events: saved?.events,
      }),
    });
    if (!saved) throw new Error('The webhook was not saved');
    return saved;
  }

  async removeWebhook(
    actor: AuthenticatedUserActor,
    webhookId: string,
    client: ClientRequestInfo,
  ): Promise<WebhookSubscriptionView> {
    const row = await this.webhooks.subscriptionById(webhookId);
    const saved = await this.changes.run({
      actor,
      client,
      action: 'partner-webhook.removed',
      entityType: 'partner-webhook',
      before: { url: row.url, status: row.status },
      apply: (session) => this.webhooks.disable(row, session),
      describe: (record) => ({ status: record.status }),
    });
    return viewOfSubscription(saved);
  }

  async retryDelivery(
    actor: AuthenticatedUserActor,
    deliveryId: string,
    client: ClientRequestInfo,
  ): Promise<WebhookDeliveryView> {
    const row = await this.webhooks.deliveryById(deliveryId);
    const saved = await this.changes.run({
      actor,
      client,
      action: 'partner-webhook.retried',
      entityType: 'partner-webhook-delivery',
      before: { status: row.status, attempts: row.attempts },
      apply: (session) => this.webhooks.retry(row, session),
      describe: (record) => ({ status: record.status }),
    });
    return viewOfDelivery(saved);
  }

  // ----- monitoring -----

  /** Calls of the last 24 hours by result, and the latest 50 calls (api-architecture.md: API monitoring). */
  async monitoring(partnerIdText?: string): Promise<{
    since: string;
    total: number;
    byStatus: Array<{ statusCode: number; count: number }>;
    recent: Array<{
      at: string;
      method: string;
      route: string;
      statusCode: number;
      durationMs: number;
      errorCode: string;
      partnerId: string | null;
    }>;
  }> {
    const since = new Date(Date.now() - 86_400_000);
    const partnerId = partnerIdText ? (await this.find(partnerIdText))._id : undefined;
    const match = { at: { $gte: since }, ...(partnerId ? { partnerId } : {}) };
    const logs = this.connection.collection<{
      at: Date;
      method: string;
      route: string;
      statusCode: number;
      durationMs: number;
      errorCode?: string;
      partnerId?: Types.ObjectId;
    }>('api_request_logs');
    const [byStatus, recent] = await Promise.all([
      logs
        .aggregate<{ _id: number; count: number }>([
          { $match: match },
          { $group: { _id: '$statusCode', count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      logs.find(match).sort({ at: -1 }).limit(50).toArray(),
    ]);
    return {
      since: since.toISOString(),
      total: byStatus.reduce((sum, s) => sum + s.count, 0),
      byStatus: byStatus.map((s) => ({ statusCode: s._id, count: s.count })),
      recent: recent.map((r) => ({
        at: r.at.toISOString(),
        method: r.method,
        route: r.route,
        statusCode: r.statusCode,
        durationMs: r.durationMs,
        errorCode: r.errorCode ?? '',
        partnerId: r.partnerId ? r.partnerId.toHexString() : null,
      })),
    };
  }
}
