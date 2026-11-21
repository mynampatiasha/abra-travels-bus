import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Connection, Types } from 'mongoose';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { objectIdString } from '../../common/pipes/list-query';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  type CalculationResult,
  CommissionService,
  MAX_SEATS,
  MIN_SEATS,
} from './commission_admin_manage.service';

export class ClientCalculateDto extends createZodDto(
  z.object({
    farePerSeatPaise: z
      .number({ error: 'Enter your fare per seat.' })
      .int()
      .min(0)
      .max(100_000_000),
    seats: z.number().int().min(MIN_SEATS).max(MAX_SEATS).default(1),
    routeId: objectIdString.optional(),
    busTypeId: objectIdString.optional(),
  }),
) {}

function ownOperator(actor: AuthenticatedUserActor): Types.ObjectId {
  if (
    actor.userType !== 'OPERATOR_STAFF' ||
    !actor.operatorId ||
    !Types.ObjectId.isValid(actor.operatorId)
  ) {
    throw new ApiException('PERMISSION_DENIED', 'Only an operator account can open this page.');
  }
  return new Types.ObjectId(actor.operatorId);
}

/**
 * Commission for operators (master plan E.17): the rules that apply to the caller's own operator
 * (read-only, set by Abra) and the price calculator. The operator id always comes from the
 * signed-in user; a route of another operator is refused.
 */
@ApiTags('client-commission')
@Controller('client/commission')
export class CommissionClientManageController {
  constructor(
    private readonly commission: CommissionService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private async ownRoutes(
    operatorId: Types.ObjectId,
  ): Promise<Array<{ id: string; name: string }>> {
    const routes = await this.connection
      .collection<{
        _id: Types.ObjectId;
        originCityId: Types.ObjectId;
        destinationCityId: Types.ObjectId;
      }>('routes')
      .find(
        { operatorId, status: 'ACTIVE', isDeleted: { $ne: true } },
        { projection: { originCityId: 1, destinationCityId: 1 } },
      )
      .toArray();
    const cities = await this.connection
      .collection<{ _id: Types.ObjectId; name: string }>('cities')
      .find(
        { _id: { $in: routes.flatMap((r) => [r.originCityId, r.destinationCityId]) } },
        { projection: { name: 1 } },
      )
      .toArray();
    const name = new Map(cities.map((c) => [c._id.toHexString(), c.name]));
    return routes.map((r) => ({
      id: r._id.toHexString(),
      name: `${name.get(String(r.originCityId)) ?? '?'} to ${name.get(String(r.destinationCityId)) ?? '?'}`,
    }));
  }

  @Get()
  @RequirePermission('fares.read')
  @ApiOperation({
    summary:
      'The commission rules that apply to you, your routes and the bus types (for the calculator)',
  })
  async view(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = ownOperator(actor);
    const [routes, rules, defaultRule, busTypes] = await Promise.all([
      this.ownRoutes(operatorId),
      this.commission.list({ status: 'ACTIVE', page: 1, pageSize: 100 }),
      this.commission.getDefault(),
      this.connection
        .collection<{ _id: Types.ObjectId; name: string }>('bus_types')
        .find(
          { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
          { projection: { name: 1 } },
        )
        .toArray(),
    ]);
    const routeIds = new Set(routes.map((r) => r.id));
    const mine = rules.items.filter(
      (r) =>
        (r.scope === 'OPERATOR' && r.targetId === operatorId.toHexString()) ||
        (r.scope === 'ROUTE' && routeIds.has(r.targetId)) ||
        r.scope === 'BUS_TYPE',
    );
    return {
      rules: mine.map((r) => ({
        id: r.id,
        scope: r.scope,
        targetName: r.targetName,
        commission: r.commission,
        effectiveFrom: r.effectiveFrom,
      })),
      default: defaultRule,
      routes,
      busTypes: busTypes.map((b) => ({ id: b._id.toHexString(), name: b.name })),
    };
  }

  @Post('calculate')
  @HttpCode(200)
  @RequirePermission('fares.read')
  @ApiOperation({
    summary:
      'What the customer pays and what you receive for a fare (the rule that applies to you)',
  })
  async calculate(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: ClientCalculateDto,
  ): Promise<Omit<CalculationResult, 'ruleCopy'>> {
    const operatorId = ownOperator(actor);
    if (body.routeId && !(await this.ownRoutes(operatorId)).some((r) => r.id === body.routeId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Route not found.');
    }
    const result = await this.commission.calculate({
      ...body,
      operatorId: operatorId.toHexString(),
    });
    const { ruleCopy: _ruleCopy, ...rest } = result;
    void _ruleCopy;
    return rest;
  }
}
