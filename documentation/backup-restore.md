# Backup and restore: runbook and drill

Targets (deployment.md): RPO 5 minutes or less, RTO 1 hour or less. Production backups are Atlas continuous
backup with point-in-time recovery (daily snapshots kept 35 days, monthly kept 1 year). Enabling that on the
production cluster is an owner action (it is a setting of the Atlas project, not code).

## The automatic drill (Phase 11)

`backend/src/tests/backup-restore.e2e-spec.ts` runs on every full e2e run. It:

1. makes real records through the API: a partner, its wallet credit (with the ledger line and the audit entry), an
   API key, a signed partner seat hold, booking and wallet payment, and a customer seat hold;
2. dumps the database with `mongodump --archive --gzip` (the same command as a manual production dump);
3. restores it into an empty database with `mongorestore --nsFrom/--nsTo --drop`;
4. compares every collection: the same document count, the same SHA-256 over all documents in `_id` order, and the
   same indexes (keys, unique, partial filter, TTL);
5. checks the money facts: the wallet balance equals the last ledger line, and the booking has exactly one
   successful payment.

It needs the MongoDB database tools; set `MONGO_TOOLS_BIN` to their folder (default `/opt/mongotools/bin`). Without
them the drill is skipped and says so; it is never reported as passed.

## Restoring production (manual steps)

1. Choose the point in time in Atlas (Backup, Restore, Point in time) and restore into a **new** cluster, never over
   the live one.
2. Run the start-up checks against the restored cluster: `GET /health/ready` with `MONGODB_URI` pointing at it, then
   the read-only smoke list below.
3. Move traffic: point `MONGODB_URI` of the API and the worker at the restored cluster and restart both. Redis needs
   nothing: holds and counters live in MongoDB (seat-locking.md), and the outbox re-publishes anything not yet sent.
4. Record the result (time to restore, data gap) in the quarterly restore log.

Smoke list after a restore: sign in as an admin; open Dashboard, Bookings, Payments, Refunds, Settlements and
Partners; open one confirmed booking and its ticket; search a route in the customer app; check the partner monitoring
page shows new calls.

## A manual logical dump (small environments, staging)

```bash
mongodump --uri "$MONGODB_URI" --archive=abra-$(date +%F).archive.gz --gzip
```

```bash
mongorestore --uri "$TARGET_URI" --archive=abra-YYYY-MM-DD.archive.gz --gzip --nsFrom='abra.*' --nsTo='abra_restored.*'
```

Keep dumps encrypted at rest: they contain personal data and the encrypted partner secrets (readable only with
`FIELD_ENCRYPTION_KEY`, which must be backed up separately, in the secret store, never next to the dump).
