import { Controller, Get, Headers, HttpCode, Module, Post, Query, Req, Res } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { WhatsAppModule } from '../../integrations/whatsapp/whatsapp.module';
import { ChatbotModule } from '../chatbot/assistant_chat';
import { MessagesModule } from '../messages/messages_admin_manage';
import { UsersModule } from '../users/users.module';
import { type InboundOutcome, WhatsAppAssistantService } from './whatsapp_assistant.service';
import {
  WHATSAPP_CONVERSATION_MODEL,
  WHATSAPP_INBOUND_ID_MODEL,
  whatsAppConversationSchema,
  whatsAppInboundIdSchema,
} from './whatsapp_inbound';

/**
 * Where Meta delivers the messages people send to the WhatsApp Business number. Public, but the
 * subscription check needs the verify token and every delivery needs the app-secret signature.
 */
@ApiTags('whatsapp')
@PublicEndpoint()
@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  constructor(private readonly assistant: WhatsAppAssistantService) {}

  @Get('meta')
  @ApiOperation({
    summary: 'Meta webhook subscription check',
    description:
      'Meta calls this once when the webhook is registered: with hub.mode=subscribe and the verify ' +
      'token saved in Settings > Integrations > WhatsApp, the answer is hub.challenge as plain text. ' +
      'Any other token is refused (403).',
  })
  @ApiResponse({ status: 200, description: 'hub.challenge, as plain text' })
  @ApiResponse({ status: 403, description: 'PERMISSION_DENIED' })
  async verify(
    @Query('hub.mode') mode: string | undefined,
    @Query('hub.verify_token') token: string | undefined,
    @Query('hub.challenge') challenge: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    // Meta reads the bare challenge, not the API envelope
    const answer = await this.assistant.verifySubscription(mode, token, challenge);
    response.status(200).type('text/plain').send(answer);
  }

  @Post('meta')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Messages from WhatsApp (the assistant on WhatsApp)',
    description:
      'Public, but every call must carry X-Hub-Signature-256 over the exact body with the Meta app ' +
      'secret saved in Settings; without the secret, or with a missing or wrong signature, the call ' +
      'is refused (401). Each Meta message id is handled once; a repeated delivery does nothing. ' +
      'Text messages are answered by the assistant (customers with a verified phone: their own ' +
      'data; anyone else: trip search and help only); replies are free text inside the 24-hour ' +
      'customer-care window only.',
  })
  @ApiResponse({ status: 200, description: 'Received; one outcome per message' })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED (signature)' })
  receive(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers('x-hub-signature-256') signature?: string,
  ): Promise<{ received: true; messages: number; outcomes: InboundOutcome[] }> {
    return this.assistant.receive(request.rawBody, signature, clientRequestInfo(request));
  }
}

/**
 * `whatsapp` — the assistant on WhatsApp (documentation/ai-assistant.md, section 10). Sending
 * templates (OTP, notifications) stays in integrations/whatsapp and the messages module.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WHATSAPP_INBOUND_ID_MODEL, schema: whatsAppInboundIdSchema },
      { name: WHATSAPP_CONVERSATION_MODEL, schema: whatsAppConversationSchema },
    ]),
    WhatsAppModule,
    ChatbotModule,
    MessagesModule,
    UsersModule,
    RateLimitModule,
  ],
  controllers: [WhatsAppWebhookController],
  providers: [WhatsAppAssistantService],
  exports: [WhatsAppAssistantService],
})
export class WhatsappModule {}
