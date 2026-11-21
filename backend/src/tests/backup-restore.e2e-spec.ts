/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoClient } from 'mongodb';
import { Types } from 'mongoose';
import { signRequest } from '../modules/api-clients/api_clients_core.service';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../modules/authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../modules/rbac/tests/rbac-e2e.harness';

/*
 * Phase 11 backup restore drill (documentation/backup-restore.md). Real records are made through the
 * API (a partner, its wallet and key, a customer hold, a partner booking paid from the wallet, the
 * audit trail), then the database is dumped with mongodump (gzip archive, the production command),
 * restored into another database with mongorestore, and every collection is compared: the same
 * documents (hash of the canonical EJSON of each document) and the same indexes.
 * MONGO_TOOLS_BIN points at the folder with mongodump and mongorestore (default /opt/mongotools/bin).
 */

const API = '/api/v1';
const SOURCE_DB = 'abra_backup_drill_test';
const TARGET_DB = 'abra_backup_drill_restored_test';
const TOOLS = process.env.MONGO_TOOLS_BIN ?? '/opt/mongotools/bin';
const HAVE_TOOLS = existsSync(join(TOOLS, 'mongodump')) && existsSync(join(TOOLS, 'mongorestore'));

(HAVE_TOOLS ? describe : describe.skip)('Backup and restore drill e2e', () => {
  let context: AuthTestContext;
  let admin: { tokens: Tokens };
  let customer: { tokens: Tokens };
  const tripId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  beforeAll(async () => {
    context = await createAuthTestApp({ MONGODB_URI: `mongodb://localhost:27017/${SOURCE_DB}?directConnection=true` });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 86_400_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 6, available: 6, locked: 0, booked: 0, blocked: 0 },
    });
    await context.connection.collection('seat_inventory').insertMany(
      Array.from({ length: 6 }, (_, i) => ({ tripId, operatorId, seatNumber: String(i + 1), deck: 'LOWER', seatType: 'SEATER', status: 'AVAILABLE', pricePaise: 70_000 })),
    );
  }, 180_000);

  afterAll(async () => {
    const raw = new MongoClient('mongodb://localhost:27017/?directConnection=true');
    await raw.connect();
    await raw.db(TARGET_DB).dropDatabase();
    await raw.close();
    await context.close();
  }, 60_000);

  it('a dump restored into an empty database holds exactly the same documents and indexes', async () => {
    // Real records through the API
    const partner = dataOf<{ id: string }>(
      await client(context).post(`${API}/admin/partners`).set(...bearer(admin.tokens)).send({ companyName: 'Drill Travels', contactName: 'Ravi Kumar', email: 'drill@example.com', phone: '9876500001' }).expect(201),
    );
    await client(context).post(`${API}/admin/partners/${partner.id}/wallet/credit`).set(...bearer(admin.tokens)).send({ amountPaise: 500_000, reference: 'DRILL-NEFT-1' }).expect(200);
    const key = dataOf<{ keyId: string; secret: string }>(
      await client(context).post(`${API}/admin/partners/${partner.id}/api-clients`).set(...bearer(admin.tokens)).send({ name: 'Drill', scopes: ['booking:create'] }).expect(201),
    );
    const signed = (path: string, body: unknown) => {
      const raw = JSON.stringify(body);
      const ts = String(Math.floor(Date.now() / 1000));
      const nonce = randomBytes(12).toString('hex');
      return client(context)
        .post(`${API}${path}`)
        .set('x-abra-key', key.keyId)
        .set('x-abra-timestamp', ts)
        .set('x-abra-nonce', nonce)
        .set('x-abra-signature', signRequest(key.secret, ts, nonce, 'POST', `${API}${path}`, raw))
        .set('content-type', 'application/json')
        .send(raw);
    };
    const hold = dataOf<{ lockId: string }>(await signed('/partner/seat-holds', { tripId: tripId.toHexString(), seatIds: ['1'] }).expect(201));
    const booking = dataOf<{ bookingId: string }>(
      await signed('/partner/bookings', { lockId: hold.lockId, passengers: [{ seatId: '1', name: 'Drill Traveller', age: 30, gender: 'MALE' }], contact: { mobile: '9876500002', email: 't@example.com' } }).expect(201),
    );
    await signed(`/partner/bookings/${booking.bookingId}/confirm`, {}).expect(200);
    await client(context).post(`${API}/trips/${tripId.toHexString()}/seat-locks`).set(...bearer(customer.tokens)).send({ seatIds: ['2'] }).expect(201);

    // Dump and restore, the way production does it (gzip archive)
    const folder = mkdtempSync(join(tmpdir(), 'abra-drill-'));
    const archive = join(folder, 'abra.archive.gz');
    try {
      execFileSync(join(TOOLS, 'mongodump'), ['--uri', `mongodb://localhost:27017/${SOURCE_DB}?directConnection=true`, `--archive=${archive}`, '--gzip', '--quiet']);
      execFileSync(join(TOOLS, 'mongorestore'), ['--uri', 'mongodb://localhost:27017/?directConnection=true', `--archive=${archive}`, '--gzip', `--nsFrom=${SOURCE_DB}.*`, `--nsTo=${TARGET_DB}.*`, '--drop', '--quiet']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }

    const raw = new MongoClient('mongodb://localhost:27017/?directConnection=true');
    await raw.connect();
    try {
      const source = raw.db(SOURCE_DB);
      const target = raw.db(TARGET_DB);
      const names = (await source.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
      const restored = (await target.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
      expect(restored).toEqual(names);
      expect(names).toEqual(expect.arrayContaining(['bookings', 'payments', 'partners', 'partner_wallet_entries', 'api_clients', 'seat_inventory', 'seat_lock_groups', 'audit_logs', 'users', 'outbox_events']));
      const fingerprint = async (db: typeof source, name: string) => {
        const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
        const hash = createHash('sha256');
        for (const doc of docs) hash.update(JSON.stringify(doc));
        return { count: docs.length, hash: hash.digest('hex') };
      };
      for (const name of names) {
        expect({ name, ...(await fingerprint(target, name)) }).toEqual({ name, ...(await fingerprint(source, name)) });
        const indexes = async (db: typeof source) =>
          (await db.collection(name).indexes()).map((i) => JSON.stringify({ key: i.key, unique: i.unique ?? false, partial: i.partialFilterExpression ?? null, ttl: i.expireAfterSeconds ?? null })).sort();
        expect(await indexes(target)).toEqual(await indexes(source));
      }
      // The money facts survived: wallet balance equals the ledger, one payment for the booking
      const restoredPartner = await target.collection('partners').findOne({ _id: new Types.ObjectId(partner.id) });
      const ledger = await target.collection('partner_wallet_entries').find({ partnerId: new Types.ObjectId(partner.id) }).sort({ createdAt: -1 }).limit(1).toArray();
      expect(restoredPartner?.walletBalancePaise).toBe(ledger[0]?.balanceAfterPaise);
      expect(await target.collection('payments').countDocuments({ bookingId: new Types.ObjectId(booking.bookingId), status: 'SUCCESS' })).toBe(1);
    } finally {
      await raw.close();
    }
  }, 180_000);
});
