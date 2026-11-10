# Phase 7A fixes, round 4 (Claude, 6 November 2026)

Tested commit 95ab0a6 on phase7a-admin (it already contains main 613bb5f, with Phase 3/4 merged). **PASSED.** The round 3 note about ids that do not exist is fixed.

What I ran (e2e under e2e.lock on abra_phase7a_test, Docker running):
- tsc --noEmit: 0 errors.
- Unit tests (announcements, global-search, rbac, audit-logs, messages, workers): 17 suites, 241 tests, all passed.
- e2e announcements and global-search: 2 suites, 26 tests, 26 passed (46.9 s).
- flutter analyze (admin_app): 16 issues, all old ones from main. None in Phase 7A files.
- Widget tests (admin_app, whole suite): 287 passed, 0 failed.

Checked in the code: assertTargetExists (routes and trips) runs in create, update, send and processScheduled before any status change; it refuses an id that is not valid or not found (a deleted route counts as not found) with "The selected route was not found." / "The selected trip was not found." Unit and e2e tests cover it. The merge of main kept both sides of the shared lists (audit labels, workers.module.ts with both workers, permission parity).

Still open, not blocking, from round 3: I have not booted the separate worker process to watch the scheduler start; only unit tests and tsc cover workers.module.ts. Also run the whole backend e2e once on the merged result before the owner merges (I could not do it here, other sessions were using the shared databases).

The owner's yes is needed to merge. Popular routes still waits for the website merge.
