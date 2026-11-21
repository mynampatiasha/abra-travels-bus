import { type ClientSession, type Connection, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';

/*
 * The partner's prepaid wallet (api-architecture.md, partner payment model). Abra adds money after
 * the partner pays it outside the app (a bank transfer with a reference); a confirmed booking takes
 * its amount out; an approved refund puts it back. The balance lives on the partner row and every
 * change writes one ledger line with the balance after it, inside the caller's transaction, so the
 * balance and the ledger can never disagree.
 *
 * Plain functions on the connection (no Nest module), so payments can use them without a module
 * cycle.
 */

export const WALLET_ENTRY_TYPES = ['CREDIT', 'DEBIT', 'REFUND'] as const;
export type WalletEntryType = (typeof WALLET_ENTRY_TYPES)[number];

export interface WalletEntryRow {
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  type: WalletEntryType;
  amountPaise: number;
  balanceAfterPaise: number;
  bookingId?: Types.ObjectId;
  refundKey?: string;
  reference?: string;
  note?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
}

interface PartnerWalletRow {
  _id: Types.ObjectId;
  status: string;
  walletBalancePaise?: number;
}

function entries(connection: Connection) {
  return connection.collection<WalletEntryRow>('partner_wallet_entries');
}

function partners(connection: Connection) {
  return connection.collection<PartnerWalletRow>('partners');
}

/** Indexes of the ledger: one line per booking debit and per refund, so a retry can never charge or credit twice. */
export async function ensureWalletIndexes(connection: Connection): Promise<void> {
  await entries(connection).createIndex({ partnerId: 1, createdAt: -1 });
  await entries(connection).createIndex(
    { bookingId: 1, type: 1 },
    { unique: true, partialFilterExpression: { type: 'DEBIT' } },
  );
  await entries(connection).createIndex(
    { refundKey: 1 },
    { unique: true, partialFilterExpression: { refundKey: { $type: 'string' } } },
  );
}

async function move(
  connection: Connection,
  session: ClientSession,
  partnerId: Types.ObjectId,
  type: WalletEntryType,
  amountPaise: number,
  extra: Partial<
    Pick<WalletEntryRow, 'bookingId' | 'refundKey' | 'reference' | 'note' | 'createdBy'>
  >,
): Promise<number> {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new ApiException('VALIDATION_FAILED', 'The amount must be more than zero.');
  }
  const change = type === 'DEBIT' ? -amountPaise : amountPaise;
  const updated = await partners(connection).findOneAndUpdate(
    type === 'DEBIT'
      ? { _id: partnerId, walletBalancePaise: { $gte: amountPaise } }
      : { _id: partnerId },
    { $inc: { walletBalancePaise: change }, $set: { updatedAt: new Date() } },
    { session, returnDocument: 'after' },
  );
  if (!updated) {
    if (type === 'DEBIT') {
      const partner = await partners(connection).findOne({ _id: partnerId }, { session });
      throw new ApiException(
        'PAYMENT_AMOUNT_MISMATCH',
        'The partner wallet does not have enough money for this booking.',
        { walletBalancePaise: partner?.walletBalancePaise ?? 0, amountPaise },
      );
    }
    throw new ApiException('RESOURCE_NOT_FOUND', 'Partner not found.');
  }
  const balanceAfterPaise = updated.walletBalancePaise ?? 0;
  await entries(connection).insertOne(
    {
      _id: new Types.ObjectId(),
      partnerId,
      type,
      amountPaise,
      balanceAfterPaise,
      ...extra,
      createdAt: new Date(),
    },
    { session },
  );
  return balanceAfterPaise;
}

/** Money the partner paid Abra (admin, with the bank reference). */
export function creditWallet(
  connection: Connection,
  session: ClientSession,
  input: {
    partnerId: Types.ObjectId;
    amountPaise: number;
    reference: string;
    note?: string;
    createdBy: Types.ObjectId;
  },
): Promise<number> {
  return move(connection, session, input.partnerId, 'CREDIT', input.amountPaise, {
    reference: input.reference,
    ...(input.note ? { note: input.note } : {}),
    createdBy: input.createdBy,
  });
}

/** A booking paid from the wallet. Fails (and the caller's transaction rolls back) when the balance is too low. */
export function debitWallet(
  connection: Connection,
  session: ClientSession,
  input: {
    partnerId: Types.ObjectId;
    amountPaise: number;
    bookingId: Types.ObjectId;
    reference: string;
  },
): Promise<number> {
  return move(connection, session, input.partnerId, 'DEBIT', input.amountPaise, {
    bookingId: input.bookingId,
    reference: input.reference,
  });
}

/** An approved refund of a wallet-paid booking: the money goes back to the wallet at once. */
export function refundToWallet(
  connection: Connection,
  session: ClientSession,
  input: {
    partnerId: Types.ObjectId;
    amountPaise: number;
    bookingId: Types.ObjectId;
    refundKey: string;
  },
): Promise<number> {
  return move(connection, session, input.partnerId, 'REFUND', input.amountPaise, {
    bookingId: input.bookingId,
    refundKey: input.refundKey,
    reference: input.refundKey,
  });
}

/** The gateway name written on payments paid from a partner wallet. */
export const PARTNER_WALLET_GATEWAY = 'PARTNER_WALLET';
