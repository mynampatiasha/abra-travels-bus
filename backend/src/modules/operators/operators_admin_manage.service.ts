import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type ClientSession, type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequestContextService } from '../../common/request-context/request-context.service';
import {
  type DomainEventHandler,
  DomainEventHandlerRegistry,
} from '../../events/domain-event-handler.registry';
import { type DomainEventMessage } from '../../events/domain-event.types';
import { OutboxService } from '../../events/outbox.service';
import {
  NotificationDispatcher,
  type Recipient,
} from '../notifications/services/notification-dispatcher.service';
import { MessageSenderService } from '../messages/messages_admin_manage.service';
import { RoleRepository } from '../rbac/repositories/role.repository';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { UsersService } from '../users/services/users.service';
import { FieldEncryptionService } from '../../common/crypto/field-encryption.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import {
  type AutomaticCheckAvailability,
  BankAccountCheckService,
} from './bank_account_check.service';
import { operatorName } from './operator-name';
import { type AdminOperatorListQueryDto } from './operators_admin_manage';
import {
  type BankStatus,
  OPERATOR_MODEL,
  type Operator,
  type OperatorStatus,
  type PayoutMode,
} from './schemas/operator.schema';

// ===== 1. TYPES =====

/** Trips that still run: a suspension keeps them and their bookings. */
const RUNNING_TRIP_STATUSES = ['SCHEDULED', 'BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];

type StoredOperator = Operator & { _id: Types.ObjectId; deletedAt?: Date | null };

interface OwnerAccount {
  _id: Types.ObjectId;
  name?: string;
  email?: string;
  phone?: string;
}

/** The owner as the Overview tab shows them: the operator's first administrator. */
export interface OperatorOwnerView {
  name: string | null;
  email: string | null;
  phone: string | null;
}

/** One row of the admin Operators list. */
export interface AdminOperatorRow {
  id: string;
  /** The name to show: the display name when set, else the company name (operatorName). */
  name: string;
  companyName: string;
  displayName: string | null;
  status: OperatorStatus;
  /** Status of the company KYC file (DRAFT, SUBMITTED, APPROVED, REJECTED...), null when none. */
  kycStatus: string | null;
  owner: OperatorOwnerView;
  buses: number;
  trips: number;
  joinedAt: string | null;
  /** For the Payout and fees table: how Abra pays it, and the bank (last four digits only). */
  payoutMode: PayoutMode;
  bank: { accountLast4: string; ifsc: string; status: BankStatus } | null;
}

/** The operator detail page (#/operators/:id). */
export interface AdminOperatorDetail extends AdminOperatorRow {
  numbers: {
    buses: number;
    trips: number;
    /** Bookings and sales arrive with the booking journey (Phase 3); 0 until then. */
    bookings: number;
    salesPaise: number;
  };
  /** What a suspension leaves running (shown in the Suspend window). */
  impact: { upcomingTrips: number; confirmedBookings: number };
  suspension: {
    reason: string;
    proofNote: string | null;
    proofFileIds: string[];
    at: string;
    reactivatedAt: string | null;
  } | null;
  /** The Commission and payout tab: how Abra pays this operator and where. */
  payout: {
    mode: PayoutMode;
    /** Never the full account number: the last four digits only. */
    bank: {
      holderName: string;
      accountLast4: string;
      ifsc: string;
      bankName: string | null;
      status: BankStatus;
      method: string | null;
      note: string | null;
      verifiedAt: string | null;
    } | null;
  };
}

/**
 * Everything the Verify bank account window shows: the account as the operator typed it (never
 * the full number), what the IFSC says, the operator's bank proof file, the names to compare,
 * and whether an automatic check (Razorpay penny drop) can run and what it found.
 */
export interface BankCheckView {
  operatorId: string;
  /** operatorName: the display name when set, else the company name. */
  operatorName: string;
  companyName: string;
  ownerName: string | null;
  bank: {
    holderName: string;
    accountLast4: string;
    /** Always masked: only the last four digits. */
    maskedAccountNumber: string;
    ifsc: string;
    /** The first four letters of the IFSC, the bank's code. */
    ifscBankCode: string;
    /** The last six characters of the IFSC, the branch code. */
    ifscBranchCode: string;
    /** The bank name the operator typed, if any (not looked up). */
    bankNameTyped: string | null;
    status: BankStatus;
    note: string | null;
    addedAt: string | null;
  } | null;
  /** No bank and branch lookup is available offline or through the configured gateway. */
  ifscLookup: { available: false };
  /** The operator's BANK_PROOF upload(s), newest first. Empty: nothing to compare with. */
  proofFiles: Array<{ id: string; name: string; mimeType: string; sizeBytes: number }>;
  automaticCheck: AutomaticCheckAvailability & {
    result: {
      status: 'PENDING' | 'ACTIVE' | 'INVALID' | 'FAILED';
      registeredName: string | null;
      checkedAt: string;
    } | null;
  };
}

// ===== 2. READING =====

/**
 * The admin Operators list and the operator detail page: company, owner, KYC state and the
 * numbers behind the tabs. Suspend, reactivate and "Message owner" change or announce, each
 * audited, with the owner told through the notification service.
 */
@Injectable()
export class OperatorsAdminService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly changes: AuditedChangeRunner,
    private readonly outbox: OutboxService,
    private readonly roles: RoleRepository,
    private readonly bankChecks: BankAccountCheckService,
    private readonly encryption: FieldEncryptionService,
    private readonly live: LivePublisher,
  ) {}

  private model<T>(name: string): Model<T> {
    return this.connection.model<T>(name);
  }

  async list(query: AdminOperatorListQueryDto): Promise<PaginatedResult<AdminOperatorRow>> {
    assertStaffRequest();
    const search = query.query ? new RegExp(escapeRegExp(query.query), 'i') : undefined;
    const match = {
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { $or: [{ companyName: search }, { displayName: search }] } : {}),
    };
    const operators = this.model<Operator>(OPERATOR_MODEL);
    const [items, total] = await Promise.all([
      operators
        .find(match)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(query))
        .limit(query.pageSize)
        .lean<StoredOperator[]>()
        .exec(),
      operators.countDocuments(match).exec(),
    ]);
    const rows = await this.rowsOf(items);
    return new PaginatedResult(rows, query.page, query.pageSize, total);
  }

  async detail(id: string): Promise<AdminOperatorDetail> {
    assertStaffRequest();
    const operator = await this.require(id);
    const [row] = await this.rowsOf([operator]);
    const upcomingTrips = await this.model('Trip')
      .countDocuments({
        operatorId: operator._id,
        status: { $in: RUNNING_TRIP_STATUSES },
        departureAt: { $gte: new Date() },
      })
      .exec();
    const suspension = operator.suspension;
    return {
      ...row!,
      numbers: { buses: row!.buses, trips: row!.trips, bookings: 0, salesPaise: 0 },
      impact: { upcomingTrips, confirmedBookings: 0 },
      suspension: suspension
        ? {
            reason: suspension.reason,
            proofNote: suspension.proofNote ?? null,
            proofFileIds: (suspension.proofFileIds ?? []).map((fileId) => fileId.toHexString()),
            at: suspension.at.toISOString(),
            reactivatedAt: suspension.reactivatedAt?.toISOString() ?? null,
          }
        : null,
      payout: {
        mode: operator.payoutMode ?? 'MANUAL',
        bank: operator.bank
          ? {
              holderName: operator.bank.holderName,
              accountLast4: operator.bank.accountLast4,
              ifsc: operator.bank.ifsc,
              bankName: operator.bank.bankName ?? null,
              status: operator.bank.status,
              method: operator.bank.method ?? null,
              note: operator.bank.verificationNote ?? null,
              verifiedAt: operator.bank.verifiedAt?.toISOString() ?? null,
            }
          : null,
      },
    };
  }

  /** Owner, KYC state and counts of a page of operators, with one query per collection. */
  private async rowsOf(operators: readonly StoredOperator[]): Promise<AdminOperatorRow[]> {
    const ids = operators.map((operator) => operator._id);
    if (ids.length === 0) return [];
    const ownerRoles = (await this.roles.findAll())
      .filter((role) => role.key === 'OPERATOR_ADMIN')
      .map((role) => role._id);
    const countBy = async (model: string): Promise<Map<string, number>> => {
      const rows = await this.model(model)
        .aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { operatorId: { $in: ids } } },
          { $group: { _id: '$operatorId', count: { $sum: 1 } } },
        ])
        .exec();
      return new Map(rows.map((row) => [row._id.toHexString(), row.count]));
    };
    const [buses, trips, owners, files] = await Promise.all([
      countBy('Bus'),
      countBy('Trip'),
      this.model<OwnerAccount & { operatorId: Types.ObjectId }>('User')
        .find({ operatorId: { $in: ids }, roleIds: { $in: ownerRoles } })
        .sort({ createdAt: 1 })
        .lean<Array<OwnerAccount & { operatorId: Types.ObjectId }>>()
        .exec(),
      this.model<{ operatorId: Types.ObjectId; status: string }>('OnboardingSubmission')
        .find({ operatorId: { $in: ids }, subjectType: 'OPERATOR' })
        .lean<Array<{ operatorId: Types.ObjectId; status: string }>>()
        .exec(),
    ]);
    const ownerOf = new Map<string, OwnerAccount>();
    for (const owner of owners) {
      const key = owner.operatorId.toHexString();
      if (!ownerOf.has(key)) ownerOf.set(key, owner);
    }
    const kycOf = new Map(files.map((file) => [file.operatorId.toHexString(), file.status]));
    return operators.map((operator) => {
      const key = operator._id.toHexString();
      const owner = ownerOf.get(key);
      return {
        id: key,
        name: operatorName(operator),
        companyName: operator.companyName,
        displayName: operator.displayName ?? null,
        status: operator.status,
        kycStatus: kycOf.get(key) ?? null,
        owner: {
          name: owner?.name ?? null,
          email: owner?.email ?? null,
          phone: owner?.phone ?? null,
        },
        buses: buses.get(key) ?? 0,
        trips: trips.get(key) ?? 0,
        joinedAt: operator.createdAt?.toISOString() ?? null,
        payoutMode: operator.payoutMode ?? 'MANUAL',
        bank: operator.bank
          ? {
              accountLast4: operator.bank.accountLast4,
              ifsc: operator.bank.ifsc,
              status: operator.bank.status,
            }
          : null,
      };
    });
  }

  // ===== 3. CHANGES =====

  /**
   * Suspends an active operator: its trips leave customer search at once (the search reads the
   * status), trips already sold keep running. The reason is shown to the owner; the proof note is
   * kept for Abra staff. Audited; the owner is told.
   */
  async suspend(
    actor: AuthenticatedUserActor,
    id: string,
    input: {
      reason: string;
      proofNote?: string | undefined;
      proofFileIds?: string[] | undefined;
    },
    client: ClientRequestInfo,
  ): Promise<AdminOperatorDetail> {
    assertStaff(actor);
    const before = await this.require(id);
    if (before.status !== 'ACTIVE') {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'Only an active operator can be suspended.',
      );
    }
    await this.changeStatus(actor, client, before, {
      action: 'operator.suspended',
      reason: input.reason,
      status: 'SUSPENDED',
      set: {
        suspension: {
          reason: input.reason,
          ...(input.proofNote ? { proofNote: input.proofNote } : {}),
          // Stored as given; the files service checks and links them once proof uploads exist
          ...(input.proofFileIds?.length
            ? { proofFileIds: input.proofFileIds.map((fileId) => new Types.ObjectId(fileId)) }
            : {}),
          at: new Date(),
          by: new Types.ObjectId(actor.userId),
        },
      },
      event: { type: 'operator.suspended', payload: { reason: input.reason } },
    });
    return this.detail(id);
  }

  /** Lets a suspended operator sell again. Audited; the owner is told. */
  async reactivate(
    actor: AuthenticatedUserActor,
    id: string,
    note: string | undefined,
    client: ClientRequestInfo,
  ): Promise<AdminOperatorDetail> {
    assertStaff(actor);
    const before = await this.require(id);
    if (before.status !== 'SUSPENDED') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'This operator is not suspended.');
    }
    await this.changeStatus(actor, client, before, {
      action: 'operator.reactivated',
      reason: note,
      status: 'ACTIVE',
      set: {
        'suspension.reactivatedAt': new Date(),
        'suspension.reactivatedBy': new Types.ObjectId(actor.userId),
      },
      event: { type: 'operator.reactivated', payload: {} },
    });
    return this.detail(id);
  }

  /**
   * "Message owner": the owner gets it in the portal (notification) and by email and WhatsApp
   * through the notification service. The text is kept in the audit trail.
   */
  async messageOwner(
    actor: AuthenticatedUserActor,
    id: string,
    message: string,
    client: ClientRequestInfo,
  ): Promise<{ sent: true }> {
    assertStaff(actor);
    const operator = await this.require(id);
    await this.changes.run<StoredOperator>({
      actor,
      client,
      action: 'operator.messaged',
      entityType: 'operator',
      before: {},
      operatorIdOf: (record) => record._id,
      apply: async (session) => {
        await this.outbox.record(eventOf('operator.messaged', operator, { message }), session);
        return operator;
      },
      describe: () => ({ message }),
    });
    return { sent: true };
  }

  /**
   * Chooses how Abra pays the operator. AUTO_SPLIT needs a verified bank account; settlements
   * already drafted keep the mode they were drafted with. Audited.
   */
  async setPayoutMode(
    actor: AuthenticatedUserActor,
    id: string,
    mode: PayoutMode,
    client: ClientRequestInfo,
  ): Promise<AdminOperatorDetail> {
    assertStaff(actor);
    const before = await this.require(id);
    const current = before.payoutMode ?? 'MANUAL';
    if (current === mode) return this.detail(id);
    if (mode === 'AUTO_SPLIT' && before.bank?.status !== 'VERIFIED') {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'The bank account must be verified before payouts can be automatic.',
      );
    }
    // Automatic payouts go through Razorpay Route, which Payout and fees switches on or off
    if (mode === 'AUTO_SPLIT') {
      const settings = await this.connection
        .collection('payout_settings')
        .findOne({ key: 'platform' }, { projection: { razorpayRoute: 1 } });
      if (settings?.razorpayRoute !== true) {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          'Razorpay Route is switched off in Payout and fees, so payouts cannot be automatic.',
        );
      }
    }
    await this.changes.run<StoredOperator>({
      actor,
      client,
      action: 'operator.payout-mode-changed',
      entityType: 'operator',
      before: { payoutMode: current },
      operatorIdOf: (record) => record._id,
      apply: async (session) => {
        const saved = await this.model<Operator>(OPERATOR_MODEL)
          .findOneAndUpdate(
            {
              _id: before._id,
              ...(mode === 'AUTO_SPLIT' ? { 'bank.status': 'VERIFIED' } : {}),
            },
            { $set: { payoutMode: mode } },
            { returnDocument: 'after', session },
          )
          .lean<StoredOperator>()
          .exec();
        if (!saved) throw changedMeanwhile();
        return saved;
      },
      describe: (record) => ({ payoutMode: record.payoutMode }),
    });
    this.publishBank(before._id, 'operator.payout-mode-changed', {
      payoutMode: mode,
      bankStatus: before.bank?.status ?? null,
    });
    return this.detail(id);
  }

  // ----- the bank account check -----

  /** What the Verify bank account window shows (see BankCheckView). Never the full number. */
  async bankCheck(id: string): Promise<BankCheckView> {
    assertStaffRequest();
    const operator = await this.require(id);
    const [row] = await this.rowsOf([operator]);
    const bank = operator.bank;
    const availability = await this.bankChecks.availability();
    const check = bank?.gatewayCheck;
    return {
      operatorId: operator._id.toHexString(),
      operatorName: operatorName(operator),
      companyName: operator.companyName,
      ownerName: row?.owner.name ?? operator.contact?.ownerName ?? null,
      bank: bank
        ? {
            holderName: bank.holderName,
            accountLast4: bank.accountLast4,
            maskedAccountNumber: `XXXX XXXX ${bank.accountLast4}`,
            ifsc: bank.ifsc,
            ifscBankCode: bank.ifsc.slice(0, 4),
            ifscBranchCode: bank.ifsc.slice(5),
            bankNameTyped: bank.bankName ?? null,
            status: bank.status,
            note: bank.verificationNote ?? null,
            addedAt: bank.addedAt?.toISOString() ?? null,
          }
        : null,
      ifscLookup: { available: false },
      proofFiles: await this.bankProofFiles(operator._id),
      automaticCheck: {
        ...availability,
        result: check
          ? {
              status: check.status,
              registeredName: check.registeredName ?? null,
              checkedAt: check.checkedAt.toISOString(),
            }
          : null,
      },
    };
  }

  /** The files of the operator's BANK_PROOF document in its company KYC, newest first. */
  private async bankProofFiles(operatorId: Types.ObjectId): Promise<BankCheckView['proofFiles']> {
    const submissions = await this.model<{
      documents?: Array<{ documentTypeKey?: string; fileIds?: Types.ObjectId[] }>;
    }>('OnboardingSubmission')
      .find({ operatorId, subjectType: 'OPERATOR' })
      .sort({ updatedAt: -1 })
      .lean<
        Array<{ documents?: Array<{ documentTypeKey?: string; fileIds?: Types.ObjectId[] }> }>
      >()
      .exec();
    const fileIds = submissions.flatMap((submission) =>
      (submission.documents ?? [])
        .filter((document) => document.documentTypeKey === 'BANK_PROOF')
        .flatMap((document) => document.fileIds ?? []),
    );
    if (fileIds.length === 0) return [];
    const files = await this.model<{
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      operatorId: Types.ObjectId;
    }>('StoredFile')
      .find({ _id: { $in: fileIds }, operatorId })
      .sort({ createdAt: -1 })
      .lean<
        Array<{ _id: Types.ObjectId; originalName: string; mimeType: string; sizeBytes: number }>
      >()
      .exec();
    return files.map((file) => ({
      id: file._id.toHexString(),
      name: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
    }));
  }

  /**
   * Runs (or, while it is still running, asks again about) Razorpay's automatic check of the
   * account: a Re 1 penny drop that says whether the account is active and the name the bank has.
   * Only with PAYMENT_GATEWAY=razorpay and its settings; otherwise refused, never pretended.
   * Audited; the full account number goes to Razorpay only.
   */
  async checkBankAutomatically(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<BankCheckView> {
    assertStaff(actor);
    const before = await this.require(id);
    const bank = before.bank;
    if (!bank) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This operator has not added a bank account.',
      );
    }
    if (bank.status === 'VERIFIED') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'This bank account is already verified.');
    }
    // Refused before anything else (the account number is not even decrypted) when no
    // automatic check can run: nothing is pretended
    const automatic = await this.bankChecks.availability();
    if (!automatic.available) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        automatic.reason === 'DEVELOPMENT_GATEWAY'
          ? 'No automatic check: this server uses the development payment gateway. Check the bank proof by hand.'
          : 'The automatic check is not available: Razorpay is not set up for it (Settings, Integrations, Razorpay).',
      );
    }
    const previous = bank.gatewayCheck;
    const result =
      previous?.status === 'PENDING'
        ? await this.bankChecks.refresh(previous.validationId)
        : await this.bankChecks.start({
            holderName: bank.holderName,
            accountNumber: this.encryption.decrypt(bank.accountNumberEncrypted),
            ifsc: bank.ifsc,
            contactName: operatorName(before),
            operatorId: before._id.toHexString(),
          });
    await this.changes.run<StoredOperator>({
      actor,
      client,
      action: 'operator.bank-checked',
      entityType: 'operator',
      before: { gatewayCheck: previous?.status ?? null },
      operatorIdOf: (record) => record._id,
      apply: async (session) => {
        const saved = await this.model<Operator>(OPERATOR_MODEL)
          .findOneAndUpdate(
            // The same account as when the check started (a new account clears the check)
            { _id: before._id, 'bank.accountNumberEncrypted': bank.accountNumberEncrypted },
            { $set: { 'bank.gatewayCheck': result } },
            { returnDocument: 'after', session },
          )
          .lean<StoredOperator>()
          .exec();
        if (!saved) throw changedMeanwhile();
        return saved;
      },
      describe: (record) => ({
        gatewayCheck: record.bank?.gatewayCheck?.status ?? null,
        registeredName: record.bank?.gatewayCheck?.registeredName ?? null,
      }),
    });
    this.publishBank(before._id, 'operator.bank-checked', { bankStatus: bank.status });
    return this.bankCheck(id);
  }

  /**
   * Records the result of checking the operator's bank account. VERIFIED needs: the operator's
   * bank proof file, the person's confirmation that they checked the proof and the details
   * match, a note, and (when Razorpay is set up for it) Razorpay's automatic check saying the
   * account is active. FAILED needs a reason, which the owner reads in the portal. A pass lets
   * payouts be automatic; a fail returns an automatic operator to manual payouts. Audited (who
   * and when), and both screens are told at once.
   */
  async verifyBank(
    actor: AuthenticatedUserActor,
    id: string,
    input: { outcome: 'VERIFIED' | 'FAILED'; note: string; proofChecked?: boolean },
    client: ClientRequestInfo,
  ): Promise<AdminOperatorDetail> {
    assertStaff(actor);
    const before = await this.require(id);
    if (!before.bank) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This operator has not added a bank account.',
      );
    }
    if (before.bank.status === 'VERIFIED') {
      throw new ApiException('INVALID_STATE_TRANSITION', 'This bank account is already verified.');
    }
    const failed = input.outcome === 'FAILED';
    let proofFileId: Types.ObjectId | undefined;
    let method: 'MANUAL' | 'PENNY_DROP' = 'MANUAL';
    if (!failed) {
      if (input.proofChecked !== true) {
        throw new ApiException(
          'VALIDATION_FAILED',
          'Confirm that you checked the bank proof and that the details match.',
        );
      }
      const proofs = await this.bankProofFiles(before._id);
      if (proofs.length === 0) {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          'The operator has not uploaded a bank proof (cancelled cheque or bank statement). Ask for it first.',
        );
      }
      proofFileId = new Types.ObjectId(proofs[0]!.id);
      const automatic = await this.bankChecks.availability();
      if (automatic.available) {
        const check = before.bank.gatewayCheck;
        if (check?.status !== 'ACTIVE') {
          throw new ApiException(
            'INVALID_STATE_TRANSITION',
            check?.status === 'PENDING'
              ? 'The automatic check is still running. Check again in a moment.'
              : check
                ? 'The automatic check did not confirm this account, so it cannot be verified.'
                : 'Run the automatic check first: it confirms the account with the bank.',
          );
        }
        method = 'PENNY_DROP';
      }
    }
    const previous = before.bank.status;
    const droppedToManual = failed && before.payoutMode === 'AUTO_SPLIT';
    await this.changes.run<StoredOperator>({
      actor,
      client,
      action: failed ? 'operator.bank-failed' : 'operator.bank-verified',
      entityType: 'operator',
      before: { bankStatus: previous, payoutMode: before.payoutMode ?? 'MANUAL' },
      reason: input.note,
      operatorIdOf: (record) => record._id,
      apply: async (session) => {
        const saved = await this.model<Operator>(OPERATOR_MODEL)
          .findOneAndUpdate(
            { _id: before._id, 'bank.status': previous },
            {
              $set: {
                'bank.status': input.outcome,
                'bank.method': method,
                'bank.verificationNote': input.note,
                'bank.verifiedAt': new Date(),
                'bank.verifiedBy': new Types.ObjectId(actor.userId),
                ...(proofFileId ? { 'bank.proofFileId': proofFileId } : {}),
                ...(droppedToManual ? { payoutMode: 'MANUAL' } : {}),
              },
            },
            { returnDocument: 'after', session },
          )
          .lean<StoredOperator>()
          .exec();
        if (!saved) throw changedMeanwhile();
        await this.outbox.record(
          eventOf(
            failed ? 'operator.bank-failed' : 'operator.bank-verified',
            saved,
            failed ? { reason: input.note } : {},
          ),
          session,
        );
        return saved;
      },
      describe: (record) => ({
        bankStatus: record.bank?.status,
        payoutMode: record.payoutMode,
        method: record.bank?.method,
        proofFileId: record.bank?.proofFileId?.toHexString() ?? null,
      }),
    });
    this.publishBank(before._id, failed ? 'operator.bank-failed' : 'operator.bank-verified', {
      bankStatus: input.outcome,
      payoutMode: droppedToManual ? 'MANUAL' : (before.payoutMode ?? 'MANUAL'),
    });
    return this.detail(id);
  }

  /**
   * Tells the admin portal and the operator's own portal at once that the bank account or its
   * status changed, so the Payout and fees page, the operator page and the Company profile update
   * without a reload. Only ids and states: the apps fetch the rest with their own permissions.
   */
  private publishBank(
    operatorId: Types.ObjectId,
    type: string,
    data: Record<string, unknown>,
  ): void {
    const payload = { operatorId: operatorId.toHexString(), ...data };
    this.live.toStaff(type, payload);
    this.live.toOperator(operatorId.toHexString(), type, payload);
  }

  private async changeStatus(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    before: StoredOperator,
    change: {
      action: 'operator.suspended' | 'operator.reactivated';
      reason: string | undefined;
      status: OperatorStatus;
      set: Record<string, unknown>;
      event: {
        type: 'operator.suspended' | 'operator.reactivated';
        payload: Record<string, unknown>;
      };
    },
  ): Promise<StoredOperator> {
    return this.changes.run<StoredOperator>({
      actor,
      client,
      action: change.action,
      entityType: 'operator',
      before: { status: before.status },
      reason: change.reason,
      operatorIdOf: (record) => record._id,
      apply: async (session: ClientSession) => {
        const saved = await this.model<Operator>(OPERATOR_MODEL)
          .findOneAndUpdate(
            { _id: before._id, status: before.status },
            { $set: { status: change.status, ...change.set } },
            { returnDocument: 'after', session },
          )
          .lean<StoredOperator>()
          .exec();
        if (!saved) {
          throw new ApiException(
            'INVALID_STATE_TRANSITION',
            'Someone changed this operator a moment ago. Reload the page.',
          );
        }
        await this.outbox.record(eventOf(change.event.type, saved, change.event.payload), session);
        return saved;
      },
      describe: (record) => ({ status: record.status }),
    });
  }

  private async require(id: string): Promise<StoredOperator> {
    const found = Types.ObjectId.isValid(id)
      ? await this.model<Operator>(OPERATOR_MODEL).findById(id).lean<StoredOperator>().exec()
      : null;
    if (!found) throw new ApiException('RESOURCE_NOT_FOUND', 'Operator not found');
    return found;
  }
}

