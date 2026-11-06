import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import { FieldEncryptionService } from '../../common/crypto/field-encryption.service';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AppConfigService } from '../../config/app-config.service';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { CSV_BOM, cellText, csvOf } from '../catalogue-shared/catalogue_export_manage.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  PAYOUT_BATCH_MODEL,
  PAYOUT_ITEM_MODEL,
  type PayoutBatchRow,
  type PayoutItemRow,
  SETTLEMENT_MODEL,
  type SettlementRow,
} from './settlements_core';
import { type SettlementDoc, SettlementsCoreService } from './settlements_admin_manage.service';

/*
 * Payouts: batches of approved settlements and the worker step that sends them.
 *
 * THE SWITCH: nothing is sent to any gateway unless PAYOUT_TRANSFERS_ENABLED=true (default false)
 * and the app is not in production. Only a development gateway exists in this build; the real
 * Razorpay Route transfer is NOT written, on purpose (the owner has not switched Route on and the
 * accountant has not signed off the GST statement). With the switch off a batch just waits.
 */

/** What a payout gateway is asked to do. A repeat of the same idempotencyKey must be the same transfer. */
export interface PayoutTransferRequest {
  idempotencyKey: string;
  amountPaise: number;
  settlementNo: string;
  operatorId: string;
  accountLast4: string;
  ifsc: string;
}
export interface PayoutGateway {
  readonly name: string;
  transfer(request: PayoutTransferRequest): Promise<{ reference: string }>;
}

/** Pretends to pay: no network, no money. The reference says so and is the same for the same key. */
@Injectable()
export class DevelopmentPayoutGateway implements PayoutGateway {
  readonly name = 'development';
  readonly sent = new Map<string, { reference: string; amountPaise: number }>();

  transfer(request: PayoutTransferRequest): Promise<{ reference: string }> {
    const earlier = this.sent.get(request.idempotencyKey);
    if (earlier) return Promise.resolve({ reference: earlier.reference });
    const reference = `DEV-PAYOUT-${createHash('sha256').update(request.idempotencyKey).digest('hex').slice(0, 12).toUpperCase()}`;
    this.sent.set(request.idempotencyKey, { reference, amountPaise: request.amountPaise });
    return Promise.resolve({ reference });
  }
}

/** Minutes to wait after a failed try, by try number. */
export const PAYOUT_RETRY_AFTER_MINUTES = [1, 5, 15, 60];
export const MAX_PAYOUT_ATTEMPTS = 5;
/** A claimed item nobody finished (worker died) goes back to waiting after this long. */
const STALE_CLAIM_MS = 10 * 60_000;

type ItemDoc = PayoutItemRow & { _id: Types.ObjectId };
type BatchDoc = PayoutBatchRow & { _id: Types.ObjectId };

interface OperatorBankDoc {
  _id: Types.ObjectId;
  companyName?: string;
  bank?: {
    holderName: string;
    accountNumberEncrypted: string;
    accountLast4: string;
    ifsc: string;
    bankName?: string;
    status: string;
  };
}

export interface PayoutRunResult {
  enabled: boolean;
  sent: number;
  failed: number;
  retried: number;
  recovered: number;
}

export interface BatchView {
  id: string;
  batchNo: string;
  status: string;
  itemCount: number;
  totalPaise: number;
  transfersEnabled: boolean;
  createdAt: string | null;
  items: Array<{
    settlementId: string;
    settlementNo: string;
    amountPaise: number;
    status: string;
    attempts: number;
    reference: string | null;
    lastError: string | null;
  }>;
}

@Injectable()
export class PayoutsCoreService {
  private readonly logger = new Logger(PayoutsCoreService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(SETTLEMENT_MODEL) private readonly settlements: Model<SettlementRow>,
    @InjectModel(PAYOUT_BATCH_MODEL) private readonly batches: Model<PayoutBatchRow>,
    @InjectModel(PAYOUT_ITEM_MODEL) private readonly items: Model<PayoutItemRow>,
    private readonly core: SettlementsCoreService,
    private readonly changes: AuditedChangeRunner,
    private readonly transactions: TransactionRunner,
    private readonly encryption: FieldEncryptionService,
    private readonly config: AppConfigService,
    private readonly gateway: DevelopmentPayoutGateway,
  ) {}

