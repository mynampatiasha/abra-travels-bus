import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { pagingShape } from '../../common/pipes/list-query';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { ApiException } from '../../common/errors/api-exception';
import { exportController } from '../catalogue-shared/catalogue_export_manage';
import { type ExportKind, readable } from '../catalogue-shared/catalogue_export_manage.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type OfferRequestInput,
  type OfferRequestStatus,
  type OfferRequestView,
  OFFER_REQUEST_STATUSES,
  OfferRequestsService,
} from './offer_requests.service';
import { type CouponCheck, type CouponUsage, type CouponView, CouponsService, type PublicOfferView } from './coupons.service';
import { type WelcomeOfferPublicView, WelcomeOfferService } from './welcome_offer.service';

class ValidateCouponDto extends createZodDto(
  z.object({
    tripId: z.string().trim().min(1).max(40),
    code: z.string().trim().min(1).max(40),
    basePaise: z.number().int().min(0),
  }),
) {}

class TestCouponDto extends createZodDto(
  z.object({
    code: z.string().trim().min(1).max(40),
    basePaise: z.number().int().min(0),
    tripId: z.string().trim().max(40).optional(),
  }),
) {}

class CreateCouponDto extends createZodDto(
  z.object({
    code: z.string().trim().min(3).max(20),
    title: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).optional(),
    discountType: z.enum(['PERCENT', 'FLAT']),
    value: z.number().int().min(1).max(1_000_000_000),
    maxDiscountPaise: z.number().int().min(1).optional(),
    minBookingPaise: z.number().int().min(0).default(0),
    usageLimit: z.number().int().min(0).default(0),
    perCustomerLimit: z.number().int().min(1).max(100).default(1),
    fundedBy: z.enum(['ABRA', 'OPERATOR']).default('ABRA'),
    operatorIds: z.array(z.string()).max(50).optional(),
    routeIds: z.array(z.string()).max(50).optional(),
    newUsersOnly: z.boolean().default(false),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
  }),
) {}

class UpdateCouponDto extends createZodDto(
  z.object({
    title: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    value: z.number().int().min(1).max(1_000_000_000).optional(),
    maxDiscountPaise: z.number().int().min(1).optional(),
    minBookingPaise: z.number().int().min(0).optional(),
    usageLimit: z.number().int().min(0).optional(),
    perCustomerLimit: z.number().int().min(1).max(100).optional(),
    fundedBy: z.enum(['ABRA', 'OPERATOR']).optional(),
    newUsersOnly: z.boolean().optional(),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
  }),
) {}

export class CouponListQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['ACTIVE', 'PAUSED']).optional(),
    funder: z.enum(['ABRA', 'OPERATOR']).optional(),
    ...pagingShape,
  }),
) {}

const rupees = (paise: number | null) => (paise === null ? '' : paise / 100);

/** The columns of the table, in the file. */
export const COUPON_EXPORT_KIND: ExportKind<CouponView> = {
  key: 'coupons',
  columns: [
    { header: 'Code', value: (row) => row.code },
    { header: 'Title', value: (row) => row.title },
    { header: 'Discount', value: (row) => (row.discountType === 'PERCENT' ? `${row.value}%` : rupees(row.value)) },
    { header: 'Highest discount (Rs)', value: (row) => rupees(row.maxDiscountPaise) },
    { header: 'Lowest booking (Rs)', value: (row) => rupees(row.minBookingPaise) },
    { header: 'Uses', value: (row) => row.usedCount },
    { header: 'Limit', value: (row) => (row.usageLimit === 0 ? 'No limit' : row.usageLimit) },
    { header: 'Per customer', value: (row) => row.perCustomerLimit },
    { header: 'Paid by', value: (row) => (row.fundedBy === 'OPERATOR' ? 'Operator' : 'Platform') },
    { header: 'First booking only', value: (row) => (row.newUsersOnly ? 'Yes' : 'No') },
    { header: 'Starts', value: (row) => new Date(row.startsAt) },
    { header: 'Ends', value: (row) => new Date(row.endsAt) },
    { header: 'Status', value: (row) => readable(row.status) },
  ],
};

/** Registered first: the main controller has `PATCH :id`, which would take "export" for an id. */
export const CouponsExportController = exportController({
  base: 'admin/coupons',
  permission: 'offers.export',
  kind: COUPON_EXPORT_KIND,
  service: CouponsService,
  query: CouponListQueryDto,
  title: 'the coupons',
  load: (service, query) => service.rows(query as never),
});