/**
 * The admin list and detail show every operator, so only Abra staff may read them (operator
 * staff also hold operators.read, for their own company).
 */
function assertStaffRequest(): void {
  const actor = RequestContextService.actor();
  if (actor?.actorType !== 'USER' || (actor as AuthenticatedUserActor).userType !== 'STAFF') {
    throw new ApiException('PERMISSION_DENIED', 'Only Abra staff can see this list.');
  }
}

function assertStaff(actor: AuthenticatedUserActor): void {
  if (actor.userType !== 'STAFF') {
    throw new ApiException('PERMISSION_DENIED', 'Only Abra staff can do this.');
  }
}

function changedMeanwhile(): ApiException {
  return new ApiException(
    'INVALID_STATE_TRANSITION',
    'Someone changed this operator a moment ago. Reload the page.',
  );
}

function eventOf(
  type:
    | 'operator.suspended'
    | 'operator.reactivated'
    | 'operator.messaged'
    | 'operator.bank-verified'
    | 'operator.bank-failed',
  operator: StoredOperator,
  payload: Record<string, unknown>,
): { type: string; aggregateType: string; aggregateId: string; payload: Record<string, unknown> } {
  return {
    type,
    aggregateType: 'operator',
    aggregateId: operator._id.toHexString(),
    payload: {
      operatorId: operator._id.toHexString(),
      companyName: operatorName(operator),
      ...payload,
    },
  };
}