  /** The one switch. Off unless PAYOUT_TRANSFERS_ENABLED=true, and never in production in this build. */
  transfersEnabled(): boolean {
    return this.config.get('PAYOUT_TRANSFERS_ENABLED') === true && !this.config.isProduction;
  }

  private async operatorBank(operatorId: Types.ObjectId): Promise<OperatorBankDoc | null> {
    return this.connection.collection<OperatorBankDoc>('operators').findOne({ _id: operatorId });
  }

  // ===== batches =====

  async createBatch(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    settlementIds: string[],
  ): Promise<BatchView> {
    const ids = [...new Set(settlementIds)];
    if (ids.length === 0 || ids.some((id) => !Types.ObjectId.isValid(id))) {
      throw new ApiException('VALIDATION_FAILED', 'Choose at least one settlement.');
    }
    const rows = await this.settlements
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .lean<SettlementDoc[]>()
      .exec();
    const problems: Array<{ settlementNo: string; problem: string }> = [];
    if (rows.length !== ids.length) problems.push({ settlementNo: '-', problem: 'A settlement was not found' });
    for (const row of rows) {
      if (row.status !== 'APPROVED') problems.push({ settlementNo: row.settlementNo, problem: `Is ${row.status}, only approved settlements can be paid` });
      else if (row.mode !== 'MANUAL') problems.push({ settlementNo: row.settlementNo, problem: 'Operator is on automatic split (Razorpay Route): Route pays it, not this batch' });
      else if (row.netPaise <= 0) problems.push({ settlementNo: row.settlementNo, problem: 'Nothing to pay' });
      else {
        const operator = await this.operatorBank(row.operatorId);
        if (operator?.bank?.status !== 'VERIFIED') problems.push({ settlementNo: row.settlementNo, problem: 'Bank account is not verified' });
      }
    }
    if (problems.length > 0) {
      throw new ApiException('VALIDATION_FAILED', 'Some settlements cannot be paid. Nothing was queued.', { problems });
    }

    const created = await this.changes.run<BatchDoc>({
      actor,
      client,
      action: 'payout.batch-created',
      entityType: 'payout_batch',
      before: {},
      apply: async (session) => {
        const counter = await this.connection
          .collection<{ _id: string; seq: number }>('settlement_counters')
          .findOneAndUpdate({ _id: 'payout_batch' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
        const seq = counter?.seq ?? 1;
        const [batch] = await this.batches.create(
          [
            {
              batchNo: `PB-${1000 + seq}`,
              seq,
              itemCount: rows.length,
              totalPaise: rows.reduce((sum, r) => sum + r.netPaise, 0),
              status: 'QUEUED',
              createdBy: new Types.ObjectId(actor.userId),
            },
          ],
          { session },
        );
        if (!batch) throw new Error('The payout batch was not created');
        for (const row of rows) {
          // Only an APPROVED settlement can enter; if it just changed, the whole batch is refused
          const res = await this.settlements.updateOne(
            { _id: row._id, status: 'APPROVED', updatedAt: row.updatedAt },
            {
              $set: { status: 'PROCESSING', payoutBatchId: batch._id },
              $push: { history: { at: new Date(), status: 'PROCESSING', by: actor.userId, note: `In payout batch ${batch.batchNo}` } },
            },
            { session },
          );
          if (res.modifiedCount !== 1) {
            throw new ApiException('INVALID_STATE_TRANSITION', `${row.settlementNo} was just changed. Nothing was queued.`);
          }
          const earlier = await this.items.countDocuments({ settlementId: row._id }, { session });
          await this.items.create(
            [
              {
                batchId: batch._id,
                settlementId: row._id,
                settlementNo: row.settlementNo,
                operatorId: row.operatorId,
                amountPaise: row.netPaise,
                idempotencyKey: earlier === 0 ? row.settlementNo : `${row.settlementNo}#${earlier + 1}`,
                status: 'PENDING',
                nextAttemptAt: new Date(),
              },
            ],
            { session },
          );
        }
        return batch.toObject();
      },
      describe: (record) => ({ batchNo: record.batchNo, itemCount: record.itemCount, totalPaise: record.totalPaise, transfersEnabled: this.transfersEnabled() }),
    });
    return this.batchView(created._id);
  }

  /** Takes a batch back before its items are sent: every waiting item is cancelled and its settlement is APPROVED again. */
  async cancelBatch(actor: AuthenticatedUserActor, client: ClientRequestInfo, batchId: string): Promise<BatchView> {
    if (!Types.ObjectId.isValid(batchId)) throw new ApiException('RESOURCE_NOT_FOUND', 'Batch not found.');
    const batch = await this.batches.findById(batchId).lean<BatchDoc>().exec();
    if (!batch) throw new ApiException('RESOURCE_NOT_FOUND', 'Batch not found.');
    await this.changes.run<BatchDoc>({
      actor,
      client,
      action: 'payout.batch-cancelled',
      entityType: 'payout_batch',
      before: { status: batch.status },
      reason: 'Cancelled before sending',
      apply: async (session) => {
        const waiting = await this.items.find({ batchId: batch._id, status: 'PENDING' }, null, { session }).lean<ItemDoc[]>().exec();
        for (const item of waiting) {
          // PENDING to CANCELLED only wins if the worker has not claimed it in the meantime
          const res = await this.items.updateOne({ _id: item._id, status: 'PENDING' }, { $set: { status: 'CANCELLED' } }, { session });
          if (res.modifiedCount !== 1) continue;
          await this.settlements.updateOne(
            { _id: item.settlementId, status: 'PROCESSING' },
            {
              $set: { status: 'APPROVED', payoutBatchId: null },
              $push: { history: { at: new Date(), status: 'APPROVED', by: actor.userId, note: `Taken out of payout batch ${batch.batchNo}` } },
            },
            { session },
          );
        }
        await this.refreshBatch(batch._id, session);
        const after = await this.batches.findById(batch._id, null, { session }).lean<BatchDoc>().exec();
        if (!after) throw new Error('Batch disappeared');
        return after;
      },
      describe: (record) => ({ status: record.status }),
    });
    return this.batchView(batch._id);
  }

  /** A failed settlement goes back to APPROVED so it can be put in a new batch (or marked paid by hand). */
  async retryFailed(actor: AuthenticatedUserActor, client: ClientRequestInfo, settlementId: string): Promise<SettlementDoc> {
    return this.core.move({
      actor,
      client,
      id: settlementId,
      to: 'APPROVED',
      action: 'settlement.approved',
      allowFrom: ['FAILED'],
      note: 'Retry after a failed payout',
      set: () => ({ payoutBatchId: null }),
    });
  }

  private async refreshBatch(batchId: Types.ObjectId, session?: import('mongoose').ClientSession): Promise<void> {
    const items = await this.items.find({ batchId }, null, session ? { session } : {}).lean<ItemDoc[]>().exec();
    const live = items.filter((i) => i.status !== 'CANCELLED');
    let status: PayoutBatchRow['status'] = 'QUEUED';
    if (live.length === 0) status = 'CANCELLED';
    else if (live.every((i) => i.status === 'PAID')) status = 'COMPLETED';
    else if (live.every((i) => i.status === 'PAID' || i.status === 'FAILED')) status = 'PARTIAL';
    else if (live.some((i) => i.status !== 'PENDING')) status = 'SENDING';
    await this.batches.updateOne({ _id: batchId }, { $set: { status } }, session ? { session } : {});
  }

  async batchView(id: Types.ObjectId | string): Promise<BatchView> {
    const batch = Types.ObjectId.isValid(String(id)) ? await this.batches.findById(id).lean<BatchDoc>().exec() : null;
    if (!batch) throw new ApiException('RESOURCE_NOT_FOUND', 'Batch not found.');
    const items = await this.items.find({ batchId: batch._id }).sort({ settlementNo: 1 }).lean<ItemDoc[]>().exec();
    return {
      id: batch._id.toHexString(),
      batchNo: batch.batchNo,
      status: batch.status,
      itemCount: batch.itemCount,
      totalPaise: batch.totalPaise,
      transfersEnabled: this.transfersEnabled(),
      createdAt: batch.createdAt ? batch.createdAt.toISOString() : null,
      items: items.map((i) => ({
        settlementId: i.settlementId.toHexString(),
        settlementNo: i.settlementNo,
        amountPaise: i.amountPaise,
        status: i.status,
        attempts: i.attempts,
        reference: i.reference ?? null,
        lastError: i.lastError ?? null,
      })),
    };
  }

  async listBatches(): Promise<Array<Omit<BatchView, 'items'>>> {
    const rows = await this.batches.find({}).sort({ createdAt: -1 }).limit(100).lean<BatchDoc[]>().exec();
    return rows.map((batch) => ({
      id: batch._id.toHexString(),
      batchNo: batch.batchNo,
      status: batch.status,
      itemCount: batch.itemCount,
      totalPaise: batch.totalPaise,
      transfersEnabled: this.transfersEnabled(),
      createdAt: batch.createdAt ? batch.createdAt.toISOString() : null,
    }));
  }

  // ===== the worker =====

  /**
   * One pass of the payout worker. Does nothing at all when the switch is off. Every item is
   * claimed with a conditional update before it is sent, and the settlement becomes PAID in the
   * same transaction as its item, so a second worker, a repeated run or a crash can never pay
   * a settlement twice (and the gateway gets the same idempotency key on every try).
   */
  async sendDue(now = new Date()): Promise<PayoutRunResult> {
    const result: PayoutRunResult = { enabled: this.transfersEnabled(), sent: 0, failed: 0, retried: 0, recovered: 0 };
    if (!result.enabled) return result;

    const stale = await this.items.updateMany(
      { status: 'SENDING', claimedAt: { $lte: new Date(now.getTime() - STALE_CLAIM_MS) } },
      { $set: { status: 'PENDING', nextAttemptAt: now, claimedAt: null } },
    );
    result.recovered = stale.modifiedCount;

    for (let guard = 0; guard < 200; guard++) {
      const claimed = await this.items
        .findOneAndUpdate(
          { status: 'PENDING', nextAttemptAt: { $lte: now } },
          { $set: { status: 'SENDING', claimedAt: now }, $inc: { attempts: 1 } },
          { sort: { createdAt: 1, _id: 1 }, returnDocument: 'after' },
        )
        .lean<ItemDoc>()
        .exec();
      if (!claimed) break;
      const operator = await this.operatorBank(claimed.operatorId);
      try {
        const sent = await this.gateway.transfer({
          idempotencyKey: claimed.idempotencyKey,
          amountPaise: claimed.amountPaise,
          settlementNo: claimed.settlementNo,
          operatorId: claimed.operatorId.toHexString(),
          accountLast4: operator?.bank?.accountLast4 ?? '',
          ifsc: operator?.bank?.ifsc ?? '',
        });
        await this.finishPaid(claimed, sent.reference, now);
        result.sent++;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        const gaveUp = claimed.attempts >= MAX_PAYOUT_ATTEMPTS;
        await this.finishFailed(claimed, message, gaveUp, now);
        if (gaveUp) result.failed++;
        else result.retried++;
        this.logger.warn({ settlementNo: claimed.settlementNo, attempts: claimed.attempts, message }, 'Payout transfer failed');
      }
    }
    return result;
  }

  private async finishPaid(item: ItemDoc, reference: string, now: Date): Promise<void> {
    await this.transactions.run(async (session) => {
      const res = await this.items.updateOne({ _id: item._id, status: 'SENDING' }, { $set: { status: 'PAID', reference, lastError: '', nextAttemptAt: null, claimedAt: null } }, { session });
      if (res.modifiedCount !== 1) return; // someone else finished it: nothing to do
      await this.core.move({
        actor: null,
        id: item.settlementId.toHexString(),
        to: 'PAID',
        action: 'settlement.marked-paid',
        allowFrom: ['PROCESSING'],
        note: `Paid by the payout worker, reference ${reference}`,
        set: () => ({ paidAt: now, paidBy: 'system', paymentReference: reference }),
        session,
      });
      await this.refreshBatch(item.batchId, session);
    });
  }

  private async finishFailed(item: ItemDoc, message: string, gaveUp: boolean, now: Date): Promise<void> {
    await this.transactions.run(async (session) => {
      const next = new Date(now.getTime() + (PAYOUT_RETRY_AFTER_MINUTES[Math.min(item.attempts, PAYOUT_RETRY_AFTER_MINUTES.length) - 1] ?? 60) * 60_000);
      const res = await this.items.updateOne(
        { _id: item._id, status: 'SENDING' },
        gaveUp
          ? { $set: { status: 'FAILED', lastError: message, nextAttemptAt: null, claimedAt: null } }
          : { $set: { status: 'PENDING', lastError: message, nextAttemptAt: next, claimedAt: null } },
        { session },
      );
      if (res.modifiedCount !== 1) return;
      if (gaveUp) {
        await this.core.move({
          actor: null,
          id: item.settlementId.toHexString(),
          to: 'FAILED',
          action: 'settlement.marked-paid',
          allowFrom: ['PROCESSING'],
          note: `Payout failed after ${item.attempts} tries: ${message}`,
          session,
        });
      }
      await this.refreshBatch(item.batchId, session);
    });
  }

  // ===== the bank file for manual payment =====

  /** The CSV the finance team uploads to the bank. Holds account numbers, so it is permissioned and audited. */
  async payoutFile(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    filter: { cycle?: string | undefined },
  ): Promise<{ fileName: string; body: Buffer; rows: number; skipped: Array<{ settlementNo: string; reason: string }> }> {
    const where: Record<string, unknown> = { status: 'APPROVED', mode: 'MANUAL', netPaise: { $gt: 0 } };
    if (filter.cycle) where.cycleKey = filter.cycle;
    const rows = await this.settlements.find(where).sort({ settlementNo: 1 }).lean<SettlementDoc[]>().exec();
    const table: string[][] = [];
    const skipped: Array<{ settlementNo: string; reason: string }> = [];
    for (const row of rows) {
      const operator = await this.operatorBank(row.operatorId);
      const bank = operator?.bank;
      if (!bank || bank.status !== 'VERIFIED') {
        skipped.push({ settlementNo: row.settlementNo, reason: 'Bank account is not verified' });
        continue;
      }
      table.push(
        [
          row.settlementNo,
          row.operatorName,
          bank.holderName,
          bank.bankName ?? '',
          bank.ifsc,
          this.encryption.decrypt(bank.accountNumberEncrypted),
          (row.netPaise / 100).toFixed(2),
          `Abra Travels settlement ${row.settlementNo} ${row.cycleKey}`,
        ].map(cellText),
      );
    }
    const body = Buffer.from(
      CSV_BOM +
        csvOf(['Settlement', 'Operator', 'Account holder', 'Bank', 'IFSC', 'Account number', 'Amount (Rs)', 'Narration'], table),
      'utf8',
    );
    await this.changes.run<{ _id: Types.ObjectId }>({
      actor,
      client,
      action: 'payout-file.downloaded',
      entityType: 'payout_file',
      before: {},
      apply: () => Promise.resolve({ _id: new Types.ObjectId() }),
      describe: () => ({ cycle: filter.cycle ?? 'all', rows: table.length, skipped: skipped.length, totalPaise: rows.filter((r) => !skipped.some((s) => s.settlementNo === r.settlementNo)).reduce((s, r) => s + r.netPaise, 0) }),
    });
    return { fileName: `payout-file-${filter.cycle ?? 'all'}.csv`, body, rows: table.length, skipped };
  }
}
