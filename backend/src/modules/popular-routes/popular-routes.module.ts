import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { POPULAR_ROUTE_MODEL, popularRouteSchema } from './schemas/popular-route.schema';
import { PopularRoutesService } from './services/popular-routes.service';
import { PopularRoutesController } from './controllers/popular-routes.controller';
import { CommissionsModule } from '../commissions/commission_admin_manage';
import { RbacModule } from '../rbac/rbac.module';
import { PopularRoutesAdminManageController } from './popular_routes_admin_manage';
import { PopularRoutesAdminManageService } from './popular_routes_admin_manage.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: POPULAR_ROUTE_MODEL, schema: popularRouteSchema }]),
    CommissionsModule,
    RbacModule,
  ],
  controllers: [PopularRoutesController, PopularRoutesAdminManageController],
  providers: [PopularRoutesService, PopularRoutesAdminManageService],
  exports: [PopularRoutesService],
})
export class PopularRoutesModule {}