// ===== 4. TELLING THE OWNER =====

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The words the owner reads for an operator event. */
export function operatorNotice(
  event: DomainEventMessage,
): { title: string; body: string } | undefined {
  const payload = event.payload;
  switch (event.type) {
    case 'operator.suspended':
      return {
        title: 'Your company is suspended',
        body: `New sales are stopped. Trips already sold still run. Reason: ${text(payload.reason)}`.trim(),
      };
    case 'operator.reactivated':
      return {
        title: 'Your company is active again',
        body: `${text(payload.companyName)} can sell seats again.`,
      };
    case 'operator.messaged':
      return { title: 'Message from Abra Travels', body: text(payload.message) };
    case 'operator.bank-verified':
      return {
        title: 'Your bank account is verified',
        body: 'Abra can now pay out to this account.',
      };
    case 'operator.bank-failed':
      return {
        title: 'Your bank account could not be verified',
        body: `Please check the details and add the account again. Reason: ${text(payload.reason)}`.trim(),
      };
    default:
      return undefined;
  }
}

/** Sends operator events to the operator's administrators. Runs in the worker. */
@Injectable()
export class OperatorNotificationHandler implements DomainEventHandler, OnModuleInit {
  readonly name = 'operator-notifications';
  readonly eventTypes = [
    'operator.suspended',
    'operator.reactivated',
    'operator.messaged',
    'operator.bank-verified',
    'operator.bank-failed',
  ];
  private readonly logger = new Logger(OperatorNotificationHandler.name);

