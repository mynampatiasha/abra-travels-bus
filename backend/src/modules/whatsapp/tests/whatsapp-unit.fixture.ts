import { createHmac } from 'node:crypto';
import { Types } from 'mongoose';
import { type ApiException } from '../../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../../common/request-context/request-actor';
import { bundledLookup } from '../../chatbot/assistant_texts';
import { WhatsAppAssistantService } from '../whatsapp_assistant.service';

/*
 * The assistant on WhatsApp with test doubles: an in-memory store for the processed ids and the
 * conversations, a fake assistant, and a recording message sender in place of the WhatsApp
 * provider (nothing is sent anywhere). Webhook calls are signed exactly as Meta signs them.
 */

export const APP_SECRET = 'test0app0secret0for0unit0tests0x';
export const VERIFY_TOKEN = 'abra_verify_unit';
export const PHONE_NUMBER_ID = '106540352242922';
const CLIENT = { ip: '203.0.113.7' };

export function sign(body: string, secret = APP_SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')}`;
}

export function payload(messages: Array<Record<string, unknown>>, phoneNumberId = PHONE_NUMBER_ID) {
  const first = messages[0]?.from;
  const from = typeof first === 'string' ? first : '919812345678';
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: phoneNumberId },
              contacts: [{ wa_id: from, profile: { name: 'Profile Name' } }],
              messages,
            },
          },
        ],
      },
    ],
  });
}

let sequence = 0;
/** A new Meta message id. */
export function nextId(prefix = 'wamid.unit'): string {
  sequence += 1;
  return `${prefix}.${sequence}`;
}
export function textMessage(text: string, from = '919812345678', at: Date = new Date()) {
  return {
    from,
    id: nextId(),
    timestamp: String(Math.floor(at.getTime() / 1000)),
    type: 'text',
    text: { body: text },
  };
}

interface Row {
  phone: string;
  userId?: Types.ObjectId | null;
  lastInboundAt: Date;
  pendingActionId?: Types.ObjectId | null;
  pendingExpiresAt?: Date | null;
}

const chain = <T>(value: T) => ({ lean: () => ({ exec: () => Promise.resolve(value) }) });

function fakeConversations() {
  const rows = new Map<string, Row>();
  const matches = (row: Row, filter: Record<string, unknown>) =>
    !('pendingActionId' in filter) ||
    (row.pendingActionId?.toHexString() ?? '') ===
      ((filter.pendingActionId as Types.ObjectId | undefined)?.toHexString() ?? '');
  return {
    rows,
    findOneAndUpdate(
      filter: { phone: string } & Record<string, unknown>,
      update: { $set?: Partial<Row>; $max?: { lastInboundAt: Date } },
      options: { upsert?: boolean } = {},
    ) {
      let row = rows.get(filter.phone);
      if (row && !matches(row, filter)) return chain(null);
      if (!row) {
        if (!options.upsert) return chain(null);
        row = { phone: filter.phone, lastInboundAt: update.$max?.lastInboundAt ?? new Date(0) };
        rows.set(filter.phone, row);
      }
      const max = update.$max?.lastInboundAt;
      if (max && max > row.lastInboundAt) row.lastInboundAt = max;
      Object.assign(row, update.$set ?? {});
      return chain({ ...row });
    },
    updateOne(filter: { phone: string }, update: { $set: Partial<Row> }) {
      const row = rows.get(filter.phone);
      if (row) Object.assign(row, update.$set);
      return Promise.resolve({ matchedCount: row ? 1 : 0 });
    },
  };
}

function fakeIds() {
  const seen = new Set<string>();
  return {
    seen,
    create({ messageId }: { messageId: string }) {
      if (seen.has(messageId))
        return Promise.reject(Object.assign(new Error('dup'), { code: 11000 }));
      seen.add(messageId);
      return Promise.resolve({});
    },
  };
}

interface ChatCall {
  actor: AuthenticatedUserActor;
  text: string;
  options: { channel?: string; guestTools?: readonly string[] };
}

