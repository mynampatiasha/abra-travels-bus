import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { type CouponRow, CouponsService, DISCOUNT_TYPES } from './coupons.service';

/*
 * An operator asks for an offer for its own buses (the client portal, Offers, "Request an offer").
 * Abra approves or rejects it. An approved request becomes a coupon that the operator pays for and
 * that works only on that operator's trips (documentation/abra-master-plan.md, Phase 3: "an
 * operator can request one; who funds the discount is stored per offer").
 */

export const OFFER_REQUEST_MODEL = 'OfferRequest';
export const OFFER_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type OfferRequestStatus = (typeof OFFER_REQUEST_STATUSES)[number];

/** An operator cannot pile up requests: Abra reads them one by one. */
export const MAX_PENDING_REQUESTS = 20;

export interface OfferRequestRow {
  operatorId: Types.ObjectId;
  requestedBy: Types.ObjectId;
  code: string;
  title: string;
  description?: string;
  discountType: (typeof DISCOUNT_TYPES)[number];
  /** Percent (1 to 100) or paise. */
  value: number;
  maxDiscountPaise?: number;
  minBookingPaise: number;
  usageLimit: number;
  perCustomerLimit: number;
  newUsersOnly: boolean;
  startsAt: Date;
  endsAt: Date;
  /** Why the operator wants it, for the person who decides. */
  reason?: string;
  status: OfferRequestStatus;
  decisionNote?: string;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  couponId?: Types.ObjectId;
  createdAt?: Date;
}

export const offerRequestSchema = new Schema<OfferRequestRow>(
  {
    operatorId: { type: Schema.Types.ObjectId, required: true },
    requestedBy: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    title: { type: String, required: true },
    description: { type: String },
    discountType: { type: String, enum: DISCOUNT_TYPES, required: true },
    value: { type: Number, required: true },
    maxDiscountPaise: { type: Number },
    minBookingPaise: { type: Number, required: true, default: 0 },
    usageLimit: { type: Number, required: true, default: 0 },
    perCustomerLimit: { type: Number, required: true, default: 1 },
    newUsersOnly: { type: Boolean, required: true, default: false },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    reason: { type: String },
    status: { type: String, enum: OFFER_REQUEST_STATUSES, required: true, default: 'PENDING' },
    decisionNote: { type: String },
    decidedBy: { type: Schema.Types.ObjectId },
    decidedAt: { type: Date },
    couponId: { type: Schema.Types.ObjectId },
  },
  { collection: 'offer_requests', timestamps: true, versionKey: false },
);
offerRequestSchema.index({ operatorId: 1, createdAt: -1 });
offerRequestSchema.index({ status: 1, createdAt: -1 });

export interface OfferRequestInput {
  code: string;
  title: string;
  description?: string | undefined;
  discountType: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise?: number | undefined;
  minBookingPaise: number;
  usageLimit: number;
  perCustomerLimit: number;
  newUsersOnly: boolean;
  startsAt: Date;
  endsAt: Date;
  reason?: string | undefined;
}

export interface OfferRequestView {
  id: string;
  operatorId: string;
  operatorName: string;
  code: string;
  title: string;
  description: string | null;
  discountType: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise: number | null;
  minBookingPaise: number;
  usageLimit: number;
  perCustomerLimit: number;
  newUsersOnly: boolean;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  status: OfferRequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  /** Once approved: the coupon customers use, and how many times it was used. */
  coupon: { id: string; status: string; usedCount: number } | null;
  createdAt: string;
}

type Row = OfferRequestRow & { _id: Types.ObjectId };

