import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Module,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { ApiException } from '../../common/errors/api-exception';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { objectIdString } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuthenticationModule } from '../authentication/authentication.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RbacModule } from '../rbac/rbac.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { UsersModule } from '../users/users.module';
import {
  ASSISTANT_ACTION_MODEL,
  ASSISTANT_TURN_MODEL,
  type ActionStatus,
  AssistantBuiltinTools,
  AssistantChatService,
  type ChatResult,
  LANGUAGES,
  assistantActionSchema,
  assistantTurnSchema,
} from './assistant_chat.service';
import { AssistantInboxModule, AssistantInboxService, type InboxItemView } from './assistant_inbox';
import { AssistantInsightsController, AssistantInsightsService } from './assistant_insights';
import { AssistantMemory } from './assistant_memory';
import { AssistantTexts } from './assistant_texts';
import { TranslationsModule } from '../translations/translations.module';
import {
  ASSISTANT_PREFERENCE_MODEL,
  AssistantPreferencesService,
  type AssistantPreferencesView,
  assistantPreferenceSchema,
} from './assistant_preferences';
import { AssistantSpeechService, SPEECH_AUDIO_TYPES } from './assistant_speech';
import { AssistantProviderRegistry, GroqChatClient } from './assistant_providers';
import { AssistantRegistryModule } from './assistant_registry';

// ===== 1. REQUEST TYPES =============================================================

const sessionIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'must be 8 to 64 letters, digits, - or _');
// The schemas of the data live in assistant_chat.service.ts (`assistant_turns`, `assistant_actions`).

export class ChatDto extends createZodDto(
  z.object({
    /** The conversation so far, oldest first; the last message must be the person's. */
    messages: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().trim().min(1).max(2000),
        }),
      )
      .min(1)
      .max(20)
      .refine(
        (messages) => messages.at(-1)?.role === 'user',
        'the last message must be from the person',
      ),
    /**
     * The language of the app; the assistant answers in it. When missing: the Accept-Language
     * header, then the person's preferred language, then English.
     */
    language: z.enum(Object.keys(LANGUAGES) as [string, ...string[]]).optional(),
    /**
     * The app's id for this chat (made up by the app). With it the server remembers the last
     * questions and answers for 30 minutes, in memory only, and the app may send only the new
     * question.
     */
    sessionId: sessionIdSchema.optional(),
  }),
) {}

export class TranscribeDto extends createZodDto(
  z.object({
    /** The recording, base64 (about 45 seconds at most). Never stored. */
    audio: z.string().min(16).max(960_000),
    mimeType: z.enum(SPEECH_AUDIO_TYPES),
    language: z.enum(Object.keys(LANGUAGES) as [string, ...string[]]).optional(),
  }),
) {}

export class SynthesizeDto extends createZodDto(
  z.object({
    text: z.string().trim().min(1).max(2000),
    language: z.enum(Object.keys(LANGUAGES) as [string, ...string[]]).optional(),
  }),
) {}

export class SessionIdParamDto extends createZodDto(z.object({ sessionId: sessionIdSchema })) {}

export class ActionIdParamDto extends createZodDto(z.object({ id: objectIdString })) {}
export class TurnIdParamDto extends createZodDto(z.object({ turnId: objectIdString })) {}
export class PreferencesDto extends createZodDto(z.object({ speakReplies: z.boolean() })) {}
export class FeedbackDto extends createZodDto(z.object({ value: z.enum(['UP', 'DOWN']) })) {}

// ===== 2. CONTROLLER ================================================================

/**
 * The assistant for every app (admin, operator, customer, driver). No permission key: it works
 * for the signed-in person and can only use the tools their own role allows. It answers from
 * those tools, never from other people's data, and cannot change anything without the person's
 * confirmation.
 */
@ApiTags('assistant')
@Controller('assistant')
@AuthenticatedOnly()
export class AssistantChatController {
  constructor(
    private readonly assistant: AssistantChatService,
    private readonly inbox: AssistantInboxService,
    private readonly speech: AssistantSpeechService,
    private readonly preferences: AssistantPreferencesService,
  ) {}

  // access: signed-in person, own settings | audit: none (a personal display setting)
  @Get('preferences')
  @ApiOperation({
    summary: 'My assistant settings',
    description:
      'Settings that follow the person to every device: speakReplies (read answers aloud), null ' +
      'until the person chose (the app then uses its own default).',
  })
  preferencesGet(@CurrentActor() actor: AuthenticatedUserActor): Promise<AssistantPreferencesView> {
    return this.preferences.get(actor);
  }

