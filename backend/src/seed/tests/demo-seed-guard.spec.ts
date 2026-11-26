import { databaseNameOf, demoSeedRefusal, isTestDatabaseName } from '../demo-seed-guard';

describe('demo seed guard (real data only outside test databases)', () => {
  it('reads the database name from every URI form', () => {
    expect(
      databaseNameOf('mongodb://localhost:27017/abra_travels_test?directConnection=true'),
    ).toBe('abra_travels_test');
    expect(databaseNameOf('mongodb://u:p%40ss@h1:1,h2:2/abra_dev?replicaSet=rs0')).toBe('abra_dev');
    expect(databaseNameOf('mongodb+srv://user:pa/ss@cluster0.example.net/abra_x_test')).toBe(
      'abra_x_test',
    );
    expect(databaseNameOf('mongodb://localhost:27017')).toBe('');
    expect(databaseNameOf('mongodb://localhost:27017/?directConnection=true')).toBe('');
  });

  it('only a name that ENDS with _test is a test database', () => {
    expect(isTestDatabaseName('abra_travels_test')).toBe(true);
    expect(isTestDatabaseName('abra_test_dev')).toBe(false);
    expect(isTestDatabaseName('abra_travels')).toBe(false);
    expect(isTestDatabaseName('test')).toBe(false);
  });

  it('runs on a local *_test database outside production', () => {
    for (const nodeEnv of ['development', 'test', undefined]) {
      expect(
        demoSeedRefusal({ nodeEnv, mongoUri: 'mongodb://localhost:27017/abra_seed_test' }),
      ).toBeNull();
    }
  });

  it('refuses a development database with a clear message pointing at demo:remove', () => {
    const refusal = demoSeedRefusal({
      nodeEnv: 'development',
      mongoUri: 'mongodb://localhost:27017/abra_travels?directConnection=true',
    });
    expect(refusal).toContain('"abra_travels"');
    expect(refusal).toContain('_test');
    expect(refusal).toContain('npm run demo:remove');
    expect(
      demoSeedRefusal({ nodeEnv: 'development', mongoUri: 'mongodb://localhost:27017' }),
    ).toContain('not named in MONGODB_URI');
  });

  it('refuses production even with a *_test database', () => {
    expect(
      demoSeedRefusal({ nodeEnv: 'production', mongoUri: 'mongodb://db/abra_test' }),
    ).toContain('production');
  });
});
