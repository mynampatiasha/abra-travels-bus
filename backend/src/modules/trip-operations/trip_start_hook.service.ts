import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { applicableItems } from '../drivers/driver_rules_effective';
import { DRIVER_RULE_MODEL, type DriverRule } from '../drivers/schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, type RuleDefault } from '../drivers/schemas/rule-default.schema';
import { DEFAULT_PRE_ITEMS, type RuleItem } from '../drivers/schemas/rule-item.types';
import { TRIP_CHECK_MODEL, type TripCheck } from '../drivers/schemas/trip-check.schema';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';

export interface CanStartTripResult {
  allowed: boolean;
  reason?: string;
}

/**
 * C14 / C30: the pre-trip checklist stands in front of departure. A trip may leave when the driver's
 * "Before you start" check has no failed or unanswered blocking item (an override with a written
 * reason is accepted for items that are not part of Abra's locked minimum).
 */
@Injectable()
export class TripStartHookService {
  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
  ) {}

  private async preItems(operatorId?: Types.ObjectId): Promise<RuleItem[]> {
    if (operatorId) {
      const own = await this.driverRules.findOne({ operatorId }).lean<DriverRule>().exec();
      if (own?.pre?.length) return own.pre;
    }
    const def = await this.ruleDefaults.findOne().lean<RuleDefault>().exec();
    return def?.pre ?? DEFAULT_PRE_ITEMS;
  }

  async canStartTrip(tripId: string, _driverId: string): Promise<CanStartTripResult> {
    if (!tripId || !Types.ObjectId.isValid(tripId)) {
      return { allowed: true };
    }
    const tOid = new Types.ObjectId(tripId);
    const trip = await this.trips.findById(tOid).lean<Trip>().exec();
    if (!trip) {
      return { allowed: true };
    }

    // Automatic items are judged when the driver sends the check; here only items the driver must answer matter.
    const blocking = applicableItems(await this.preItems(trip.operatorId), trip).filter(
      (i) => i.level === 'BLOCK',
    );
    const check = await this.tripChecks
      .findOne({ tripId: tOid, kind: 'PRE' })
      .sort({ at: -1 })
      .lean<TripCheck>()
      .exec();

    if (!check) {
      if (blocking.length === 0) return { allowed: true };
      return {
        allowed: false,
        reason: 'Fill in "Before you start" first. Your company needs the checklist done before the bus leaves.',
      };
    }

    const hasOverride = check.result === 'OVERRIDDEN' && Boolean(check.override?.reason?.trim());
    const items = check.items ?? [];
    const failed = items.find((i) => i.level === 'BLOCK' && i.state === 'FAIL');
    if (failed && !hasOverride) {
      return {
        allowed: false,
        reason: `You cannot start yet: "${failed.label}" is not OK. Fix it and send the checklist again.`,
      };
    }
    const unanswered = blocking.find((b) => !items.some((i) => i.id === b.id));
    if (unanswered) {
      return {
        allowed: false,
        reason: `You cannot start yet: "${unanswered.label}" is not answered. Open "Before you start" and answer it.`,
      };
    }
    return { allowed: true };
  }
}