  constructor(
    private readonly registry: DomainEventHandlerRegistry,
    private readonly dispatcher: NotificationDispatcher,
    private readonly messages: MessageSenderService,
    private readonly roles: RoleRepository,
    private readonly users: UsersService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async handle(event: DomainEventMessage): Promise<void> {
    const notice = operatorNotice(event);
    if (!notice) return;
    const owners = await this.users.findActiveByRoleIds(
      (await this.roles.findAll())
        .filter((role) => role.key === 'OPERATOR_ADMIN')
        .map((role) => role._id),
      { operatorId: new Types.ObjectId(text(event.payload.operatorId)) },
    );
    if (owners.length === 0) {
      this.logger.warn({ eventId: event.eventId }, 'Operator has no administrator to tell');
      return;
    }
    let failed = 0;
    for (const owner of owners) {
      // In the portal only (record, live and push): no email or phone here, so the dispatcher
      // skips those; email and WhatsApp go through the message log below, which can be resent
      const inApp: Recipient = { userId: owner._id };
      const ok = await this.dispatcher.deliver(inApp, {
        eventId: event.eventId,
        type: event.type,
        title: notice.title,
        body: notice.body,
        data: { operatorId: text(event.payload.operatorId), route: '/dashboard' },
      });
      if (!ok) failed += 1;
      for (const [channel, address] of [
        ['WHATSAPP', owner.phone],
        ['EMAIL', owner.email],
      ] as const) {
        if (!address) continue;
        const sent = await this.messages.send({
          channel,
          kind: 'GENERAL',
          userId: owner._id,
          recipientName: owner.name ?? 'Owner',
          address,
          subject: notice.title,
          body: notice.body,
          eventId: event.eventId,
        });
        if (sent.status === 'FAILED') failed += 1;
      }
    }
    if (failed > 0) throw new Error(`${failed} recipient(s) had a channel that failed; will retry`);
  }
}
