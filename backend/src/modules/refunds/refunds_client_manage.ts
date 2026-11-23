import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { ApiException } from '../../common/errors/api-exception';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { type ClientRequestInfo, clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type CancelQuoteView,
  type CancelResultView,
  RefundsCoreService,
} from './refunds_customer.service';

/*
 * The operator cancels one customer booking in the client portal (owner decision of 22 Nov 2026:
 * "Yes, operator pays"). The customer gets everything they paid for the cancelled seats back
 * (fare, GST and fee, never more than paid), the refund has bearer OPERATOR so the operator's
 * settlement deducts it (contract C24), and the cancellation itself is written only by
 * RefundsCoreService.cancel (contract C9) with cancelledBy OPERATOR.
 */

// ===== 1. REQUESTS =====

class OperatorQuoteQueryDto extends createZodDto(
  z.object({
    /** Seats to price, comma separated ("1A,1B"). None: every seat still booked. */
    seats: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((value) =>
        value
          ? value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      ),
  }),
) {}

export class OperatorCancelDto extends createZodDto(
  z.object({
    /** Some seats only; none or empty: every seat still booked. */
    seatIds: z.array(z.string().trim().min(1).max(20)).max(6).optional(),
    /** Required: the customer is told the booking was cancelled by the operator. */
    reason: z.string().trim().min(3).max(300),
  }),
) {}

// ===== 2. SERVICE =====

@Injectable()
export class RefundsClientService {
  constructor(private readonly core: RefundsCoreService) {}

  private operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
    if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
      throw new ApiException('PERMISSION_DENIED', 'Only an operator account can cancel here.');
    }
    return new Types.ObjectId(actor.operatorId);
  }

  /** Another operator's booking (or none) answers 404: its existence is not this operator's business. */
  private async ownOperatorBooking(actor: AuthenticatedUserActor, bookingId: string) {
    const operatorId = this.operatorOf(actor);
    let booking;
    try {
      booking = await this.core.bookingById(bookingId);
    } catch {
      throw new ApiException('RESOURCE_NOT_FOUND', 'That booking was not found.');
    }
    if (!booking.operatorId || !new Types.ObjectId(booking.operatorId).equals(operatorId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'That booking was not found.');
    }
    return booking;
  }

  async quote(
    actor: AuthenticatedUserActor,
    bookingId: string,
    seatIds: string[] | undefined,
  ): Promise<CancelQuoteView> {
    const booking = await this.ownOperatorBooking(actor, bookingId);
    if (!['CONFIRMED', 'PARTIALLY_CANCELLED'].includes(booking.status)) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'This booking can no longer be cancelled.',
      );
    }
    return this.core.quote(booking, seatIds, new Date(), true);
  }

  async cancel(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    bookingId: string,
    input: { seatIds?: string[] | undefined; reason: string },
  ): Promise<CancelResultView> {
    await this.ownOperatorBooking(actor, bookingId);
    return this.core.cancel(actor, client, bookingId, {
      seatIds: input.seatIds,
      reason: input.reason,
      cancelledBy: 'OPERATOR',
    });
  }
}

// ===== 3. CONTROLLER =====

@ApiTags('refunds')
@Controller('client/bookings')
export class RefundsClientController {
  constructor(private readonly service: RefundsClientService) {}

  // permission: operator-bookings.cancel | audit: none (reads only) | notifies: nobody
  @Get(':id/cancel-quote')
  @RequirePermission('operator-bookings.cancel')
  @ApiOperation({
    summary: 'What the customer gets back if the operator cancels',
    description:
      'Requires operator-bookings.cancel and an operator account; own operator only (another operator\'s ' +
      'booking answers 404). seats=1A,1B (none: every booked seat). Always 100 percent of the fare paid ' +
      'plus its GST and fee share; the operator pays it.',
  })
  quote(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query() query: OperatorQuoteQueryDto,
  ): Promise<CancelQuoteView> {
    return this.service.quote(actor, id, query.seats);
  }

  // permission: operator-bookings.cancel | audit: booking.operator-cancelled |
  // events: booking.cancelled (cancelledBy OPERATOR) and refund.updated: customer notice and
  // booking_cancelled message once, owners notice, partner booking.cancelled webhook
  @Post(':id/cancel')
  @HttpCode(200)
  @ZodApiBody(OperatorCancelDto)
  @RequirePermission('operator-bookings.cancel')
  @ApiOperation({
    summary: 'Cancel a customer booking (operator pays)',
    description:
      'Requires operator-bookings.cancel and an operator account; own operator only (404 otherwise), ' +
      'only before departure and while the trip is SCHEDULED. All seats or the seats named; reason required. ' +
      'Frees the seats at once and records a full refund (fare, GST and fee, never more than paid) with ' +
      'bearer OPERATOR, waiting for Abra approval; a partner booking is refunded to the partner wallet.',
  })
  cancel(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: OperatorCancelDto,
    @Req() request: Request,
  ): Promise<CancelResultView> {
    return this.service.cancel(actor, clientRequestInfo(request), id, body);
  }
}
