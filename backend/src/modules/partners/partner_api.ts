import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { preferredLanguage } from '../../common/http/preferred-language';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type PartnerClientContext } from '../api-clients/api_clients_core.service';
import { type BookingView } from '../bookings/bookings_customer.service';
import { type SeatLockView, type SeatMapView } from '../inventory/seat_locks_customer.service';
import {
  PartnerWebhooksCoreService,
  WEBHOOK_EVENTS,
  type WebhookDeliveryView,
  type WebhookSubscriptionView,
} from '../partner-webhooks/partner_webhooks_core.service';
import { type CancelResultView, type RefundView } from '../refunds/refunds_customer.service';
import { TripSearchQueryDto } from '../trips/dto/trip-search.dto';
import { type TripSummaryView } from '../trips/services/trip-discovery.views';
import {
  CurrentPartner,
  PartnerApiGuard,
  PartnerRequestLogInterceptor,
  RequireScope,
} from './partner_api.guard';
import { PartnerApiService, type PartnerBookingView } from './partner_api.service';

// ===== DTOS =====

const id = z.string().regex(/^[a-f0-9]{24}$/i, { error: 'Not a valid id.' });

export class PartnerHoldDto extends createZodDto(
  z.object({
    tripId: id,
    seatIds: z.array(z.string().trim().min(1).max(8)).min(1).max(6),
    boardingPointId: z.string().optional(),
    droppingPointId: z.string().optional(),
  }),
) {}

export class PartnerBookingDto extends createZodDto(
  z.object({
    lockId: z.string().uuid({ error: 'Send the lockId of your seat hold.' }),
    passengers: z
      .array(
        z.object({
          seatId: z.string().trim().min(1).max(8),
          name: z.string().trim().min(2).max(80),
          age: z.number().int().min(1).max(120),
          gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
        }),
      )
      .min(1)
      .max(6),
    contact: z.object({
      mobile: z
        .string()
        .trim()
        .regex(/^[6-9]\d{9}$/, { error: 'A 10 digit Indian mobile number.' }),
      email: z.string().trim().toLowerCase().email(),
    }),
    expectedAmountPaise: z.number().int().min(0).optional(),
  }),
) {}

export class PartnerCancelDto extends createZodDto(
  z.object({
    seatIds: z.array(z.string().trim().min(1)).max(6).optional(),
    reason: z.string().trim().min(3, { error: 'Give a reason.' }).max(300),
  }),
) {}