  // access: signed-in person, own settings | audit: none (a personal display setting)
  @Put('preferences')
  @HttpCode(200)
  @ZodApiBody(PreferencesDto)
  @ApiOperation({ summary: 'Save my assistant settings (speakReplies)' })
  preferencesSave(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: PreferencesDto,
  ): Promise<AssistantPreferencesView> {
    return this.preferences.save(actor, body);
  }

  // access: signed-in person | audit: none (the audio is not stored) | rate limit: 20 a minute
  @Post('speech/transcribe')
  @HttpCode(200)
  @ZodApiBody(TranscribeDto)
  @ApiOperation({
    summary: 'Speech to text on the server',
    description:
      'For an app whose phone or browser cannot recognise speech. Off unless a speech provider ' +
      'is chosen in Settings (503 otherwise). The audio is used for this request only and never ' +
      'stored; the app sends the text through POST /assistant/chat like a typed question.',
  })
  transcribe(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: TranscribeDto,
  ): Promise<{ text: string }> {
    return this.speech.transcribe(actor, {
      audioBase64: body.audio,
      mimeType: body.mimeType,
      language: body.language,
    });
  }

  // access: signed-in person | audit: none | rate limit: 20 a minute
  @Post('speech/synthesize')
  @HttpCode(200)
  @ZodApiBody(SynthesizeDto)
  @ApiOperation({
    summary: 'Text to speech on the server',
    description: 'Reads an answer aloud when the device cannot. Off unless set up (503 otherwise).',
  })
  synthesize(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: SynthesizeDto,
  ): Promise<{ audioBase64: string; mimeType: string }> {
    return this.speech.synthesize(actor, body);
  }

  // access: signed-in person, own messages | audit: none
  @Get('inbox')
  @ApiOperation({
    summary: 'Messages the assistant has for me',
    description:
      'Proactive help written from events (bus late, seats cancelled, refund moved; for operators ' +
      'trips without a driver), newest 20, with the number not read. In-app only: push and ' +
      'WhatsApp stay with the normal notifications.',
  })
  inboxList(
    @CurrentActor() actor: AuthenticatedUserActor,
  ): Promise<{ unread: number; items: InboxItemView[] }> {
    return this.inbox.list(actor);
  }

