# VAAYU development log

Running record of the 1-month build (laptop-first, payment providers deferred).

## Product decisions

### Roadmap order (2026-12-04)
Building the product comes first. Money maths stays basic until the end:
1. Product build-out: mobile app (customer and driver), web portals, real-time, operations. **(now)**
2. Pricing algorithms: fare model, commission policy, GST rules. Until then: tariff-based fare (per-vehicle base + per-km), flat 10% commission, 18% GST on the commission, all in `DEFAULT_COMMISSION_CONFIG` and the tariff table. **(second to last)**
3. Real payment provider replacing the simulated wallet gateway. **(last)**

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

## Mobile app and API, round 2 (2026-12-04)
| Area | Problem | Fix |
|---|---|---|
| API | No way to renew a token; the app's refresh call hit a missing endpoint | `POST /api/auth/refresh`: token valid or expired ≤ 7 days, account re-read, suspended/admin refused |
| API | `/api/payouts` showed every driver's payouts to any driver | Driver sees only their own |
| Dispatch | Offers showed the full fare as the driver's earning | `estimatedEarnings` = driver net (basic split: 10% commission + 18% GST on it, `services/pricing/basicFareSplit.js`); live offer event carries earnings, pickup/drop and distance |
| Mobile | App opened into the simulator with built-in test accounts; no sign-in | Phone + OTP sign-in (customer or driver); session-based routing; simulator and diagnostics only under Account → Developer tools in development builds, on in-memory sessions |
| Mobile | No wallet, earnings, order history or account screens | Customer tabs: Send, Orders, For me, Wallet (add money), Account. Driver tabs: Duty, Earnings (withdraw to UPI, payout status), Account |
| Mobile | Live events under the wrong names (`LIVE_TRIP_LOCATION`, `dispatch:offer_created`, `trip_cancelled`) were dropped; app never joined its own channels | Decoder handles the server's names; app joins `customer:<id>` / `driver:<id>` + `driver:<profileId>`; a new offer reloads the offer list |
| Mobile | Fake rating (4.9) and number plate shown for new drivers | Rating "New" until rated; "Vehicle not added" |
| Mobile | Restart lost the trip in progress | Customer and driver both reopen their active trip on launch |
| Mobile | Server errors shown as raw maps | One error reader (`core/network/api_error.dart`) |

Not checked here: the Flutter code was written without a Flutter SDK, so `flutter analyze` and `flutter test` must be run on the laptop.

## How to test (disposable stack)
Integration tests need PostgreSQL, Redis and a running backend with `ENABLE_DEV_REDIS=true`, `ENABLE_TEST_ENDPOINTS=true` and a test database, never the real `vaayu` database. Reset Redis `rate:*` keys between suites (booking is limited to 10 per minute per user).

Status at end of day: 108 test files, 553 tests. Everything passes except two checks that need things not built yet: the Android APK artifact (`finalProductionGate` F5, needs a Flutter build) and real-provider webhook throughput (`baselinePerformance` 3, waits for the payment provider). `walletFlow` and `twoOtpHandover` cover the wallet and the two OTPs end to end.
