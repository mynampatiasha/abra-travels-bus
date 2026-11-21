import { randomBytes } from 'node:crypto';

/** Collision-free id for a rule item, report type or question: prefix + 16 random hex chars. */
export function newDriverRuleId(prefix: 'c' | 'r' | 'q'): string {
  return prefix + randomBytes(8).toString('hex');
}
