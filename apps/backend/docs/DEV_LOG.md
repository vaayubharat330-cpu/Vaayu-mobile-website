# VAAYU development log

Running record of the 1-month build (laptop-first, payment providers deferred).

## Product decisions

### Two OTPs, one per hand-over (2026-12-04)
- **Pickup OTP** belongs to the sender. The booking customer (or owning merchant) sees it in the app and reads it to the driver at pickup.
- **Delivery OTP** belongs to the receiver. It is sent to the receiver's phone (OTP console until SMS is live). A receiver who signs in with that phone number sees it under `GET /api/customer/incoming-deliveries` and on the trip detail.
- If no separate receiver is named, or the receiver phone is the sender's own phone, the sender holds both OTPs.
- Each code only works at its own step. Drivers never receive either code or the tracking token. Admins see both masked (`****`).
- Enforced in one place: `src/security/tripSecretRedaction.js`, applied to every JSON API response and every WebSocket message.
- A receiver may read the trip but cannot act on it (no cancel or other transitions).

### No invented figures
Metrics with no data are `null` ("no data yet"), never a placeholder number. New drivers have no rating until they get one. The dispatch scorer alone uses a neutral 4.5 prior for unrated drivers so they still receive offers; it is never displayed.

## Fixed on 2026-12-04
| Area | Problem | Fix |
|---|---|---|
| Security | Driver could read pickup and delivery OTPs via `GET /api/trips/:id` | Central role-aware redaction |
| Security | Client could send `bypassSpeedFilter: true` to spoof GPS | Honoured only on non-production servers with `ENABLE_TEST_ENDPOINTS=true` |
| Security | Driver could publish location into any trip room by sending its id | Server decides the active trip from trip state |
| Security | Booking and batch idempotency keys were global and ignored the payload | Scoped to the caller; a reused key with a different payload returns 409 `IDEMPOTENCY_KEY_REUSED` |
| Security | Merchant SLA metrics counted every enterprise order on the platform | Only the merchant's own orders |
| B2B | Batch orders had no pickup OTP, so pickup could never be confirmed | Pickup OTP generated; receiver gets the delivery OTP |
| Realtime | Driver could not join their own trip room (user id vs profile id) | Both ids accepted |
| Realtime | Live location never reached the customer (trip binding came only from the client) | Server-side trip binding |
| Driver UX | A rejected step (e.g. geofence) held the idempotency lease, so a retry got 409 for minutes | Lease released on rejection |
| Booking | Receiver name and phone from the form were discarded | Stored and validated (10-digit Indian mobile) |
| Ledger | GST compliance check floored the total instead of summing per-trip GST | Expected GST summed per payment |
| Data | Fake SLA zone figures, fake 97.5% compliance with zero trips, fake 4.8/4.9 ratings, fake 100% acceptance | Real calculations or `null` |
| Merchant | Savings calculator used fixed fares | Merchant's own average fare, else live tariff; own-truck assumptions overridable |

## How to test (disposable stack)
Integration tests need PostgreSQL, Redis and a running backend with `ENABLE_DEV_REDIS=true`, `ENABLE_TEST_ENDPOINTS=true` and a test database, never the real `vaayu` database. Reset Redis `rate:*` keys between suites (booking is limited to 10 per minute per user).

Status at end of day: all 4 security suites, all 11 integration suites and the redaction unit tests pass. 4 unit suites still fail; they need deployment or payment infrastructure: canary routing, APK artifact, webhook duplicate detection and financial trace completeness.
