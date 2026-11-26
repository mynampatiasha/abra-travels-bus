import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Connection, Types } from 'mongoose';
import {
  busOf,
  busTypeOf,
  cityOf,
  type DemoData,
  locationOf,
  operatorOf,
} from './seed-demo-data.service';

/**
 * Finds and removes exactly the records `npm run seed:demo` created from `seed/demo-data.json`.
 *
 * The old seed stamped no marker on what it created, so a record counts as demo data only when
 * ALL of these hold:
 *  1. it matches a fixture row by the seed's own natural key (company name, bus registration,
 *     city slug, place name in its city, bus type key);
 *  2. every field the seed wrote still has the seed's value (nobody edited it);
 *  3. it was never updated after it was created (updatedAt equals createdAt);
 *  4. nothing else in the database refers to it, except other demo records removed with it.
 * Anything that fails one of these is kept and listed with the reason, so real data is never
 * deleted: an operator who signed up, a bus someone edited, a city a real route uses.
 */

export const DEMO_COLLECTIONS = ['buses', 'operators', 'locations', 'bus_types', 'cities'] as const;
export type DemoCollection = (typeof DEMO_COLLECTIONS)[number];

export type DemoSet = 'catalogue' | 'companies';
const SET_OF: Record<DemoCollection, DemoSet> = {
  buses: 'companies',
  operators: 'companies',
  locations: 'catalogue',
  bus_types: 'catalogue',
  cities: 'catalogue',
};

export interface DemoRecordDecision {
  collection: DemoCollection;
  id: string;
  /** What a person recognises: company name, registration, city or place name, bus type key. */
  label: string;
  remove: boolean;
  /** Why it is kept (empty when it is removed). */
  reason: string;
}

export interface RemovalPlan {
  decisions: DemoRecordDecision[];
  /** Records it would remove (or removed), per collection. */
  counts: Record<DemoCollection, number>;
}

type Doc = Record<string, unknown> & {
  _id: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const OBJECT_ID_TEXT = /^[0-9a-f]{24}$/i;

/** Values compared as the seed wrote them (ObjectIds and dates as text, no undefined keys). */
function normal(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normal);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (inner !== undefined) out[key] = normal(inner);
    }
    return out;
  }
  return value;
}

/** The first field the seed wrote that now differs, or null when all still match. */
export function changedField(doc: Record<string, unknown>, seeded: object): string | null {
  for (const [key, value] of Object.entries(seeded)) {
    if (value === undefined) continue;
    if (JSON.stringify(normal(doc[key])) !== JSON.stringify(normal(value))) return key;
  }
  return null;
}

/** True when the record was saved once and never again (a 2 second margin for the clock). */
export function neverUpdated(doc: { createdAt?: Date; updatedAt?: Date }): boolean {
  if (!doc.createdAt || !doc.updatedAt) return false;
  return Math.abs(doc.updatedAt.getTime() - doc.createdAt.getTime()) <= 2000;
}

interface Candidate {
  collection: DemoCollection;
  doc: Doc;
  label: string;
  /** Set when rules 1-3 already fail. */
  keepReason: string | null;
}

