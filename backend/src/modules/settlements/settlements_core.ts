import { Schema, type Types } from 'mongoose';

/*
 * Money out (Phase 6): the stored documents. Contract C11: this module owns settlements,
 * adjustments, holds and payouts. It only READS bookings, payments, refunds and trips.
 * All money is whole paise. The rule that turns lines into totals is in settlement_maths.ts (C24).
 */

export const SETTLEMENT_MODEL = 'Settlement';
export const SETTLEMENT_LINE_MODEL = 'SettlementLine';
export const SETTLEMENT_ADJUSTMENT_MODEL = 'SettlementAdjustment';
export const PAYOUT_BATCH_MODEL = 'PayoutBatch';
export const PAYOUT_ITEM_MODEL = 'PayoutItem';

/**
 * DRAFT       generated, can still be refreshed, adjusted or held
 * APPROVED    totals frozen; payable
 * ON_HOLD     stopped by admin with a reason (and proof); remembers where it came from
 * PROCESSING  in a payout batch; the worker is sending it (or it waits while transfers are off)
 * PAID        money has left (reference set). Final.
 * FAILED      the transfer gave up after its tries; admin can retry (back to APPROVED)
 * CARRIED     net below the minimum payout (or not above zero): rolled into the operator's next settlement. Final.
 */
