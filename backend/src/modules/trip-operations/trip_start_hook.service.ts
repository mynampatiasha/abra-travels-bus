import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { TRIP_CHECK_MODEL, type TripCheck } from '../drivers/schemas/trip-check.schema';

export interface CanStartTripResult {
  allowed: boolean;
  reason?: string;
}

/**
 * C14 / C30 contract hook for Phase 9 pre-trip checklist enforcement.
 * Checks if any blocking items failed without an override reason.
 */
@Injectable()
export class TripStartHookService {
  constructor(
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
  ) {}

  async canStartTrip(tripId: string, _driverId: string): Promise<CanStartTripResult> {
    if (!tripId || !Types.ObjectId.isValid(tripId)) {
      return { allowed: true };
    }

    const tOid = new Types.ObjectId(tripId);
    const preCheck = await this.tripChecks
      .findOne({ tripId: tOid, kind: 'PRE' })
      .sort({ at: -1 })
      .lean<TripCheck>()
      .exec();

    if (!preCheck) {
      return { allowed: true };
    }

    if (preCheck.result === 'OVERRIDDEN') {
      return { allowed: true };
    }

    const blockingFail = (preCheck.items ?? []).find(
      (item) => item.level === 'BLOCK' && item.state === 'FAIL',
    );
    if (blockingFail) {
      if (!preCheck.override?.reason || preCheck.override.reason.trim() === '') {
        return {
          allowed: false,
          reason: `Blocking check failed: ${blockingFail.label}. Complete the checklist or provide an override reason.`,
        };
      }
    }

    return { allowed: true };
  }
}