/** Customer: check a code, and see the codes on offer. */
@ApiTags('coupons')
@AuthenticatedOnly()
@Controller('coupons')
export class CouponsCustomerController {
  constructor(private readonly coupons: CouponsService) {}

  @Post('validate')
  @HttpCode(200)
  @ZodApiBody(ValidateCouponDto)
  @ApiOperation({
    summary: 'Check a coupon code',
    description:
      'Customer. Answers valid or not, with the discount in paise or the reason in words. A code ' +
      'that does not apply is a normal answer (valid false), not an error.',
  })
  validate(@CurrentActor() actor: AuthenticatedUserActor, @Body() body: ValidateCouponDto): Promise<CouponCheck> {
    return this.coupons.check(new Types.ObjectId(actor.userId), body.tripId, body.code, body.basePaise);
  }

  @Get()
  @ApiOperation({ summary: 'Codes on offer', description: 'Customer. Active codes that are in date and not used up.' })
  list(@Query('tripId') _tripId?: string): Promise<CouponView[]> {
    return this.coupons.suggestions();
  }
}

/** Offers for everyone, signed in or not. */
@ApiTags('coupons')
@PublicEndpoint()
@Controller('offers')
export class OffersPublicController {
  constructor(
    private readonly coupons: CouponsService,
    private readonly welcomeOffer: WelcomeOfferService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Offers you can use',
    description: 'Public. Active offers that are in date and not used up, with what they give and their conditions.',
  })
  list(): Promise<PublicOfferView[]> {
    return this.coupons.publicOffers();
  }

  @Get('welcome')
  @ApiOperation({
    summary: 'Current welcome offer for new customers',
    description: 'Public. Returns the active welcome offer configured by admin, or null when none.',
  })
  welcome(): Promise<WelcomeOfferPublicView | null> {
    return this.welcomeOffer.activeOffer();
  }
}

