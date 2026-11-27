import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { ProofFilesService } from '../files/files_core.service';
import { PaymentsCustomerService } from '../payments/payments_customer.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  type CancelResultView,
  MAX_REFUND_ATTEMPTS,
  REFUND_MODEL,
  RETRY_AFTER_MINUTES,
  type RefundBearer,
  type RefundDoc,
  type RefundRow,
  type RefundStatus,
  type RefundView,
  RefundsCoreService,
  refundView,
} from './refunds_customer.service';
import { operatorName } from '../operators/operator-name';

/*
 * The admin Refunds page (plan D.19): number cards, the list with Search, Status and Paid by,
 * approve one or many, reject with a reason and proof, retry a failed one, mark a manual refund
 * paid, export. The admin "Cancel and refund" on a booking (D.17) lives here too. The refund
 * worker (workers/refund.worker.ts) calls sendDue, settleSent and cancelTripBookings.
 */

export interface RefundListQuery {
  search?: string | undefined;
  status?: RefundStatus | undefined;
  bearer?: RefundBearer | undefined;
  page: number;
  pageSize: number;
}

export interface AdminRefundRow extends RefundView {
  customerName: string;
  customerPhone: string;
  operatorName: string;
  route: string;
  proofCount: number;
  attempts: number;
  lastError: string | null;
}

export interface RefundSummary {
  waiting: number;
  processing: number;
  completed: number;
  failed: number;
}

const OPEN_PAYMENT_STATUS = 'SUCCESS';

@Injectable()
export class RefundsAdminService {
  private readonly logger = new Logger(RefundsAdminService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(REFUND_MODEL) private readonly refunds: Model<RefundRow>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    private readonly core: RefundsCoreService,
    private readonly payments: PaymentsCustomerService,
    private readonly changes: AuditedChangeRunner,
    private readonly transactions: TransactionRunner,
    private readonly proofFiles: ProofFilesService,
  ) {}

  // ----- list -----

