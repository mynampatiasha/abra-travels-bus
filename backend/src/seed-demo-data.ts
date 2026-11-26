import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { exitOnInvalidEnvironment } from './config/exit-on-invalid-environment';
import { loadEnvironment } from './config/environment-loader';
import { demoSeedRefusal, isTestDatabaseName } from './seed/demo-seed-guard';
import { SeedDemoDataModule } from './seed/seed-demo-data.module';
import {
  type DemoData,
  SEED_SETS,
  type SeedSet,
  SeedDemoDataService,
} from './seed/seed-demo-data.service';

/**
 * Loads the demos' sample data into a TEST database (`npm run seed:demo`), for automated tests
 * only. It refuses any database whose name does not end with "_test", and production
 * (see seed/demo-seed-guard.ts): real data only in development and production.
 *
 *   npm run seed:demo                       everything, after asking nothing: it only adds
 *   npm run seed:demo -- --dry-run          counts what would be added and writes nothing
 *   npm run seed:demo -- --only=catalogue   one set: catalogue (cities, places, bus types) or
 *                                           companies (operators and their buses)
 *
 * It never changes a record that already exists, and prints how
 * many records it created, found and skipped. Exit code 0: done. Exit code 1: refused or failed.
 */
async function main(): Promise<void> {
  exitOnInvalidEnvironment('seed command');
  const environment = loadEnvironment();
  const refusal = demoSeedRefusal({
    nodeEnv: environment.NODE_ENV,
    mongoUri: environment.MONGODB_URI,
  });
  if (refusal) {
    process.stderr.write(`Refused: ${refusal}\n`);
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const only = args.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);
  const sets: readonly SeedSet[] = only
    ? only.split(',').map((name) => {
        if (!(SEED_SETS as readonly string[]).includes(name)) {
          throw new Error(`Unknown set "${name}". Choose from: ${SEED_SETS.join(', ')}.`);
        }
        return name as SeedSet;
      })
    : SEED_SETS;

  const data = JSON.parse(
    readFileSync(join(process.cwd(), 'seed', 'demo-data.json'), 'utf8'),
  ) as DemoData;
  const app = await NestFactory.createApplicationContext(SeedDemoDataModule, {
    logger: ['error', 'warn'],
  });
  try {
    // The name the driver actually connected to (the URI check above could be fooled by options)
    const connected = app.get<Connection>(getConnectionToken()).name;
    if (!isTestDatabaseName(connected)) {
      throw new Error(`refused: connected to "${connected}", not a database ending with "_test"`);
    }
    const report = await app.get(SeedDemoDataService).run(data, { sets, dryRun });
    process.stdout.write(
      `${dryRun ? 'Dry run: nothing was written.' : 'Seed finished.'} Source: ${data.source}\n`,
    );
    for (const [name, count] of Object.entries(report)) {
      process.stdout.write(
        `  ${name.padEnd(10)} ${dryRun ? 'would create' : 'created'} ${count.created}, already there ${count.existing}, skipped ${count.skipped}\n`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
