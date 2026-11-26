import { Body, Controller, Get, Injectable, Param, Patch, Query, Req } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { type Connection, type Model, Types } from 'mongoose';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { clientRequestInfo, type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  COUPON_MODEL,
  type CouponRow,
  type CouponStatus,
  CouponsService,
} from './coupons.service';
import {
  OFFER_REQUEST_MODEL,
  type OfferRequestRow,
  type OfferRequestStatus,
} from './offer_requests.service';

export const CAMPAIGN_STATES = ['ACTIVE', 'ON_HOLD', 'EXPIRED'] as const;
export type CampaignState = (typeof CAMPAIGN_STATES)[number];

export interface CampaignView {
  id: string;
  source: 'COUPON' | 'REQUEST';
  couponId: string | null;
  requestId: string | null;
  code: string;
  title: string;
  description: string | null;
  discountType: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise: number | null;
  fundedBy: 'ABRA' | 'OPERATOR';
  routeNames: string[];
  startsAt: string;
  endsAt: string;
  usedCount: number;
  usageLimit: number;
  couponStatus: CouponStatus | null;
  requestStatus: OfferRequestStatus | null;
  decisionNote: string | null;
  /** Which tab this campaign belongs in: ACTIVE, ON_HOLD (paused / pending) or EXPIRED (ended / rejected / cancelled). */
  state: CampaignState;
  /** True when the operator may pause or resume this coupon itself. */
  canPauseResume: boolean;
}

