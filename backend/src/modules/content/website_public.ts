import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { sha256Hex } from '../../common/crypto/secure-hash';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequireFeature } from '../feature-flags/flags_admin_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  ENQUIRY_STATUSES,
  ENQUIRY_TYPES,
  type EnquiryView,
  type OperatorPageView,
  type PublicTrackView,
  type RefundSlabView,
  WebsitePublicService,
} from './website_public.service';

export class EnquiryDto extends createZodDto(
  z.object({
    type: z.enum(ENQUIRY_TYPES),
    name: z.string().trim().min(2, 'Please enter your name.').max(120),
    mobile: z.string().trim().min(10, 'Please enter a valid 10-digit mobile number.').max(20),
    email: z.string().trim().max(160).optional(),
    pnr: z.string().trim().max(30).optional(),
    message: z.string().trim().max(2000).optional(),
    companyName: z.string().trim().max(160).optional(),
    city: z.string().trim().max(80).optional(),
    fleetSize: z.coerce.number().int().min(1).max(10_000).optional(),
    website: z.string().max(200).optional(),
  }),
) {}

export class TrackDto extends createZodDto(
  z.object({
    pnr: z.string({ error: 'Enter your PNR.' }).trim().min(1, 'Enter your PNR.').max(40),
    phone: z
      .string({ error: 'Enter the phone number used for the booking.' })
      .trim()
      .min(10, 'Enter the phone number used for the booking.')
      .max(20),
  }),
) {}

export class EnquiryListQueryDto extends createZodDto(
  z.object({
    type: z.enum(ENQUIRY_TYPES).optional(),
    status: z.enum(ENQUIRY_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class EnquiryUpdateDto extends createZodDto(
  z.object({
    status: z.enum(ENQUIRY_STATUSES),
    note: z.string().trim().max(1000).optional(),
  }),
) {}

const ipHashOf = (request: Request) => sha256Hex(clientRequestInfo(request).ip).slice(0, 32);

// ===== PUBLIC: website, no sign-in =====

@ApiTags('website')
@PublicEndpoint()
@Controller()
export class WebsitePublicController {
  constructor(private readonly website: WebsitePublicService) {}

  @Post('public/enquiries')
  @HttpCode(200)
  @ApiOperation({ summary: 'Contact or Partner enquiry from the website (lands in admin)' })
  enquiry(
    @Body() body: EnquiryDto,
    @Req() request: Request,
  ): Promise<{ success: true; message: string }> {
    return this.website.submitEnquiry(body, ipHashOf(request));
  }

  @Post('public/track')
  @HttpCode(200)
  @RequireFeature('live_tracking')
  @ApiOperation({ summary: 'Track my bus with the PNR and the phone number of the booking' })
  track(@Body() body: TrackDto, @Req() request: Request): Promise<PublicTrackView> {
    return this.website.track(body.pnr, body.phone, ipHashOf(request));
  }

  @Get('content/operators')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'Active operators: name and page slug (for the sitemap)' })
  operators(): Promise<Array<{ name: string; slug: string }>> {
    return this.website.operatorList();
  }

  @Get('content/operators/:slug')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Operator page: active operators only, counted from real buses and routes',
  })
  operator(@Param('slug') slug: string): Promise<OperatorPageView> {
    return this.website.operatorPage(slug.slice(0, 160));
  }

  @Get('content/cancellation-policy')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'The refund slabs customers are sold under today' })
  cancellationPolicy(): Promise<{ slabs: RefundSlabView[] }> {
    return this.website.refundSlabs();
  }
}

// ===== ADMIN: enquiries =====

@ApiTags('admin-content')
@Controller('admin/content/enquiries')
export class WebsiteEnquiriesAdminController {
  constructor(private readonly website: WebsitePublicService) {}

  @Get()
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'Contact and partner enquiries from the website' })
  list(@Query() query: EnquiryListQueryDto): Promise<PaginatedResult<EnquiryView>> {
    return this.website.listEnquiries(query);
  }

  @Patch(':id')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Mark an enquiry contacted or closed, with a note' })
  update(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: EnquiryUpdateDto,
    @Req() request: Request,
  ): Promise<EnquiryView> {
    return this.website.updateEnquiry(actor, clientRequestInfo(request), id, body);
  }
}
