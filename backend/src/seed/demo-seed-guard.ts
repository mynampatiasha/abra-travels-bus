/**
 * Where the demo seed may write. The owner's rule is real data only: the demo seed's sample
 * operators, buses and places must never reach a development or production database, so the
 * seed only runs against a disposable test database (its name ends with "_test") and never with
 * NODE_ENV=production.
 */

/** The database name in a MongoDB URI ("" when the URI names none). */
export function databaseNameOf(mongoUri: string): string {
  const withoutProtocol = mongoUri.replace(/^mongodb(\+srv)?:\/\//, '');
  // user:password@host1,host2/name?options
  const afterHosts = withoutProtocol.slice(withoutProtocol.lastIndexOf('@') + 1);
  const slash = afterHosts.indexOf('/');
  if (slash === -1) return '';
  return decodeURIComponent(afterHosts.slice(slash + 1).split('?')[0] ?? '');
}

export function isTestDatabaseName(name: string): boolean {
  return /_test$/.test(name);
}

/** Why the demo seed must not run here, or null when it may. */
export function demoSeedRefusal(environment: {
  nodeEnv: string | undefined;
  mongoUri: string;
}): string | null {
  if (environment.nodeEnv === 'production') {
    return 'The demo seed never runs in production (NODE_ENV=production).';
  }
  const name = databaseNameOf(environment.mongoUri);
  if (!isTestDatabaseName(name)) {
    return (
      `The demo seed only runs against a test database whose name ends with "_test" ` +
      `(this one is "${name || 'not named in MONGODB_URI'}"). Abra keeps real data only: ` +
      `sample operators, buses and places must not go into a development database. ` +
      `To remove sample data that an older seed left behind, run: npm run demo:remove`
    );
  }
  return null;
}