export class PartnerBookingListDto extends createZodDto(
  z.object({
    status: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class PartnerWebhookDto extends createZodDto(
  z.object({
    url: z.string().trim().min(8).max(500),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  }),
) {}

const SIGNED =
  'Signed request: X-Abra-Key (key id), X-Abra-Timestamp (unix seconds, within 5 minutes), ' +
  'X-Abra-Nonce (new for every request, 16-64 of A-Z a-z 0-9 - _), ' +
  'X-Abra-Signature: sha256=hex(HMAC-SHA256(secret, timestamp \\n nonce \\n METHOD \\n path-with-query \\n sha256hex(body))). ';

// ===== CONTROLLER =====

/** The partner API (api-architecture.md). Not for people: for a partner's server, with a signed key. */
@ApiTags('partner')
@ApiHeader({ name: 'X-Abra-Key', required: true })
@ApiHeader({ name: 'X-Abra-Timestamp', required: true })
@ApiHeader({ name: 'X-Abra-Nonce', required: true })
@ApiHeader({ name: 'X-Abra-Signature', required: true })
@PublicEndpoint()
@UseGuards(PartnerApiGuard)
@UseInterceptors(PartnerRequestLogInterceptor)
@Controller('partner')
export class PartnerApiController {
  constructor(
    private readonly api: PartnerApiService,
    private readonly webhooks: PartnerWebhooksCoreService,
  ) {}

  @Get('trips/search')
  @RequireScope('trip:read')
  @ApiOperation({
    summary: 'Search trips',
    description: `${SIGNED}Scope trip:read. Same query and answer as GET /trips/search.`,
  })
  search(
    @CurrentPartner() partner: PartnerClientContext,
    @Query() query: TripSearchQueryDto,
    @Headers('accept-language') language?: string,
  ): Promise<PaginatedResult<TripSummaryView>> {
    return this.api.search(partner, query, preferredLanguage(language));
  }

  @Get('trips/:tripId/seats')
  @RequireScope('trip:read')
  @ApiOperation({ summary: 'Seat map of a trip', description: `${SIGNED}Scope trip:read.` })
  seats(@Param('tripId') tripId: string): Promise<SeatMapView> {
    return this.api.seats(tripId);
  }

  @Post('seat-holds')
  @RequireScope('booking:create')
  @ZodApiBody(PartnerHoldDto)
  @ApiOperation({
    summary: 'Hold seats for 10 minutes',
    description: `${SIGNED}Scope booking:create. Idempotency-Key: the same key gives the same hold. SEAT_NOT_AVAILABLE (409) when a seat is taken by anyone, customer or partner.`,
  })
  hold(
    @CurrentPartner() partner: PartnerClientContext,
    @Body() body: PartnerHoldDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<SeatLockView> {
    return this.api.hold(partner, body, idempotencyKey?.trim().slice(0, 100) || undefined);
  }

  @Post('seat-holds/:lockId/release')
  @HttpCode(200)
  @RequireScope('booking:create')
  @ApiOperation({ summary: 'Give held seats back', description: `${SIGNED}Scope booking:create.` })
  release(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('lockId') lockId: string,
  ): Promise<{ released: boolean }> {
    return this.api.release(partner, lockId);
  }

  @Post('bookings')
  @RequireScope('booking:create')
  @ZodApiBody(PartnerBookingDto)
  @ApiOperation({
    summary: 'Book held seats',
    description: `${SIGNED}Scope booking:create. One booking per hold: sending it again returns the same booking. The prices come from the server; expectedAmountPaise guards against a price change (PAYMENT_AMOUNT_MISMATCH).`,
  })
  create(
    @CurrentPartner() partner: PartnerClientContext,
    @Body() body: PartnerBookingDto,
  ): Promise<BookingView> {
    return this.api.create(partner, body);
  }

  @Post('bookings/:bookingId/confirm')
  @HttpCode(200)
  @RequireScope('booking:create')
  @ApiOperation({
    summary: 'Pay from the wallet and confirm',
    description: `${SIGNED}Scope booking:create. Takes the amount from the partner wallet and confirms in one step; repeating it returns the confirmed booking. PAYMENT_AMOUNT_MISMATCH (422) when the wallet is short; nothing is charged then.`,
  })
  confirm(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('bookingId') bookingId: string,
  ): Promise<PartnerBookingView> {
    return this.api.confirm(partner, bookingId);
  }

  @Get('bookings')
  @RequireScope('booking:read')
  @ApiOperation({
    summary: 'Your bookings',
    description: `${SIGNED}Scope booking:read. Newest first, paginated.`,
  })
  list(
    @CurrentPartner() partner: PartnerClientContext,
    @Query() query: PartnerBookingListDto,
  ): Promise<PaginatedResult<PartnerBookingView>> {
    return this.api.list(partner, query);
  }

  @Get('bookings/:bookingId')
  @RequireScope('booking:read')
  @ApiOperation({
    summary: 'One of your bookings',
    description: `${SIGNED}Scope booking:read. Another partner's booking answers 404.`,
  })
  read(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('bookingId') bookingId: string,
  ): Promise<PartnerBookingView> {
    return this.api.read(partner, bookingId);
  }

  @Post('bookings/:bookingId/cancel')
  @HttpCode(200)
  @RequireScope('booking:cancel')
  @ZodApiBody(PartnerCancelDto)
  @ApiOperation({
    summary: 'Cancel seats of a booking',
    description: `${SIGNED}Scope booking:cancel. All seats, or the seatIds sent. The refund follows the cancellation slabs; once Abra approves it, it goes back to the wallet.`,
  })
  cancel(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('bookingId') bookingId: string,
    @Body() body: PartnerCancelDto,
    @Req() request: Request,
  ): Promise<CancelResultView> {
    return this.api.cancel(partner, bookingId, body, clientRequestInfo(request));
  }

  @Get('bookings/:bookingId/refunds')
  @RequireScope('refund:read')
  @ApiOperation({ summary: 'Refunds of a booking', description: `${SIGNED}Scope refund:read.` })
  refunds(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('bookingId') bookingId: string,
  ): Promise<RefundView[]> {
    return this.api.refundsOf(partner, bookingId);
  }

  @Get('wallet')
  @RequireScope('booking:read')
  @ApiOperation({
    summary: 'Wallet balance and its latest 100 lines',
    description: `${SIGNED}Scope booking:read.`,
  })
  wallet(@CurrentPartner() partner: PartnerClientContext) {
    return this.api.wallet(partner);
  }

  @Get('webhooks')
  @RequireScope('webhook:manage')
  @ApiOperation({ summary: 'Your webhooks', description: `${SIGNED}Scope webhook:manage.` })
  webhookList(@CurrentPartner() partner: PartnerClientContext): Promise<WebhookSubscriptionView[]> {
    return this.webhooks.listForPartner(partner.partnerId);
  }

  @Post('webhooks')
  @RequireScope('webhook:manage')
  @ZodApiBody(PartnerWebhookDto)
  @ApiOperation({
    summary: 'Add a webhook',
    description: `${SIGNED}Scope webhook:manage. The signing secret is in this answer only.`,
  })
  webhookAdd(@CurrentPartner() partner: PartnerClientContext, @Body() body: PartnerWebhookDto) {
    return this.webhooks.subscribe({
      partnerId: partner.partnerId,
      url: body.url,
      events: body.events,
    });
  }

  @Post('webhooks/:id/remove')
  @HttpCode(200)
  @RequireScope('webhook:manage')
  @ApiOperation({ summary: 'Remove a webhook', description: `${SIGNED}Scope webhook:manage.` })
  async webhookRemove(
    @CurrentPartner() partner: PartnerClientContext,
    @Param('id') webhookId: string,
  ): Promise<{ removed: true }> {
    await this.webhooks.disable(await this.webhooks.subscriptionById(webhookId, partner.partnerId));
    return { removed: true };
  }

  @Get('webhook-deliveries')
  @RequireScope('webhook:manage')
  @ApiOperation({
    summary: 'Your webhook deliveries',
    description: `${SIGNED}Scope webhook:manage. Latest 50.`,
  })
  async deliveries(
    @CurrentPartner() partner: PartnerClientContext,
  ): Promise<WebhookDeliveryView[]> {
    return (
      await this.webhooks.listDeliveries({ partnerId: partner.partnerId, page: 1, pageSize: 50 })
    ).items;
  }
}
