import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  API_SCOPES,
  type ApiClientView,
  type IssuedApiKey,
} from '../api-clients/api_clients_core.service';
import {
  PartnerWebhooksCoreService,
  WEBHOOK_EVENTS,
  type WebhookDeliveryView,
  type WebhookSubscriptionView,
} from '../partner-webhooks/partner_webhooks_core.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { PlatformStaffOnlyGuard } from '../settlements/settlements_platform_only.guard';
import {
  PARTNER_STATUSES,
  PartnersAdminManageService,
  type PartnerView,
  type WalletEntryView,
} from './partners_admin_manage.service';

// ===== DTOS =====

const partnerFields = z.object({
  companyName: z.string().trim().min(2, { error: 'Enter the company name.' }).max(160),
  contactName: z.string().trim().min(2, { error: 'Enter the contact person.' }).max(120),
  email: z.string().trim().toLowerCase().email({ error: 'Enter a valid email.' }),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, { error: 'Enter a 10 digit mobile number.' }),
  useCase: z.string().trim().max(500).default(''),
});

export class PartnerBodyDto extends createZodDto(partnerFields) {}

export class PartnerListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().optional(),
    status: z.enum([...PARTNER_STATUSES, 'ALL']).optional(),
  }),
) {}

export class PartnerStatusDto extends createZodDto(
  z.object({
    status: z.enum(PARTNER_STATUSES),
    reason: z.string().trim().min(3, { error: 'Give a reason.' }).max(300),
  }),
) {}

export class WalletCreditDto extends createZodDto(
  z.object({
    amountPaise: z.number().int().min(100, { error: 'At least Rs 1.' }).max(100_000_000),
    reference: z.string().trim().min(3, { error: 'Enter the bank transfer reference.' }).max(80),
    note: z.string().trim().max(300).optional(),
  }),
) {}

export class IssueKeyDto extends createZodDto(
  z.object({
    name: z
      .string()
      .trim()
      .min(2, { error: 'Name the key, for example "Booking server".' })
      .max(80),
    scopes: z.array(z.enum(API_SCOPES)).min(1, { error: 'Choose at least one scope.' }),
    rateLimitPerMinute: z.number().int().min(10).max(1200).optional(),
  }),
) {}

export class ReasonDto extends createZodDto(
  z.object({ reason: z.string().trim().min(3, { error: 'Give a reason.' }).max(300) }),
) {}

export class WebhookBodyDto extends createZodDto(
  z.object({
    url: z.string().trim().min(8).max(500),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, { error: 'Choose at least one event.' }),
  }),
) {}