@Injectable()
export class CampaignsClientService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(COUPON_MODEL) private readonly coupons: Model<CouponRow>,
    @InjectModel(OFFER_REQUEST_MODEL) private readonly requests: Model<OfferRequestRow>,
    private readonly couponsService: CouponsService,
  ) {}

  private operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
    if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
      throw new ApiException('PERMISSION_DENIED', 'Only an operator account can view campaigns.');
    }
    return new Types.ObjectId(actor.operatorId);
  }

  private couponState(coupon: CouponRow, now: Date): CampaignState {
    if (coupon.endsAt <= now || (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit)) {
      return 'EXPIRED';
    }
    if (coupon.status === 'PAUSED') return 'ON_HOLD';
    return 'ACTIVE';
  }

  private canOperatorToggle(coupon: CouponRow, operatorId: Types.ObjectId): boolean {
    return (
      coupon.fundedBy === 'OPERATOR' &&
      coupon.restrictions.operatorIds.length === 1 &&
      Boolean(coupon.restrictions.operatorIds[0]?.equals(operatorId))
    );
  }

  async list(actor: AuthenticatedUserActor, tab?: string): Promise<CampaignView[]> {
    const operatorId = this.operatorOf(actor);
    const now = new Date();

    const [coupons, requests] = await Promise.all([
      this.coupons
        .find({ 'restrictions.operatorIds': operatorId })
        .sort({ createdAt: -1 })
        .limit(300)
        .lean<Array<CouponRow & { _id: Types.ObjectId }>>()
        .exec(),
      this.requests
        .find({ operatorId })
        .sort({ createdAt: -1 })
        .limit(300)
        .lean<Array<OfferRequestRow & { _id: Types.ObjectId }>>()
        .exec(),
    ]);

    const routeIds = [
      ...new Set(
        coupons.flatMap((c) => c.restrictions.routeIds.map((id) => id.toHexString())),
      ),
    ].map((id) => new Types.ObjectId(id));

    const routeDocs = routeIds.length
      ? await this.connection
          .collection<{ _id: Types.ObjectId; name?: string }>('routes')
          .find({ _id: { $in: routeIds } }, { projection: { name: 1 } })
          .toArray()
      : [];
    const routeNameById = new Map(
      routeDocs.map((r) => [r._id.toHexString(), String(r.name ?? '')]),
    );

    const requestByCouponId = new Map<string, OfferRequestRow & { _id: Types.ObjectId }>();
    for (const req of requests) {
      if (req.couponId) requestByCouponId.set(req.couponId.toHexString(), req);
    }

    const items: CampaignView[] = [];
    for (const coupon of coupons) {
      const linkedReq = requestByCouponId.get(coupon._id.toHexString());
      const state = this.couponState(coupon, now);
      items.push({
        id: coupon._id.toHexString(),
        source: 'COUPON',
        couponId: coupon._id.toHexString(),
        requestId: linkedReq ? linkedReq._id.toHexString() : null,
        code: coupon.code,
        title: coupon.title,
        description: coupon.description ?? null,
        discountType: coupon.discountType,
        value: coupon.value,
        maxDiscountPaise: coupon.maxDiscountPaise ?? null,
        fundedBy: coupon.fundedBy,
        routeNames: coupon.restrictions.routeIds
          .map((id) => routeNameById.get(id.toHexString()) ?? '')
          .filter(Boolean),
        startsAt: coupon.startsAt.toISOString(),
        endsAt: coupon.endsAt.toISOString(),
        usedCount: coupon.usedCount,
        usageLimit: coupon.usageLimit,
        couponStatus: coupon.status,
        requestStatus: linkedReq ? linkedReq.status : null,
        decisionNote: linkedReq?.decisionNote ?? null,
        state,
        canPauseResume: state !== 'EXPIRED' && this.canOperatorToggle(coupon, operatorId),
      });
    }

    for (const req of requests) {
      // Approved requests that point to an existing coupon are already represented above
      if (req.couponId && coupons.some((c) => c._id.equals(req.couponId))) continue;
      const state: CampaignState =
        req.status === 'PENDING' && req.endsAt > now ? 'ON_HOLD' : 'EXPIRED';
      items.push({
        id: `req-${req._id.toHexString()}`,
        source: 'REQUEST',
        couponId: null,
        requestId: req._id.toHexString(),
        code: req.code,
        title: req.title,
        description: req.description ?? null,
        discountType: req.discountType,
        value: req.value,
        maxDiscountPaise: req.maxDiscountPaise ?? null,
        fundedBy: 'OPERATOR',
        routeNames: [],
        startsAt: req.startsAt.toISOString(),
        endsAt: req.endsAt.toISOString(),
        usedCount: 0,
        usageLimit: req.usageLimit,
        couponStatus: null,
        requestStatus: req.status,
        decisionNote: req.decisionNote ?? null,
        state,
        canPauseResume: false,
      });
    }

    const wanted = tab?.toUpperCase();
    if (wanted && (CAMPAIGN_STATES as readonly string[]).includes(wanted)) {
      return items.filter((item) => item.state === wanted);
    }
    return items;
  }

  async setCouponStatus(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    couponId: string,
    status: CouponStatus,
  ) {
    const operatorId = this.operatorOf(actor);
    if (!Types.ObjectId.isValid(couponId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Campaign not found.');
    }
    const row = await this.coupons
      .findOne({ _id: new Types.ObjectId(couponId), 'restrictions.operatorIds': operatorId })
      .lean<CouponRow & { _id: Types.ObjectId }>()
      .exec();
    if (!row) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Campaign not found.');
    }
    if (!this.canOperatorToggle(row, operatorId)) {
      throw new ApiException(
        'PERMISSION_DENIED',
        'Only campaigns funded exclusively by your company can be paused or resumed here.',
      );
    }
    return this.couponsService.setStatus(actor, client, couponId, status);
  }
}

/** Operator portal campaigns: own coupons + offer requests, with pause/resume for operator-funded coupons. */
@ApiTags('coupons')
@AuthenticatedOnly()
@Controller('client/campaigns')
export class CampaignsClientController {
  constructor(private readonly campaigns: CampaignsClientService) {}

  @Get()
  @RequirePermission('offers.read')
  @ApiOperation({
    summary: 'My campaigns',
    description: 'Requires offers.read and an operator account. Filter: status=ACTIVE|ON_HOLD|EXPIRED.',
  })
  list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query('status') status?: string,
  ): Promise<CampaignView[]> {
    return this.campaigns.list(actor, status);
  }

  @Patch(':id/status')
  @RequirePermission('offers.request')
  @ApiOperation({
    summary: 'Pause or resume an operator-funded campaign',
    description: 'Requires offers.request. Body: { "status": "ACTIVE" | "PAUSED" }. Audited.',
  })
  setStatus(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: { status?: string },
  ) {
    if (body.status !== 'ACTIVE' && body.status !== 'PAUSED') {
      throw new ApiException('VALIDATION_FAILED', 'status must be ACTIVE or PAUSED.');
    }
    return this.campaigns.setCouponStatus(actor, clientRequestInfo(request), id, body.status);
  }
}
