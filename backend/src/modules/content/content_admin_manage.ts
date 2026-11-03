import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { objectIdString } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  CONTENT_STATUSES,
  ContentService,
  GUIDE_CATEGORIES,
  MAX_ANSWER_LENGTH,
  MAX_BODY_LENGTH,
  MAX_CATEGORY_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_TITLE_LENGTH,
  PAGE_KEYS,
  type ContactView,
  type FaqView,
  type GuideView,
  type OperatorPageView,
  type PageView,
  type PopularRouteView,
  type PublicPageView,
  type SharedJourneyView,
  type TrackingBookingView,
} from './content_admin_manage.service';

const pageKey = z.enum(PAGE_KEYS);

export class PageKeyParamDto extends createZodDto(z.object({ key: pageKey })) {}
export class FaqIdParamDto extends createZodDto(z.object({ id: objectIdString })) {}
export class GuideIdParamDto extends createZodDto(z.object({ id: objectIdString })) {}
export class SlugParamDto extends createZodDto(z.object({ slug: z.string().trim().min(1).max(160) })) {}
export class PnrParamDto extends createZodDto(z.object({ pnr: z.string().trim().min(1).max(40) })) {}
export class TokenParamDto extends createZodDto(z.object({ token: z.string().trim().min(1).max(120) })) {}

export class SavePageDto extends createZodDto(
  z.object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    body: z.string().max(MAX_BODY_LENGTH),
    status: z.enum(CONTENT_STATUSES),
  }),
) {}

export class FaqDto extends createZodDto(
  z.object({
    question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
    answer: z.string().trim().min(1).max(MAX_ANSWER_LENGTH),
    category: z.string().trim().max(MAX_CATEGORY_LENGTH).optional(),
    order: z.number().int().min(0).max(100_000).optional(),
    status: z.enum(CONTENT_STATUSES),
  }),
) {}

export class FaqListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(CONTENT_STATUSES).optional(),
    category: z.string().trim().max(MAX_CATEGORY_LENGTH).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class PublicFaqQueryDto extends createZodDto(
  z.object({ category: z.string().trim().max(MAX_CATEGORY_LENGTH).optional() }),
) {}

export class SaveContactDto extends createZodDto(
  z.object({
    phone: z.string().trim().max(40),
    email: z.union([z.literal(''), z.string().trim().email().max(160)]),
    address: z.string().trim().max(400),
    hours: z.string().trim().max(200),
  }),
) {}

export class GuideInputDto extends createZodDto(
  z.object({
    slug: z.string().trim().min(1).max(160).optional(),
    title: z.string().trim().min(1).max(200),
    subtitle: z.string().trim().max(300).optional(),
    category: z.enum(GUIDE_CATEGORIES).optional(),
    readingTimeMinutes: z.coerce.number().int().min(1).max(120).optional(),
    publishedAt: z.string().optional(),
    author: z.string().trim().max(120).optional(),
    summary: z.string().trim().max(1000).optional(),
    content: z.string().max(MAX_BODY_LENGTH).optional(),
    relatedRouteSlugs: z.array(z.string()).optional(),
    status: z.enum(CONTENT_STATUSES).optional(),
  }),
) {}

export class PublicContactMessageDto extends createZodDto(
  z.object({
    name: z.string().trim().min(2).max(120),
    mobile: z.string().trim().min(10).max(20),
    pnr: z.string().trim().max(30).optional(),
    message: z.string().trim().min(5).max(2000),
    website: z.string().optional(),
  }),
) {}

export class PublicPartnerEnquiryDto extends createZodDto(
  z.object({
    companyName: z.string().trim().min(2).max(160),
    ownerName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    mobile: z.string().trim().min(10).max(20),
    city: z.string().trim().min(2).max(80),
    fleetSize: z.coerce.number().int().min(1).max(10_000).default(1),
    website: z.string().optional(),
  }),
) {}

// ===== PUBLIC: customer app and website, no sign-in =====

@ApiTags('content')
@PublicEndpoint()
@Controller('content')
export class ContentPublicController {
  constructor(private readonly content: ContentService) {}