export class DeliveryQueryDto extends createZodDto(
  z.object({
    partnerId: z.string().optional(),
    status: z.enum(['PENDING', 'DELIVERED', 'FAILED']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class IdParamDto extends createZodDto(z.object({ id: z.string().min(1) })) {}

// ===== CONTROLLER =====

/** Partners, their wallet, API keys and webhooks. Abra staff only. */
@ApiTags('admin/partners')
@UseGuards(PlatformStaffOnlyGuard)
@Controller('admin')
export class PartnersAdminManageController {
  constructor(
    private readonly partners: PartnersAdminManageService,
    private readonly webhooks: PartnerWebhooksCoreService,
  ) {}

  @Get('partners')
  @RequirePermission('partners.read')
  @ApiOperation({
    summary: 'List partners',
    description: 'Requires partners.read. With wallet balance, active keys and bookings.',
  })
  list(@Query() query: PartnerListQueryDto): Promise<PartnerView[]> {
    return this.partners.list(query);
  }

  @Get('partners/:id')
  @RequirePermission('partners.read')
  @ApiOperation({ summary: 'One partner', description: 'Requires partners.read.' })
  get(@Param() params: IdParamDto): Promise<PartnerView> {
    return this.partners.get(params.id);
  }

  @Post('partners')
  @RequirePermission('partners.create')
  @ZodApiBody(PartnerBodyDto)
  @ApiOperation({
    summary: 'Add a partner',
    description: 'Requires partners.create. Audited partner.created.',
  })
  create(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: PartnerBodyDto,
    @Req() request: Request,
  ): Promise<PartnerView> {
    return this.partners.create(actor, body, clientRequestInfo(request));
  }

  @Put('partners/:id')
  @RequirePermission('partners.update')
  @ZodApiBody(PartnerBodyDto)
  @ApiOperation({
    summary: 'Edit a partner',
    description: 'Requires partners.update. Audited partner.updated.',
  })
  update(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: PartnerBodyDto,
    @Req() request: Request,
  ): Promise<PartnerView> {
    return this.partners.update(actor, params.id, body, clientRequestInfo(request));
  }

  @Post('partners/:id/status')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ZodApiBody(PartnerStatusDto)
  @ApiOperation({
    summary: 'Suspend or re-activate a partner',
    description: 'Requires partners.update. A suspended partner is refused on every API call.',
  })
  setStatus(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: PartnerStatusDto,
    @Req() request: Request,
  ): Promise<PartnerView> {
    return this.partners.setStatus(
      actor,
      params.id,
      body.status,
      body.reason,
      clientRequestInfo(request),
    );
  }

  @Get('partners/:id/wallet')
  @RequirePermission('partners.read')
  @ApiOperation({
    summary: 'Wallet ledger of a partner',
    description: 'Requires partners.read. Latest 200 lines, newest first.',
  })
  wallet(@Param() params: IdParamDto): Promise<WalletEntryView[]> {
    return this.partners.walletEntries(params.id);
  }

  @Post('partners/:id/wallet/credit')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ZodApiBody(WalletCreditDto)
  @ApiOperation({
    summary: 'Add money to a partner wallet',
    description:
      'Requires partners.update. After the partner paid Abra; the bank reference is required. Audited partner.wallet-credited.',
  })
  credit(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: WalletCreditDto,
    @Req() request: Request,
  ): Promise<PartnerView> {
    return this.partners.creditWallet(actor, params.id, body, clientRequestInfo(request));
  }

  @Get('partners/:id/api-clients')
  @RequirePermission('partners.read')
  @ApiOperation({
    summary: 'API keys of a partner',
    description: 'Requires partners.read. Never the secret.',
  })
  keys(@Param() params: IdParamDto): Promise<ApiClientView[]> {
    return this.partners.keysOf(params.id);
  }

  @Post('partners/:id/api-clients')
  @RequirePermission('partners.update')
  @ZodApiBody(IssueKeyDto)
  @ApiOperation({
    summary: 'Make an API key',
    description: 'Requires partners.update. The secret is in this answer only.',
  })
  issue(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: IssueKeyDto,
    @Req() request: Request,
  ): Promise<IssuedApiKey> {
    return this.partners.issueKey(actor, params.id, body, clientRequestInfo(request));
  }

  @Post('api-clients/:id/rotate')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ApiOperation({
    summary: 'Rotate an API key',
    description:
      'Requires partners.update. A new secret (in this answer only); the old key works 24 more hours.',
  })
  rotate(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Req() request: Request,
  ): Promise<IssuedApiKey> {
    return this.partners.rotateKey(actor, params.id, clientRequestInfo(request));
  }

  @Post('api-clients/:id/revoke')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ZodApiBody(ReasonDto)
  @ApiOperation({
    summary: 'Revoke an API key',
    description: 'Requires partners.update. Stops at once.',
  })
  revoke(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: ReasonDto,
    @Req() request: Request,
  ): Promise<ApiClientView> {
    return this.partners.revokeKey(actor, params.id, body.reason, clientRequestInfo(request));
  }

  @Get('partners/:id/webhooks')
  @RequirePermission('partners.read')
  @ApiOperation({ summary: 'Webhooks of a partner', description: 'Requires partners.read.' })
  webhooksOf(@Param() params: IdParamDto): Promise<WebhookSubscriptionView[]> {
    return this.partners.webhooksOf(params.id);
  }

  @Post('partners/:id/webhooks')
  @RequirePermission('partners.update')
  @ZodApiBody(WebhookBodyDto)
  @ApiOperation({
    summary: 'Add a webhook',
    description: 'Requires partners.update. The signing secret is in this answer only.',
  })
  addWebhook(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Body() body: WebhookBodyDto,
    @Req() request: Request,
  ): Promise<WebhookSubscriptionView & { secret: string }> {
    return this.partners.addWebhook(actor, params.id, body, clientRequestInfo(request));
  }

  @Post('partner-webhooks/:id/remove')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ApiOperation({
    summary: 'Remove a webhook',
    description: 'Requires partners.update. Pending deliveries to it stop.',
  })
  removeWebhook(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Req() request: Request,
  ): Promise<WebhookSubscriptionView> {
    return this.partners.removeWebhook(actor, params.id, clientRequestInfo(request));
  }

  @Get('webhook-deliveries')
  @RequirePermission('partners.read')
  @ApiOperation({
    summary: 'Webhook deliveries',
    description: 'Requires partners.read. Filter by partner and status. Paginated.',
  })
  async deliveries(
    @Query() query: DeliveryQueryDto,
  ): Promise<PaginatedResult<WebhookDeliveryView>> {
    const partnerId =
      query.partnerId && Types.ObjectId.isValid(query.partnerId)
        ? new Types.ObjectId(query.partnerId)
        : undefined;
    const { items, total } = await this.webhooks.listDeliveries({
      ...(partnerId ? { partnerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
    return new PaginatedResult(items, query.page, query.pageSize, total);
  }

  @Post('webhook-deliveries/:id/retry')
  @HttpCode(200)
  @RequirePermission('partners.update')
  @ApiOperation({
    summary: 'Send a webhook again',
    description: 'Requires partners.update. The worker sends it within 15 seconds.',
  })
  retry(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: IdParamDto,
    @Req() request: Request,
  ): Promise<WebhookDeliveryView> {
    return this.partners.retryDelivery(actor, params.id, clientRequestInfo(request));
  }

  @Get('api-monitoring')
  @RequirePermission('partners.read')
  @ApiOperation({
    summary: 'Partner API calls of the last 24 hours',
    description: 'Requires partners.read. Counts by HTTP status and the latest 50 calls.',
  })
  monitoring(@Query('partnerId') partnerId?: string) {
    return this.partners.monitoring(partnerId);
  }
}
