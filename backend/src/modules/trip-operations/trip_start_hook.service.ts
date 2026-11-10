import { Injectable } from '@nestjs/common';

export interface CanStartTripResult {
  allowed: boolean;
  reason?: string;
}

/**
 * C14 contract hook for Phase 9 to plug pre-trip checklists and vehicle checks into.
 * Start calls this first. Returns allowed for now.
 */
@Injectable()
export class TripStartHookService {
  async canStartTrip(_tripId: string, _driverId: string): Promise<CanStartTripResult> {
    return { allowed: true };
  }
}
