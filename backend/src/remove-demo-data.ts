import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { exitOnInvalidEnvironment } from './config/exit-on-invalid-environment';
import { loadEnvironment } from './config/environment-loader';
import {
  type DemoSet,
  type RemovalPlan,
  RemoveDemoDataService,
} from './seed/remove-demo-data.service';
import { SeedDemoDataModule } from './seed/seed-demo-data.module';
import type { DemoData } from './seed/seed-demo-data.service';

/**
 * Removes the sample records an older `npm run seed:demo` put into a database (`npm run demo:remove`).
 *
 *   npm run demo:remove                         dry run (the default): lists what it would remove
 *                                               and what it keeps, and writes nothing
 *   npm run demo:remove -- --apply              removes exactly the records the dry run listed
 *   npm run demo:remove -- --only=companies     operators and their buses only (or: catalogue)
 *
 * A record is removed only when it matches the seed file, still has every value the seed gave it,
 * was never saved again, and nothing else uses it (see seed/remove-demo-data.service.ts). It
 * never runs with NODE_ENV=production. Exit code 0: done. Exit code 1: refused or failed.
 */
const SETS: readonly DemoSet[] = ['companies', 'catalogue'];

export function planText(plan: RemovalPlan, applied: boolean): string {
  const lines: string[] = [];
  const removed = plan.decisions.filter((d) => d.remove);
  const kept = plan.decisions.filter((d) => !d.remove);
  lines.push(
    applied ? 'Removed these sample records:' : 'Dry run: nothing was changed. It would remove:',
  );
  if (removed.length === 0) lines.push('  (none)');
  for (const d of removed) lines.push(`  ${d.collection.padEnd(10)} ${d.label}  [${d.id}]`);
  if (kept.length > 0) {
    lines.push('Kept (they look like seed records but are edited or in use):');
    for (const d of kept)
      lines.push(`  ${d.collection.padEnd(10)} ${d.label}  [${d.id}]: ${d.reason}`);
  }
  lines.push(
    `Total: ${removed.length} ${applied ? 'removed' : 'to remove'}, ${kept.length} kept. ` +
      Object.entries(plan.counts)
        .map(([name, count]) => `${name} ${count}`)
        .join(', '),
  );
  if (!applied && removed.length > 0) {
    lines.push(
      'To remove them, run the same command with --apply (npm run demo:remove -- --apply).',
    );
  }
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  exitOnInvalidEnvironment('demo removal command');
  if (loadEnvironment().NODE_ENV === 'production') {
    process.stderr.write('Refused: demo:remove does not run with NODE_ENV=production.\n');
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const only = args.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);
  const sets = only
    ? only.split(',').map((name) => {
        if (!(SETS as readonly string[]).includes(name)) {
          throw new Error(`Unknown set "${name}". Choose from: ${SETS.join(', ')}.`);
        }
        return name as DemoSet;
      })
    : SETS;
  const data = JSON.parse(
    readFileSync(join(process.cwd(), 'seed', 'demo-data.json'), 'utf8'),
  ) as DemoData;
  const app = await NestFactory.createApplicationContext(SeedDemoDataModule, {
    logger: ['error', 'warn'],
  });
  try {
    const database = app.get<Connection>(getConnectionToken()).name;
    process.stdout.write(`Database: ${database}\n`);
    const service = app.get(RemoveDemoDataService);
    const plan = apply ? await service.remove(data, sets) : await service.plan(data, sets);
    process.stdout.write(planText(plan, apply));
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(
      `demo:remove failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
