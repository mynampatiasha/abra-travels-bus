import { Module, type OnModuleInit } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import { CommissionsModule } from '../commissions/commission_admin_manage';
import { RealtimeModule } from '../realtime/live_updates_channel';
import { TopicAuthorizerRegistry } from '../realtime/live_updates_channel.service';
import { SeatLocksController, SeatMapController } from './seat_locks_customer';
import {
  SEAT_LOCK_GROUP_MODEL,
  SeatLocksService,
  seatLockGroupSchema,
} from './seat_locks_customer.service';

/**
 * `inventory`: Inventory and booking domain (documentation/architecture.md section 5 and
 * seat-locking.md). The seat map of a trip and the 10 minute seat hold for customers. The seats
 * themselves (`seat_inventory`) are made by the trips module when a trip is published.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: SEAT_LOCK_GROUP_MODEL, schema: seatLockGroupSchema }]), RealtimeModule, CommissionsModule],
  controllers: [SeatMapController, SeatLocksController],
  providers: [SeatLocksService],
  exports: [SeatLocksService],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly topics: TopicAuthorizerRegistry,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * Anyone signed in may follow the seats of a trip that exists: the seat map is public. The
   * messages carry only the trip id (`seat.changed`); the app fetches the map itself.
   */
  onModuleInit(): void {
    this.topics.register({
      kind: 'trip',
      authorize: async (_subject, id) =>
        Types.ObjectId.isValid(id) &&
        (await this.connection.collection('trips').countDocuments({ _id: new Types.ObjectId(id) }, { limit: 1 })) > 0,
    });
  }
}
