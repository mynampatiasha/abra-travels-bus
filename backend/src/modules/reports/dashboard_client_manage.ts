import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  DashboardClientManageService,
  type OperatorDashboardView,
} from './dashboard_client_manage.service';

/** The operator of the signed-in user; staff and customers are refused. */
export function ownOperator(actor: AuthenticatedUserActor): Types.ObjectId {
  if (
    actor.userType !== 'OPERATOR_STAFF' ||
    !actor.operatorId ||
    !Types.ObjectId.isValid(actor.operatorId)
  ) {
    throw new ApiException(
      'PERMISSION_DENIED',
      'Only an operator account can open the operator dashboard.',
    );
  }
  return new Types.ObjectId(actor.operatorId);
}

/** Operator dashboard (master plan E.1): own operator only. */
@ApiTags('client-dashboard')
@Controller('client/dashboard')
export class DashboardClientManageController {
  constructor(private readonly dashboard: DashboardClientManageService) {}

  @Get()
  @RequirePermission('bookings.read')
  @ApiOperation({
    summary: 'Number cards, items that need attention and charts of the caller operator',
  })
  view(@CurrentActor() actor: AuthenticatedUserActor): Promise<OperatorDashboardView> {
    return this.dashboard.dashboard(ownOperator(actor));
  }
}
