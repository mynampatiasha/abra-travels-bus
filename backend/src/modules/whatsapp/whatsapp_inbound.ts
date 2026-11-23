import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Schema, type Types } from 'mongoose';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { type StoredUser } from '../users/repositories/user.repository';

/*
 * The stored rows and the pure rules of the assistant on WhatsApp (whatsapp_assistant.service.ts
 * uses them; the unit tests test them directly).
 */

// ===== 0. SCHEMAS ===================================================================

export const WHATSAPP_INBOUND_ID_MODEL = 'WhatsAppInboundId';
export const WHATSAPP_CONVERSATION_MODEL = 'WhatsAppConversation';

/** One row per Meta message id handled; a second delivery of the same id is ignored. */
export interface WhatsAppInboundId {
  messageId: string;
  /** Removed after 30 days (Meta stops retrying long before). */
  expiresAt: Date;
  createdAt?: Date;
}

export const whatsAppInboundIdSchema = new Schema<WhatsAppInboundId>(
  {
    messageId: { type: String, required: true, maxlength: 200 },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'whatsapp_inbound_ids',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
whatsAppInboundIdSchema.index({ messageId: 1 }, { unique: true });
whatsAppInboundIdSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * One row per WhatsApp number: when the person last wrote (the 24-hour window) and the change
 * waiting for their "1" or "2". Never the text of the conversation.
 */
export interface WhatsAppConversation {
  /** E.164. */
  phone: string;
  userId?: Types.ObjectId | null;
  /** Meta's time of the person's latest message. */
  lastInboundAt: Date;
  /** The proposed change a "1" confirms and a "2" cancels. */
  pendingActionId?: Types.ObjectId | null;
  pendingExpiresAt?: Date | null;
  updatedAt?: Date;
}

export const whatsAppConversationSchema = new Schema<WhatsAppConversation>(
  {
    phone: { type: String, required: true, maxlength: 16 },
    userId: { type: Schema.Types.ObjectId, default: null },
    lastInboundAt: { type: Date, required: true },
    pendingActionId: { type: Schema.Types.ObjectId, default: null },
    pendingExpiresAt: { type: Date, default: null },
  },
  { collection: 'whatsapp_conversations', timestamps: true, versionKey: false },
);
whatsAppConversationSchema.index({ phone: 1 }, { unique: true });

export type StoredConversation = WhatsAppConversation & { _id: Types.ObjectId };

// ===== 1. META'S PAYLOAD ============================================================

/** The parts of Meta's `messages` webhook the assistant reads. */
export interface MetaInboundMessage {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
}

export interface MetaWebhookBody {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: MetaInboundMessage[];
      };
    }>;
  }>;
}

export type InboundOutcome =
  'ANSWERED' | 'DUPLICATE' | 'OUTSIDE_WINDOW' | 'IGNORED' | 'RATE_LIMITED';

// ===== 2. RULES =====================================================================

/** Meta's customer-care window: free text only within 24 hours of the person's message. */
export const CUSTOMER_CARE_WINDOW_MS = 24 * 60 * 60_000;
export const KEEP_IDS_DAYS = 30;
/** The same limit as the app's question box. */
export const MAX_QUESTION_CHARS = 2000;
/** The session id of the WhatsApp conversation in the assistant's memory (per person). */
export const WHATSAPP_SESSION = 'whatsapp';
/** A rate-limited number is told so at most once a minute. */
export const LIMIT_NOTE_SECONDS = 60;

/** `sha256=<hex>` of the exact body with the app secret, compared in constant time. */
export function validMetaSignature(
  rawBody: Buffer | undefined,
  header: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!rawBody || !header || !appSecret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const given = Buffer.from(match[1]!, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The same in constant time for the verify token of the subscription check. */
export function sameSecret(given: string | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Whether the person's message (Meta's time) still allows a free-text reply now. */
export function insideCustomerCareWindow(lastInboundAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - lastInboundAt.getTime() < CUSTOMER_CARE_WINDOW_MS;
}

/**
 * Words that look like a confirmation. They never confirm on WhatsApp: the person is told to
 * reply with the number 1 instead (English and the 8 languages' common words).
 */
const YES_WORDS =
  /^(yes|yeah|yep|ok|okay|sure|confirm|confirmed|done|go ahead|haan|haa|ha|ji|han|avunu|sari|howdu|aam|athe|ho|hoy|hyan|हाँ|हां|हो|అవును|సరే|ಹೌದು|ಸರಿ|ஆம்|சரி|അതെ|ശരി|হ্যাঁ|ঠিক আছে)[.! ]*$/iu;

export function looksLikeYes(text: string): boolean {
  return YES_WORDS.test(text.trim().toLowerCase());
}

/** Removes control characters, so a message cannot pose as new lines of the conversation. */
export function cleanQuestion(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_QUESTION_CHARS)
  );
}

/** A stable id for a number with no account, so its limits and memory are its own. */
export function guestIdOf(phone: string): string {
  return createHash('sha256').update(`whatsapp-guest:${phone}`).digest('hex').slice(0, 24);
}

export function customerActor(user: StoredUser): AuthenticatedUserActor {
  return {
    actorType: 'USER',
    userId: user._id.toHexString(),
    userType: 'CUSTOMER',
    // Not a sign-in session: the number is the customer's verified phone
    sessionId: WHATSAPP_SESSION,
    permissionVersion: user.permissionVersion,
    roleIds: user.roleIds.map((id) => id.toHexString()),
    dataScope: {
      type: user.dataScope.type,
      operatorIds: user.dataScope.operatorIds.map((id) => id.toHexString()),
    },
    mfaEnrollmentPending: false,
  };
}

export function guestActor(phone: string): AuthenticatedUserActor {
  return {
    actorType: 'USER',
    userId: guestIdOf(phone),
    userType: 'CUSTOMER',
    sessionId: WHATSAPP_SESSION,
    permissionVersion: 0,
    roleIds: [],
    dataScope: { type: 'OWN_RECORDS', operatorIds: [] },
    mfaEnrollmentPending: false,
  };
}
