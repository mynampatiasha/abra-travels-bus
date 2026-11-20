import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type ClientSession, type Connection, Types } from 'mongoose';
import { FieldEncryptionService } from '../../common/crypto/field-encryption.service';
import { ApiException } from '../../common/errors/api-exception';

/*
 * Partner API keys (database-architecture.md section 7, api-architecture.md "Partner API").
 *
 * A key is a pair: a public key id (`abk_` + 24 hex, sent in X-Abra-Key) and a secret
 * (`abs_` + 43 characters, never sent). Every request is signed with HMAC-SHA256 of the secret, so
 * the server must be able to read the secret: it is stored encrypted (AES-256-GCM with
 * FIELD_ENCRYPTION_KEY) and shown to the admin once, when the key is made or rotated.
 */

export const API_SCOPES = [
  'trip:read',
  'booking:create',
  'booking:read',
  'booking:cancel',
  'refund:read',
  'webhook:manage',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const API_CLIENT_STATUSES = ['ACTIVE', 'ROTATED', 'REVOKED'] as const;
export type ApiClientStatus = (typeof API_CLIENT_STATUSES)[number];

/** A rotated key keeps working this long, so the partner can switch without downtime. */
export const ROTATION_GRACE_HOURS = 24;
/** A signed request older (or newer) than this is refused (api-architecture.md: 5 minutes). */
export const SIGNATURE_MAX_SKEW_SECONDS = 300;
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 120;

export interface ApiClientRow {
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  name: string;
  keyId: string;
  secretEncrypted: string;
  /** The last 4 characters of the secret, so a person can tell keys apart. */
  secretHint: string;
  scopes: ApiScope[];
  rateLimitPerMinute: number;
  status: ApiClientStatus;
  /** For a ROTATED key: it still works until then. */
  graceUntil?: Date | null;
  rotatedFromId?: Types.ObjectId;
  lastUsedAt?: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiClientView {
  id: string;
  partnerId: string;
  name: string;
  keyId: string;
  secretHint: string;
  scopes: ApiScope[];
  rateLimitPerMinute: number;
  status: ApiClientStatus;
  graceUntil: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

/** Returned once: the secret is never shown again. */
export interface IssuedApiKey extends ApiClientView {
  secret: string;
}

/** What a verified request carries to the partner endpoints. */
export interface PartnerClientContext {
  apiClientId: Types.ObjectId;
  partnerId: Types.ObjectId;
  keyId: string;
  scopes: readonly ApiScope[];
  rateLimitPerMinute: number;
}

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * The text that is signed: timestamp, nonce, method, path with query, and the SHA-256 of the exact
 * body bytes, one per line. The partner computes the same and sends
 * `X-Abra-Signature: sha256=<hex HMAC-SHA256(secret, text)>`. The nonce (X-Abra-Nonce, 16 to 64
 * letters, digits, - or _) is new for every request, so a captured request cannot be sent again.
 */
export function signingText(
  timestamp: string,
  nonce: string,
  method: string,
  pathWithQuery: string,
  body: Buffer | string,
): string {
  return [timestamp, nonce, method.toUpperCase(), pathWithQuery, sha256Hex(body)].join('\n');
}

export function signRequest(
  secret: string,
  timestamp: string,
  nonce: string,
  method: string,
  pathWithQuery: string,
  body: Buffer | string,
): string {
  return `sha256=${createHmac('sha256', secret)
    .update(signingText(timestamp, nonce, method, pathWithQuery, body))
    .digest('hex')}`;
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function viewOfApiClient(row: ApiClientRow): ApiClientView {
  return {
    id: row._id.toHexString(),
    partnerId: row.partnerId.toHexString(),
    name: row.name,
    keyId: row.keyId,
    secretHint: row.secretHint,
    scopes: row.scopes,
    rateLimitPerMinute: row.rateLimitPerMinute,
    status: row.status,
    graceUntil: row.graceUntil ? row.graceUntil.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ApiClientsCoreService implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly encryption: FieldEncryptionService,
  ) {}

  private clients() {
    return this.connection.collection<ApiClientRow>('api_clients');
  }

  private nonces() {
    return this.connection.collection<{ _id: string; at: Date }>('api_request_nonces');
  }

  async onModuleInit(): Promise<void> {
    await this.clients().createIndex({ keyId: 1 }, { unique: true });
    await this.clients().createIndex({ partnerId: 1, status: 1 });
    // A signature is accepted once; it is kept a little longer than the allowed clock difference
    await this.nonces().createIndex(
      { at: 1 },
      { expireAfterSeconds: SIGNATURE_MAX_SKEW_SECONDS * 2 + 60 },
    );
  }

  async listForPartner(partnerId: Types.ObjectId): Promise<ApiClientView[]> {
    const rows = await this.clients().find({ partnerId }).sort({ createdAt: -1 }).toArray();
    return rows.map(viewOfApiClient);
  }

  async byId(id: string): Promise<ApiClientRow> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'API key not found.');
    const row = await this.clients().findOne({ _id: new Types.ObjectId(id) });
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'API key not found.');
    return row;
  }

  private newPair(): { keyId: string; secret: string } {
    return {
      keyId: `abk_${randomBytes(12).toString('hex')}`,
      secret: `abs_${randomBytes(32).toString('base64url')}`,
    };
  }

  async issue(
    input: {
      partnerId: Types.ObjectId;
      name: string;
      scopes: ApiScope[];
      rateLimitPerMinute?: number | undefined;
      createdBy: Types.ObjectId;
      rotatedFromId?: Types.ObjectId;
    },
    session?: ClientSession,
  ): Promise<IssuedApiKey> {
    const scopes = [...new Set(input.scopes)].filter((scope) =>
      (API_SCOPES as readonly string[]).includes(scope),
    );
    if (scopes.length === 0)
      throw new ApiException('VALIDATION_FAILED', 'Choose at least one scope.');
    const { keyId, secret } = this.newPair();
    const now = new Date();
    const row: ApiClientRow = {
      _id: new Types.ObjectId(),
      partnerId: input.partnerId,
      name: input.name.trim(),
      keyId,
      secretEncrypted: this.encryption.encrypt(secret),
      secretHint: secret.slice(-4),
      scopes,
      rateLimitPerMinute: input.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT_PER_MINUTE,
      status: 'ACTIVE',
      graceUntil: null,
      ...(input.rotatedFromId ? { rotatedFromId: input.rotatedFromId } : {}),
      lastUsedAt: null,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    await this.clients().insertOne(row, session ? { session } : {});
    return { ...viewOfApiClient(row), secret };
  }

  /** A new secret with the same name and scopes; the old key keeps working for 24 hours. */
  async rotate(
    old: ApiClientRow,
    by: Types.ObjectId,
    session: ClientSession,
  ): Promise<IssuedApiKey> {
    if (old.status !== 'ACTIVE')
      throw new ApiException('INVALID_STATE_TRANSITION', 'Only an active key can be rotated.');
    const graceUntil = new Date(Date.now() + ROTATION_GRACE_HOURS * 3_600_000);
    const moved = await this.clients().updateOne(
      { _id: old._id, status: 'ACTIVE' },
      { $set: { status: 'ROTATED', graceUntil, updatedAt: new Date() } },
      { session },
    );
    if (moved.modifiedCount !== 1)
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This key was just changed. Open it again.',
      );
    return this.issue(
      {
        partnerId: old.partnerId,
        name: old.name,
        scopes: old.scopes,
        rateLimitPerMinute: old.rateLimitPerMinute,
        createdBy: by,
        rotatedFromId: old._id,
      },
      session,
    );
  }

  async revoke(row: ApiClientRow, session: ClientSession): Promise<ApiClientRow> {
    if (row.status === 'REVOKED') return row;
    await this.clients().updateOne(
      { _id: row._id },
      { $set: { status: 'REVOKED', graceUntil: null, updatedAt: new Date() } },
      { session },
    );
    return { ...row, status: 'REVOKED', graceUntil: null };
  }

  /**
   * Checks a signed request. Every failure answers the same 401 so a caller learns nothing about
   * which part was wrong; a replayed signature, a stale timestamp, a revoked or expired key and a
   * suspended partner are all refused.
   */
  async verify(input: {
    keyId: string | undefined;
    timestamp: string | undefined;
    nonce: string | undefined;
    signature: string | undefined;
    method: string;
    pathWithQuery: string;
    body: Buffer | string;
    now?: Date;
  }): Promise<PartnerClientContext> {
    const refuse = (): never => {
      throw new ApiException('UNAUTHENTICATED', 'The request signature is missing or not valid.');
    };
    const now = input.now ?? new Date();
    if (!input.keyId || !input.timestamp || !input.signature || !input.nonce) return refuse();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(input.nonce)) return refuse();
    if (!/^\d{9,11}$/.test(input.timestamp)) return refuse();
    if (Math.abs(now.getTime() / 1000 - Number(input.timestamp)) > SIGNATURE_MAX_SKEW_SECONDS)
      return refuse();
    const row = await this.clients().findOne({ keyId: input.keyId });
    if (!row) return refuse();
    const usable =
      row.status === 'ACTIVE' ||
      (row.status === 'ROTATED' && !!row.graceUntil && row.graceUntil > now);
    if (!usable) return refuse();
    let secret: string;
    try {
      secret = this.encryption.decrypt(row.secretEncrypted);
    } catch {
      return refuse();
    }
    const expected = signRequest(
      secret,
      input.timestamp,
      input.nonce,
      input.method,
      input.pathWithQuery,
      input.body,
    );
    if (!sameText(expected, input.signature.trim())) return refuse();
    const partner = await this.connection
      .collection<{ _id: Types.ObjectId; status: string }>('partners')
      .findOne({ _id: row.partnerId }, { projection: { status: 1 } });
    if (!partner || partner.status !== 'ACTIVE') {
      throw new ApiException(
        'PERMISSION_DENIED',
        'This partner account is not active. Contact Abra.',
      );
    }
    // A nonce can be used once per key
    try {
      await this.nonces().insertOne({ _id: sha256Hex(`${row.keyId}:${input.nonce}`), at: now });
    } catch {
      throw new ApiException(
        'UNAUTHENTICATED',
        'This nonce was already used. Send a new X-Abra-Nonce with every request.',
      );
    }
    await this.clients().updateOne({ _id: row._id }, { $set: { lastUsedAt: now } });
    return {
      apiClientId: row._id,
      partnerId: row.partnerId,
      keyId: row.keyId,
      scopes: row.scopes,
      rateLimitPerMinute: row.rateLimitPerMinute,
    };
  }
}
