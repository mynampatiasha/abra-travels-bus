import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type WelcomeOfferAdminView,
  WelcomeOfferService,
} from './welcome_offer.service';

class SetWelcomeOfferDto extends createZodDto(
  z.object({
    couponId: z
      .string()
      .trim()
      .regex(/^[0-9a-f]{24}$/i, 'must be a valid coupon id')
      .nullable(),
    reason: z.string().trim().max(300).optional(),
  }),
) {}

/** Admin: choose which coupon is used as the customer welcome offer, or none. */
@ApiTags('coupons')
@Controller('admin/welcome-offer')
export class WelcomeOfferAdminController {
  constructor(private readonly welcomeOffer: WelcomeOfferService) {}

  @Get()
  @RequirePermission('offers.read')
  @ApiOperation({
    summary: 'Current welcome offer setting',
    description: 'Requires offers.read. Returns the selected welcome coupon, or null when none is set.',
  })
  get(): Promise<WelcomeOfferAdminView> {
    return this.welcomeOffer.getAdmin();
  }

  @Put()
  @RequirePermission('offers.manage')
  @ZodApiBody(SetWelcomeOfferDto)
  @ApiOperation({
    summary: 'Set or clear the welcome offer coupon',
    description: 'Requires offers.manage. Audited. Send couponId: null to disable the welcome offer.',
  })
  set(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Body() body: SetWelcomeOfferDto,
  ): Promise<WelcomeOfferAdminView> {
    return this.welcomeOffer.setAdmin(actor, clientRequestInfo(request), body.couponId, body.reason);
  }
}
