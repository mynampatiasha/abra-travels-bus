import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppConfigModule } from '../../config/app-config.module';
import { BookingsModule } from '../bookings/bookings.module';
import { RbacModule } from '../rbac/rbac.module';
import { TripsModule } from '../trips/trips.module';
import { CHECK_IN_MODEL, checkInRecordSchema } from './schemas/check-in.schema';
import { CheckInCoreService } from './check_in_core.service';

/**
 * `check-in` - Passenger boarding and ticket verification (Phase 5).
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: CHECK_IN_MODEL, schema: checkInRecordSchema }]),
    BookingsModule,
    TripsModule,
    AppConfigModule,
    RbacModule,
  ],
  providers: [CheckInCoreService],
  exports: [CheckInCoreService, MongooseModule],
})
export class CheckInModule {}
