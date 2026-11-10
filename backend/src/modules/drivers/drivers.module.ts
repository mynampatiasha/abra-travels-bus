import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CheckInModule } from '../check-in/check-in.module';
import { TripOperationsModule } from '../trip-operations/trip-operations.module';
import { TRIP_MODEL, tripSchema } from '../trips/schemas/trip.schema';
import { DriverCoreDriverController } from './driver_core_driver';
import { DriverCoreDriverService } from './driver_core_driver.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: TRIP_MODEL, schema: tripSchema }]),
    CheckInModule,
    TripOperationsModule,
  ],
  controllers: [DriverCoreDriverController],
  providers: [DriverCoreDriverService],
  exports: [DriverCoreDriverService],
})
export class DriversModule {}