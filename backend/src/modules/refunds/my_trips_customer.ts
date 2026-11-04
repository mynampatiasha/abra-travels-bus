import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { MY_TRIP_TABS, type MyTripView, MyTripsCustomerService } from './my_trips_customer.service';

/* My Trips (plan F.13, F.14): the three tabs and one booking with its refunds. Read only. */

class MyTripsQueryDto extends createZodDto(
  z.object({
    tab: z.enum(MY_TRIP_TABS).default('upcoming'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  }),
) {}

@ApiTags('refunds')
@AuthenticatedOnly()
@Controller('customer/bookings')
export class MyTripsCustomerController {
  constructor(private readonly service: MyTripsCustomerService) {}

  @Get()
  @ApiOperation({
    summary: 'My trips',
    description:
      'Customer. tab is upcoming (default), completed or cancelled. A booking with some seats cancelled shows under ' +
      'Cancelled too. Each item has the ticket, the seat fares, the cancelled seats and the refunds.',
  })
  list(@CurrentActor() actor: AuthenticatedUserActor, @Query() query: MyTripsQueryDto) {
    return this.service.list(actor, query);
  }

  @Get(':bookingId')
  @ApiOperation({
    summary: 'One of my trips',
    description: 'Customer, own paid booking, in any status after payment.',
  })
  read(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('bookingId') bookingId: string,
  ): Promise<MyTripView> {
    return this.service.read(actor, bookingId);
  }
}