@Injectable()
export class RemoveDemoDataService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private col(name: string) {
    return this.connection.collection(name);
  }

  /** What would be removed and what is kept, and why. Writes nothing. */
  async plan(data: DemoData, sets: readonly DemoSet[]): Promise<RemovalPlan> {
    const candidates = await this.candidates(data);
    const wanted = candidates.filter((c) => sets.includes(SET_OF[c.collection]));
    const ids = new Map<string, Candidate>();
    for (const c of wanted) ids.set(c.doc._id.toHexString(), c);

    // Rule 4: who refers to each candidate, anywhere in the database
    const referrers = await this.referrers(new Set(ids.keys()));
    const removable = new Set(
      [...ids.entries()].filter(([, c]) => c.keepReason === null).map(([id]) => id),
    );
    const outside = new Map<string, string>();
    // A candidate stays removable only while every record referring to it is removed too
    for (let changed = true; changed; ) {
      changed = false;
      for (const id of [...removable]) {
        for (const ref of referrers.get(id) ?? []) {
          if (!removable.has(ref.id)) {
            removable.delete(id);
            outside.set(
              id,
              ref.collection in SET_OF && ids.has(ref.id)
                ? `used by ${ref.collection} record ${ids.get(ref.id)?.label ?? ref.id}, which is kept`
                : `used by a record in "${ref.collection}"`,
            );
            changed = true;
            break;
          }
        }
      }
    }

    const decisions: DemoRecordDecision[] = [...ids.entries()].map(([id, c]) => ({
      collection: c.collection,
      id,
      label: c.label,
      remove: removable.has(id),
      reason: removable.has(id) ? '' : (c.keepReason ?? outside.get(id) ?? 'kept'),
    }));
    decisions.sort(
      (a, b) =>
        DEMO_COLLECTIONS.indexOf(a.collection) - DEMO_COLLECTIONS.indexOf(b.collection) ||
        a.label.localeCompare(b.label),
    );
    const counts = Object.fromEntries(DEMO_COLLECTIONS.map((name) => [name, 0])) as Record<
      DemoCollection,
      number
    >;
    for (const d of decisions) if (d.remove) counts[d.collection] += 1;
    return { decisions, counts };
  }

  /** Removes what [plan] marks for removal, in one transaction. Returns the plan it carried out. */
  async remove(data: DemoData, sets: readonly DemoSet[]): Promise<RemovalPlan> {
    const plan = await this.plan(data, sets);
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        for (const name of DEMO_COLLECTIONS) {
          const ids = plan.decisions
            .filter((d) => d.collection === name && d.remove)
            .map((d) => new Types.ObjectId(d.id));
          if (ids.length > 0) await this.col(name).deleteMany({ _id: { $in: ids } }, { session });
        }
      });
    } finally {
      await session.endSession();
    }
    return plan;
  }

  /** Rules 1-3 for every fixture row that has a record with its natural key. */
  private async candidates(data: DemoData): Promise<Candidate[]> {
    const out: Candidate[] = [];
    const judge = (doc: Doc, seeded: object): string | null => {
      const field = changedField(doc, seeded);
      if (field) return `changed after the seed ("${field}" is different)`;
      if (!neverUpdated(doc)) return 'edited after the seed (saved again later)';
      return null;
    };

    // Cities (by slug) and their places (by name within the city)
    const cityIds = new Map<string, Types.ObjectId>();
    let order = 0;
    for (const demo of data.cities) {
      order += 1;
      const seeded = cityOf(demo, order);
      const doc = await this.col('cities').findOne<Doc>({ slug: seeded.slug });
      if (!doc) continue;
      cityIds.set(demo.name, doc._id);
      out.push({ collection: 'cities', doc, label: demo.name, keepReason: judge(doc, seeded) });
    }
    for (const demo of data.places) {
      const cityId = cityIds.get(demo.city);
      if (!cityId) continue;
      const doc = await this.col('locations').findOne<Doc>({ cityId, name: demo.name });
      if (!doc) continue;
      out.push({
        collection: 'locations',
        doc,
        label: `${demo.name}, ${demo.city}`,
        keepReason: judge(doc, locationOf(demo, cityId)),
      });
    }

    // Bus types (by key)
    const typeIds = new Map<string, Types.ObjectId>();
    for (const demo of data.busTypes) {
      const seeded = busTypeOf(demo);
      if (!seeded) continue;
      const doc = await this.col('bus_types').findOne<Doc>({ key: seeded.key });
      if (!doc) continue;
      typeIds.set(demo.name, doc._id);
      out.push({ collection: 'bus_types', doc, label: seeded.key, keepReason: judge(doc, seeded) });
    }

    // Operators (by company name) and their buses (by registration)
    const operatorIds = new Map<string, Types.ObjectId>();
    for (const demo of data.operators) {
      const seeded = operatorOf(demo);
      if (!seeded) continue;
      const doc = await this.col('operators').findOne<Doc>({ companyName: seeded.companyName });
      if (!doc) continue;
      operatorIds.set(demo.id, doc._id);
      out.push({ collection: 'operators', doc, label: demo.name, keepReason: judge(doc, seeded) });
    }
    for (const demo of data.buses) {
      if (!demo.reg) continue;
      const doc = await this.col('buses').findOne<Doc>({
        registrationNumber: demo.reg.toUpperCase(),
      });
      if (!doc) continue;
      const operatorId = operatorIds.get(demo.operatorId);
      const busTypeId = typeIds.get(demo.type);
      const seeded = operatorId && busTypeId ? busOf(demo, operatorId, busTypeId) : undefined;
      out.push({
        collection: 'buses',
        doc,
        label: demo.reg.toUpperCase(),
        keepReason: seeded
          ? judge(doc, seeded)
          : 'its operator or bus type is not the demo one',
      });
    }
    return out;
  }

  /**
   * For each candidate id: the records (in any collection) that hold that id anywhere in them,
   * as an ObjectId or as its 24-character text. A record does not count as referring to itself.
   */
  private async referrers(
    candidateIds: Set<string>,
  ): Promise<Map<string, Array<{ collection: string; id: string }>>> {
    const found = new Map<string, Array<{ collection: string; id: string }>>();
    if (candidateIds.size === 0) return found;
    const db = this.connection.db;
    if (!db) throw new Error('No database connection');
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    for (const { name } of collections) {
      if (name.startsWith('system.')) continue;
      const cursor = db.collection(name).find({});
      for await (const raw of cursor) {
        const doc = raw as Doc;
        const self = doc._id instanceof Types.ObjectId ? doc._id.toHexString() : String(doc._id);
        const seen = new Set<string>();
        const walk = (value: unknown): void => {
          if (value instanceof Types.ObjectId) {
            const hex = value.toHexString();
            if (candidateIds.has(hex)) seen.add(hex);
          } else if (typeof value === 'string') {
            if (OBJECT_ID_TEXT.test(value) && candidateIds.has(value.toLowerCase())) {
              seen.add(value.toLowerCase());
            }
          } else if (Array.isArray(value)) {
            for (const inner of value) walk(inner);
          } else if (value && typeof value === 'object' && !(value instanceof Date)) {
            for (const inner of Object.values(value)) walk(inner);
          }
        };
        for (const [key, value] of Object.entries(doc)) if (key !== '_id') walk(value);
        seen.delete(self);
        for (const id of seen) {
          const list = found.get(id) ?? [];
          list.push({ collection: name, id: self });
          found.set(id, list);
        }
      }
    }
    return found;
  }
}

