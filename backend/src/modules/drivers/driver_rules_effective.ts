import { type RuleItem } from './schemas/rule-item.types';

/** The part of a trip that decides which checklist items apply to it. */
export interface TripScopeInfo {
  durationMinutes?: number;
  bus?: { busTypeName?: string; busTypeKey?: string } | null;
}

/** Active items that apply to this trip (all trips, long trips, sleeper or seater buses). */
export function applicableItems(items: RuleItem[], trip: TripScopeInfo): RuleItem[] {
  const isLong = (trip.durationMinutes ?? 0) >= 480;
  const busTypeStr = `${trip.bus?.busTypeName ?? ''} ${trip.bus?.busTypeKey ?? ''}`.toLowerCase();
  const isSleeper = busTypeStr.includes('sleeper');
  return items.filter((i) => {
    if (!i.active) return false;
    if (i.scope === 'LONG') return isLong;
    if (i.scope === 'SLEEPER') return isSleeper;
    if (i.scope === 'SEATER') return !isSleeper;
    return true;
  });
}
