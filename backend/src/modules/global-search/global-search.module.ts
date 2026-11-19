import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BOOKING_MODEL, bookingSchema } from '../bookings/bookings_customer.service';
import { BUS_MODEL, busSchema } from '../buses/schemas/bus.schema';
import { OPERATOR_MODEL, operatorSchema } from '../operators/schemas/operator.schema';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { RbacModule } from '../rbac/rbac.module';
import {
  SUPPORT_TICKET_MODEL,
  supportTicketSchema,
} from '../support/support_admin_manage.service';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { USER_MODEL, userSchema } from '../users/schemas/user.schema';
import { GlobalSearchAdminController } from './global_search_admin_manage';
import { GlobalSearchAdminManageService } from './global_search_admin_manage.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BOOKING_MODEL, schema: bookingSchema },
      { name: OPERATOR_MODEL, schema: operatorSchema },
      { name: BUS_MODEL, schema: busSchema },
      { name: TRIP_MODEL, schema: tripSchema },
      { name: USER_MODEL, schema: userSchema },
      { name: SUPPORT_TICKET_MODEL, schema: supportTicketSchema },
    ]),
    RbacModule,
    RateLimitModule,
  ],
  controllers: [GlobalSearchAdminController],
  providers: [GlobalSearchAdminManageService],
  exports: [GlobalSearchAdminManageService],
})
export class GlobalSearchModule {}