/** Admin: the coupons of the platform. */
@ApiTags('coupons')
@Controller('admin/coupons')
export class CouponsAdminController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @RequirePermission('offers.read')
  @ApiOperation({ summary: 'All coupons', description: 'Requires offers.read.' })
  list(): Promise<CouponView[]> {
    return this.coupons.list();
  }

  @Post('test')
  @HttpCode(200)
  @RequirePermission('offers.read')
  @ZodApiBody(TestCouponDto)
  @ApiOperation({
    summary: 'Test a coupon',
    description:
      'Requires offers.read. Answers what a new customer would get for this code on a booking of ' +
      'basePaise (and on this trip, when given): valid with the discount, or the reason in words.',
  })
  test(@Body() body: TestCouponDto): Promise<CouponCheck> {
    // A customer who has never booked: per-customer and first-booking rules pass, as for a new person
    return this.coupons.check(new Types.ObjectId(), body.tripId ?? '', body.code, body.basePaise);
  }

  @Post()
  @RequirePermission('offers.manage')
  @ZodApiBody(CreateCouponDto)
  @ApiOperation({ summary: 'New coupon', description: 'Requires offers.manage. A code is used once (ALREADY_REGISTERED).' })
  create(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Body() body: CreateCouponDto,
  ): Promise<CouponView> {
    return this.coupons.create(actor, clientRequestInfo(request), body);
  }

  @Patch(':id')
  @RequirePermission('offers.manage')
  @ZodApiBody(UpdateCouponDto)
  @ApiOperation({
    summary: 'Change a coupon',
    description:
      'Requires offers.manage. Title, limits, dates and who pays can change. The code and the kind of discount never ' +
      'change, and the amount only before the first use (RESOURCE_IN_USE). The total limit cannot go below the uses so far. Audited.',
  })
  update(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: UpdateCouponDto,
  ): Promise<CouponView> {
    return this.coupons.update(actor, clientRequestInfo(request), id, body);
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('offers.delete')
  @ApiOperation({
    summary: 'Delete a coupon',
    description: 'Requires offers.delete. Only a coupon nobody has used (RESOURCE_IN_USE otherwise: pause it). Audited.',
  })
  remove(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<{ deleted: true }> {
    return this.coupons.remove(actor, clientRequestInfo(request), id);
  }

  @Get(':id/usage')
  @RequirePermission('offers.read')
  @ApiOperation({
    summary: 'Who used a coupon',
    description: 'Requires offers.read. Each booking that used it, the customer, what it took off and where that use stands.',
  })
  usage(@Param('id') id: string): Promise<CouponUsage> {
    return this.coupons.usage(id);
  }

  @Patch(':id/status')
  @RequirePermission('offers.manage')
  @ApiOperation({ summary: 'Pause or resume a coupon', description: 'Requires offers.manage. Body: { "status": "ACTIVE" | "PAUSED" }.' })
  setStatus(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: { status?: string },
  ): Promise<CouponView> {
    if (body.status !== 'ACTIVE' && body.status !== 'PAUSED') {
      throw new ApiException('VALIDATION_FAILED', 'status is ACTIVE or PAUSED.');
    }
    return this.coupons.setStatus(actor, clientRequestInfo(request), id, body.status);
  }
}

class OfferRequestDto extends createZodDto(
  z.object({
    code: z.string().trim().min(3).max(20),
    title: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).optional(),
    discountType: z.enum(['PERCENT', 'FLAT']),
    value: z.number().int().min(1).max(1_000_000_000),
    maxDiscountPaise: z.number().int().min(1).optional(),
    minBookingPaise: z.number().int().min(0).default(0),
    usageLimit: z.number().int().min(0).default(0),
    perCustomerLimit: z.number().int().min(1).max(100).default(1),
    newUsersOnly: z.boolean().default(false),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

class DecisionDto extends createZodDto(z.object({ note: z.string().trim().max(300).optional() })) {}

class RejectionDto extends createZodDto(z.object({ note: z.string().trim().min(3).max(300) })) {}

/** The operator's own offer requests in the client portal. Never another operator's. */
@ApiTags('coupons')
@AuthenticatedOnly()
@Controller('client/offer-requests')
export class OfferRequestsClientController {
  constructor(private readonly requests: OfferRequestsService) {}

  @Get()
  @RequirePermission('offers.read')
  @ApiOperation({
    summary: 'My offer requests',
    description: 'Requires offers.read and an operator account. Newest first, with the coupon and its uses once approved.',
  })
  list(@CurrentActor() actor: AuthenticatedUserActor): Promise<OfferRequestView[]> {
    return this.requests.listMine(actor);
  }

  @Post()
  @RequirePermission('offers.request')
  @ZodApiBody(OfferRequestDto)
  @ApiOperation({
    summary: 'Ask Abra for an offer',
    description:
      'Requires offers.request and an operator account. The offer is paid by the operator and works only on its trips once Abra ' +
      'approves it. A code is used once (ALREADY_REGISTERED). Audited.',
  })
  create(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Body() body: OfferRequestDto,
  ): Promise<OfferRequestView> {
    return this.requests.create(actor, clientRequestInfo(request), body as OfferRequestInput);
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('offers.request')
  @ApiOperation({
    summary: 'Take back a request',
    description: 'Requires offers.request. Only a request nobody has decided yet (INVALID_STATE_TRANSITION otherwise). Audited.',
  })
  cancel(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<OfferRequestView> {
    return this.requests.cancel(actor, clientRequestInfo(request), id);
  }
}

/** Abra reads the requests and decides. */
@ApiTags('coupons')
@AuthenticatedOnly()
@Controller('admin/offer-requests')
export class OfferRequestsAdminController {
  constructor(private readonly requests: OfferRequestsService) {}

  @Get()
  @RequirePermission('offers.read')
  @ApiOperation({ summary: 'Offer requests of all operators', description: 'Requires offers.read and a staff account. Filter: status.' })
  list(@CurrentActor() actor: AuthenticatedUserActor, @Query('status') status?: string): Promise<OfferRequestView[]> {
    if (actor.userType !== 'STAFF') throw new ApiException('PERMISSION_DENIED', 'Only Abra staff can read all requests.');
    const wanted = (OFFER_REQUEST_STATUSES as readonly string[]).includes(status ?? '') ? (status as OfferRequestStatus) : undefined;
    return this.requests.list(wanted);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('offers.manage')
  @ZodApiBody(DecisionDto)
  @ApiOperation({
    summary: 'Approve a request',
    description:
      'Requires offers.manage. Makes the coupon (paid by the operator, only on its trips) and links it. ' +
      'ALREADY_REGISTERED if the code was taken meanwhile, INVALID_STATE_TRANSITION if already decided. Audited.',
  })
  approve(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: DecisionDto,
  ): Promise<OfferRequestView> {
    return this.requests.approve(actor, clientRequestInfo(request), id, body.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('offers.manage')
  @ZodApiBody(RejectionDto)
  @ApiOperation({
    summary: 'Reject a request',
    description: 'Requires offers.manage. The note tells the operator why. INVALID_STATE_TRANSITION if already decided. Audited.',
  })
  reject(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: RejectionDto,
  ): Promise<OfferRequestView> {
    return this.requests.reject(actor, clientRequestInfo(request), id, body.note);
  }
}
