import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import { TripOperationsCoreService } from '../trip-operations/trip_operations_core.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { applicableItems } from './driver_rules_effective';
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
  type TripCheckDocument,
  type TripCheckItemValue,
} from './schemas/trip-check.schema';
import { crewIdsOfUser, isUserCrewOfTrip } from './driver_identity';

/** Phase 5 trip statuses, read only. "Before you start": the trip has not left yet. */
const PRE_TRIP_STATUSES: readonly string[] = ['SCHEDULED', 'BOARDING'];
/** "End of trip": the bus has left (a trip that is already ARRIVED is only accepted while no end check is saved). */
const END_TRIP_STATUSES: readonly string[] = ['DEPARTED', 'IN_TRANSIT', 'DELAYED', 'ARRIVED'];

export const LICENCE_MISSING_MSG = 'No licence expiry date on file. Ask your operator to add it.';
export const BUS_PAPERS_MISSING_MSG = 'No bus papers on file for this bus. Ask your operator to add them.';
export const LOCATION_QUESTION_MSG = 'Is location sharing on? Switch it on in your phone settings, then answer Yes.';
export const END_ALREADY_SENT_MSG = 'End of trip was already sent for this trip and cannot be changed.';

export interface AutoCheckResult {
  ok: boolean;
  msg: string;
  /** The server cannot know the answer: the driver must answer yes in the submission. */
  needsAnswer?: boolean;
}

function isDuplicateKey(e: unknown): boolean {
  return Boolean(e) && typeof e === 'object' && (e as { code?: number }).code === 11000;
}

export interface EvaluatedRuleItem extends RuleItem {
  autoResult?: AutoCheckResult;
  /** Set when the driver has to answer an automatic item (e.g. location sharing). */
  hint?: string;
}