  private where(query: Omit<RefundListQuery, 'page' | 'pageSize'>): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (query.status) where.status = query.status;
    if (query.bearer) where.bearer = query.bearer;
    if (query.search) {
      const like = new RegExp(escapeRegExp(query.search), 'i');
      where.$or = [{ refundNo: like }, { pnr: like }, { reason: like }];
    }
    return where;
  }

  async summary(): Promise<RefundSummary> {
    const groups = await this.refunds.aggregate<{ _id: RefundStatus; count: number }>([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const count = (status: RefundStatus) => groups.find((g) => g._id === status)?.count ?? 0;
    return {
      waiting: count('INITIATED'),
      processing: count('PROCESSING'),
      completed: count('COMPLETED'),
      failed: count('FAILED'),
    };
  }

  async list(query: RefundListQuery): Promise<PaginatedResult<AdminRefundRow>> {
    const where = this.where(query);
    const [total, rows] = await Promise.all([
      this.refunds.countDocuments(where),
      this.refunds
        .find(where)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(query))
        .limit(query.pageSize)
        .lean<RefundDoc[]>()
        .exec(),
    ]);
    return new PaginatedResult(await this.rowsOf(rows), query.page, query.pageSize, total);
  }

  /** Every row for the export, with the same filters as the list. */
  async rows(
    query: Omit<RefundListQuery, 'page' | 'pageSize'>,
  ): Promise<PaginatedResult<AdminRefundRow>> {
    const rows = await this.refunds
      .find(this.where(query))
      .sort({ createdAt: -1, _id: -1 })
      .limit(20_000)
      .lean<RefundDoc[]>()
      .exec();
    return new PaginatedResult(await this.rowsOf(rows), 1, rows.length, rows.length);
  }

  async get(id: string): Promise<AdminRefundRow & { proofs: Array<{ id: string; name: string }> }> {
    const row = await this.find(id);
    const [view] = await this.rowsOf([row]);
    const files = await this.connection
      .collection<{ _id: Types.ObjectId; originalName: string }>('proof_files')
      .find({ subjectId: row._id })
      .toArray();
    return {
      ...(view as AdminRefundRow),
      proofs: files.map((f) => ({ id: f._id.toHexString(), name: f.originalName })),
    };
  }

  private async rowsOf(rows: RefundDoc[]): Promise<AdminRefundRow[]> {
    const customerIds = [...new Set(rows.map((r) => r.customerId.toHexString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const operatorIds = [
      ...new Set(rows.flatMap((r) => (r.operatorId ? [r.operatorId.toHexString()] : []))),
    ].map((id) => new Types.ObjectId(id));
    const tripIds = [...new Set(rows.map((r) => r.tripId.toHexString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const [users, operators, trips, proofs] = await Promise.all([
      this.connection
        .collection<{ _id: Types.ObjectId; name?: string; phone?: string }>('users')
        .find({ _id: { $in: customerIds } })
        .toArray(),
      this.connection
        .collection<{ _id: Types.ObjectId; displayName?: string; companyName?: string }>(
          'operators',
        )
        .find({ _id: { $in: operatorIds } })
        .toArray(),
      this.connection
        .collection<{
          _id: Types.ObjectId;
          originCityId?: Types.ObjectId;
          destinationCityId?: Types.ObjectId;
        }>('trips')
        .find({ _id: { $in: tripIds } })
        .toArray(),
      this.connection
        .collection<{ subjectId: Types.ObjectId }>('proof_files')
        .aggregate<{ _id: Types.ObjectId; n: number }>([
          { $match: { subjectId: { $in: rows.map((r) => r._id) } } },
          { $group: { _id: '$subjectId', n: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const cityIds = trips
      .flatMap((t) => [t.originCityId, t.destinationCityId])
      .filter((id): id is Types.ObjectId => !!id);
    const cities = await this.connection
      .collection<{ _id: Types.ObjectId; name: string }>('cities')
      .find({ _id: { $in: cityIds } })
      .toArray();
    const city = (id?: Types.ObjectId) => cities.find((c) => id && c._id.equals(id))?.name ?? '';
    return rows.map((row) => {
      const user = users.find((u) => u._id.equals(row.customerId));
      const operator = operators.find((o) => row.operatorId && o._id.equals(row.operatorId));
      const trip = trips.find((t) => t._id.equals(row.tripId));
      return {
        ...refundView(row),
        customerName: user?.name ?? '',
        customerPhone: user?.phone ?? '',
        operatorName: operator ? operatorName(operator) : '',
        route: trip
          ? [city(trip.originCityId), city(trip.destinationCityId)].filter(Boolean).join(' to ')
          : '',
        proofCount: proofs.find((p) => p._id.equals(row._id))?.n ?? 0,
        attempts: row.attempts ?? 0,
        lastError: row.lastError ?? null,
      };
    });
  }

  private async find(id: string): Promise<RefundDoc> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Refund not found.');
    const row = await this.refunds.findById(id).lean<RefundDoc>().exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Refund not found.');
    return row;
  }

  // ----- actions -----

  /** One status change of one refund: audited, the booking follows, the customer is told. */
  private async move(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    action: 'refund.approved' | 'refund.rejected' | 'refund.retried' | 'refund.marked-paid',
    allowed: (row: RefundDoc) => boolean,
    refusal: string,
    set: (row: RefundDoc) => Record<string, unknown>,
    extra?: { reason?: string; proofFileIds?: string[] },
  ): Promise<RefundView> {
    const before = await this.find(id);
    if (!allowed(before)) throw new ApiException('INVALID_STATE_TRANSITION', refusal);
    const saved = await this.changes.run<RefundDoc>({
      actor,
      client,
      action,
      entityType: 'refund',
      before: { status: before.status, amountPaise: before.amountPaise },
      reason: extra?.reason,
      apply: async (session) => {
        const result = await this.refunds.updateOne(
          { _id: before._id, status: before.status, updatedAt: before.updatedAt },
          { $set: set(before) },
          { session },
        );
        if (result.modifiedCount !== 1)
          throw new ApiException(
            'INVALID_STATE_TRANSITION',
            'This refund was just changed. Please open it again.',
          );
        if (extra?.proofFileIds && extra.proofFileIds.length > 0) {
          await this.proofFiles.attach(
            extra.proofFileIds,
            {
              type: 'refund-reject',
              id: before._id,
              ...(before.operatorId ? { operatorId: before.operatorId } : {}),
            },
            session,
          );
        }
        await this.core.settleBooking(before.bookingId, session);
        await this.core.recordRefundEvent(before._id, session);
        const after = await this.refunds
          .findById(before._id, null, { session })
          .lean<RefundDoc>()
          .exec();
        if (!after) throw new Error('Refund disappeared');
        return after;
      },
      describe: (record) => ({
        status: record.status,
        reference: record.reference ?? null,
        rejected: !!record.rejected,
      }),
      operatorIdOf: (record) => record.operatorId,
    });
    return refundView(saved);
  }

  /** INITIATED to PROCESSING: the worker sends it to the gateway now. */
  approve(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
  ): Promise<RefundView> {
    return this.move(
      actor,
      client,
      id,
      'refund.approved',
      (r) => r.status === 'INITIATED',
      'Only a refund waiting for approval can be approved.',
      () => ({
        status: 'PROCESSING',
        approvedAt: new Date(),
        approvedBy: new Types.ObjectId(actor.userId),
        processingAt: new Date(),
        nextAttemptAt: new Date(),
        attempts: 0,
      }),
    );
  }

  /** Approves every selected refund that is still waiting; the others are skipped and counted. */
  async bulkApprove(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    ids: string[],
  ): Promise<{ approved: number; skipped: number }> {
    let approved = 0;
    for (const id of [...new Set(ids)]) {
      try {
        await this.approve(actor, client, id);
        approved++;
      } catch (error) {
        if (!(error instanceof ApiException)) throw error;
      }
    }
    return { approved, skipped: new Set(ids).size - approved };
  }

  /** INITIATED or FAILED to FAILED, marked rejected: no money goes back. The customer reads the reason. */
  reject(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    input: { reason: string; proofFileIds: string[] },
  ): Promise<RefundView> {
    if (input.proofFileIds.length === 0)
      throw new ApiException('VALIDATION_FAILED', 'Attach a proof for the rejection.');
    return this.move(
      actor,
      client,
      id,
      'refund.rejected',
      (r) =>
        (r.status === 'INITIATED' || r.status === 'FAILED') && !r.rejected && !r.gatewayRefundId,
      'Only a refund that has not been sent can be rejected.',
      () => ({
        status: 'FAILED',
        failedAt: new Date(),
        nextAttemptAt: null,
        rejected: {
          reason: input.reason.trim(),
          at: new Date(),
          by: new Types.ObjectId(actor.userId),
        },
      }),
      { reason: input.reason, proofFileIds: input.proofFileIds },
    );
  }

  /** A refund that failed at the gateway goes back to PROCESSING and is tried again at once. */
  retry(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string): Promise<RefundView> {
    return this.move(
      actor,
      client,
      id,
      'refund.retried',
      (r) => r.status === 'FAILED' && !r.rejected,
      'Only a failed refund can be retried.',
      () => ({
        status: 'PROCESSING',
        processingAt: new Date(),
        nextAttemptAt: new Date(),
        attempts: 0,
        lastError: '',
      }),
    );
  }

  /** For a refund paid outside the gateway (bank transfer): the reference is required. */
  markPaid(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    reference: string,
  ): Promise<RefundView> {
    return this.move(
      actor,
      client,
      id,
      'refund.marked-paid',
      (r) =>
        ['INITIATED', 'PROCESSING', 'FAILED'].includes(r.status) &&
        !r.rejected &&
        !r.gatewayRefundId,
      'This refund was already sent through the gateway or is closed.',
      () => ({
        status: 'COMPLETED',
        completedAt: new Date(),
        reference: reference.trim(),
        paidManually: true,
        nextAttemptAt: null,
      }),
    );
  }

  /** Admin "Cancel and refund" on a booking: refund percent override (default: the slab), reason, proof. */
  cancelBooking(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    bookingId: string,
    input: {
      reason: string;
      refundPercent?: number | undefined;
      seatIds?: string[] | undefined;
      proofFileIds?: string[] | undefined;
    },
  ): Promise<CancelResultView> {
    return this.core.cancel(actor, client, bookingId, { ...input, cancelledBy: 'ADMIN' });
  }

  // ----- the worker -----

  /** Sends approved refunds to the gateway. A failure waits and tries again; after the last try it shows as Failed. */
  async sendDue(now = new Date()): Promise<{ sent: number; failed: number }> {
    const due = await this.refunds
      .find({
        status: 'PROCESSING',
        gatewayRefundId: { $exists: false },
        paidManually: { $ne: true },
        nextAttemptAt: { $lte: now },
      })
      .limit(50)
      .lean<RefundDoc[]>()
      .exec();
    let sent = 0;
    let failed = 0;
    for (const refund of due) {
      // Claim it, so two workers never send the same refund
      const claimed = await this.refunds.updateOne(
        { _id: refund._id, status: 'PROCESSING', nextAttemptAt: refund.nextAttemptAt },
        { $set: { nextAttemptAt: new Date(now.getTime() + 10 * 60_000) } },
      );
      if (claimed.modifiedCount !== 1) continue;
      try {
        const paymentId = refund.paymentId ?? (await this.paymentOf(refund.bookingId));
        if (!paymentId) throw new Error('No paid payment for this booking');
        await this.payments.refund(
          paymentId,
          refund.amountPaise,
          `refund:${refund._id.toHexString()}`,
        );
        const payment = await this.connection
          .collection<{
            refunds?: Array<{ gatewayRefundId: string; reason: string; status: string }>;
          }>('payments')
          .findOne({ _id: paymentId });
        const line = (payment?.refunds ?? []).find(
          (r) => r.reason === `refund:${refund._id.toHexString()}`,
        );
        await this.transactions.run(async (session) => {
          await this.refunds.updateOne(
            { _id: refund._id },
            {
              $set: {
                paymentId,
                ...(line ? { gatewayRefundId: line.gatewayRefundId } : {}),
                attempts: (refund.attempts ?? 0) + 1,
                nextAttemptAt: null,
                lastError: '',
                ...(line?.status === 'COMPLETED'
                  ? {
                      status: 'COMPLETED',
                      completedAt: new Date(),
                      reference: line.gatewayRefundId,
                    }
                  : {}),
              },
            },
            { session },
          );
          if (line?.status === 'COMPLETED') {
            await this.core.settleBooking(refund.bookingId, session);
            await this.core.recordRefundEvent(refund._id, session);
          }
        });
        sent++;
      } catch (error) {
        const attempts = (refund.attempts ?? 0) + 1;
        const message = (error instanceof Error ? error.message : 'unknown').slice(0, 200);
        const giveUp = attempts >= MAX_REFUND_ATTEMPTS;
        await this.transactions.run(async (session) => {
          await this.refunds.updateOne(
            { _id: refund._id },
            {
              $set: {
                attempts,
                lastError: message,
                ...(giveUp
                  ? { status: 'FAILED', failedAt: new Date(), nextAttemptAt: null }
                  : {
                      nextAttemptAt: new Date(
                        now.getTime() + (RETRY_AFTER_MINUTES[attempts - 1] ?? 60) * 60_000,
                      ),
                    }),
              },
            },
            { session },
          );
          if (giveUp) await this.core.recordRefundEvent(refund._id, session);
        });
        this.logger.warn(
          { refundId: refund._id.toHexString(), attempts, message },
          giveUp ? 'Refund failed for good' : 'Refund will be tried again',
        );
        if (giveUp) failed++;
      }
    }
    return { sent, failed };
  }

  /** Refunds sent but still pending at the gateway: COMPLETED once the gateway's webhook marked the payment line done. */
  async settleSent(): Promise<{ completed: number }> {
    const waiting = await this.refunds
      .find({ status: 'PROCESSING', gatewayRefundId: { $exists: true } })
      .limit(200)
      .lean<RefundDoc[]>()
      .exec();
    let completed = 0;
    for (const refund of waiting) {
      const payment = await this.connection
        .collection<{ refunds?: Array<{ gatewayRefundId: string; status: string }> }>('payments')
        .findOne({ 'refunds.gatewayRefundId': refund.gatewayRefundId });
      const line = (payment?.refunds ?? []).find(
        (r) => r.gatewayRefundId === refund.gatewayRefundId,
      );
      if (line?.status !== 'COMPLETED') continue;
      await this.transactions.run(async (session) => {
        const done = await this.refunds.updateOne(
          { _id: refund._id, status: 'PROCESSING' },
          {
            $set: {
              status: 'COMPLETED',
              completedAt: new Date(),
              reference: refund.gatewayRefundId,
            },
          },
          { session },
        );
        if (done.modifiedCount === 1) {
          await this.core.settleBooking(refund.bookingId, session);
          await this.core.recordRefundEvent(refund._id, session);
          completed++;
        }
      });
    }
    return { completed };
  }

  /** Bookings of trips the operator or admin cancelled get every seat cancelled with a full refund (incl. GST and fee). */
  async cancelTripBookings(): Promise<{ bookings: number }> {
    const trips = await this.connection
      .collection<{ _id: Types.ObjectId }>('trips')
      .find({ status: 'CANCELLED' }, { projection: { _id: 1 } })
      .toArray();
    if (trips.length === 0) return { bookings: 0 };
    const live = await this.bookings
      .find({
        tripId: { $in: trips.map((t) => t._id) },
        status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
      })
      .limit(100)
      .lean<Array<BookingRow & { _id: Types.ObjectId }>>()
      .exec();
    let done = 0;
    for (const booking of live) {
      try {
        await this.core.cancel(
          null,
          { ip: 'worker', userAgent: 'refund-worker' },
          booking._id.toHexString(),
          {
            reason: 'Trip cancelled by the operator',
            cancelledBy: 'TRIP_CANCELLED',
          },
        );
        done++;
      } catch (error) {
        this.logger.warn(
          {
            bookingId: booking._id.toHexString(),
            message: error instanceof Error ? error.message : 'unknown',
          },
          'Trip booking not cancelled yet',
        );
      }
    }
    return { bookings: done };
  }

  private async paymentOf(bookingId: Types.ObjectId): Promise<Types.ObjectId | undefined> {
    const payment = await this.connection
      .collection<{ _id: Types.ObjectId }>('payments')
      .findOne({ bookingId, status: OPEN_PAYMENT_STATUS });
    return payment?._id;
  }
}
