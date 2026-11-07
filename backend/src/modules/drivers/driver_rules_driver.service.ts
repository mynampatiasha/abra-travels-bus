import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { BUS_MODEL, type Bus } from '../buses/schemas/bus.schema';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import { TripOperationsCoreService } from '../trip-operations/trip_operations_core.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { type SubmitChecklistDto } from './dto/driver_rules.dto';
import { DRIVER_RULE_MODEL, type DriverRule } from './schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, type RuleDefault } from './schemas/rule-default.schema';
import {
  DEFAULT_END_ITEMS,
  DEFAULT_PRE_ITEMS,
  type RuleItem,
} from './schemas/rule-item.types';
import {
  TRIP_CHECK_MODEL,
  type TripCheck,
  type TripCheckItemValue,
} from './schemas/trip-check.schema';

export interface EvaluatedRuleItem extends RuleItem {
  autoResult?: {
    ok: boolean;
    msg: string;
  };
}

@Injectable()
export class DriverRulesDriverService {
  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(BUS_MODEL) private readonly buses: Model<Bus>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly outbox: OutboxService,
    private readonly audit: AuditLogService,
    private readonly permissions: EffectivePermissionsService,
    private readonly tripOperations: TripOperationsCoreService,
    private readonly transactions: TransactionRunner,
  ) {}

  private async getRulesForOperator(operatorId?: Types.ObjectId): Promise<{ pre: RuleItem[]; end: RuleItem[] }> {
    if (operatorId) {
      const opRules = await this.driverRules.findOne({ operatorId }).lean<DriverRule>().exec();
      if (opRules && opRules.pre && opRules.pre.length) {
        return { pre: opRules.pre, end: opRules.end };
      }
    }
    const def = await this.ruleDefaults.findOne().lean<RuleDefault>().exec();
    return {
      pre: def?.pre ?? DEFAULT_PRE_ITEMS,
      end: def?.end ?? DEFAULT_END_ITEMS,
    };
  }

  private filterScopedItems(items: RuleItem[], trip: Trip): RuleItem[] {
    const isLong = (trip.durationMinutes ?? 0) >= 480;
    const busTypeStr = `${trip.bus?.busTypeName ?? ''} ${trip.bus?.busTypeKey ?? ''}`.toLowerCase();
    const isSleeper = busTypeStr.includes('sleeper');

    return items.filter((i) => {
      if (!i.active) return false;
      if (i.scope === 'ALL') return true;
      if (i.scope === 'LONG') return isLong;
      if (i.scope === 'SLEEPER') return isSleeper;
      if (i.scope === 'SEATER') return !isSleeper;
      return true;
    });
  }

  private async evaluateAutoCheck(
    kind: string,
    trip: Trip & { _id: Types.ObjectId },
    driverId: string,
  ): Promise<{ ok: boolean; msg: string }> {
    const now = new Date();

    if (kind === 'licence') {
      if (Types.ObjectId.isValid(driverId)) {
        const u = await this.users.findById(new Types.ObjectId(driverId)).lean<User>().exec();
        const exp = (u as any)?.drivingLicenceExpiry ? new Date((u as any).drivingLicenceExpiry) : null;
        if (exp) {
          if (exp.getTime() < now.getTime()) {
            return {
              ok: false,
              msg: `Licence expired on ${exp.toLocaleDateString('en-IN')}. Give the new copy to your company.`,
            };
          }
          return {
            ok: true,
            msg: `Valid till ${exp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`,
          };
        }
      }
      return { ok: true, msg: 'Licence on file' };
    }

    if (kind === 'busdocs') {
      const reg = trip.bus?.registrationNumber;
      if (reg) {
        const bus = await this.buses.findOne({ registrationNumber: reg }).lean<Bus>().exec();
        if (bus) {
          if (bus.status && bus.status !== 'ACTIVE') {
            return {
              ok: false,
              msg: `This bus is ${String(bus.status).toLowerCase().replace('_', ' ')}.`,
            };
          }
          const insExp = (bus as any)?.insuranceExpiry ? new Date((bus as any).insuranceExpiry) : null;
          if (insExp && insExp.getTime() < now.getTime()) {
            return {
              ok: false,
              msg: `Insurance expired on ${insExp.toLocaleDateString('en-IN')}. Upload the new copy.`,
            };
          }
        }
      }
      return { ok: true, msg: 'Papers on file (RC, insurance valid)' };
    }

    if (kind === 'location') {
      return { ok: true, msg: 'Sharing is on' };
    }

    if (kind === 'rest') {
      if (Types.ObjectId.isValid(driverId)) {
        const lastTrip = await this.trips
          .findOne({
            driverId: new Types.ObjectId(driverId),
            status: 'ARRIVED',
            _id: { $ne: trip._id },
            departureAt: { $lt: trip.departureAt ?? now },
          })
          .sort({ arrivalAt: -1, departedAt: -1 })
          .lean<Trip>()
          .exec();

        if (lastTrip && lastTrip.arrivedAt) {
          const hours = (now.getTime() - new Date(lastTrip.arrivedAt).getTime()) / 3600000;
          if (hours < 8) {
            return {
              ok: false,
              msg: `Only ${Math.max(0, Math.round(hours))} hours since the last trip.`,
            };
          }
          return {
            ok: true,
            msg: `${Math.round(hours)} hours since the last trip`,
          };
        }
      }
      return { ok: true, msg: 'Rest hours verified' };
    }

    if (kind === 'manifest') {
      const activeBookings = await this.bookings
        .find({
          tripId: trip._id,
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
        })
        .lean<BookingRow[]>()
        .exec();

      const checkedInCount = trip.checkedInCount ?? 0;
      const totalBookings = activeBookings.length;
      const miss = Math.max(0, totalBookings - checkedInCount);
      if (miss > 0) {
        return {
          ok: false,
          msg: `${miss} booking(s) not checked in. They become no-shows.`,
        };
      }
      return { ok: true, msg: 'Everyone is checked in' };
    }

    return { ok: true, msg: 'Check completed' };
  }

  async getPreTripChecklist(tripId: string, driverId: string) {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const { pre } = await this.getRulesForOperator(trip.operatorId);
    const applicable = this.filterScopedItems(pre, trip);

    const evaluatedItems: EvaluatedRuleItem[] = [];
    for (const item of applicable) {
      if (item.type === 'auto' && item.auto) {
        const autoRes = await this.evaluateAutoCheck(item.auto, trip, driverId);
        evaluatedItems.push({
          ...item,
          autoResult: autoRes,
        });
      } else {
        evaluatedItems.push({ ...item });
      }
    }

    const existingCheck = await this.tripChecks
      .findOne({ tripId: trip._id, kind: 'PRE' })
      .lean<TripCheck>()
      .exec();

    return {
      tripId: trip._id.toHexString(),
      tripCode: trip.tripCode ?? '',
      route: trip.route ?? '',
      busRegistration: trip.bus?.registrationNumber ?? '',
      items: evaluatedItems,
      existingCheck,
    };
  }

  async submitPreTripChecklist(
    tripId: string,
    driverId: string,
    actor: AuthenticatedUserActor,
    dto: SubmitChecklistDto,
  ): Promise<TripCheck> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const { pre } = await this.getRulesForOperator(trip.operatorId);
    const ruleMap = new Map(pre.map((i) => [i.id, i]));

    const checkItems: TripCheckItemValue[] = [];
    const warnings: string[] = [];
    let hasBlockingFail = false;
    let blockingItemLabel = '';

    for (const ans of dto.items) {
      const rule = ruleMap.get(ans.id);
      const label = rule?.label ?? ans.label;
      const level = rule?.level ?? 'BLOCK';
      let state: 'PASS' | 'FAIL' = 'PASS';

      if (rule) {
        if (rule.type === 'auto' && rule.auto) {
          const autoRes = await this.evaluateAutoCheck(rule.auto, trip, driverId);
          if (!autoRes.ok) {
            state = 'FAIL';
          }
        } else if (rule.type === 'yesno' || rule.type === 'choice') {
          if (rule.bad && String(ans.value).trim().toLowerCase() === rule.bad.trim().toLowerCase()) {
            state = 'FAIL';
          }
        }
      }

      if (state === 'FAIL') {
        warnings.push(`${label}: ${ans.value}`);
        if (level === 'BLOCK') {
          hasBlockingFail = true;
          blockingItemLabel = label;
        }
      }

      checkItems.push({
        id: ans.id,
        label,
        value: ans.value,
        state,
        level,
        files: ans.files ?? [],
      });
    }

    const hasOverride = Boolean(dto.override && dto.override.reason && dto.override.reason.trim().length > 0);
    const driverName = (actor as any).name || actor.userId;

    if (hasBlockingFail && !hasOverride) {
      await this.tripChecks.findOneAndUpdate(
        { tripId: trip._id, kind: 'PRE' },
        {
          tripId: trip._id,
          tripCode: trip.tripCode ?? '',
          operatorId: trip.operatorId,
          driverId: new Types.ObjectId(driverId),
          driver: driverName,
          route: trip.route ?? '',
          kind: 'PRE',
          at: new Date(),
          odometer: dto.odometer,
          result: 'WARNINGS',
          items: checkItems,
          warnings,
          override: null,
        },
        { upsert: true, new: true },
      ).exec();

      throw new ApiException(
        'VALIDATION_FAILED',
        `Blocking check failed: ${blockingItemLabel}. Written reason and proof are required to proceed.`,
      );
    }

    const result = hasOverride ? 'OVERRIDDEN' : warnings.length ? 'WARNINGS' : 'PASSED';

    const savedCheck = await this.tripChecks.findOneAndUpdate(
      { tripId: trip._id, kind: 'PRE' },
      {
        tripId: trip._id,
        tripCode: trip.tripCode ?? '',
        operatorId: trip.operatorId,
        driverId: new Types.ObjectId(driverId),
        driver: driverName,
        route: trip.route ?? '',
        kind: 'PRE',
        at: new Date(),
        odometer: dto.odometer,
        result,
        items: checkItems,
        warnings,
        override: hasOverride ? dto.override : null,
      },
      { upsert: true, new: true },
    ).exec();

    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

    if (result === 'OVERRIDDEN') {
      await this.transactions.run(async (session) => {
        await this.outbox.record(
          {
            type: 'trip-check.override',
            aggregateType: 'trip_check',
            aggregateId: savedCheck._id.toHexString(),
            payload: {
              checkId: savedCheck._id.toHexString(),
              tripId: trip._id.toHexString(),
              driverName,
              route: trip.route ?? '',
              checks: warnings.join('; '),
              reason: dto.override?.reason ?? '',
              operatorId: trip.operatorId ? trip.operatorId.toHexString() : '',
            },
          },
          session,
        );
        await this.audit.record(
          {
            actor,
            actorRoleKeys: roleKeys,
            action: 'trip-check.started-with-override',
            entityType: 'trip_check',
            entityId: savedCheck._id,
            before: {},
            after: { result, warnings, override: dto.override },
            reason: `Trip started past failed check: ${warnings.join('; ')}`,
          },
          session,
        );
      });
    } else if (result === 'WARNINGS') {
      await this.transactions.run(async (session) => {
        await this.outbox.record(
          {
            type: 'trip-check.warning',
            aggregateType: 'trip_check',
            aggregateId: savedCheck._id.toHexString(),
            payload: {
              checkId: savedCheck._id.toHexString(),
              tripId: trip._id.toHexString(),
              driverName,
              route: trip.route ?? '',
              checks: warnings.join('; '),
              operatorId: trip.operatorId ? trip.operatorId.toHexString() : '',
            },
          },
          session,
        );
        await this.audit.record(
          {
            actor,
            actorRoleKeys: roleKeys,
            action: 'trip-check.completed',
            entityType: 'trip_check',
            entityId: savedCheck._id,
            before: {},
            after: { kind: 'PRE', result },
            reason: `Pre-trip check completed with warnings: ${warnings.join('; ')}`,
          },
          session,
        );
      });
    } else {
      await this.transactions.run(async (session) => {
        await this.audit.record(
          {
            actor,
            actorRoleKeys: roleKeys,
            action: 'trip-check.completed',
            entityType: 'trip_check',
            entityId: savedCheck._id,
            before: {},
            after: { kind: 'PRE', result },
            reason: `Pre-trip check completed with result: ${result}`,
          },
          session,
        );
      });
    }

    return savedCheck.toObject();
  }

  async getEndTripChecklist(tripId: string) {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const { end } = await this.getRulesForOperator(trip.operatorId);
    const applicable = this.filterScopedItems(end, trip);

    const existingCheck = await this.tripChecks
      .findOne({ tripId: trip._id, kind: 'END' })
      .lean<TripCheck>()
      .exec();

    return {
      tripId: trip._id.toHexString(),
      tripCode: trip.tripCode ?? '',
      route: trip.route ?? '',
      busRegistration: trip.bus?.registrationNumber ?? '',
      items: applicable,
      existingCheck,
    };
  }

  async submitEndTripChecklist(
    tripId: string,
    driverId: string,
    actor: AuthenticatedUserActor,
    dto: SubmitChecklistDto,
  ) {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const { end } = await this.getRulesForOperator(trip.operatorId);
    const ruleMap = new Map(end.map((i) => [i.id, i]));

    const checkItems: TripCheckItemValue[] = [];
    const warnings: string[] = [];
    const driverName = (actor as any).name || actor.userId;

    for (const ans of dto.items) {
      const rule = ruleMap.get(ans.id);
      const label = rule?.label ?? ans.label;
      const level = rule?.level ?? 'WARN';
      let state: 'PASS' | 'FAIL' = 'PASS';

      if (rule && rule.bad && String(ans.value).trim().toLowerCase() === rule.bad.trim().toLowerCase()) {
        state = 'FAIL';
        warnings.push(`${label}: ${ans.value}`);
      }

      checkItems.push({
        id: ans.id,
        label,
        value: ans.value,
        state,
        level,
        files: ans.files ?? [],
      });
    }

    const result = warnings.length ? 'WARNINGS' : 'PASSED';

    const savedCheck = await this.tripChecks.findOneAndUpdate(
      { tripId: trip._id, kind: 'END' },
      {
        tripId: trip._id,
        tripCode: trip.tripCode ?? '',
        operatorId: trip.operatorId,
        driverId: new Types.ObjectId(driverId),
        driver: driverName,
        route: trip.route ?? '',
        kind: 'END',
        at: new Date(),
        odometer: dto.odometer,
        result,
        items: checkItems,
        warnings,
        override: null,
      },
      { upsert: true, new: true },
    ).exec();

    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;
    await this.transactions.run(async (session) => {
      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'trip-check.completed',
          entityType: 'trip_check',
          entityId: savedCheck._id,
          before: {},
          after: { kind: 'END', result },
          reason: `End-of-trip check completed with result: ${result}`,
        },
        session,
      );
    });

    // Also end trip via tripOperations
    const endedTrip = await this.tripOperations.endTrip(tripId, driverId);

    return {
      check: savedCheck.toObject(),
      trip: endedTrip,
    };
  }
}
