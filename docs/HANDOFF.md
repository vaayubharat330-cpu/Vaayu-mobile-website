# Vaayu: handoff (8 Dec 2026)

Status: **in development, not production-ready.** Two Flutter apps (apps/mobile: customer `in.vaayu.customer` with Business mode, driver "Vaayu Partner" `in.vaayu.partner`), Node backend (apps/backend), web portals (source in apps/backend/portal-src/*.html, built into apps/backend/public).

## Not in this repo (by design) - get from the owner privately
- `apps/backend/.env` (secrets; copy from `.env.example` and fill in), `local-data/`, `private_uploads/`, `src/db/vaayu_store.json`, node_modules.

## Last commit not yet verified
The "Language: Text wrapper" commit (0fade7c) was never run through the analyzer/tests. First job: in apps/mobile run `flutter analyze` and `flutter test`. Likely issues: `hide Text` + `core/i18n/tr_text.dart` imports in ~62 presentation files, Dart records in `_patterns` (core/i18n/app_language.dart), duplicate keys in strings_hi.dart / strings_te.dart. Then rebuild both apps and re-check Hindi/Telugu on Send, Orders, trip stages, delivered card and the driver screens.

## Known state
- Last verified: analyzer clean and 201 app tests (before the language wrapper); browser suite 43 pass, only `driverKyc` fails (known; KYC paused, test picture refused by image-quality check).
- Web build: edit portal-src, run `node scripts/build-portals.js` then `node scripts/gen-brand-palette.js` (public pages are overwritten by the build). New static files must be added to the allowlist in `src/server_production.js`.
- Brand: Navy #082346, Orange #FE8006, Navy Light #1B3A66, Deep Orange #B05804, Cloud #F2F5FA, Slate #5A6A82. Write "Vaayu" (not VAAYU).
- Backend tests need Postgres + Redis (use test DB `vaayu_test`, test server on port 4100; real server uses 4000).
- Not audited: signed-in admin and driver portal screens for colours; admin bundle text partly capitals. Hindi/Telugu on driver app unchecked. No `ios` folder.

## Decisions still needed from the owner
Firebase project (push), payment gateway (Cashfree vs Razorpay), GST model, fare/commission sign-off, business credit repayment rules, tip rule (Rs 10-500 after delivery, 100% to driver - keep?), refer-and-earn amounts, payout PO_1119ac506b62c262f0a4 (Rs 101, "In review"), and deleting test data at the end (Rs 500 test wallet credit, Emulator Test users and ~50 test orders, junk recents).

## Not built
Driver: change vehicle/region/fuel, refer and earn, fleet owner adds own driver. Push alerts when app is closed (needs Firebase). Admin approve/reject/paid state of payouts.

Fuller notes (progress, order rules, testing, KYC, paid services, screen flow) are in the owner's Claude Project "Vaayu" docs.
