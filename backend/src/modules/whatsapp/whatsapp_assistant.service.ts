import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { WhatsAppSettingsStore } from '../../integrations/whatsapp/whatsapp-settings.store';
import {
  AssistantChatService,
  PUBLIC_TOOLS,
  answerLanguage,
} from '../chatbot/assistant_chat.service';
import { type AssistantTextLookup } from '../chatbot/assistant_texts';
import { MessageSenderService } from '../messages/messages_admin_manage.service';
import { UsersService } from '../users/services/users.service';
import {
  type InboundOutcome,
  KEEP_IDS_DAYS,
  LIMIT_NOTE_SECONDS,
  type MetaInboundMessage,
  type MetaWebhookBody,
  type StoredConversation,
  WHATSAPP_CONVERSATION_MODEL,
  WHATSAPP_INBOUND_ID_MODEL,
  WHATSAPP_SESSION,
  type WhatsAppConversation,
  type WhatsAppInboundId,
  cleanQuestion,
  customerActor,
  guestActor,
  insideCustomerCareWindow,
  looksLikeYes,
  sameSecret,
  validMetaSignature,
} from './whatsapp_inbound';

export { type InboundOutcome } from './whatsapp_inbound';

/*
 * The assistant on WhatsApp (documentation/ai-assistant.md, section 10). Meta calls
 * POST /webhooks/whatsapp/meta with the messages people send to the business number:
 *
 * 1. The call must be signed with the Meta app secret (X-Hub-Signature-256 over the exact
 *    bytes); a missing secret, a missing or a wrong signature is refused.
 * 2. Each Meta message id is handled once (`whatsapp_inbound_ids`, unique): a repeated delivery
 *    does nothing.
 * 3. The sender's number is matched to an ACTIVE customer account whose phone is verified. Such
 *    a person talks to the same assistant as in the customer app (audience CUSTOMER, same tools,
 *    limits and language rules). Anyone else gets only the public tools (search trips, help
 *    articles) and a note on how to sign in to the app.
 * 4. A proposed change becomes "Reply 1 to confirm, 2 to cancel": 1 and 2 call the same confirm
 *    and decline as the app's buttons, with the same expiry. A word such as "yes" never confirms.
 * 5. A free-text reply is sent only inside Meta's 24-hour customer-care window (from the time of
 *    the person's message). Outside it the assistant does not answer: the general approved
 *    template says "send your question again" when one is set up, else nothing is sent.
 * 6. Both the message and the reply are kept in the `messages` log (INBOUND / OUTBOUND, kind
 *    ASSISTANT); `assistant_turns` keeps facts only, never the text.
 */

// ===== 3. THE SERVICE ===============================================================

@Injectable()
export class WhatsAppAssistantService {
  private readonly logger = new Logger(WhatsAppAssistantService.name);

  constructor(
    @InjectModel(WHATSAPP_INBOUND_ID_MODEL) private readonly ids: Model<WhatsAppInboundId>,
    @InjectModel(WHATSAPP_CONVERSATION_MODEL)
    private readonly conversations: Model<WhatsAppConversation>,
    private readonly settings: WhatsAppSettingsStore,
    private readonly assistant: AssistantChatService,
    private readonly messages: MessageSenderService,
    private readonly users: UsersService,
    private readonly rateLimiter: RateLimiterService,
  ) {}

  /** Meta's subscription check: the challenge when the verify token matches, else refused. */
  async verifySubscription(
    mode: string | undefined,
    token: string | undefined,
    challenge: string | undefined,
  ): Promise<string> {
    const { webhookVerifyToken } = await this.settings.effective();
    if (
      mode !== 'subscribe' ||
      !challenge ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(challenge) ||
      !sameSecret(token, webhookVerifyToken)
    ) {
      throw new ApiException('PERMISSION_DENIED', 'The verify token is not valid.');
    }
    return challenge;
  }