  @Get('pages/:key')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'An information page',
    description: 'No sign-in. Terms, privacy, about, refund, grievance.',
  })
  page(@Param('key') key: string): Promise<PublicPageView> {
    return this.content.publicPage(key);
  }

  @Get('faqs')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'The FAQs',
    description: 'No sign-in. Published questions in the order staff set; `category` narrows them.',
  })
  faqs(@Query() query: PublicFaqQueryDto): Promise<FaqView[]> {
    return this.content.publicFaqs(query.category);
  }

  @Get('contact')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Support contact details',
    description: 'No sign-in. Phone, email, address and hours; `configured` is false until saved.',
  })
  contact(): Promise<ContactView> {
    return this.content.publicContact();
  }

  @Get('popular-routes')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Popular routes',
    description: 'No sign-in. Active routes with distance, duration and min fare.',
  })
  popularRoutes(): Promise<PopularRouteView[]> {
    return this.content.publicPopularRoutes();
  }

  @Get('track/:pnr')
  @Header('Cache-Control', 'public, max-age=10')
  @ApiOperation({
    summary: 'Safe booking status by PNR',
    description: 'No sign-in. Safe tracking status only; never exposes personal details or fares.',
  })
  track(@Param() params: PnrParamDto): Promise<TrackingBookingView | null> {
    return this.content.publicTrackBooking(params.pnr);
  }

  @Get('shared-journey/:token')
  @Header('Cache-Control', 'public, max-age=10')
  @ApiOperation({
    summary: 'Shared journey details by token',
    description: 'No sign-in. Safe tracking for travellers sharing their journey.',
  })
  sharedJourney(@Param() params: TokenParamDto): Promise<SharedJourneyView | null> {
    return this.content.publicSharedJourney(params.token);
  }

  @Get('operators/:slug')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Public operator profile',
    description: 'No sign-in. Verified operator details, fleet size, ratings and amenities.',
  })
  operator(@Param() params: SlugParamDto): Promise<OperatorPageView> {
    return this.content.publicOperator(params.slug);
  }

  @Get('guides')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Travel guides and tips',
    description: 'No sign-in. Published travel guides.',
  })
  guides(): Promise<GuideView[]> {
    return this.content.publicGuides();
  }

  @Get('guides/:slug')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'One travel guide by slug',
    description: 'No sign-in. Published guide by slug.',
  })
  guide(@Param() params: SlugParamDto): Promise<GuideView> {
    return this.content.publicGuide(params.slug);
  }

  @Get('cancellation-policy')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({
    summary: 'Cancellation refund slabs',
    description: 'No sign-in. Refund percentages based on hours before departure.',
  })
  cancellationPolicy(): Promise<{ slabs: Array<{ hoursBefore: number; refundPct: number }> }> {
    return this.content.publicCancellationPolicy();
  }

  @Post('contact')
  @ApiOperation({
    summary: 'Send contact message from website',
    description: 'Public form submission. Honeypot protected, creates a support ticket.',
  })
  sendContactMessage(@Body() body: PublicContactMessageDto): Promise<{ success: boolean; message: string }> {
    return this.content.submitContact(body);
  }

  @Post('partner-enquiry')
  @ApiOperation({
    summary: 'Send bus operator partner enquiry',
    description: 'Public partner enquiry. Refuses already registered email.',
  })
  sendPartnerEnquiry(@Body() body: PublicPartnerEnquiryDto): Promise<{ success: boolean; message: string }> {
    return this.content.submitPartnerEnquiry(body);
  }
}

// ===== ADMIN =====

@ApiTags('content')
@Controller('admin/content')
export class ContentAdminController {
  constructor(private readonly content: ContentService) {}