  // access: signed-in person, own message | audit: none
  @Post('inbox/:id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one assistant message as read' })
  inboxRead(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: ActionIdParamDto,
  ): Promise<{ read: true }> {
    return this.inbox.markRead(actor, params.id);
  }

  // access: signed-in person | audit: none (a turn is logged without its text) | rate limit: 20 a minute
  @Get('status')
  @ApiOperation({
    summary: 'Is the assistant available?',
    description:
      'Lets an app show or hide the assistant: it is off, or not set up, or ready; actionsAllowed tells whether it may propose changes (apps hide suggestions such as "Report a delay" otherwise).',
  })
  status(
    @CurrentActor() actor: AuthenticatedUserActor,
  ): Promise<{ available: boolean; provider: string; actionsAllowed: boolean }> {
    return this.assistant.status(actor);
  }

  // access: signed-in person | audit: none | rate limit: 20 a minute
  @Post('chat')
  @HttpCode(200)
  @ZodApiBody(ChatDto)
  @ApiOperation({
    summary: 'Ask the assistant',
    description:
      'Send the conversation so far (the last message is the new question) and the app language. ' +
      'Returns the answer, the changes it proposes (each waits for confirm or decline) and a ' +
      'turn id for thumbs up or down. 20 questions a minute per person.',
  })
  @ApiResponse({ status: 429, description: 'RATE_LIMITED (details.retryAfterSeconds)' })
  @ApiResponse({
    status: 503,
    description: 'SERVICE_UNAVAILABLE: switched off, not set up, or the AI service is busy',
  })
  chat(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: ChatDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<ChatResult> {
    return this.assistant.chat(actor, { ...body, acceptLanguage });
  }

  // access: signed-in person | audit: none (a turn is logged without its text) | rate limit: shared with chat
  @Post('chat/stream')
  @HttpCode(200)
  @ZodApiBody(ChatDto)
  @ApiOperation({
    summary: 'Ask the assistant, with the answer sent as it is written',
    description:
      'The same as POST /assistant/chat, answered as server-sent events: `delta` events carry ' +
      '{ text } pieces of the answer, then one `done` event carries the whole ChatResult ' +
      '(reply, turnId, proposals). When the AI provider cannot stream (or the development ' +
      'assistant answers) the answer comes as one `delta`. A refusal before the answer starts ' +
      '(signed out, rate limit, switched off) is a normal JSON error; a failure after it started ' +
      'is an `error` event with { code, message }.',
  })
  async chatStream(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: ChatDto,
    @Res() response: Response,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<void> {
    let started = false;
    const send = (event: string, data: unknown) => {
      if (!started) {
        started = true;
        response.status(200);
        response.setHeader('content-type', 'text/event-stream; charset=utf-8');
        response.setHeader('cache-control', 'no-cache, no-transform');
        response.setHeader('x-accel-buffering', 'no');
        response.flushHeaders();
      }
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
      const result = await this.assistant.chat(
        actor,
        { ...body, acceptLanguage },
        { onText: (text) => send('delta', { text }) },
      );
      send('done', result);
      response.end();
    } catch (error) {
      // Nothing sent yet: the normal error answer (status code and JSON body)
      if (!started) throw error;
      const failure =
        error instanceof ApiException
          ? error
          : new ApiException('SERVICE_UNAVAILABLE', 'The assistant could not answer.');
      send('error', { code: failure.code, message: failure.message });
      response.end();
    }
  }

  // access: the person who started the chat | audit: none
  @Delete('sessions/:sessionId')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Forget the conversation of one chat',
    description: 'For the "new chat" button: the remembered questions and answers are dropped.',
  })
  forget(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: SessionIdParamDto,
  ): { forgotten: true } {
    return this.assistant.forget(actor, params.sessionId);
  }

  // access: the person who was offered the change | audit: assistant.action.confirmed
  @Post('actions/:id/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm a change the assistant proposed',
    description:
      'Checks again that the person may still do it, makes the change and writes an audit entry. ' +
      'A change that was proposed to someone else, or has expired (15 minutes), answers 404.',
  })
  confirm(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: ActionIdParamDto,
    @Req() request: Request,
  ): Promise<{ status: ActionStatus; message: string }> {
    return this.assistant.confirm(actor, params.id, clientRequestInfo(request));
  }

  // access: the person who was offered the change | audit: assistant.action.declined
  @Post('actions/:id/decline')
  @HttpCode(200)
  @ApiOperation({ summary: 'Decline a change the assistant proposed' })
  decline(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: ActionIdParamDto,
    @Req() request: Request,
  ): Promise<{ status: ActionStatus }> {
    return this.assistant.decline(actor, params.id, clientRequestInfo(request));
  }

  // access: the person who got the answer | audit: none
  @Post('messages/:turnId/feedback')
  @HttpCode(200)
  @ZodApiBody(FeedbackDto)
  @ApiOperation({ summary: 'Thumbs up or down on an answer' })
  feedback(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: TurnIdParamDto,
    @Body() body: FeedbackDto,
  ): Promise<{ saved: true }> {
    return this.assistant.feedback(actor, params.turnId, body.value);
  }
}

// ===== 3. MODULE ====================================================================

/**
 * `chatbot`: the assistant. Other modules add tools by importing `AssistantRegistryModule`
 * (assistant_registry.ts), injecting `AssistantToolRegistry` and calling `register` when they
 * start (bookings and refunds for customers, trips for operators, drivers for drivers, ...).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ASSISTANT_TURN_MODEL, schema: assistantTurnSchema },
      { name: ASSISTANT_ACTION_MODEL, schema: assistantActionSchema },
      { name: ASSISTANT_PREFERENCE_MODEL, schema: assistantPreferenceSchema },
    ]),
    SystemSettingsModule,
    RbacModule,
    UsersModule,
    NotificationsModule,
    RateLimitModule,
    AuthenticationModule,
    AssistantRegistryModule,
    AssistantInboxModule,
    TranslationsModule,
  ],
  controllers: [AssistantChatController, AssistantInsightsController],
  providers: [
    AssistantBuiltinTools,
    GroqChatClient,
    AssistantProviderRegistry,
    AssistantMemory,
    AssistantTexts,
    AssistantChatService,
    AssistantInsightsService,
    AssistantSpeechService,
    AssistantPreferencesService,
  ],
  // The chat service is also the brain of the assistant on WhatsApp (modules/whatsapp)
  exports: [AssistantRegistryModule, AssistantChatService],
})
export class ChatbotModule {}