  /** One webhook call: checked, then each message handled once. */
  async receive(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    client: ClientRequestInfo,
  ): Promise<{ received: true; messages: number; outcomes: InboundOutcome[] }> {
    const effective = await this.settings.effective();
    if (!validMetaSignature(rawBody, signature, effective.appSecret)) {
      throw new ApiException('UNAUTHENTICATED', 'The webhook signature is not valid.');
    }
    let body: MetaWebhookBody;
    try {
      body = JSON.parse(rawBody!.toString('utf8')) as MetaWebhookBody;
    } catch {
      throw new ApiException('VALIDATION_FAILED', 'The webhook body is not JSON.');
    }
    const outcomes: InboundOutcome[] = [];
    if (body.object !== 'whatsapp_business_account')
      return { received: true, messages: 0, outcomes };
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== 'messages' || !change.value) continue;
        const value = change.value;
        // Another number of the same Meta app is not ours to answer
        const toNumber = value.metadata?.phone_number_id;
        if (effective.phoneNumberId && toNumber && toNumber !== effective.phoneNumberId) continue;
        for (const message of value.messages ?? []) {
          const name = value.contacts?.find((c) => c.wa_id === message.from)?.profile?.name;
          outcomes.push(await this.handle(message, name, client));
        }
      }
    }
    return { received: true, messages: outcomes.length, outcomes };
  }

  /** One message from one person. Never throws: a failure is logged without the text. */
  async handle(
    message: MetaInboundMessage,
    contactName: string | undefined,
    client: ClientRequestInfo,
    now: Date = new Date(),
  ): Promise<InboundOutcome> {
    const digits = (message.from ?? '').replace(/\D/g, '');
    if (!message.id || digits.length < 8 || digits.length > 15) return 'IGNORED';
    // Handled once: the id is claimed before anything else, so a retry of a slow call does nothing
    try {
      await this.ids.create({
        messageId: message.id.slice(0, 200),
        expiresAt: new Date(now.getTime() + KEEP_IDS_DAYS * 86_400_000),
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return 'DUPLICATE';
      throw error;
    }
    const phone = `+${digits}`;
    try {
      return await this.answer(message, phone, contactName, client, now);
    } catch (error) {
      this.logger.error(
        { messageId: message.id },
        error instanceof Error ? error.message : 'WhatsApp message could not be handled',
      );
      return 'IGNORED';
    }
  }

  private async answer(
    message: MetaInboundMessage,
    phone: string,
    contactName: string | undefined,
    client: ClientRequestInfo,
    now: Date,
  ): Promise<InboundOutcome> {
    const seconds = Number(message.timestamp);
    const sentAt = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : now;
    const user = await this.users.findByPhone(phone);
    const customer =
      user &&
      user.userType === 'CUSTOMER' &&
      user.status === 'ACTIVE' &&
      user.phoneVerifiedAt &&
      user.phone === phone
        ? user
        : null;
    const userId = customer?._id;
    const recipientName = (customer?.name ?? contactName ?? phone).slice(0, 120);
    const isText = message.type === 'text' && typeof message.text?.body === 'string';
    const text = isText ? cleanQuestion(message.text!.body!) : '';

    await this.messages.recordInbound({
      kind: 'ASSISTANT',
      userId,
      recipientName,
      address: phone,
      subject: 'WhatsApp message received',
      body: isText ? text || '(empty)' : `(${(message.type ?? 'unknown').slice(0, 40)} message)`,
      providerMessageId: message.id!,
    });
    const conversation = await this.conversations
      .findOneAndUpdate(
        { phone },
        { $max: { lastInboundAt: sentAt }, $set: { userId: userId ?? null } },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<StoredConversation>()
      .exec();

    const language = answerLanguage(customer?.preferredLanguage, undefined, undefined, text);
    const t = await this.assistant.textsFor(language);
    const reply = (body: string, outcome: InboundOutcome = 'ANSWERED') =>
      this.send(message.id!, phone, recipientName, userId, body, sentAt, now, t).then((inside) =>
        inside ? outcome : 'OUTSIDE_WINDOW',
      );

    // A message delivered after the window closed: nothing is decided or answered in free text
    if (!insideCustomerCareWindow(sentAt, now)) {
      return reply('');
    }
    if (message.type === 'audio' || message.type === 'voice') {
      return reply(t('assistantWhatsappVoiceNotSupported'));
    }
    if (!isText || !text) return reply(t('assistantWhatsappTextOnly'));

    const actor = customer ? customerActor(customer) : guestActor(phone);
    const pending =
      customer && conversation?.pendingActionId
        ? { id: conversation.pendingActionId, expiresAt: conversation.pendingExpiresAt ?? now }
        : undefined;

    // ----- a numbered reply to a proposed change
    if (text === '1' || text === '2') {
      if (!customer || !pending) return reply(t('assistantWhatsappNothingWaiting'));
      // Taken off the conversation first, so a second "1" never acts twice
      const taken = await this.conversations
        .findOneAndUpdate(
          { phone, pendingActionId: pending.id },
          { $set: { pendingActionId: null, pendingExpiresAt: null } },
        )
        .lean<StoredConversation>()
        .exec();
      if (!taken) return reply(t('assistantWhatsappNothingWaiting'));
      if (pending.expiresAt.getTime() <= now.getTime()) {
        return reply(t('assistantWhatsappExpired'));
      }
      const id = pending.id.toHexString();
      try {
        if (text === '1') {
          const done = await this.assistant.confirm(actor, id, client);
          return reply(done.message);
        }
        await this.assistant.decline(actor, id, client);
        return reply(t('assistantWhatsappDeclined'));
      } catch (error) {
        if (error instanceof ApiException && error.code === 'RESOURCE_NOT_FOUND') {
          return reply(t('assistantWhatsappExpired'));
        }
        if (error instanceof ApiException) return reply(error.message);
        throw error;
      }
    }
    // ----- "yes" while a change waits: explain, never confirm
    if (pending && pending.expiresAt.getTime() > now.getTime() && looksLikeYes(text)) {
      return reply(t('assistantWhatsappConfirmHint'));
    }

    // ----- a question for the assistant
    let answer: string;
    try {
      const result = await this.assistant.chat(
        actor,
        {
          messages: [{ role: 'user', content: text }],
          sessionId: WHATSAPP_SESSION,
          language: customer?.preferredLanguage,
        },
        customer ? { channel: 'WHATSAPP' } : { channel: 'WHATSAPP', guestTools: PUBLIC_TOOLS },
      );
      const said = await this.assistant.textsFor(result.language);
      const parts = [result.reply];
      if (!customer) parts.push(said('assistantWhatsappGuestNote'));
      const [first, ...more] = result.proposals;
      if (first && customer) {
        const expiresAt = new Date(first.expiresAt);
        await this.conversations.updateOne(
          { phone },
          { $set: { pendingActionId: new Types.ObjectId(first.id), pendingExpiresAt: expiresAt } },
        );
        if (more.length > 0) parts.push(said('assistantWhatsappOneAtATime'));
        parts.push(
          said('assistantWhatsappConfirmPrompt', {
            minutes: Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000)),
          }),
        );
      }
      answer = parts.filter(Boolean).join('\n\n');
    } catch (error) {
      if (!(error instanceof ApiException)) throw error;
      if (error.code === 'RATE_LIMITED') {
        // Told once a minute, so a flood of messages does not become a flood of replies
        const note = await this.rateLimiter.hit(
          this.rateLimiter.key('whatsapp', 'limit-note', phone),
          1,
          LIMIT_NOTE_SECONDS,
        );
        if (!note.allowed) return 'RATE_LIMITED';
        await reply(error.message);
        return 'RATE_LIMITED';
      }
      answer = error.message;
    }
    return reply(answer);
  }

  /**
   * The reply: free text inside the 24-hour window (true), else the general approved template
   * asking the person to write again, or nothing when no template is set up (false).
   */
  private async send(
    inboundId: string,
    phone: string,
    recipientName: string,
    userId: Types.ObjectId | undefined,
    body: string,
    sentAt: Date,
    now: Date,
    t: AssistantTextLookup,
  ): Promise<boolean> {
    const eventId = `whatsapp-reply:${inboundId}`.slice(0, 120);
    if (insideCustomerCareWindow(sentAt, now)) {
      await this.messages.send({
        channel: 'WHATSAPP',
        kind: 'ASSISTANT',
        userId,
        recipientName,
        address: phone,
        subject: 'Assistant reply',
        body: body.slice(0, 4000),
        freeText: true,
        eventId,
      });
      return true;
    }
    // Outside the window only an approved template may be sent (MessageSenderService uses the
    // general notification template; without one the row is SKIPPED and nothing is sent)
    await this.messages.send({
      channel: 'WHATSAPP',
      kind: 'ASSISTANT',
      userId,
      recipientName,
      address: phone,
      subject: t('assistantWhatsappLateTitle'),
      body: t('assistantWhatsappLateBody'),
      eventId,
    });
    return false;
  }
}
