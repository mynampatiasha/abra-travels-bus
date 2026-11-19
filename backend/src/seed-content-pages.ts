import 'reflect-metadata';
import { connect, disconnect, model, Schema, Types } from 'mongoose';
import { loadEnvironment } from './config/environment-loader';
import { exitOnInvalidEnvironment } from './config/exit-on-invalid-environment';
import { DEFAULT_CONTENT_PAGES } from './seed/default-content-pages';

/**
 * Publishes the starter Terms and Privacy text (`npm run seed:content`), for development and demos.
 *
 *   npm run seed:content              adds a page only when it does not exist yet
 *   npm run seed:content -- --dry-run says what it would add and writes nothing
 *
 * A page that staff already wrote or published is never changed. It refuses to run in production:
 * there the owner publishes the reviewed text in the admin app (Content, Pages). Exit code 0: done.
 */
async function main(): Promise<void> {
  exitOnInvalidEnvironment('seed command');
  const environment = loadEnvironment();
  if (environment.NODE_ENV === 'production') {
    process.stderr.write('The starter pages are for development only and will not run in production.\n');
    process.exit(1);
  }
  const dryRun = process.argv.slice(2).includes('--dry-run');
  await connect(environment.MONGODB_URI);
  try {
    const pages = model(
      'ContentPageSeed',
      new Schema({}, { strict: false, collection: 'content_pages' }),
    );
    for (const page of DEFAULT_CONTENT_PAGES) {
      if (await pages.exists({ key: page.key })) {
        process.stdout.write(`${page.key}: already there, left as it is\n`);
        continue;
      }
      if (!dryRun) {
        await pages.create({
          key: page.key,
          title: page.title,
          body: page.body,
          status: 'PUBLISHED',
          updatedBy: new Types.ObjectId(),
          updatedByName: 'Abra Travels (starter text)',
        });
      }
      process.stdout.write(`${page.key}: ${dryRun ? 'would be published' : 'published'}\n`);
    }
  } finally {
    await disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'The starter pages could not be published.'}\n`);
  process.exit(1);
});
