import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type INestApplication, Logger } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { type Connection, Types } from 'mongoose';
import { validTestEnvironment } from '../../config/tests/valid-test-environment';
import { RemoveDemoDataService } from '../remove-demo-data.service';
import { SeedDemoDataModule } from '../seed-demo-data.module';
import { type DemoData, SeedDemoDataService } from '../seed-demo-data.service';

/**
 * The demo removal against the real MongoDB replica set (a *_test database): it removes exactly
 * what the seed created and keeps anything edited, anything in use, and every real record.
 */
describe('demo:remove (e2e, real MongoDB)', () => {
  const data = JSON.parse(
    readFileSync(join(__dirname, '..', '..', '..', 'seed', 'demo-data.json'), 'utf8'),
  ) as DemoData;
  let app: INestApplication;
  let connection: Connection;
  let seed: SeedDemoDataService;
  let removal: RemoveDemoDataService;

  beforeAll(async () => {
    Object.assign(process.env, validTestEnvironment({ LOG_LEVEL: 'fatal' }));
    Logger.overrideLogger(false);
    const moduleRef = await Test.createTestingModule({ imports: [SeedDemoDataModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    connection = app.get<Connection>(getConnectionToken());
    expect(connection.name).toMatch(/_test$/);
    seed = app.get(SeedDemoDataService);
    removal = app.get(RemoveDemoDataService);
  });

  beforeEach(async () => {
    for (const name of ['cities', 'locations', 'bus_types', 'operators', 'buses', 'routes']) {
      await connection.collection(name).deleteMany({});
    }
  });

  afterAll(async () => {
    await connection?.dropDatabase();
    await app?.close();
  });

  const count = (name: string) => connection.collection(name).countDocuments();

  it('the dry run lists every seeded record and changes nothing; apply removes them all', async () => {
    await seed.run(data, { sets: ['catalogue', 'companies'], dryRun: false });
    const before = {
      operators: await count('operators'),
      buses: await count('buses'),
      cities: await count('cities'),
      locations: await count('locations'),
      bus_types: await count('bus_types'),
    };
    expect(before.operators).toBeGreaterThan(0);

    const plan = await removal.plan(data, ['companies', 'catalogue']);
    expect(plan.decisions.every((d) => d.remove)).toBe(true);
    expect(plan.counts).toEqual(before);
    // Nothing written by the dry run
    expect(await count('operators')).toBe(before.operators);

    await removal.remove(data, ['companies', 'catalogue']);
    for (const name of Object.keys(before)) expect(await count(name)).toBe(0);
  });

  it('keeps real records, edited seed records, and seed records something else uses', async () => {
    await seed.run(data, { sets: ['catalogue', 'companies'], dryRun: false });
    // A real operator who signed up (not in the seed file)
    const now = new Date();
    const real = await connection.collection('operators').insertOne({
      companyName: 'A real company that signed up',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
    // A seeded operator an administrator edited later
    const edited = data.operators.find((o) => o.status === 'ACTIVE')!;
    await connection
      .collection('operators')
      .updateOne(
        { companyName: edited.name },
        { $set: { displayName: 'Edited by staff', updatedAt: new Date(Date.now() + 60_000) } },
      );
    // A seeded city a real route uses
    const usedCity = await connection.collection('cities').findOne({});
    await connection
      .collection('routes')
      .insertOne({ fromCityId: usedCity!._id, toCityId: new Types.ObjectId(), name: 'Real route' });

    const plan = await removal.plan(data, ['companies', 'catalogue']);
    const decision = (label: string) => plan.decisions.find((d) => d.label === label)!;
    expect(decision(edited.name)).toMatchObject({ remove: false });
    expect(decision(edited.name).reason).toMatch(/edited|changed/);
    expect(decision(String(usedCity!.name))).toMatchObject({ remove: false });
    expect(decision(String(usedCity!.name)).reason).toContain('routes');
    expect(plan.decisions.some((d) => d.label === 'A real company that signed up')).toBe(false);

    // The edited operator's buses are kept with it (they refer to a kept operator)
    const editedId = String(
      (await connection.collection('operators').findOne({ companyName: edited.name }))!._id,
    );
    const editedBuses = await connection
      .collection('buses')
      .find({ operatorId: new Types.ObjectId(editedId) })
      .toArray();
    for (const bus of editedBuses) {
      expect(plan.decisions.find((d) => d.id === String(bus._id))).toMatchObject({ remove: true });
    }

    await removal.remove(data, ['companies', 'catalogue']);
    expect(
      await connection.collection('operators').findOne({ _id: real.insertedId }),
    ).not.toBeNull();
    expect(
      await connection.collection('operators').findOne({ companyName: edited.name }),
    ).not.toBeNull();
    expect(await connection.collection('cities').findOne({ _id: usedCity!._id })).not.toBeNull();
    expect(await count('routes')).toBe(1);
    const kept = plan.decisions.filter((d) => !d.remove).length;
    expect(
      (await count('operators')) +
        (await count('buses')) +
        (await count('cities')) +
        (await count('locations')) +
        (await count('bus_types')),
    ).toBe(kept + 1); // + the real operator
  });

  it('--only=companies leaves the catalogue alone', async () => {
    await seed.run(data, { sets: ['catalogue', 'companies'], dryRun: false });
    const cities = await count('cities');
    await removal.remove(data, ['companies']);
    expect(await count('operators')).toBe(0);
    expect(await count('buses')).toBe(0);
    expect(await count('cities')).toBe(cities);
  });
});