  @Get('pages')
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'The information pages',
    description:
      'Requires content.read. Terms, privacy and about, written or not, with their status.',
  })
  pages(): Promise<PageView[]> {
    return this.content.listPages();
  }

  @Get('pages/:key')
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'One information page', description: 'Requires content.read.' })
  page(@Param() params: PageKeyParamDto): Promise<PageView> {
    return this.content.getPage(params.key);
  }

  @Put('pages/:key')
  @RequirePermission('content.manage')
  @ApiOperation({
    summary: 'Write or edit an information page',
    description:
      'Requires content.manage. Sets title, body and status (DRAFT or PUBLISHED). Audited.',
  })
  savePage(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: PageKeyParamDto,
    @Body() body: SavePageDto,
    @Req() request: Request,
  ): Promise<PageView> {
    return this.content.savePage(actor, params.key, body, clientRequestInfo(request));
  }

  @Get('faqs')
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'Search and list FAQs',
    description: 'Requires content.read. Paginated, ordered by `order` ascending.',
  })
  faqs(@Query() query: FaqListQueryDto): Promise<PaginatedResult<FaqView>> {
    return this.content.listFaqs(query);
  }

  @Post('faqs')
  @RequirePermission('content.manage')
  @ApiOperation({
    summary: 'Add an FAQ',
    description:
      'Requires content.manage. Adds question, answer, category and optional order. Audited.',
  })
  createFaq(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: FaqDto,
    @Req() request: Request,
  ): Promise<FaqView> {
    return this.content.createFaq(actor, body, clientRequestInfo(request));
  }

  @Patch('faqs/:id')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Edit an FAQ', description: 'Requires content.manage. Audited.' })
  updateFaq(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: FaqIdParamDto,
    @Body() body: FaqDto,
    @Req() request: Request,
  ): Promise<FaqView> {
    return this.content.updateFaq(actor, params.id, body, clientRequestInfo(request));
  }

  @Delete('faqs/:id')
  @RequirePermission('content.manage')
  @ApiOperation({
    summary: 'Remove an FAQ',
    description: 'Requires content.manage. Soft-deleted and removed from the public list. Audited.',
  })
  removeFaq(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: FaqIdParamDto,
    @Req() request: Request,
  ): Promise<FaqView> {
    return this.content.removeFaq(actor, params.id, clientRequestInfo(request));
  }

  @Get('contact')
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'The support contact details',
    description: 'Requires content.read. The single document holding phone, email, address, hours.',
  })
  contact(): Promise<ContactView> {
    return this.content.getContact();
  }

  @Put('contact')
  @RequirePermission('content.manage')
  @ApiOperation({
    summary: 'Save support contact details',
    description:
      'Requires content.manage. Overwrites the single contact document. Audited.',
  })
  saveContact(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: SaveContactDto,
    @Req() request: Request,
  ): Promise<ContactView> {
    return this.content.saveContact(actor, body, clientRequestInfo(request));
  }

  @Get('guides')
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'List all guides', description: 'Requires content.read.' })
  listGuides(): Promise<GuideView[]> {
    return this.content.listGuides();
  }

  @Get('guides/:id')
  @RequirePermission('content.read')
  @ApiOperation({ summary: 'Get guide by id', description: 'Requires content.read.' })
  getGuide(@Param() params: GuideIdParamDto): Promise<GuideView> {
    return this.content.getGuide(params.id);
  }

  @Post('guides')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Create a travel guide', description: 'Requires content.manage. Audited.' })
  createGuide(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: GuideInputDto,
    @Req() request: Request,
  ): Promise<GuideView> {
    return this.content.createGuide(actor, body, clientRequestInfo(request));
  }

  @Put('guides/:id')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Update a travel guide', description: 'Requires content.manage. Audited.' })
  updateGuide(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: GuideIdParamDto,
    @Body() body: GuideInputDto,
    @Req() request: Request,
  ): Promise<GuideView> {
    return this.content.updateGuide(actor, params.id, body, clientRequestInfo(request));
  }

  @Delete('guides/:id')
  @RequirePermission('content.manage')
  @ApiOperation({ summary: 'Delete a travel guide', description: 'Requires content.manage. Audited.' })
  deleteGuide(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: GuideIdParamDto,
    @Req() request: Request,
  ): Promise<void> {
    return this.content.deleteGuide(actor, params.id, clientRequestInfo(request));
  }
}