@Injectable()
export class OfferRequestsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(OFFER_REQUEST_MODEL) private readonly requests: Model<OfferRequestRow>,
    private readonly coupons: CouponsService,
    private readonly changes: AuditedChangeRunner,
  ) {}

  private operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
    if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
      throw new ApiException('PERMISSION_DENIED', 'Only an operator account can ask for an offer.');
    }
    return new Types.ObjectId(actor.operatorId);
  }

  private async views(rows: Row[]): Promise<OfferRequestView[]> {
    const operatorIds = [...new Set(rows.map((row) => row.operatorId.toHexString()))].map((id) => new Types.ObjectId(id));
    const operators = await this.connection
      .collection<{ _id: Types.ObjectId; companyName?: string; displayName?: string }>('operators')
      .find({ _id: { $in: operatorIds } }, { projection: { companyName: 1, displayName: 1 } })
      .toArray();
    const nameOf = new Map(operators.map((operator) => [operator._id.toHexString(), operator.displayName || operator.companyName || '']));
    const couponIds = rows.flatMap((row) => (row.couponId ? [row.couponId] : []));
    const coupons = couponIds.length
      ? await this.connection
          .collection<Pick<CouponRow, 'status' | 'usedCount'> & { _id: Types.ObjectId }>('coupons')
          .find({ _id: { $in: couponIds } })
          .toArray()
      : [];
    const couponOf = new Map(coupons.map((coupon) => [coupon._id.toHexString(), coupon]));
    return rows.map((row) => {
      const coupon = row.couponId ? couponOf.get(row.couponId.toHexString()) : undefined;
      return {
        id: row._id.toHexString(),
        operatorId: row.operatorId.toHexString(),
        operatorName: nameOf.get(row.operatorId.toHexString()) ?? '',
        code: row.code,
        title: row.title,
        description: row.description ?? null,
        discountType: row.discountType,
        value: row.value,
        maxDiscountPaise: row.maxDiscountPaise ?? null,
        minBookingPaise: row.minBookingPaise,
        usageLimit: row.usageLimit,
        perCustomerLimit: row.perCustomerLimit,
        newUsersOnly: row.newUsersOnly,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        reason: row.reason ?? null,
        status: row.status,
        decisionNote: row.decisionNote ?? null,
        decidedAt: row.decidedAt?.toISOString() ?? null,
        coupon: coupon && row.couponId ? { id: row.couponId.toHexString(), status: coupon.status, usedCount: coupon.usedCount } : null,
        createdAt: (row.createdAt ?? new Date()).toISOString(),
      };
    });
  }

  private check(input: OfferRequestInput): void {
    if (input.discountType === 'PERCENT' && input.value > 100) {
      throw new ApiException('VALIDATION_FAILED', 'A percentage discount cannot be more than 100.');
    }
    if (input.endsAt <= input.startsAt) {
      throw new ApiException('VALIDATION_FAILED', 'The offer must end after it starts.');
    }
    if (input.endsAt <= new Date()) {
      throw new ApiException('VALIDATION_FAILED', 'The end date has passed.');
    }
  }

  // ----- the operator -----

  async listMine(actor: AuthenticatedUserActor): Promise<OfferRequestView[]> {
    const operatorId = this.operatorOf(actor);
    const rows = await this.requests.find({ operatorId }).sort({ createdAt: -1 }).limit(200).lean<Row[]>().exec();
    return this.views(rows);
  }

  async create(actor: AuthenticatedUserActor, client: ClientRequestInfo, input: OfferRequestInput): Promise<OfferRequestView> {
    const operatorId = this.operatorOf(actor);
    this.check(input);
    const code = input.code.trim().toUpperCase();
    if ((await this.coupons.codeExists(code)) || (await this.requests.exists({ code, status: 'PENDING' }))) {
      throw new ApiException('ALREADY_REGISTERED', `The code ${code} is already used.`);
    }
    if ((await this.requests.countDocuments({ operatorId, status: 'PENDING' })) >= MAX_PENDING_REQUESTS) {
      throw new ApiException('VALIDATION_FAILED', 'Too many requests are waiting for Abra. Wait for a decision, or cancel one.');
    }
    const saved = await this.changes.run<Row>({
      actor,
      client,
      action: 'offer.request.created',
      entityType: 'offer-request',
      before: {},
      apply: async (session) => {
        const [created] = await this.requests.create(
          [
            {
              operatorId,
              requestedBy: new Types.ObjectId(actor.userId),
              code,
              title: input.title,
              ...(input.description ? { description: input.description } : {}),
              discountType: input.discountType,
              value: input.value,
              ...(input.maxDiscountPaise ? { maxDiscountPaise: input.maxDiscountPaise } : {}),
              minBookingPaise: input.minBookingPaise,
              usageLimit: input.usageLimit,
              perCustomerLimit: input.perCustomerLimit,
              newUsersOnly: input.newUsersOnly,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              ...(input.reason ? { reason: input.reason } : {}),
              status: 'PENDING',
            },
          ],
          { session },
        );
        if (!created) throw new Error('The request could not be saved');
        return created.toObject() as Row;
      },
      describe: (row) => ({ code: row.code, discountType: row.discountType, value: row.value }),
    });
    return (await this.views([saved]))[0] as OfferRequestView;
  }

  /** The operator takes back a request nobody has decided yet. */
  async cancel(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string): Promise<OfferRequestView> {
    const operatorId = this.operatorOf(actor);
    const row = await this.find(id, operatorId);
    if (row.status !== 'PENDING') throw new ApiException('INVALID_STATE_TRANSITION', 'Only a request that is waiting can be cancelled.');
    return this.decide(actor, client, row, 'CANCELLED', 'offer.request.cancelled');
  }

  // ----- Abra -----

  async list(status?: OfferRequestStatus): Promise<OfferRequestView[]> {
    const rows = await this.requests
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .limit(300)
      .lean<Row[]>()
      .exec();
    return this.views(rows);
  }

  /** Approves: the coupon is made (paid by the operator, only on its trips) and the request points to it. */
  async approve(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string, note?: string): Promise<OfferRequestView> {
    const row = await this.find(id);
    if (row.status !== 'PENDING') throw new ApiException('INVALID_STATE_TRANSITION', 'This request was already decided.');
    this.check({ ...row, startsAt: row.startsAt, endsAt: row.endsAt, description: row.description });
    // Claimed first, so two people approving at once make one coupon
    const claimed = await this.requests.findOneAndUpdate(
      { _id: row._id, status: 'PENDING' },
      { $set: { status: 'APPROVED', decidedBy: new Types.ObjectId(actor.userId), decidedAt: new Date(), ...(note ? { decisionNote: note } : {}) } },
      { new: true },
    );
    if (!claimed) throw new ApiException('INVALID_STATE_TRANSITION', 'This request was already decided.');
    try {
      const coupon = await this.coupons.create(actor, client, {
        code: row.code,
        title: row.title,
        description: row.description,
        discountType: row.discountType,
        value: row.value,
        maxDiscountPaise: row.maxDiscountPaise,
        minBookingPaise: row.minBookingPaise,
        usageLimit: row.usageLimit,
        perCustomerLimit: row.perCustomerLimit,
        fundedBy: 'OPERATOR',
        operatorIds: [row.operatorId.toHexString()],
        newUsersOnly: row.newUsersOnly,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      });
      await this.requests.updateOne({ _id: row._id }, { $set: { couponId: new Types.ObjectId(coupon.id) } });
    } catch (error) {
      // The code was taken in the meantime (or the coupon was refused): the request waits again
      await this.requests.updateOne(
        { _id: row._id },
        { $set: { status: 'PENDING' }, $unset: { decidedBy: '', decidedAt: '', decisionNote: '' } },
      );
      throw error;
    }
    const fresh = await this.find(id);
    await this.changes.run<Row>({
      actor,
      client,
      action: 'offer.request.approved',
      entityType: 'offer-request',
      before: { status: 'PENDING' },
      apply: () => Promise.resolve(fresh),
      describe: (value) => ({ status: value.status, code: value.code }),
    });
    return (await this.views([fresh]))[0] as OfferRequestView;
  }

  async reject(actor: AuthenticatedUserActor, client: ClientRequestInfo, id: string, note: string): Promise<OfferRequestView> {
    const row = await this.find(id);
    if (row.status !== 'PENDING') throw new ApiException('INVALID_STATE_TRANSITION', 'This request was already decided.');
    return this.decide(actor, client, row, 'REJECTED', 'offer.request.rejected', note);
  }

  private async decide(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    row: Row,
    status: 'CANCELLED' | 'REJECTED',
    action: 'offer.request.cancelled' | 'offer.request.rejected',
    note?: string,
  ): Promise<OfferRequestView> {
    const updated = await this.changes.run<Row>({
      actor,
      client,
      action,
      entityType: 'offer-request',
      before: { status: row.status },
      apply: async (session) => {
        const changed = await this.requests
          .findOneAndUpdate(
            { _id: row._id, status: 'PENDING' },
            { $set: { status, decidedBy: new Types.ObjectId(actor.userId), decidedAt: new Date(), ...(note ? { decisionNote: note } : {}) } },
            { new: true, session },
          )
          .lean<Row>()
          .exec();
        if (!changed) throw new ApiException('INVALID_STATE_TRANSITION', 'This request was already decided.');
        return changed;
      },
      describe: (value) => ({ status: value.status, code: value.code }),
    });
    return (await this.views([updated]))[0] as OfferRequestView;
  }

  private async find(id: string, operatorId?: Types.ObjectId): Promise<Row> {
    if (!Types.ObjectId.isValid(id)) throw new ApiException('RESOURCE_NOT_FOUND', 'Request not found.');
    const row = await this.requests
      .findOne({ _id: new Types.ObjectId(id), ...(operatorId ? { operatorId } : {}) })
      .lean<Row>()
      .exec();
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Request not found.');
    return row;
  }
}