export function setup(
  overrides: {
    appSecret?: string | undefined;
    proposals?: number;
    chatError?: ApiException;
    confirmError?: ApiException;
    customer?: Partial<{ phoneVerifiedAt: Date | null; status: string; userType: string }>;
    language?: string;
  } = {},
) {
  const customerId = new Types.ObjectId();
  const customer = {
    _id: customerId,
    name: 'Anna Traveller',
    phone: '+919812345678',
    phoneVerifiedAt: new Date('2026-01-01'),
    userType: 'CUSTOMER',
    status: 'ACTIVE',
    preferredLanguage: overrides.language ?? 'en',
    permissionVersion: 3,
    roleIds: [],
    dataScope: { type: 'OWN_RECORDS', operatorIds: [] },
    ...overrides.customer,
  };
  const chats: ChatCall[] = [];
  const confirms: string[] = [];
  const declines: string[] = [];
  const languages: string[] = [];
  const inbound: Array<Record<string, unknown>> = [];
  const sent: Array<{ body: string; freeText?: boolean; subject: string; eventId?: string }> = [];
  const limits = new Map<string, number>();
  const conversations = fakeConversations();
  const ids = fakeIds();
  let actionCounter = 0;
  const assistant = {
    textsFor: (language: string) => {
      languages.push(language);
      return Promise.resolve(bundledLookup(language));
    },
    chat: (
      actor: AuthenticatedUserActor,
      input: { messages: Array<{ content: string }> },
      options: ChatCall['options'],
    ) => {
      chats.push({ actor, text: input.messages[0]!.content, options });
      if (overrides.chatError) return Promise.reject(overrides.chatError);
      const proposals = Array.from({ length: overrides.proposals ?? 0 }, () => {
        actionCounter += 1;
        return {
          id: new Types.ObjectId().toHexString(),
          description: `Cancel seats ${actionCounter}`,
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        };
      });
      return Promise.resolve({
        reply: proposals.length > 0 ? 'I can do this: cancel seats.' : 'Answer from the tools.',
        turnId: 't',
        toolsUsed: [],
        proposals,
        language: 'en',
      });
    },
    confirm: (_actor: AuthenticatedUserActor, id: string) => {
      confirms.push(id);
      if (overrides.confirmError) return Promise.reject(overrides.confirmError);
      return Promise.resolve({ status: 'DONE', message: 'Seats 1 and 2 are cancelled.' });
    },
    decline: (_actor: AuthenticatedUserActor, id: string) => {
      declines.push(id);
      return Promise.resolve({ status: 'DECLINED' });
    },
  };
  const service = new WhatsAppAssistantService(
    ids as never,
    conversations as never,
    {
      effective: () =>
        Promise.resolve({
          appSecret: 'appSecret' in overrides ? overrides.appSecret : APP_SECRET,
          webhookVerifyToken: VERIFY_TOKEN,
          phoneNumberId: PHONE_NUMBER_ID,
        }),
    } as never,
    assistant as never,
    {
      recordInbound: (row: Record<string, unknown>) => {
        inbound.push(row);
        return Promise.resolve({});
      },
      send: (row: { body: string; freeText?: boolean; subject: string; eventId?: string }) => {
        sent.push(row);
        return Promise.resolve({});
      },
    } as never,
    {
      findByPhone: (phone: string) => Promise.resolve(phone === customer.phone ? customer : null),
    } as never,
    {
      key: (...parts: string[]) => parts.join(':'),
      hit: (key: string, limit: number) => {
        const count = (limits.get(key) ?? 0) + 1;
        limits.set(key, count);
        return Promise.resolve({ allowed: count <= limit, retryAfterSeconds: 60 });
      },
    } as never,
  );
  const postSigned = (body: string, signature: string | undefined) =>
    service.receive(Buffer.from(body), signature, CLIENT);
  const post = (body: string) => postSigned(body, sign(body));
  const say = (text: string, from?: string, at?: Date) =>
    post(payload([textMessage(text, from, at)]));
  return {
    service,
    post,
    postSigned,
    say,
    chats,
    confirms,
    declines,
    inbound,
    sent,
    conversations,
    ids,
    customerId,
    languages,
  };
}

export const lastReply = (sent: Array<{ body: string }>) => sent.at(-1)?.body ?? '';
export const en = bundledLookup('en');
