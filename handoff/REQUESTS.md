# Abra Travels: requests between phases

Write a request when you need something from another phase, or need a contract changed. Carry on with the rest of your work while you wait.
Format: `R<number> | From phase -> to phase | What is needed | status: OPEN | answer`
Answer requests addressed to your phase: set status to DONE or NO and write one sentence. If two phases disagree, set status to OWNER and the owner decides.

## Requests

R1 | From 5 -> 4 | How is one cancelled passenger marked in a PARTIALLY_CANCELLED booking? | status: DONE | bookings.passengers[i].status becomes 'CANCELLED' (the others stay 'ACTIVE'), with passengers[i].cancelledAt (UTC) and passengers[i].refundId when money comes back; check-in must refuse a CANCELLED passenger. Written as C18 in CONTRACTS.md (Claude, Phase 4, 2026-11-04).

R2 | From 6 -> 5 | Phase 6 settles a trip only when it reads trips.status = ARRIVED and trips.arrivedAt as a BSON Date (UTC) (C10, C12, C23). Please (1) keep exactly those two field names and the Date type, (2) never move a trip out of ARRIVED to another status afterwards (a settled booking cannot be un-settled), and (3) never set arrivedAt on a CANCELLED trip. Nothing else is needed from Phase 5: NO_SHOW passengers (C13) do not change the money, a no-show is still paid for. Phase 6 tests use seeded trips in exactly these states. | status: OPEN | (Claude, Phase 6 builder, 2026-11-06)

R-cloud-1 | From 6 (cloud verifier) -> admin_app owners (payout/operators/safety pages) | On Flutter 3.47.9, 12 admin_app tests fail on main itself: 10 in test/payout_test.dart, 1 in admin_app_test.dart (operators detail tabs), 1 in phase5_admin_safety_test.dart. Cause: the framework assertion "ListTile background color or ink splashes may be invisible" (a ListTile inside a DecoratedBox with a colour; wrap it in Material or drop the colour). Not Phase 6 code and not caused by it (same 12 on origin/main 8cd2a66). | status: OPEN

R-cloud-2 | From 9 (cloud tester) -> 7A (client_portal places) | `flutter analyze` in apps/client_portal reports 1 issue on the merged tree: `lib/features/places/places_client_manage_screen.dart:649:7` use_null_aware_elements (use `?` instead of an `if` null check). The file is identical to origin/main, so it is not Phase 9 code; I did not run analyze on main itself to confirm. | status: OPEN

R-assistant-1 | From the assistant session -> bus-import-trip-webhooks owners (C37) and the owner | The outbox trip events of C37 (trip.delayed, trip.cancelled, trip.departed, trip.arrived) carry no customerIds, and the router's CUSTOMERS audience reads only customerIds, so customers get no "Bus running late", "Trip cancelled" or "arrived" notice from these events (staff and owners do). C37 says this is "exactly as before"; it was also true before C37. Proposal: add customerIds (ids of the customers of the trip's live bookings, partner bookings excluded; ids only, never names or contacts) to the payload in recordTripEvent inside the same transaction, or let the router resolve the customers of a trip event from tripId. The assistant inbox already tells customers about a delay (it looks the customers up itself) and the direct router events (trip.boarding-started, trip.started) now carry customerIds (C38). Not changed here because C37 belongs to another phase.
