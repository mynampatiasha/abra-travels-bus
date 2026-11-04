import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import {
  type CancelQuoteView,
  type CancelResultView,
  type RefundView,
  RefundsCustomerService,
} from './refunds_customer.service';

/*
 * The customer's Cancel booking and Refund status screens (plan F.14 to F.16). The server works
 * out every amount; the app only shows it.
 */

class QuoteQueryDto extends createZodDto(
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

class CancelDto extends createZodDto(
  z.object({
    seatIds: z.array(z.string().trim().min(1).max(20)).min(1).max(6),
    reason: z.string().trim().min(2).max(200),
  }),
) {}

@ApiTags('refunds')
@AuthenticatedOnly()
@Controller('customer')
export class RefundsCustomerController {
  constructor(private readonly service: RefundsCustomerService) {}

  // Customer, own booking only. No audit, no message: it only reads.
  @Get('bookings/:bookingId/cancel-quote')
  @ApiOperation({
    summary: 'What cancelling these seats gives back',
    description:
      'Customer, own booking. seats=1A,1B (none: every booked seat). The refund percent comes from the refund slabs the ' +
      'booking was sold under and the hours left before departure. GST and the convenience fee are not refunded.',
  })
  quote(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
    @Query() query: QuoteQueryDto,
  ): Promise<CancelQuoteView> {
    return this.service.quote(actor, bookingId, query.seats);
  }

  // Customer, own booking. Audit booking.cancelled or booking.seats-cancelled. Events booking.cancelled and
  // refund.updated (operator notice, customer notice, WhatsApp and email booking_cancelled).
  @Post('bookings/:bookingId/cancel')
  @ZodApiBody(CancelDto)
  @ApiOperation({
    summary: 'Cancel seats',
    description:
      'Customer, own booking, before departure. Cancels the seats (all or some passengers), puts them back on sale at ' +
      'once and records a refund waiting for approval. Returns the booking status, the seats left and the refund.',
  })
  cancel(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
    @Body() body: CancelDto,
    @Req() request: Request,
  ): Promise<CancelResultView> {
    return this.service.cancel(actor, clientRequestInfo(request), bookingId, body);
  }

  @Get('refunds/:bookingId')
  @ApiOperation({
    summary: 'Refunds of my booking',
    description: 'Customer, own booking. Newest first, with status and reference.',
  })
  refunds(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
  ): Promise<RefundView[]> {
    return this.service.refunds(actor, bookingId);
  }
}