@Injectable()
export class DriverRulesDriverService {
  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectConnection() private readonly connection: Connection,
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
    return applicableItems(items, trip);
  }

  private async evaluateAutoCheck(
    kind: string,
    trip: Trip & { _id: Types.ObjectId },
    driverId: string,
  ): Promise<AutoCheckResult> {
    const now = new Date();

    if (kind === 'licence') {
      if (Types.ObjectId.isValid(driverId)) {
        const crew = await this.connection
          .collection('operator_crew')
          .findOne({ userId: new Types.ObjectId(driverId), isDeleted: { $ne: true } });
        if (crew) {
          const docs = await this.connection
            .collection('crew_documents')
            .find({ crewId: crew._id, docType: 'DRIVING_LICENCE', isDeleted: { $ne: true } })
            .toArray();
          const dated = docs.filter((d) => d.validTill).map((d) => new Date(d.validTill as Date));
          // The licence end date the operator typed on the driver's record counts too
          if (crew.licenseExpiryDate) dated.push(new Date(crew.licenseExpiryDate as Date));
          if (dated.length) {
            const latest = new Date(Math.max(...dated.map((d) => d.getTime())));
            if (latest.getTime() < now.getTime()) {
              return {
                ok: false,
                msg: `Licence expired on ${latest.toLocaleDateString('en-IN')}. Give the new copy to your company.`,
              };
            }
            return {
              ok: true,
              msg: `Valid till ${latest.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`,
            };
          }
        }
      }
      return { ok: false, msg: LICENCE_MISSING_MSG };
    }

    if (kind === 'busdocs') {
      if (trip.busId) {
        const bus = await this.connection.collection('buses').findOne({ _id: trip.busId });
        if (bus && bus.status && bus.status !== 'ACTIVE') {
          return {
            ok: false,
            msg: `This bus is ${String(bus.status).toLowerCase().replace(/_/g, ' ')}.`,
          };
        }
        const docs = await this.connection
          .collection('bus_documents')
          .find({ busId: trip.busId, isDeleted: { $ne: true } })
          .toArray();
        const expired = docs.filter((d) => d.validTill && new Date(d.validTill as Date).getTime() < now.getTime());
        if (expired.length) {
          const names = expired.map((d) => String(d.docName ?? d.docType)).join(', ');
          return { ok: false, msg: `Expired: ${names}. Upload the new copy.` };
        }
        const dated = docs.filter((d) => d.validTill);
        if (dated.length) {
          return { ok: true, msg: 'Papers on file and valid' };
        }
      }
      return { ok: false, msg: BUS_PAPERS_MISSING_MSG };
    }

    if (kind === 'location') {
      return { ok: false, needsAnswer: true, msg: LOCATION_QUESTION_MSG };
    }

    if (kind === 'rest') {
      if (Types.ObjectId.isValid(driverId)) {
        const lastTrip = await this.trips
          .findOne({
            driverId: { $in: await crewIdsOfUser(this.connection, driverId) },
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
      // Check-ins are counted per passenger, so compare with passengers, not bookings
      const totalPassengers = activeBookings.reduce(
        (sum, booking) =>
          sum + (booking.passengers ?? []).filter((passenger) => passenger.status !== 'CANCELLED').length,
        0,
      );
      const miss = Math.max(0, totalPassengers - checkedInCount);
      if (miss > 0) {
        return {
          ok: false,
          msg: `${miss} passenger(s) not checked in. They become no-shows.`,
        };
      }
      return { ok: true, msg: 'Everyone is checked in' };
    }

    return { ok: false, msg: 'This automatic check is not set up. Ask your operator or Abra support.' };
  }

  /** The person's name for reports: their account, their crew record, then the trip's driver. */
  private async nameOfDriver(userId: string, trip: Trip): Promise<string> {
    if (Types.ObjectId.isValid(userId)) {
      const oid = new Types.ObjectId(userId);
      const user = await this.connection
        .collection<{ name?: string | null }>('users')
        .findOne({ _id: oid }, { projection: { name: 1 } });
      if (user?.name) return user.name;
      const crew = await this.connection
        .collection<{ name?: string }>('operator_crew')
        .findOne({ userId: oid, isDeleted: { $ne: true } } as object, { projection: { name: 1 } });
      if (crew?.name) return crew.name;
    }
    return trip.driverName ?? 'Driver';
  }

  private async assertAssigned(trip: Trip, driverId: string): Promise<void> {
    if (!(await isUserCrewOfTrip(this.connection, trip, driverId))) {
      throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
    }
  }

  async getPreTripChecklist(tripId: string, driverId: string) {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    await this.assertAssigned(trip, driverId);

    const { pre } = await this.getRulesForOperator(trip.operatorId);
    const applicable = this.filterScopedItems(pre, trip);

    const evaluatedItems: EvaluatedRuleItem[] = [];
    for (const item of applicable) {
      if (item.type === 'auto' && item.auto) {
        const autoRes = await this.evaluateAutoCheck(item.auto, trip, driverId);
        if (autoRes.needsAnswer) {
          // The server cannot know: show it as a question the driver answers
          evaluatedItems.push({ ...item, type: 'yesno', bad: 'No', hint: autoRes.msg });
        } else {
          evaluatedItems.push({ ...item, autoResult: autoRes });
        }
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

    await this.assertAssigned(trip, driverId);

    // "Before you start" only makes sense before the bus leaves (Phase 5 statuses, read only)
    if (!PRE_TRIP_STATUSES.includes(trip.status as string)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        'This trip has already left or is closed, so "Before you start" can no longer be sent.',
      );
    }

    const { pre } = await this.getRulesForOperator(trip.operatorId);
    const applicable = applicableItems(pre, trip);
    const answers = new Map(dto.items.map((a) => [a.id, a]));

    const checkItems: TripCheckItemValue[] = [];
    const warnings: string[] = [];
    const blockingFails: RuleItem[] = [];

    for (const rule of applicable) {
      const ans = answers.get(rule.id);
      let state: 'PASS' | 'FAIL' = 'PASS';
      let value: unknown = ans?.value;

      if (rule.type === 'auto' && rule.auto) {
        const autoRes = await this.evaluateAutoCheck(rule.auto, trip, driverId);
        if (autoRes.needsAnswer) {
          if (!ans) {
            value = 'Not answered';
            state = 'FAIL';
          } else if (String(ans.value).trim().toLowerCase() === 'yes') {
            value = 'Yes';
          } else {
            value = String(ans.value);
            state = 'FAIL';
          }
        } else {
          value = autoRes.msg;
          if (!autoRes.ok) state = 'FAIL';
        }
      } else if (!ans) {
        // Not answered: a blocking item that is left empty counts as failed
        if (rule.level !== 'BLOCK') continue;
        state = 'FAIL';
        value = 'Not answered';
      } else if (
        (rule.type === 'yesno' || rule.type === 'choice') &&
        rule.bad &&
        String(ans.value).trim().toLowerCase() === rule.bad.trim().toLowerCase()
      ) {
        state = 'FAIL';
      }

      if (state === 'FAIL') {
        warnings.push(`${rule.label}: ${String(value)}`);
        if (rule.level === 'BLOCK') blockingFails.push(rule);
      }

      checkItems.push({
        id: rule.id,
        label: rule.label,
        value,
        state,
        level: rule.level,
        files: ans?.files ?? [],
      });
    }

    const hasBlockingFail = blockingFails.length > 0;
    const hasOverride = Boolean(dto.override && dto.override.reason && dto.override.reason.trim().length > 0);
    const driverName = await this.nameOfDriver(actor.userId, trip);
    const lockedFail = blockingFails.find((i) => i.locked);

    if (hasBlockingFail && (!hasOverride || lockedFail)) {
      await this.saveCheckKeepingHistory(trip._id, 'PRE', {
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
      });

      throw new ApiException(
        'VALIDATION_FAILED',
        lockedFail
          ? `${lockedFail.label}: this check is part of Abra's minimum and cannot be overridden. Fix it before you start.`
          : `${blockingFails[0]?.label ?? 'A check'}: this must be fixed before you start. If you must go, write the reason and add a photo.`,
      );
    }

    const result = hasBlockingFail && hasOverride ? 'OVERRIDDEN' : warnings.length ? 'WARNINGS' : 'PASSED';

    const savedCheck = await this.saveCheckKeepingHistory(trip._id, 'PRE', {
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
      override: hasBlockingFail && hasOverride ? dto.override : null,
    });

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

  async getEndTripChecklist(tripId: string, driverId: string) {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    await this.assertAssigned(trip, driverId);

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

    await this.assertAssigned(trip, driverId);

    // "End of trip" only after the bus has left; once it is saved the record is final
    const status = trip.status as string;
    if (!END_TRIP_STATUSES.includes(status)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        'This trip has not left yet, so "End of trip" cannot be sent.',
      );
    }
    const alreadyEnded = await this.tripChecks.exists({ tripId: trip._id, kind: 'END' }).exec();
    if (alreadyEnded) {
      throw new ApiException('VALIDATION_FAILED', END_ALREADY_SENT_MSG);
    }

    const { end } = await this.getRulesForOperator(trip.operatorId);
    const ruleMap = new Map(end.map((i) => [i.id, i]));

    const checkItems: TripCheckItemValue[] = [];
    const warnings: string[] = [];
    const driverName = await this.nameOfDriver(actor.userId, trip);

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

    // End the trip first (Phase 5): if it refuses, nothing of the end check is saved
    const endedTrip = await this.tripOperations.endTrip(tripId, driverId);

    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;
    let savedCheck: Awaited<ReturnType<typeof this.tripChecks.create>>[number];
    try {
      savedCheck = await this.transactions.run(async (session) => {
      const [created] = await this.tripChecks.create(
        [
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
        ],
        { session },
      );
      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'trip-check.completed',
          entityType: 'trip_check',
          entityId: created!._id,
          before: {},
          after: { kind: 'END', result },
          reason: `End-of-trip check completed with result: ${result}`,
        },
        session,
      );
      return created!;
      });
    } catch (e) {
      if (isDuplicateKey(e)) throw new ApiException('VALIDATION_FAILED', END_ALREADY_SENT_MSG);
      throw e;
    }

    return {
      check: savedCheck.toObject(),
      trip: endedTrip,
    };
  }

  /**
   * Saves a PRE check. If one is already saved its earlier answers, override reason and failed items are
   * pushed to `history` instead of being lost.
   *
   * Race-free: one atomic update-with-pipeline on a single document. The database itself pushes the record
   * that is current at that instant into `history` and sets the new answers, so any number of simultaneous
   * sends are applied one after another (each one's previous becomes the next one's history entry). When
   * there is no record yet it is created by the same statement (upsert); if two first sends both try to create
   * it at the very same moment the unique index lets only one succeed and the other simply runs again, now as a
   * re-send. Nothing is read first, so nothing can be overwritten from a stale read.
   */
  private async saveCheckKeepingHistory(
    tripId: Types.ObjectId,
    kind: 'PRE',
    fields: Record<string, unknown>,
  ): Promise<TripCheckDocument> {
    const now = new Date();
    const setStage: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (k === 'tripId' || k === 'kind') continue; // filter equality already sets them on insert
      setStage[k] = { $literal: v === undefined ? null : v };
    }
    const hadPrevious = { $ne: [{ $type: '$result' }, 'missing'] };
    const pipeline = [
      {
        $set: {
          history: {
            $concatArrays: [
              { $ifNull: ['$history', []] },
              {
                $cond: [
                  hadPrevious,
                  [
                    {
                      at: '$at',
                      driverId: '$driverId',
                      driver: '$driver',
                      odometer: '$odometer',
                      result: '$result',
                      items: { $ifNull: ['$items', []] },
                      warnings: { $ifNull: ['$warnings', []] },
                      override: { $ifNull: ['$override', null] },
                    },
                  ],
                  [],
                ],
              },
            ],
          },
          createdAt: { $ifNull: ['$createdAt', now] },
          updatedAt: now,
        },
      },
      { $set: setStage },
    ];
    // Only a lost race between two creating upserts can fail here (E11000); it is retried a few times
    for (let attempt = 0; ; attempt++) {
      try {
        const saved = await this.tripChecks
          .findOneAndUpdate({ tripId, kind }, pipeline as any, { upsert: true, returnDocument: 'after', updatePipeline: true })
          .exec();
        if (saved) return saved;
        throw new Error('The check could not be saved');
      } catch (e) {
        if (isDuplicateKey(e) && attempt < 10) continue;
        throw e;
      }
    }
  }
}