export const SETTLEMENT_STATUSES = [
  'DRAFT',
  'APPROVED',
  'ON_HOLD',
  'PROCESSING',
  'PAID',
  'FAILED',
  'CARRIED',
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

/** Which moves are allowed. Everything not listed is refused with INVALID_STATE_TRANSITION. */
export const SETTLEMENT_TRANSITIONS: Readonly<Record<SettlementStatus, readonly SettlementStatus[]>> = {
  DRAFT: ['APPROVED', 'CARRIED', 'ON_HOLD'],
  APPROVED: ['ON_HOLD', 'PROCESSING', 'PAID'],
  ON_HOLD: ['DRAFT', 'APPROVED'],
  PROCESSING: ['PAID', 'FAILED', 'APPROVED'],
  FAILED: ['APPROVED', 'PAID', 'ON_HOLD'],
  PAID: [],
  CARRIED: [],
};

export const SETTLEMENT_STATUS_LABELS: Readonly<Record<SettlementStatus, string>> = {
  DRAFT: 'drafted',
  APPROVED: 'approved',
  ON_HOLD: 'put on hold',
  PROCESSING: 'being paid',
  PAID: 'paid',
  FAILED: 'payment failed',
  CARRIED: 'carried to the next cycle',
};

/** Booking statuses that had a successful payment (a booking still waiting, failed or expired never did). */
export const SETTLED_BOOKING_STATUSES = [
  'CONFIRMED',
  'COMPLETED',
  'PARTIALLY_CANCELLED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

export const SETTLEMENT_MODES = ['AUTO_SPLIT', 'MANUAL'] as const;
export type SettlementMode = (typeof SETTLEMENT_MODES)[number];

export interface SettlementHold {
  reason: string;
  at: Date;
  by: Types.ObjectId;
  proofFileIds: Types.ObjectId[];
}

export interface SettlementQuery {
  queryId: string;
  text: string;
  by: Types.ObjectId;
  byName: string;
  at: Date;
  reply?: string;
  repliedAt?: Date;
  repliedBy?: Types.ObjectId;
}

export interface SettlementHistoryEntry {
  at: Date;
  status: SettlementStatus;
  /** A user id, or 'system' for the payout worker. */
  by: string;
  note?: string;
}

export interface SettlementRow {
  /** ST-6001: what staff and operators read out. */
  settlementNo: string;
  seq: number;
  operatorId: Types.ObjectId;
  operatorName: string;
  /** `YYYY-MM-DD..YYYY-MM-DD`; one settlement per operator per cycle. */
  cycleKey: string;
  cycleFrom: string;
  cycleTo: string;
  mode: SettlementMode;
  status: SettlementStatus;
  /** Where an ON_HOLD settlement returns to. */
  statusBeforeHold?: SettlementStatus | null;

  // The totals (C24): net = gross - commission - refunds + adjustments + carriedForward
  grossPaise: number;
  commissionPaise: number;
  commissionGrossPaise: number;
  commissionReversedPaise: number;
  refundsPaise: number;
  adjustmentsPaise: number;
  carriedForwardPaise: number;
  netPaise: number;
  /** For the GST statement only. GST and fee are Abra's, never part of net. */
  gstCollectedPaise: number;
  gstOnCommissionPaise: number;
  convenienceFeePaise: number;

  /** The settings this settlement was worked out with (a later change never alters it). */
  rules: {
    holdDays: number;
    minPayoutPaise: number;
    gstPct: number;
    gstPctIsFallback: boolean;
    couponFunding: string;
  };
  lineCount: number;
  bookingCount: number;
  refundCount: number;

  hold?: SettlementHold | null;
  queries: SettlementQuery[];
  /** The operator's own remark (client portal "Save changes"). Never touches the totals. */
  operatorNote?: string;
  history: SettlementHistoryEntry[];

  approvedAt?: Date;
  approvedBy?: Types.ObjectId;
  paidAt?: Date;
  paidBy?: string;
  paymentReference?: string;
  payoutBatchId?: Types.ObjectId | null;
  /** Set when a later settlement took this CARRIED one in. */
  absorbedIntoId?: Types.ObjectId | null;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const holdSchema = new Schema<SettlementHold>(
  {
    reason: { type: String, required: true },
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, required: true },
    proofFileIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

const querySchema = new Schema<SettlementQuery>(
  {
    queryId: { type: String, required: true },
    text: { type: String, required: true, maxlength: 1000 },
    by: { type: Schema.Types.ObjectId, required: true },
    byName: { type: String, required: true },
    at: { type: Date, required: true },
    reply: { type: String, maxlength: 1000 },
    repliedAt: { type: Date },
    repliedBy: { type: Schema.Types.ObjectId },
  },
  { _id: false },
);

const historySchema = new Schema<SettlementHistoryEntry>(
  {
    at: { type: Date, required: true },
    status: { type: String, enum: SETTLEMENT_STATUSES, required: true },
    by: { type: String, required: true },
    note: { type: String },
  },
  { _id: false },
);

const money = { type: Number, required: true, default: 0 };

/** `settlements`: one per operator per cycle (unique operatorId + cycleKey). */
export const settlementSchema = new Schema<SettlementRow>(
  {
    settlementNo: { type: String, required: true },
    seq: { type: Number, required: true },
    operatorId: { type: Schema.Types.ObjectId, required: true },
    operatorName: { type: String, required: true },
    cycleKey: { type: String, required: true },
    cycleFrom: { type: String, required: true },
    cycleTo: { type: String, required: true },
    mode: { type: String, enum: SETTLEMENT_MODES, required: true },
    status: { type: String, enum: SETTLEMENT_STATUSES, required: true, default: 'DRAFT' },
    statusBeforeHold: { type: String, enum: [...SETTLEMENT_STATUSES, null], default: null },
    grossPaise: money,
    commissionPaise: money,
    commissionGrossPaise: money,
    commissionReversedPaise: money,
    refundsPaise: money,
    adjustmentsPaise: money,
    carriedForwardPaise: money,
    netPaise: money,
    gstCollectedPaise: money,
    gstOnCommissionPaise: money,
    convenienceFeePaise: money,
    rules: {
      type: new Schema(
        {
          holdDays: { type: Number, required: true },
          minPayoutPaise: { type: Number, required: true },
          gstPct: { type: Number, required: true },
          gstPctIsFallback: { type: Boolean, required: true },
          couponFunding: { type: String, required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    lineCount: money,
    bookingCount: money,
    refundCount: money,
    hold: { type: holdSchema, default: null },
    queries: { type: [querySchema], default: [] },
    operatorNote: { type: String, maxlength: 1000 },
    history: { type: [historySchema], default: [] },
    approvedAt: { type: Date },
    approvedBy: { type: Schema.Types.ObjectId },
    paidAt: { type: Date },
    paidBy: { type: String },
    paymentReference: { type: String },
    payoutBatchId: { type: Schema.Types.ObjectId, default: null },
    absorbedIntoId: { type: Schema.Types.ObjectId, default: null },
    createdBy: { type: Schema.Types.ObjectId },
  },
  { collection: 'settlements', timestamps: true, versionKey: false },
);
// The idempotency of generation: one settlement per operator per cycle
settlementSchema.index({ operatorId: 1, cycleKey: 1 }, { unique: true });
settlementSchema.index({ settlementNo: 1 }, { unique: true });
settlementSchema.index({ status: 1, createdAt: -1 });
settlementSchema.index({ operatorId: 1, createdAt: -1 });

export const LINE_KINDS = ['BOOKING', 'REFUND'] as const;
export type LineKind = (typeof LINE_KINDS)[number];

/**
 * `settlement_lines`: what a settlement is made of. A BOOKING line is claimed once ever (unique
 * bookingId), a REFUND line once ever (unique refundId): this is what stops anything being
 * paid twice, whichever way generation is run or repeated.
 */
export interface SettlementLineRow {
  settlementId: Types.ObjectId;
  operatorId: Types.ObjectId;
  kind: LineKind;
  bookingId: Types.ObjectId;
  refundId?: Types.ObjectId;
  tripId: Types.ObjectId;
  pnr: string;
  routeText: string;
  /** The payments the line is worked from. */
  paymentsPaise: number;
  /** BOOKING: the operator-side gross. */
  grossPaise: number;
  /** BOOKING: the commission of the booking. REFUND: minus the commission given back. */
  commissionPaise: number;
  /** REFUND: the fare the operator refunded. */
  refundPaise: number;
  /** What the operator gets from this line: gross - commission - refund. */
  operatorGetsPaise: number;
  gstCollectedPaise: number;
  convenienceFeePaise: number;
  gstOnCommissionPaise: number;
  refundNo?: string;
  createdAt?: Date;
}

export const settlementLineSchema = new Schema<SettlementLineRow>(
  {
    settlementId: { type: Schema.Types.ObjectId, required: true },
    operatorId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: LINE_KINDS, required: true },
    bookingId: { type: Schema.Types.ObjectId, required: true },
    refundId: { type: Schema.Types.ObjectId },
    tripId: { type: Schema.Types.ObjectId, required: true },
    pnr: { type: String, required: true },
    routeText: { type: String, default: '' },
    paymentsPaise: money,
    grossPaise: money,
    commissionPaise: money,
    refundPaise: money,
    operatorGetsPaise: money,
    gstCollectedPaise: money,
    convenienceFeePaise: money,
    gstOnCommissionPaise: money,
    refundNo: { type: String },
  },
  { collection: 'settlement_lines', timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
settlementLineSchema.index(
  { bookingId: 1 },
  { unique: true, partialFilterExpression: { kind: 'BOOKING' } },
);
settlementLineSchema.index(
  { refundId: 1 },
  { unique: true, partialFilterExpression: { kind: 'REFUND' } },
);
settlementLineSchema.index({ settlementId: 1, kind: 1 });
settlementLineSchema.index({ bookingId: 1, kind: 1 });

export interface SettlementAdjustmentRow {
  operatorId: Types.ObjectId;
  /** Signed paise: plus pays the operator more, minus less. */
  amountPaise: number;
  reason: string;
  /** PENDING until a settlement takes it. */
  status: 'PENDING' | 'APPLIED';
  settlementId?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  createdAt?: Date;
}

export const settlementAdjustmentSchema = new Schema<SettlementAdjustmentRow>(
  {
    operatorId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true },
    reason: { type: String, required: true, maxlength: 500 },
    status: { type: String, enum: ['PENDING', 'APPLIED'], required: true, default: 'PENDING' },
    settlementId: { type: Schema.Types.ObjectId, default: null },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'settlement_adjustments', timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
settlementAdjustmentSchema.index({ operatorId: 1, status: 1 });
settlementAdjustmentSchema.index({ settlementId: 1 });

// ----- payouts -----

export const PAYOUT_ITEM_STATUSES = ['PENDING', 'SENDING', 'PAID', 'FAILED', 'CANCELLED'] as const;
export type PayoutItemStatus = (typeof PAYOUT_ITEM_STATUSES)[number];

export interface PayoutBatchRow {
  batchNo: string;
  seq: number;
  /** Every settlement in a batch is sent through the payout gateway when transfers are on. */
  itemCount: number;
  totalPaise: number;
  /** QUEUED (nothing sent yet) | SENDING | COMPLETED | PARTIAL | CANCELLED */
  status: 'QUEUED' | 'SENDING' | 'COMPLETED' | 'PARTIAL' | 'CANCELLED';
  createdBy: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const payoutBatchSchema = new Schema<PayoutBatchRow>(
  {
    batchNo: { type: String, required: true },
    seq: { type: Number, required: true },
    itemCount: { type: Number, required: true },
    totalPaise: { type: Number, required: true },
    status: {
      type: String,
      enum: ['QUEUED', 'SENDING', 'COMPLETED', 'PARTIAL', 'CANCELLED'],
      required: true,
      default: 'QUEUED',
    },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'payout_batches', timestamps: true, versionKey: false },
);
payoutBatchSchema.index({ batchNo: 1 }, { unique: true });

export interface PayoutItemRow {
  batchId: Types.ObjectId;
  settlementId: Types.ObjectId;
  settlementNo: string;
  operatorId: Types.ObjectId;
  amountPaise: number;
  /** Sent to the gateway with every try; the gateway must treat a repeat as the same transfer. */
  idempotencyKey: string;
  status: PayoutItemStatus;
  attempts: number;
  nextAttemptAt?: Date | null;
  claimedAt?: Date | null;
  reference?: string;
  lastError?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export const payoutItemSchema = new Schema<PayoutItemRow>(
  {
    batchId: { type: Schema.Types.ObjectId, required: true },
    settlementId: { type: Schema.Types.ObjectId, required: true },
    settlementNo: { type: String, required: true },
    operatorId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    idempotencyKey: { type: String, required: true },
    status: { type: String, enum: PAYOUT_ITEM_STATUSES, required: true, default: 'PENDING' },
    attempts: { type: Number, required: true, default: 0 },
    nextAttemptAt: { type: Date, default: null },
    claimedAt: { type: Date, default: null },
    reference: { type: String },
    lastError: { type: String },
  },
  { collection: 'payout_items', timestamps: true, versionKey: false },
);
// A settlement can have only ONE live payout item: it can never be sent twice at the same time
payoutItemSchema.index(
  { settlementId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['PENDING', 'SENDING', 'PAID'] } } },
);
payoutItemSchema.index({ idempotencyKey: 1 });
payoutItemSchema.index({ status: 1, nextAttemptAt: 1 });
payoutItemSchema.index({ batchId: 1 });
