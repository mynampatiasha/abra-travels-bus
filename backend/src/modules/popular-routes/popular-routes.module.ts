import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  POPULAR_ROUTE_MODEL,
  popularRouteSchema,
} from './schemas/popular-route.schema';
import { PopularRoutesService } from './services/popular-routes.service';
import { PopularRoutesController } from './controllers/popular-routes.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: POPULAR_ROUTE_MODEL, schema: popularRouteSchema },
    ]),
  ],
  controllers: [PopularRoutesController],
  providers: [PopularRoutesService],
  exports: [PopularRoutesService],
})
export class PopularRoutesModule {}
