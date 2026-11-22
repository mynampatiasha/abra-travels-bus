import { Workbook } from 'exceljs';
import { Types } from 'mongoose';
import { type Response } from 'supertest';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { type SystemRoleKey } from '../../rbac/roles/system-roles';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import {
  buildNetwork,
  catalogueApi,
  clearCatalogue,
  type Identified,
  type Network,
  uniqueRegistration,
} from '../../trips/tests/catalogue-e2e.support';
import { runId } from '../../trips/tests/discovery-e2e.fixture';

/*
 * Bus import in the client portal (master plan Appendix E.4 Buses "Import"): the template, a dry
 * run that saves nothing, the save that adds the right rows (each for approval, audited) and lists
 * the wrong ones with the reason, registration numbers unique across every operator, another
 * operator's ids refused, and a view-only role refused.
 */

const API = '/api/v1';

interface Caller {
  tokens: Tokens;
}

interface RowResult {
  row: number;
  label: string;
  status: 'OK' | 'CREATED' | 'ERROR';
  errors: string[];
}

interface ImportAnswer {
  dryRun: boolean;
  total: number;
  accepted: number;
  rejected: number;
  ignoredColumns: string[];
  rows: RowResult[];
}

function binary(response: Response, callback: (error: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
}

const HEADER =
  'Registration,Bus Name,Bus Type,Seats,Layout,Amenities,Make,Insurance Expiry,Default Driver,Default Conductor';

describe('Client bus import e2e (abra_bus_import_test)', () => {
  let context: AuthTestContext;
  let network: Network;
  let superAdmin: Caller;
  let operatorA: Caller;
  let operatorB: Caller;
  let viewer: Caller;
  let operatorBId = '';
  const driverPhone = `98${String(Date.now()).slice(-8)}`;
  const conductorPhone = `97${String(Date.now()).slice(-8)}`;
  const otherDriverId = new Types.ObjectId();

  const signIn = (roleKey: SystemRoleKey, operatorId?: string): Promise<Caller> =>
    seedAndSignIn(context, {
      roleKeys: [roleKey],
      ...(operatorId ? { operatorId: new Types.ObjectId(operatorId) } : {}),
    });
  const upload = (caller: Caller, content: Buffer | string, dryRun: boolean, name = 'buses.csv') =>
    client(context)
      .post(`${API}/client/buses/import?dryRun=${dryRun}`)
      .set(...bearer(caller.tokens))
      .attach('file', Buffer.from(content), { filename: name });
  const busesOf = (operatorId: string) =>
    context.connection
      .collection('buses')
      .find({ operatorId: new Types.ObjectId(operatorId) })
      .toArray();

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_bus_import_test?directConnection=true',
    });
    await clearCatalogue(context);
    superAdmin = await signIn('SUPER_ADMIN');
    network = await buildNetwork(catalogueApi(context, superAdmin), `${runId}busimp`);
    operatorA = await signIn('OPERATOR_ADMIN', network.operator.id);
    // A role that can see buses but not add them
    viewer = await signIn('BOOKING_STAFF', network.operator.id);
    const other = await catalogueApi(context, superAdmin).create<Identified>('/operators', {
      companyName: `Operator B ${runId} Imports Pvt Ltd`,
      displayName: `Operator B ${runId}`,
    });
    await catalogueApi(context, superAdmin)
      .post(`/operators/${other.id}/status`, { status: 'ACTIVE', reason: 'KYC verified' })
      .expect(201);
    operatorBId = other.id;
    operatorB = await signIn('OPERATOR_ADMIN', other.id);

    const crew = context.connection.collection('operator_crew');
    await crew.insertMany([
      {
        operatorId: new Types.ObjectId(network.operator.id),
        name: 'Ramesh Driver',
        role: 'DRIVER',
        phone: `+91${driverPhone}`,
        status: 'ACTIVE',
        isDeleted: false,
      },
      {
        operatorId: new Types.ObjectId(network.operator.id),
        name: 'Suresh Conductor',
        role: 'CONDUCTOR',
        phone: `+91${conductorPhone}`,
        status: 'ACTIVE',
        isDeleted: false,
      },
      {
        _id: otherDriverId,
        operatorId: new Types.ObjectId(other.id),
        name: 'Other Company Driver',
        role: 'DRIVER',
        phone: '+919000000001',
        status: 'ACTIVE',
        isDeleted: false,
      },
    ]);
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('operator_crew').deleteMany({});
    await clearCatalogue(context);
    await context.close();
  }, 60_000);

  it('the template has the bus columns and one example row, as csv and xlsx', async () => {
    const csv = await client(context)
      .get(`${API}/client/buses/import/template`)
      .set(...bearer(operatorA.tokens))
      .buffer(true)
      .parse(binary as never)
      .expect(200);
    expect(csv.headers['content-disposition']).toContain('my_buses-import-template.csv');
    const lines = (csv.body as Buffer).toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    expect(lines[0]).toBe(`${HEADER},Operator ID`);
    expect(lines).toHaveLength(2);

    const xlsx = await client(context)
      .get(`${API}/client/buses/import/template?format=xlsx`)
      .set(...bearer(operatorA.tokens))
      .buffer(true)
      .parse(binary as never)
      .expect(200);
    const book = new Workbook();
    await book.xlsx.load(xlsx.body as never);
    expect(book.worksheets[0]?.getRow(1).getCell(1).text).toBe('Registration');
  });

  it('a good file: the dry run saves nothing, the save adds every row for approval and is audited', async () => {
    const regA = uniqueRegistration();
    const regB = uniqueRegistration();
    const file = [
      HEADER,
      `${regA},Kaveri Gold,AC Sleeper,36,2+1 Sleeper,WIFI; Charging point,Volvo,2027-03-31,${driverPhone},${conductorPhone}`,
      `${regB},Kaveri Silver,${network.busType.id},40,,,,,,`,
    ].join('\n');

    const before = (await busesOf(network.operator.id)).length;
    const preview = dataOf<ImportAnswer>(await upload(operatorA, file, true).expect(200));
    expect(preview).toMatchObject({ dryRun: true, total: 2, accepted: 2, rejected: 0 });
    expect(preview.rows.map((row) => row.status)).toEqual(['OK', 'OK']);
    expect((await busesOf(network.operator.id)).length).toBe(before);

    const saved = dataOf<ImportAnswer>(await upload(operatorA, file, false).expect(200));
    expect(saved).toMatchObject({ dryRun: false, total: 2, accepted: 2, rejected: 0 });
    expect(saved.rows.map((row) => row.status)).toEqual(['CREATED', 'CREATED']);

    const buses = await busesOf(network.operator.id);
    expect(buses.length).toBe(before + 2);
    const first = buses.find((bus) => bus.registrationNumber === regA.replace(/[\s-]/g, '').toUpperCase());
    expect(first).toMatchObject({
      name: 'Kaveri Gold',
      seatCapacity: 36,
      seatLayoutType: '2+1 Sleeper',
      make: 'Volvo',
      status: 'PENDING_APPROVAL',
    });
    expect(first?.amenities).toEqual(['WIFI', 'CHARGING_POINT']);
    expect(first?.defaultDriverId).toBeDefined();
    expect(first?.defaultConductorId).toBeDefined();
    // Every bus gets its first seat layout, as one added by hand
    expect(first?.activeSeatLayoutVersionId).toBeDefined();
    const second = buses.find((bus) => bus.registrationNumber === regB.replace(/[\s-]/g, '').toUpperCase());
    expect(second?.seatLayoutType).toBe('2+2 Seater');

    const audit = await context.connection
      .collection('audit_logs')
      .find({ entityType: { $in: ['bus', 'my_buses'] } })
      .toArray();
    const actions = audit.map((entry) => `${String(entry.action)}:${String(entry.entityType)}`);
    expect(actions.filter((a) => a === 'catalogue.created:bus').length).toBeGreaterThanOrEqual(2);
    const imported = audit.find((entry) => entry.action === 'catalogue.imported');
    expect(imported?.after).toMatchObject({ total: 2, created: 2, skipped: 0 });
  });

  it('bad rows are refused with the reason; the right rows of the same file are still added', async () => {
    const good = uniqueRegistration();
    const file = [
      HEADER,
      `${good},Good Bus,AC Sleeper,30,2+2 Seater,,,,,`,
      ',No Registration,AC Sleeper,30,,,,,,',
      `${uniqueRegistration()},Unknown Type,Flying Carpet,30,,,,,,`,
      `${uniqueRegistration()},Too Many Seats,AC Sleeper,250,,,,,,`,
      `${uniqueRegistration()},Odd Layout,AC Sleeper,30,3+3 Double decker,,,,,`,
      `${uniqueRegistration()},Odd Amenity,AC Sleeper,30,,Jacuzzi,,,,`,
      `${uniqueRegistration()},Bad Date,AC Sleeper,30,,,,31/03/2027,,`,
      `${uniqueRegistration()},Conductor As Driver,AC Sleeper,30,,,,,${conductorPhone},`,
      `${uniqueRegistration()},Seats Words,AC Sleeper,forty,,,,,,`,
    ].join('\n');
    const before = (await busesOf(network.operator.id)).length;
    const answer = dataOf<ImportAnswer>(await upload(operatorA, file, false).expect(200));
    expect(answer).toMatchObject({ total: 9, accepted: 1, rejected: 8 });
    const errorsOf = (row: number) => answer.rows.find((r) => r.row === row)?.errors.join(' ') ?? '';
    expect(answer.rows.find((r) => r.row === 2)?.status).toBe('CREATED');
    expect(errorsOf(3)).toMatch(/Registration/);
    expect(errorsOf(4)).toMatch(/Bus Type: "Flying Carpet" is not an active bus type/);
    expect(errorsOf(5)).toMatch(/Seats/);
    expect(errorsOf(6)).toMatch(/Layout: "3\+3 Double decker" is not a seat arrangement/);
    expect(errorsOf(7)).toMatch(/Amenities: "Jacuzzi" is not an amenity/);
    expect(errorsOf(8)).toMatch(/Insurance Expiry/);
    expect(errorsOf(9)).toMatch(/Default Driver: Suresh Conductor is not a driver/);
    expect(errorsOf(10)).toMatch(/Seats: "forty" is not a number/);
    expect((await busesOf(network.operator.id)).length).toBe(before + 1);
  });

  it('a registration number that exists (any operator) or repeats in the file is refused', async () => {
    const takenByB = uniqueRegistration();
    await client(context)
      .post(`${API}/client/buses`)
      .set(...bearer(operatorB.tokens))
      .send({ registrationNumber: takenByB, name: 'B Bus', busTypeId: network.busType.id, seatCapacity: 30 })
      .expect(201);
    const twice = uniqueRegistration();
    const file = [
      HEADER,
      `${takenByB},Copy Of B,AC Sleeper,30,,,,,,`,
      `${twice},First,AC Sleeper,30,,,,,,`,
      `${twice.toLowerCase()},Second,AC Sleeper,30,,,,,,`,
    ].join('\n');
    const preview = dataOf<ImportAnswer>(await upload(operatorA, file, true).expect(200));
    expect(preview.rows.map((row) => row.status)).toEqual(['ERROR', 'OK', 'ERROR']);
    expect(preview.rows[0]?.errors[0]).toMatch(/already exists/);
    expect(preview.rows[2]?.errors[0]).toMatch(/already in row 3 of this file/);
    const saved = dataOf<ImportAnswer>(await upload(operatorA, file, false).expect(200));
    expect(saved.accepted).toBe(1);
    // Operator B's bus is untouched
    const bBuses = await busesOf(operatorBId);
    expect(bBuses.map((bus) => String(bus.name))).toEqual(['B Bus']);
  });

  it("another operator's ids are refused: its operator id and its crew", async () => {
    const file = [
      `${HEADER},Operator ID`,
      `${uniqueRegistration()},Not Mine,AC Sleeper,30,,,,,,,${operatorBId}`,
      `${uniqueRegistration()},Their Driver,AC Sleeper,30,,,,,${otherDriverId.toHexString()},,`,
      `${uniqueRegistration()},Their Driver Phone,AC Sleeper,30,,,,,9000000001,,`,
      `${uniqueRegistration()},Mine,AC Sleeper,30,,,,,,,${network.operator.id}`,
    ].join('\n');
    const before = (await busesOf(operatorBId)).length;
    const answer = dataOf<ImportAnswer>(await upload(operatorA, file, false).expect(200));
    expect(answer.rows.map((row) => row.status)).toEqual(['ERROR', 'ERROR', 'ERROR', 'CREATED']);
    expect(answer.rows[0]?.errors[0]).toMatch(/only add buses to your own company/);
    expect(answer.rows[1]?.errors[0]).toMatch(/choose a driver from your crew list/);
    expect(answer.rows[2]?.errors[0]).toMatch(/choose a driver from your crew list/);
    // Nothing was added to operator B; the created bus belongs to A
    expect((await busesOf(operatorBId)).length).toBe(before);
    const mine = await busesOf(network.operator.id);
    expect(mine.some((bus) => bus.name === 'Mine')).toBe(true);
  });

  it('an xlsx file is read like a csv', async () => {
    const book = new Workbook();
    const sheet = book.addWorksheet('Buses');
    sheet.addRow(HEADER.split(','));
    const reg = uniqueRegistration();
    sheet.addRow([reg, 'From Excel', 'AC Sleeper', 32, '2+1 Seater', '', '', '', '', '']);
    const data = Buffer.from(await book.xlsx.writeBuffer());
    const answer = dataOf<ImportAnswer>(await upload(operatorA, data, true, 'buses.xlsx').expect(200));
    expect(answer).toMatchObject({ total: 1, accepted: 1 });
  });

  it('a view-only role cannot import or download the template; signed out is 401', async () => {
    const file = `${HEADER}\n${uniqueRegistration()},Viewer Bus,AC Sleeper,30,,,,,,`;
    const refused = await upload(viewer, file, true).expect(403);
    expect(errorCodeOf(refused)).toBe('PERMISSION_DENIED');
    await client(context)
      .get(`${API}/client/buses/import/template`)
      .set(...bearer(viewer.tokens))
      .expect(403);
    await client(context).post(`${API}/client/buses/import`).expect(401);
    // The viewer can still see the buses
    await client(context).get(`${API}/client/buses`).set(...bearer(viewer.tokens)).expect(200);
  });

  it('a file without the required columns or rows is refused as a whole', async () => {
    const noColumns = await upload(operatorA, 'Registration,Bus Name\nTS09AB1111,X', true).expect(400);
    expect(errorCodeOf(noColumns)).toBe('VALIDATION_FAILED');
    await upload(operatorA, HEADER, true).expect(400);
  });
});
