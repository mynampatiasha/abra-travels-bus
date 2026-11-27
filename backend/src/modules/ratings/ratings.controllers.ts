import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { pagingShape } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { RATING_FOLLOW_UP_STATUSES, RATING_TAGS } from './rating.schema';
import {
  type CustomerBookingRatingState,
  type RatingsListView,
  RatingsService,
  type RatingView,
} from './ratings.service';

class SubmitRatingDto extends createZodDto(
  z.object({
    stars: z.number().int().min(1).max(5),
    tags: z.array(z.enum(RATING_TAGS)).max(4).default([]),
    comment: z.string().trim().max(1000).optional(),
  }),
) {}

class MarkCompleteDto extends createZodDto(
  z.object({
    note: z.string().trim().max(500).optional(),
  }),
) {}

class RatingsQueryDto extends createZodDto(
  z.object({
    operatorId: z.string().trim().max(40).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    stars: z.coerce.number().int().min(1).max(5).optional(),
    followUpStatus: z.enum(RATING_FOLLOW_UP_STATUSES).optional(),
    ...pagingShape,
  }),
) {}

/** Customer: rate a completed booking once, or update within the grace period. */
@ApiTags('ratings')
@AuthenticatedOnly()
@Controller('bookings/:bookingId/rating')
export class BookingsRatingCustomerController {
  constructor(private readonly service: RatingsService) {}

  @Get()
  @ApiOperation({ summary: 'Read rating and edit eligibility for one booking' })
  get(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
  ): Promise<CustomerBookingRatingState> {
    return this.service.getForBooking(actor, bookingId);
  }

  @Post()
  @ZodApiBody(SubmitRatingDto)
  @ApiOperation({ summary: 'Submit a trip rating (1-5 stars, tags, optional comment)' })
  submit(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
    @Body() body: SubmitRatingDto,
  ): Promise<RatingView> {
    return this.service.submit(actor, bookingId, body);
  }

  @Put()
  @HttpCode(200)
  @ZodApiBody(SubmitRatingDto)
  @ApiOperation({ summary: 'Edit a rating during the edit window' })
  replace(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
    @Body() body: SubmitRatingDto,
  ): Promise<RatingView> {
    return this.service.update(actor, bookingId, body);
  }

  @Patch()
  @HttpCode(200)
  @ZodApiBody(SubmitRatingDto)
  @ApiOperation({ summary: 'Edit a rating during the edit window' })
  update(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
    @Body() body: SubmitRatingDto,
  ): Promise<RatingView> {
    return this.service.update(actor, bookingId, body);
  }
}

/** Operator portal: tenant-isolated ratings & follow-up completion. */
@ApiTags('ratings')
@AuthenticatedOnly()
@Controller('client/ratings')
export class RatingsClientController {
  constructor(private readonly service: RatingsService) {}

  @Get()
  @RequirePermission('ratings.read')
  @ApiOperation({ summary: 'Ratings and average for this operator only' })
  list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: RatingsQueryDto,
  ): Promise<RatingsListView> {
    return this.service.listForOperator(actor, query);
  }

  @Get(':id')
  @RequirePermission('ratings.read')
  @ApiOperation({ summary: 'One rating for this operator' })
  get(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ): Promise<RatingView> {
    return this.service.getOne(actor, id, 'operator');
  }

  @Patch(':id/complete')
  @RequirePermission('ratings.manage')
  @ZodApiBody(MarkCompleteDto)
  @ApiOperation({ summary: 'Mark follow-up complete for an operator rating' })
  markComplete(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: MarkCompleteDto,
  ): Promise<RatingView> {
    return this.service.markComplete(actor, clientRequestInfo(request), id, body.note, 'operator');
  }
}

/** Admin app: platform-wide ratings & follow-up completion. */
@ApiTags('ratings')
@AuthenticatedOnly()
@Controller('admin/ratings')
export class RatingsAdminController {
  constructor(private readonly service: RatingsService) {}

  @Get()
  @RequirePermission('ratings.read')
  @ApiOperation({ summary: 'All customer ratings with average and star breakdown' })
  list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: RatingsQueryDto,
  ): Promise<RatingsListView> {
    return this.service.listForAdmin(actor, query);
  }

  @Get(':id')
  @RequirePermission('ratings.read')
  @ApiOperation({ summary: 'One customer rating' })
  get(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ): Promise<RatingView> {
    return this.service.getOne(actor, id, 'admin');
  }

  @Patch(':id/complete')
  @RequirePermission('ratings.manage')
  @ZodApiBody(MarkCompleteDto)
  @ApiOperation({ summary: 'Mark follow-up complete for a customer rating' })
  markComplete(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: MarkCompleteDto,
  ): Promise<RatingView> {
    return this.service.markComplete(actor, clientRequestInfo(request), id, body.note, 'admin');
  }
}
