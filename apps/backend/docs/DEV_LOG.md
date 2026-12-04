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

### In-app wallet instead of a payment provider (2026-12-04)
Until a real provider is connected, money moves through an in-app wallet on the double-entry ledger (`src/services/walletService.js`). `WALLET_GATEWAY=SIMULATED` is the default. Simulated top-ups are refused when `NODE_ENV=production` unless `ALLOW_SIMULATED_WALLET_IN_PRODUCTION=true`.

| Flow | Endpoint | Ledger movement |
|---|---|---|
| Customer top-up (₹10–₹10,000; wallet capped at ₹50,000) | `POST /api/customer/wallet/top-up` `{amount, idempotencyKey}` | `cash:external` → `customer:<id>:wallet` |
| Balance and statement | `GET /api/customer/wallet`, `GET /api/driver/wallet` | read from ledger postings |
| Booking | `POST /api/trips/book` | fare held in `escrow:platform`; short balance → 402 `INSUFFICIENT_WALLET_BALANCE` |
| Delivery completed | (automatic) | escrow → driver earnings (fare − 10% commission − 18% GST on commission) |
| Cancel | (automatic) | escrow → customer wallet |
| Driver withdrawal (₹100–₹50,000, UPI id) | `POST /api/driver/wallet/withdraw` | earnings → `payout:clearing` (held, PENDING) |
| Admin approves / rejects payout | `POST /api/admin/payouts/approve` | clearing → `cash:external` (PAID) / back to earnings (REJECTED) |
| Goodwill credit (admin, reason required, ≤ ₹5,000) | `POST /api/admin/customers/wallet-credit` | `platform:goodwill` (expense) → customer wallet |

Every money call takes an idempotency key; a replay returns the first result. The ledger audit checks assets + expenses = liabilities + revenue. Swapping in a real provider later means replacing the simulated top-up and payout legs only.

## Fixed later on 2026-12-04
| Area | Problem | Fix |
|---|---|---|
| Payouts | Driver earnings on completion were the full fare (commission and GST not deducted) | Net of commission and GST, matching the settlement |
| Payouts | `/api/payouts/create` wrote a record with no money held | Goes through the wallet: earnings held in clearing until an admin decides |
| Realtime | A parcel's receiver could not follow the trip live | Receiver (verified phone in token) may join `trip:<id>`; strangers still refused |
| Ops | `/health/live` failed when the database was down (restart loops) | Liveness checks only the process; `/health/ready` checks PostgreSQL and Redis |
| Ops | Canary split sent requests with no user/IP to a random version | Sticky: no stable key → baseline |
| Customer web | Wallet top-up sent no idempotency key (always refused) and history was hard-coded fake entries | Real top-up with key, any amount, ledger history, "test money" label |
| Customer web | Order card showed one code; sender saw the receiver's code | Pickup code for the sender; delivery code only for the receiver, who sees it under "Parcels for me" |
| Customer web | Trip screen crashed (blank page) before a driver was assigned; fake rating shown | "Finding a driver…"; real rating or "New partner" |
| Customer web | Double-click on Book could book twice | One idempotency key per booking |
| Tests | Trace test picked the wallet top-up entry instead of a trip entry; canary test never started the record store | Fixed test setup |

## How to test (disposable stack)
Integration tests need PostgreSQL, Redis and a running backend with `ENABLE_DEV_REDIS=true`, `ENABLE_TEST_ENDPOINTS=true` and a test database, never the real `vaayu` database. Reset Redis `rate:*` keys between suites (booking is limited to 10 per minute per user).

Status at end of day: 106 test files, 549 tests. Everything passes except two checks that need things not built yet: the Android APK artifact (`finalProductionGate` F5, needs a Flutter build) and real-provider webhook throughput (`baselinePerformance` 3, waits for the payment provider). `walletFlow` and `twoOtpHandover` cover the wallet and the two OTPs end to end.
